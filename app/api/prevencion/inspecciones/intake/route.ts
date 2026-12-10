export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import { ingestPaperUpload } from "@/lib/services/prevention-inspections"
import { kickPaperHeaderReads } from "@/lib/services/prevention-inspections/paper-header-reads"
import type { IngestUploadResult } from "@/lib/services/prevention-inspections/paper-intake-types"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { safeActionMessage } from "@/lib/action-error"

const MAX_FILES = 10
const MAX_FILE_SIZE = 25 * 1024 * 1024
/**
 * Tope del cuerpo completo. `proxy.ts` bufferea hasta `proxyClientMaxBodySize`
 * (27 MB) y trunca lo que sobra SIN error: dejar pasar 10 archivos de 25 MB
 * llegaría cortado y fallaría como «Body inválido». Quien suba más sube por partes.
 */
const MAX_TOTAL_SIZE = 25 * 1024 * 1024

/**
 * POST /api/prevencion/inspecciones/intake
 *
 * Carga masiva del Reporte de Equipos en papel: uno o varios PDF (los de
 * CamScanner traen una página por reporte) o fotos. multipart/form-data:
 *   - files: 1 a 10 archivos (cada uno ≤ 25 MB, en total ≤ 25 MB)
 *   - worksiteId: la faena de los reportes
 *   - paperDate: yyyy-mm-dd opcional; si falta se toma la del nombre del archivo
 *
 * Cada página queda PENDIENTE para revisión; no se registra nada todavía. La
 * respuesta combina el resultado de todos los archivos bajo un mismo lote.
 * Permiso `:ingest` (quien sube el papel no necesariamente ejecuta inspecciones);
 * el alcance de faena y el toggle del submódulo los comprueba el servicio.
 */
export async function POST(request: Request) {
  const guard = await guardPermission("prevention:inspections:ingest")
  if (guard.error) return NextResponse.json(guard.error, { status: 403 })

  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > MAX_TOTAL_SIZE + 1024 * 1024) {
    return NextResponse.json({ error: `La subida supera el máximo de ${MAX_TOTAL_SIZE / 1024 / 1024} MB: súbela en partes.` }, { status: 413 })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Body inválido: se esperaba multipart/form-data." }, { status: 400 })
  }

  const files = form.getAll("files").filter((entry): entry is File => entry instanceof File)
  if (files.length === 0) return NextResponse.json({ error: "Falta el archivo (files)." }, { status: 400 })
  if (files.length > MAX_FILES) return NextResponse.json({ error: `Máximo ${MAX_FILES} archivos por subida.` }, { status: 400 })
  const worksiteId = String(form.get("worksiteId") ?? "").trim()
  if (!worksiteId) return NextResponse.json({ error: "Falta la faena (worksiteId)." }, { status: 400 })
  const paperDate = String(form.get("paperDate") ?? "").trim() || null

  if (files.some((file) => file.size > MAX_FILE_SIZE)) {
    return NextResponse.json({ error: `Un archivo supera el máximo de ${MAX_FILE_SIZE / 1024 / 1024} MB.` }, { status: 400 })
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
    return NextResponse.json({ error: `La subida supera el máximo de ${MAX_TOTAL_SIZE / 1024 / 1024} MB en total: súbela en partes.` }, { status: 400 })
  }

  const session = guard.session!
  const access = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }

  // Un lote por subida, compartido por todos sus archivos.
  const batchId = `inspbatch-${nanoid()}`
  const combined: IngestUploadResult = { batchId, created: [], duplicates: [], failed: [] }
  try {
    for (const file of files) {
      const buffer = Buffer.from(await file.arrayBuffer())
      // PDF, JPG o PNG según los bytes, no según lo que declare el cliente.
      const validated = validateFileBuffer(new Uint8Array(buffer), file.size, MimeType.PROOF, file.name)
      if (validated.error) {
        combined.failed.push({ pageNumber: null, reason: `${file.name}: ${validated.error}` })
        continue
      }
      const result = await ingestPaperUpload({
        worksiteId, fileName: file.name, mimeType: validated.mimeType, buffer, paperDate, batchId,
      }, access)
      combined.created.push(...result.created)
      combined.duplicates.push(...result.duplicates)
      // Con varios archivos, saber de cuál vino la falla.
      combined.failed.push(...result.failed.map((failure) => (
        files.length > 1 ? { ...failure, reason: `${file.name}: ${failure.reason}` } : failure
      )))
    }
  } catch (err) {
    logger.error("[inspecciones/intake]", err)
    // Lo ya guardado de los archivos anteriores no se pierde: queda pendiente (y se lee igual).
    if (combined.created.length > 0) kickPaperHeaderReads()
    return NextResponse.json({ error: safeActionMessage(err, "Error al subir los reportes."), partial: combined }, { status: 400 })
  }
  // Lo manuscrito del encabezado se lee después de responder: ~20 s por página en el lector local.
  if (combined.created.length > 0) kickPaperHeaderReads()
  return NextResponse.json(combined, { status: 201 })
}
