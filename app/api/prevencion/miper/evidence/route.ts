export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import {
  PREVENTION_EVIDENCE_MAX_FILE_SIZE,
  PreventionEvidenceError,
  storePreventionEvidence,
} from "@/lib/services/prevention-evidence-upload"

/**
 * POST /api/prevencion/miper/evidence
 *
 * Sube la evidencia de la MIPER (dominio `miper`): ejecución de una actividad del
 * programa y verificación de un control. Multipart con el campo `file`; responde
 * `{ path, checksumSha256 }`. El permiso es `risk:view` porque también adjunta quien
 * ejecuta sin editar la matriz; el servicio vuelve a autorizar al acreditar la ruta
 * (`claimPreventionEvidenceUpload`: mismo usuario, faena y archivo existente).
 */
export async function POST(request: Request) {
  const guard = await guardPermission("prevention:risk:view")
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
      domain: "miper",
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
    logger.error("[prevencion/miper/evidence]", error)
    return NextResponse.json({ error: "No se pudo guardar la evidencia." }, { status: 400 })
  }
}
