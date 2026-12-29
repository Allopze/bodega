/**
 * GET /api/prevencion/sustancias/evidence/[name]
 *
 * Sirve la HDS de una sustancia, la autorización sanitaria de un generador de
 * lodos o el comprobante de un retiro de residuos (dominio `substances`,
 * `storage/substances-evidence/`). El nombre se valida contra traversal y el
 * archivo debe estar referenciado por uno de esos registros: no se descarga
 * adivinando el nombre. Igualdad exacta con la ruta, nunca `LIKE`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { eq } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can, canAccessWorksite } from "@/lib/auth/can"
import { resolveSubstancesEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionHazardousSubstances, preventionSludgeGenerators, preventionWasteRecords } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const SUBSTANCES_EVIDENCE_PREFIX = "storage/substances-evidence/"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:substances:view")) return NextResponse.json({ error: "Sin permisos" }, { status: 403 })

  const { name } = await params
  const storedPath = `${SUBSTANCES_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveSubstancesEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  try {
    const [substance] = await db.select({ id: preventionHazardousSubstances.id }).from(preventionHazardousSubstances)
      .where(eq(preventionHazardousSubstances.sdsPath, storedPath)).limit(1)
    if (!substance) {
      const [[generator], [waste]] = await Promise.all([
        db.select({ worksiteId: preventionSludgeGenerators.worksiteId }).from(preventionSludgeGenerators)
          .where(eq(preventionSludgeGenerators.authorizationPath, storedPath)).limit(1),
        db.select({ worksiteId: preventionWasteRecords.worksiteId }).from(preventionWasteRecords)
          .where(eq(preventionWasteRecords.evidencePath, storedPath)).limit(1),
      ])
      const owner = generator ?? waste
      // Como la lista: lo de una faena fuera del alcance no se descarga (404, no revela que existe).
      if (!owner || (owner.worksiteId && !canAccessWorksite(session, owner.worksiteId))) {
        return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })
      }
    }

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
    logger.error("[prevencion/sustancias/evidence GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
