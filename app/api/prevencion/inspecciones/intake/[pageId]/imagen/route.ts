/**
 * GET /api/prevencion/inspecciones/intake/[pageId]/imagen
 *
 * Sirve la imagen de una página pendiente (o ya registrada) de la carga de
 * reportes en papel. Se pide por el id de la página, que sale de la base, y no
 * por el nombre del archivo; con permiso `:ingest` y la faena de la página
 * dentro del alcance del usuario (sin eso, adivinar un id bastaría para ver el
 * papel de otra faena: IDOR).
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { eq } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { resolveInspectionEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionInspectionIntakePages } from "@/db/schema"
import { logger } from "@/lib/logger"
import { scopeAllows } from "@/lib/services/prevention-inspections-access"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ pageId: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:inspections:ingest")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { pageId } = await params
  try {
    const [page] = await db.select({
      worksiteId: preventionInspectionIntakePages.worksiteId,
      path: preventionInspectionIntakePages.path,
      mimeType: preventionInspectionIntakePages.mimeType,
    })
      .from(preventionInspectionIntakePages)
      .where(eq(preventionInspectionIntakePages.id, pageId))
      .limit(1)
    // Misma respuesta para «no existe» y «no es tuya»: no se filtra la existencia.
    if (!page || !scopeAllows(resolveWorksiteScope(session), page.worksiteId)) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 })
    }
    const absolutePath = resolveInspectionEvidenceFile(page.path)
    if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

    const buffer = await fs.readFile(absolutePath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        // Siempre JPEG: la separación de páginas normaliza todo a ese formato.
        "Content-Type": page.mimeType,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 })
    }
    logger.error("[inspecciones/intake imagen GET]", err)
    return NextResponse.json({ error: "Error al servir la página" }, { status: 500 })
  }
}
