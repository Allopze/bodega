/**
 * GET /api/prevencion/karin/evidence/[name]
 *
 * Sirve el respaldo de una difusión de canales de denuncia, subido a
 * `storage/karin-evidence/`. Exige los mismos permisos que registrarla
 * (investigar casos reservados o gestionar solicitudes de privacidad) y que el
 * archivo sea el respaldo de alguna difusión registrada: no se puede descargar
 * adivinando el nombre.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { auth } from "@/lib/auth/auth"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"
import { canManageKarinNotices, isKarinNoticeEvidence } from "@/lib/services/prevention-reserved-cases"
import { resolveKarinEvidenceFile } from "@/lib/storage/config"

const KARIN_EVIDENCE_PREFIX = "storage/karin-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!canManageKarinNotices(session.user.permissions)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const storedPath = `${KARIN_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveKarinEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    if (!(await isKarinNoticeEvidence(storedPath))) {
      return NextResponse.json({ error: "Respaldo no encontrado" }, { status: 404 })
    }
    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Cache-Control": "private, no-store",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Respaldo no encontrado" }, { status: 404 })
    }
    logger.error("[prevencion/karin/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir el respaldo" }, { status: 500 })
  }
}
