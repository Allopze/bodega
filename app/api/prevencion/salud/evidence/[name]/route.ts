/**
 * GET /api/prevencion/salud/evidence/[name]
 *
 * Sirve el respaldo de una solicitud al organismo administrador (dominio
 * `occupational_health`, `storage/occupational-health-evidence/`). El nombre se
 * valida contra traversal y el archivo debe estar adjunto a una solicitud de una
 * faena del alcance de quien consulta: igualdad exacta con la ruta.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { auth } from "@/lib/auth/auth"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveOccupationalHealthEvidenceFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"
import { isAdminOrgEvidenceVisible } from "@/lib/services/prevention-occupational-health"

const OH_EVIDENCE_PREFIX = "storage/occupational-health-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })

  const { name } = await params
  const storedPath = `${OH_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveOccupationalHealthEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const visible = await isAdminOrgEvidenceVisible(storedPath, {
      userId: session.user.id,
      scope: resolveWorksiteScope(session),
      permissions: session.user.permissions,
    })
    if (!visible) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Content-Disposition": `inline; filename="${name}"`,
        "Cache-Control": "private, max-age=300",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
    }
    logger.error("[prevencion/salud/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
