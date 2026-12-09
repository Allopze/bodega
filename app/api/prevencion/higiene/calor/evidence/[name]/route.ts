/**
 * GET /api/prevencion/higiene/calor/evidence/[name]
 *
 * Sirve la evidencia de una obligación del plan de calor (dominio `heat`,
 * `storage/heat-evidence/`). El nombre se valida contra traversal y el archivo
 * debe estar adjunto a una obligación de un plan de una faena del alcance de
 * quien consulta: igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { and, inArray, or, sql } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveHeatEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionHeatPlans } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const HEAT_EVIDENCE_PREFIX = "storage/heat-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:hygiene:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })

  const { name } = await params
  const storedPath = `${HEAT_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveHeatEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    const [found] = await db.select({ id: preventionHeatPlans.id }).from(preventionHeatPlans)
      .where(and(
        or(
          sql`${preventionHeatPlans.obligations} -> 'a' ->> 'evidencePath' = ${storedPath}`,
          sql`${preventionHeatPlans.obligations} -> 'b' ->> 'evidencePath' = ${storedPath}`,
          sql`${preventionHeatPlans.obligations} -> 'c' ->> 'evidencePath' = ${storedPath}`,
          sql`${preventionHeatPlans.obligations} -> 'd' ->> 'evidencePath' = ${storedPath}`,
        ),
        scope.mode === "all" ? undefined : inArray(preventionHeatPlans.worksiteId, scope.ids),
      )).limit(1)
    if (!found) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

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
    logger.error("[prevencion/higiene/calor/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
