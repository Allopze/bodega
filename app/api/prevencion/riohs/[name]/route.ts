/**
 * GET /api/prevencion/riohs/[name]
 *
 * Sirve un archivo de la tramitación del Reglamento Interno subido a
 * `storage/riohs-evidence/`: el comprobante de ingreso en la Dirección del
 * Trabajo o la constancia de entrega a una persona. El nombre se valida contra
 * `isSafeStorageName` (sin traversal) y contra la base: el archivo debe estar
 * referenciado por una tramitación o por una exención de un documento dentro
 * del alcance de faenas de quien lo pide, para que no se pueda descargar
 * adivinando el nombre (IDOR). Mismo contrato que
 * `/api/prevencion/cgrd/evidence/[name]`.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { promises as fs } from "node:fs"
import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope, type WorksiteScope } from "@/lib/auth/scope"
import { resolveRiohsEvidenceFile } from "@/lib/storage/config"
import { db } from "@/db"
import { preventionRiohsFilings, sstDocumentDistributionTargets, sstDocuments } from "@/db/schema"
import { logger } from "@/lib/logger"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { inferEvidenceContentType } from "@/lib/services/prevention-evidence-upload"

const RIOHS_EVIDENCE_PREFIX = "storage/riohs-evidence/"

/** Acota por faena salvo alcance total; un registro sin faena (documento de toda la empresa) lo ve cualquiera con alcance. */
function scoped(match: SQL, column: Parameters<typeof inArray>[0], scope: WorksiteScope): SQL {
  if (scope.mode === "all") return match
  return and(match, or(isNull(column), inArray(column, scope.ids)))!
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  if (!can(session, "prevention:docs:view")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const { name } = await params
  const storedPath = `${RIOHS_EVIDENCE_PREFIX}${name}`
  const absolutePath = resolveRiohsEvidenceFile(storedPath)
  if (!absolutePath) return NextResponse.json({ error: "Ruta inválida" }, { status: 400 })

  const scope = resolveWorksiteScope(session)
  if (scope.mode === "none") return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

  try {
    // Igualdad exacta con la ruta (PRV-18): nunca `LIKE`.
    const [filings, exemptions] = await Promise.all([
      db.select({ id: preventionRiohsFilings.id }).from(preventionRiohsFilings)
        .innerJoin(sstDocuments, eq(preventionRiohsFilings.documentId, sstDocuments.id))
        .where(scoped(eq(preventionRiohsFilings.dtEvidencePath, storedPath), sstDocuments.worksiteId, scope)).limit(1),
      db.select({ id: sstDocumentDistributionTargets.id }).from(sstDocumentDistributionTargets)
        .where(scoped(eq(sstDocumentDistributionTargets.exemptionEvidencePath, storedPath), sstDocumentDistributionTargets.worksiteId, scope)).limit(1),
    ])
    if (!filings[0] && !exemptions[0]) return NextResponse.json({ error: "Evidencia no encontrada" }, { status: 404 })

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
    logger.error("[prevencion/riohs GET]", err)
    return NextResponse.json({ error: "Error al servir la evidencia" }, { status: 500 })
  }
}
