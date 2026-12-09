/**
 * GET /api/prevencion/cursos/[name]
 *
 * Sirve el certificado o la nómina de una sesión de capacitación. El archivo
 * debe estar referenciado por una sesión de una faena del alcance del usuario
 * (igualdad exacta con la ruta, no `LIKE`), para que no se pueda descargar
 * adivinando el nombre. Mismo contrato que `/api/prevencion/cgrd/evidence/[name]`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { auth } from "@/lib/auth/auth"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveCourseEvidenceFile } from "@/lib/storage/config"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"
import { courseEvidenceVisibleTo } from "@/lib/services/prevention-courses"

const COURSE_EVIDENCE_PREFIX = "storage/course-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!session.user.permissions.includes("prevention:training:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const storedPath = `${COURSE_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveCourseEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    const visible = await courseEvidenceVisibleTo(storedPath, {
      userId: session.user.id,
      scope,
      permissions: session.user.permissions,
    })
    if (!visible) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": inferEvidenceContentType(name),
        "Cache-Control": "private, max-age=300",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
    }
    logger.error("[prevencion/cursos GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
