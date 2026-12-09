export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardAnyPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { SIGNATURE_CAPTURE_PERMISSIONS } from "@/lib/prevention/signatures"
import {
  PREVENTION_EVIDENCE_MAX_FILE_SIZE,
  PreventionEvidenceError,
  storePreventionEvidence,
} from "@/lib/services/prevention-evidence-upload"

/**
 * POST /api/prevencion/firmas
 *
 * Sube la imagen de una firma en pantalla (PNG del lienzo) o el escaneo de un
 * impreso firmado. Devuelve `{ path, checksumSha256 }`; el formulario manda la
 * ruta y la huella, y el servicio dueño del documento registra la firma con
 * `captureSignature`, que liga el archivo a la faena y compara la huella.
 *
 * Basta con poder registrar alguno de los documentos que se firman: subir un
 * archivo sin usarlo no deja ninguna firma.
 */
export async function POST(request: Request) {
  const guard = await guardAnyPermission([...SIGNATURE_CAPTURE_PERMISSIONS])
  if (guard.error) return NextResponse.json(guard.error, { status: 403 })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Body inválido: se esperaba multipart/form-data." }, { status: 400 })
  }

  const files = form.getAll("file")
  if (files.length !== 1) return NextResponse.json({ error: "Adjunta exactamente un archivo por solicitud." }, { status: 400 })
  const file = files[0]
  if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo (file)." }, { status: 400 })
  if (file.size > PREVENTION_EVIDENCE_MAX_FILE_SIZE) {
    return NextResponse.json({
      error: `El archivo supera el máximo permitido de ${Math.round(PREVENTION_EVIDENCE_MAX_FILE_SIZE / 1024 / 1024)} MB.`,
    }, { status: 400 })
  }

  try {
    const result = await storePreventionEvidence({
      domain: "signature",
      fileName: file.name,
      fileSize: file.size,
      buffer: new Uint8Array(await file.arrayBuffer()),
      uploadedByUserId: guard.session.user.id,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    if (error instanceof PreventionEvidenceError) return NextResponse.json({ error: error.message }, { status: 400 })
    logger.error("[prevencion/firmas]", error)
    return NextResponse.json({ error: "No se pudo guardar la firma." }, { status: 400 })
  }
}
