/**
 * RIE-08: «Información por puesto». Los riesgos de un puesto de la MIPER vigente
 * (última versión SELLADA, nunca el borrador) para exhibir en faena o entregar a
 * quien ocupa el puesto. Arts. 7 y 15 DS 44; la cita normativa se limita a lo que
 * la skill de Prevención respalda.
 */
import { desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { preventionRiskMatrices, preventionRiskMatrixVersions, worksites } from "@/db/schema"
import { normalizeCoverageName } from "@/lib/prevention/miper/coverage"
import { readMiperSnapshot, type MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { requireAccess, scopeAllows, type MiperAccess } from "./shared"

export type MiperPositionSheet = {
  matrixId: string
  worksiteName: string
  period: number | null
  versionNumber: number
  approvedAt: string
  sha256: string
  positionName: string
  entries: MiperEntrySnapshot[]
}

const SEVERITY: Record<string, number> = { intolerable: 0, important: 1, moderate: 2, tolerable: 3 }

/** `null` = la MIPER no existe, no tiene versión sellada o el puesto no tiene riesgos en ella. */
export async function getMiperPositionSheet(matrixId: string, positionKey: string, access: MiperAccess): Promise<MiperPositionSheet | null> {
  requireAccess(access, "prevention:risk:view")
  const [matrix] = await db.select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId, period: preventionRiskMatrices.period, worksiteName: worksites.name })
    .from(preventionRiskMatrices).innerJoin(worksites, eq(worksites.id, preventionRiskMatrices.worksiteId))
    .where(eq(preventionRiskMatrices.id, matrixId)).limit(1)
  if (!matrix || !scopeAllows(access.scope, matrix.worksiteId)) throw new RiskLegalDomainError("MIPER no encontrada o fuera de alcance.")
  const [version] = await db.select().from(preventionRiskMatrixVersions)
    .where(eq(preventionRiskMatrixVersions.matrixId, matrixId)).orderBy(desc(preventionRiskMatrixVersions.versionNumber)).limit(1)
  if (!version) return null
  const snapshot = readMiperSnapshot(version.snapshot)
  if (!snapshot) return null
  const key = normalizeCoverageName(positionKey)
  const entries = snapshot.entries
    .filter((entry) => normalizeCoverageName(entry.position) === key)
    .sort((a, b) => (SEVERITY[a.classification ?? ""] ?? 4) - (SEVERITY[b.classification ?? ""] ?? 4) || a.rowNumber - b.rowNumber)
  if (entries.length === 0) return null
  return {
    matrixId, worksiteName: matrix.worksiteName, period: matrix.period, versionNumber: version.versionNumber,
    approvedAt: version.approvedAt, sha256: version.snapshotSha256,
    positionName: entries[0]!.position?.trim() || positionKey, entries,
  }
}
