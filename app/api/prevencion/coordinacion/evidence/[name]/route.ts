/**
 * GET /api/prevencion/coordinacion/evidence/[name]
 *
 * Sirve el acta de una interacción externa (`storage/engagement-evidence/`). El
 * nombre se valida contra traversal y el archivo debe estar referenciado por una
 * interacción dentro del alcance de faenas del usuario: no se descarga adivinando
 * el nombre. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { and, eq, inArray } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveEngagementEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionExternalEngagements } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const ENGAGEMENT_EVIDENCE_PREFIX = "storage/engagement-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:engagement:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const storedPath = `${ENGAGEMENT_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveEngagementEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    const match = eq(preventionExternalEngagements.actEvidencePath, storedPath)
    const [row] = await db.select({ id: preventionExternalEngagements.id }).from(preventionExternalEngagements)
      .where(scope.mode === "all" ? match : and(match, inArray(preventionExternalEngagements.worksiteId, scope.ids))).limit(1)
    if (!row) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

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
    logger.error("[prevencion/coordinacion/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
