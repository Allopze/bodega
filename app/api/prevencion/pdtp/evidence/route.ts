export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { can, guardAnyPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  assertPdtpActivityMechanism,
  assertWorksiteAccess,
  type WorksiteScope,
} from "@/lib/services/prevention-pdtp"
import { nanoid } from "@/lib/id"
import { QUOTATION_EXTENSION_BY_MIME } from "@/lib/storage/quotation-content-type"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import { mkdirp, removeFile, writeBuffer } from "@/lib/storage/helpers"
import { recordPdtpEvidenceUpload } from "@/lib/services/pdtp/evidence-uploads"
import { getPdtpEvidenceMaxMb } from "@/lib/services/system-settings"
import { createPdtpEvidencePath, resolvePdtpEvidenceDir, resolveStorageFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"
import { createHash } from "node:crypto"

/**
 * POST /api/prevencion/pdtp/evidence
 *
 * Sube un único archivo de evidencia (foto o documento) para un registro de
 * ejecución PDTP. Acepta multipart/form-data con los campos:
 *   - file: el archivo (obligatorio, PDF/JPEG/PNG)
 *   - worksiteId: id de la faena (obligatorio)
 *   - activityId: id de la actividad; obligatorio para quien sólo tiene el
 *     permiso de ejecución de Constancias
 *
 * No implementa deduplicación, versionado ni un endpoint de visualización —
 * su único trabajo es validar un archivo, guardarlo y devolver su ruta.
 * Devuelve 201 con { path, checksumSha256 } o 4xx con detalle.
 *
 * P4 (auditoría 2026-09-14): el checksum se calcula aquí, sobre el mismo buffer
 * que se escribe, y viaja de vuelta al formulario. Antes no se calculaba en
 * ninguna parte del camino de PDTP, así que la evidencia de una CAPA alimentada
 * desde aquí no podía cumplir el contrato que la evidencia de inspección sí
 * cumplía desde el principio. Es el único punto donde el contenido del archivo
 * está en memoria: calcularlo después obligaría a volver a leerlo del disco.
 *
 * PREV-M02-B (0334): cada subida deja su fila en `pdtp_evidence_uploads`
 * (ruta, quien subió, faena, actividad si vino, sha256, tamaño y tipo). Es lo
 * que permite a `assertPdtpEvidenceLinkable` decidir de quién es un archivo que
 * todavía no referencia ninguna fila. Si el registro falla, el archivo se borra
 * y la subida responde 500: un archivo sin dueño no se podría vincular.
 *
 * WS7 (2026-12): el tamaño máximo ya no es la constante de 25 MB de este
 * archivo sino `ops.pdtp.evidence_max_mb`, que se lee en cada petición para que
 * el límite configurado en Parámetros operativos sea el que rechaza y el que
 * aparece en el mensaje de error.
 */
export async function POST(request: Request) {
  const guard = await guardAnyPermission(["prevention:pdtp:execute", "prevention:constancias:execute"])
  if (guard.error) return NextResponse.json(guard.error, { status: 403 })

  const session = guard.session
  const scope = resolveWorksiteScope(session)
  const scopeIds: WorksiteScope = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Body inválido: se esperaba multipart/form-data." }, { status: 400 })
  }

  const file = form.get("file")
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Falta el archivo (file)." }, { status: 400 })
  }

  const worksiteId = String(form.get("worksiteId") ?? "")
  if (!worksiteId) {
    return NextResponse.json({ error: "Falta la faena (worksiteId)." }, { status: 400 })
  }

  if (!can(session, "prevention:pdtp:execute")) {
    const activityId = String(form.get("activityId") ?? "")
    if (!activityId) {
      return NextResponse.json({ error: "Falta la actividad (activityId)." }, { status: 400 })
    }
    try {
      await assertPdtpActivityMechanism(activityId, "constancia")
    } catch (err) {
      const message = err instanceof Error ? err.message : "La actividad no está habilitada para Constancias."
      return NextResponse.json({ error: message }, { status: 403 })
    }
  }

  try {
    assertWorksiteAccess(worksiteId, scopeIds)
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sin acceso a la faena."
    return NextResponse.json({ error: message }, { status: 403 })
  }

  // El tope es el ajuste `ops.pdtp.evidence_max_mb`, leído en cada petición:
  // una constante de 25 MB aquí hacía que la pantalla de Parámetros operativos
  // prometiera un límite que la subida no aplicaba (WS7, 2026-12).
  const maxMb = await getPdtpEvidenceMaxMb()
  const maxBytes = maxMb * 1024 * 1024
  if (file.size > maxBytes) {
    return NextResponse.json({
      error: `El archivo supera el máximo permitido de ${maxMb} MB.`,
    }, { status: 400 })
  }

  const buffer = new Uint8Array(await file.arrayBuffer())
  const validated = validateFileBuffer(buffer, file.size, MimeType.PROOF)
  if (validated.error) {
    return NextResponse.json({ error: validated.error }, { status: 400 })
  }

  const activityId = String(form.get("activityId") ?? "").trim() || null
  let writtenFile: string | null = null
  try {
    // PREV-M02-A: la extensión interna sale del MIME que declararon los bytes
    // mágicos, no del nombre del cliente. Un PNG llamado "acta.pdf" quedaba
    // guardado como `.pdf` y la descarga lo servía como PDF. `PROOF` sólo
    // admite PDF, JPEG y PNG, los tres del mapa: no hay caso sin extensión.
    const extension = QUOTATION_EXTENSION_BY_MIME[validated.mimeType] ?? ""
    const storageName = `${nanoid(20)}${extension}`
    const dir = resolvePdtpEvidenceDir()
    await mkdirp(dir)
    const absolutePath = resolveStorageFile(dir, storageName)
    await writeBuffer(absolutePath, Buffer.from(buffer))
    writtenFile = absolutePath
    const relativePath = createPdtpEvidencePath(storageName)
    const checksumSha256 = createHash("sha256").update(buffer).digest("hex")
    await recordPdtpEvidenceUpload({
      path: relativePath,
      uploadedByUserId: session.user.id,
      worksiteId,
      activityId,
      sha256: checksumSha256,
      sizeBytes: buffer.byteLength,
      mimeType: validated.mimeType,
    })
    return NextResponse.json({ path: relativePath, checksumSha256 }, { status: 201 })
  } catch (err) {
    if (writtenFile) {
      // El archivo quedó en disco pero no su dueño: nadie podría vincularlo y
      // el GC lo borraría en 24 h. Se borra ya.
      await removeFile(writtenFile).catch((removeErr) => logger.warn("[pdtp/evidence] no se pudo borrar el archivo sin registro", removeErr))
    }
    // PREV-K02: una falla al escribir en disco es del servidor, no del
    // archivo, y su mensaje de fs trae la ruta absoluta. Se registra completo
    // y al cliente sólo le llega un 500 genérico; los errores de validación
    // del archivo ya salieron antes con 400.
    logger.error("[pdtp/evidence]", err)
    return NextResponse.json({ error: "No se pudo guardar el archivo. Intenta nuevamente." }, { status: 500 })
  }
}
