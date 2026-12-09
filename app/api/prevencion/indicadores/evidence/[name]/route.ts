export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { and, eq, inArray } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveIndicatorsEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { safetyIndicatorDenominators } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const PREFIX = "storage/indicators-evidence/"

/**
 * GET /api/prevencion/indicadores/evidence/[name]
 *
 * Abre el archivo de respaldo de un denominador (dotación y HH). Sólo se sirve
 * si algún denominador de una faena del alcance de la persona lo referencia.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:indicadores:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const storedPath = `${PREFIX}${name}`
  const absolutePath = resolveIndicatorsEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    const [found] = await db.select({ id: safetyIndicatorDenominators.id })
      .from(safetyIndicatorDenominators)
      .where(and(
        eq(safetyIndicatorDenominators.evidenceReference, storedPath),
        scope.mode === "all" ? undefined : inArray(safetyIndicatorDenominators.worksiteId, scope.ids),
      ))
      .limit(1)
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
    logger.error("[prevencion/indicadores/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
