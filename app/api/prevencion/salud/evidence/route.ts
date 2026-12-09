export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardAnyPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { OCCUPATIONAL_HEALTH_PERMISSIONS } from "@/lib/prevention/occupational-health"
import {
  PREVENTION_EVIDENCE_MAX_FILE_SIZE,
  PreventionEvidenceError,
  storePreventionEvidence,
} from "@/lib/services/prevention-evidence-upload"

/**
 * POST /api/prevencion/salud/evidence
 *
 * Sube el respaldo de una solicitud al organismo administrador o de su
 * respuesta (dominio `occupational_health`). Devuelve `{ path, checksumSha256 }`.
 * No guarda datos clínicos: el dato de salud va por `/api/prevencion/salud`.
 */
export async function POST(request: Request) {
  const guard = await guardAnyPermission(OCCUPATIONAL_HEALTH_PERMISSIONS.request)
  if (guard.error) return NextResponse.json(guard.error, { status: 403 })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Body inválido: se esperaba multipart/form-data." }, { status: 400 })
  }

  const files = form.getAll("file")
  const file = files.length === 1 ? files[0] : null
  if (files.length !== 1) return NextResponse.json({ error: "Adjunta exactamente un archivo por solicitud." }, { status: 400 })
  if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo (file)." }, { status: 400 })
  if (file.size > PREVENTION_EVIDENCE_MAX_FILE_SIZE) {
    return NextResponse.json({
      error: `El archivo supera el máximo permitido de ${Math.round(PREVENTION_EVIDENCE_MAX_FILE_SIZE / 1024 / 1024)} MB.`,
    }, { status: 400 })
  }

  try {
    const result = await storePreventionEvidence({
      domain: "occupational_health",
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
    logger.error("[prevencion/salud/evidence]", error)
    return NextResponse.json({ error: "No se pudo guardar la evidencia." }, { status: 400 })
  }
}
