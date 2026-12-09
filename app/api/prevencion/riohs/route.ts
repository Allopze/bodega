export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardAnyPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import {
  PREVENTION_EVIDENCE_MAX_FILE_SIZE,
  PreventionEvidenceError,
  storePreventionEvidence,
} from "@/lib/services/prevention-evidence-upload"

/**
 * POST /api/prevencion/riohs
 *
 * Sube un archivo de la tramitación del Reglamento Interno: el comprobante de
 * ingreso en la Dirección del Trabajo o la constancia de entrega a una persona
 * (acta o planilla firmada). Devuelve `{ path, checksumSha256 }`; la ruta es
 * lo que el formulario manda al guardar.
 *
 * Quien tramita (publicar o gestionar el documento) y quien registra entregas
 * (distribuir) suben archivos acá. Cada acto verifica su propio permiso y
 * alcance al guardar: subir un archivo sin usarlo no acredita nada.
 */
export async function POST(request: Request) {
  const guard = await guardAnyPermission([
    "prevention:docs:publish",
    "prevention:docs:manage",
    "prevention:docs:distribute",
  ])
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
      domain: "riohs",
      fileName: file.name,
      fileSize: file.size,
      buffer: new Uint8Array(await file.arrayBuffer()),
      uploadedByUserId: guard.session.user.id,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    if (error instanceof PreventionEvidenceError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    logger.error("[prevencion/riohs]", error)
    return NextResponse.json({ error: "No se pudo guardar el archivo." }, { status: 400 })
  }
}
