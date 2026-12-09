/**
 * GET /api/prevencion/emergencias/difusion/[name]
 *
 * Sirve el respaldo de la difusión de un plan de emergencia (dominio `emergency`,
 * `storage/emergency-evidence/`). El nombre se valida contra traversal y el
 * archivo debe ser el respaldo de un plan dentro del alcance de quien lo pide:
 * no se descarga adivinando el nombre. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"
import { getPlanDiffusionEvidenceForDownload } from "@/lib/services/prevention-emergency"
import { resolveEmergencyEvidenceFile } from "@/lib/storage/config"

const EMERGENCY_EVIDENCE_PREFIX = "storage/emergency-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:emergency:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })

  const { name } = await params
  const storagePath = `${EMERGENCY_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveEmergencyEvidenceFile(storagePath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const plan = await getPlanDiffusionEvidenceForDownload(storagePath, {
      userId: session.user.id,
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    if (!plan) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Cache-Control": "private, no-store",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
    }
    logger.error("[prevencion/emergencias/difusion GET]", error)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
