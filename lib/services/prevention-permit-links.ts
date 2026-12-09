/**
 * Vínculos de un permiso de trabajo con el resto del sistema preventivo
 * (Tanda 3, CTL-14 y CTL-17): peligros de la MIPER vigente, PTS vigente y
 * competencia de la cuadrilla.
 *
 * Vive aparte de `prevention-permits.ts` para que éste no crezca más: el alta del
 * permiso y la ficha llaman estas funciones, y ninguna de ellas llama de vuelta.
 */
import { and, asc, eq, inArray, ne } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionLiftingPlans,
  preventionPermitRiskLinks,
  preventionRiskControls,
  preventionRiskEntries,
  preventionRiskMatrices,
  sstDocuments,
  sstDocumentTypes,
  workerDriverLicenses,
  workers,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { CLASSIFICATION_LABEL } from "@/lib/prevention/miper/methodology"
import { RISK_LEVEL_LABEL } from "@/lib/prevention/risk-levels"
import {
  assessCrewCompetence,
  type CrewCompetenceInput,
  type RiskEntryForAst,
} from "@/lib/prevention/permits"
import { getWorkerTrainingStatus } from "@/lib/services/prevention-courses"
import { todayInChile } from "@/lib/utils"

type Client = DB | Tx

export interface RiskLinkAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

export interface RiskOption extends RiskEntryForAst {
  /** N° de fila de la matriz, sólo para ordenar y citar. */
  rowNumber: number | null
  levelLabel: string | null
}

function levelLabel(level: string | null): string | null {
  if (!level) return null
  return (CLASSIFICATION_LABEL as Record<string, string>)[level]
    ?? (RISK_LEVEL_LABEL as Record<string, string>)[level]
    ?? null
}

async function attachControls(client: Client, rows: {
  id: string; rowNumber: number | null; hazard: string | null; hazardCode: string
  risk: string | null; classification: string | null; residualLevel: string | null
}[]): Promise<RiskOption[]> {
  if (rows.length === 0) return []
  const controlRows = await client.select({ riskEntryId: preventionRiskControls.riskEntryId, description: preventionRiskControls.description })
    .from(preventionRiskControls)
    .where(and(
      inArray(preventionRiskControls.riskEntryId, rows.map((row) => row.id)),
      // Un control retirado ya no se aplica: no se propone en el AST.
      ne(preventionRiskControls.status, "retired"),
    ))
    .orderBy(asc(preventionRiskControls.createdAt))
  const byEntry = new Map<string, string[]>()
  for (const control of controlRows) byEntry.set(control.riskEntryId, [...(byEntry.get(control.riskEntryId) ?? []), control.description])
  return rows.map((row) => {
    const level = row.classification ?? row.residualLevel
    return {
      id: row.id,
      rowNumber: row.rowNumber,
      hazard: row.hazard?.trim() || row.hazardCode,
      risk: row.risk,
      level,
      levelLabel: levelLabel(level),
      controls: byEntry.get(row.id) ?? [],
    }
  })
}

const entryColumns = {
  id: preventionRiskEntries.id,
  rowNumber: preventionRiskEntries.rowNumber,
  hazard: preventionRiskEntries.hazard,
  hazardCode: preventionRiskEntries.hazardCode,
  risk: preventionRiskEntries.risk,
  classification: preventionRiskEntries.classification,
  residualLevel: preventionRiskEntries.residualLevel,
}

/** Peligros de la MIPER vigente de la faena, con sus controles, para elegirlos en el permiso. */
export async function listPublishedRiskOptions(worksiteId: string, client: Client = db): Promise<RiskOption[]> {
  const rows = await client.select(entryColumns)
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .where(and(eq(preventionRiskMatrices.worksiteId, worksiteId), eq(preventionRiskMatrices.status, "published")))
    .orderBy(asc(preventionRiskEntries.rowNumber))
    .limit(1000)
  return attachControls(client, rows)
}

/**
 * Los peligros pedidos, validados: todos de la matriz vigente de la MISMA faena
 * (misma regla que el marcador del mapa de riesgos). Lanza si alguno no lo es.
 */
export async function loadRiskEntriesForPermit(client: Client, riskEntryIds: readonly string[], worksiteId: string): Promise<RiskOption[]> {
  const ids = [...new Set(riskEntryIds)]
  if (ids.length === 0) return []
  const rows = await client.select(entryColumns)
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .where(and(
      inArray(preventionRiskEntries.id, ids),
      eq(preventionRiskMatrices.worksiteId, worksiteId),
      eq(preventionRiskMatrices.status, "published"),
    ))
  if (rows.length !== ids.length) {
    throw new Error("El peligro debe pertenecer a la matriz MIPER vigente de esta misma faena.")
  }
  const options = await attachControls(client, rows)
  // El orden pedido manda: el primero es el peligro principal.
  const byId = new Map(options.map((option) => [option.id, option]))
  return ids.map((id) => byId.get(id)!)
}

export interface PtsOption {
  id: string
  title: string
  internalCode: string | null
  /** `null` = procedimiento corporativo, vale para cualquier faena. */
  worksiteId: string | null
}

/** PTS vigentes (tipo `PTS` del repositorio documental). */
export async function listPtsOptions(client: Client = db): Promise<PtsOption[]> {
  return client.select({
    id: sstDocuments.id,
    title: sstDocuments.title,
    internalCode: sstDocuments.internalCode,
    worksiteId: sstDocuments.worksiteId,
  })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(and(eq(sstDocumentTypes.code, "PTS"), eq(sstDocuments.status, "vigente")))
    .orderBy(asc(sstDocuments.title))
    .limit(500)
}

/** El PTS del permiso debe estar vigente y ser corporativo o de la misma faena. */
export async function assertPtsUsable(client: Client, ptsDocumentId: string, worksiteId: string): Promise<void> {
  const [row] = await client.select({ worksiteId: sstDocuments.worksiteId })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(and(
      eq(sstDocuments.id, ptsDocumentId),
      eq(sstDocumentTypes.code, "PTS"),
      eq(sstDocuments.status, "vigente"),
    )).limit(1)
  if (!row || (row.worksiteId !== null && row.worksiteId !== worksiteId)) {
    throw new Error("El procedimiento de trabajo seguro debe estar vigente y ser de esta faena o corporativo.")
  }
}

export interface PermitLinks {
  risks: { id: string; hazard: string; levelLabel: string | null; isPrimary: boolean }[]
  pts: { id: string; title: string; internalCode: string | null } | null
}

/** Peligros y PTS vinculados a un permiso (el principal primero). */
export async function getPermitLinks(
  permit: { id: string; riskEntryId: string | null; ptsDocumentId: string | null },
  client: Client = db,
): Promise<PermitLinks> {
  const linked = await client.select({ riskEntryId: preventionPermitRiskLinks.riskEntryId })
    .from(preventionPermitRiskLinks)
    .where(eq(preventionPermitRiskLinks.permitId, permit.id))
  const ids = [...new Set([...(permit.riskEntryId ? [permit.riskEntryId] : []), ...linked.map((row) => row.riskEntryId)])]
  const rows = ids.length === 0 ? [] : await client.select(entryColumns)
    .from(preventionRiskEntries)
    .where(inArray(preventionRiskEntries.id, ids))
  const byId = new Map(rows.map((row) => {
    const level = row.classification ?? row.residualLevel
    return [row.id, { id: row.id, hazard: row.hazard?.trim() || row.hazardCode, levelLabel: levelLabel(level), isPrimary: row.id === permit.riskEntryId }] as const
  }))
  const risks = ids.flatMap((id) => byId.get(id) ?? [])
  let pts: PermitLinks["pts"] = null
  if (permit.ptsDocumentId) {
    const [doc] = await client.select({ id: sstDocuments.id, title: sstDocuments.title, internalCode: sstDocuments.internalCode })
      .from(sstDocuments).where(eq(sstDocuments.id, permit.ptsDocumentId)).limit(1)
    pts = doc ?? null
  }
  return { risks, pts }
}

/**
 * Competencia de la cuadrilla y del operador del plan de izaje.
 *
 * El curso del art. 16 sólo se consulta con `prevention:training:view`: sin él
 * se dice que no es visible en vez de afirmar algo sobre lo que no se ve. La
 * licencia viene de la tabla de licencias (`worker_driver_licenses`) y sólo se
 * lee —y se muestra su estado, no la ficha completa— cuando la categoría la
 * exige.
 */
export async function getPermitCrewCompetence(
  permit: { id: string; worksiteId: string; category: string },
  crew: readonly { workerId: string; label: string }[],
  access: RiskLinkAccess,
  options: { today?: string; skipTraining?: boolean; client?: Client } = {},
) {
  const reader = options.client ?? db
  const today = options.today ?? todayInChile()
  const canSeeTraining = !options.skipTraining && access.permissions.includes("prevention:training:view")
  const [plan] = permit.category === "izaje"
    ? await reader.select({ operatorWorkerId: preventionLiftingPlans.operatorWorkerId })
      .from(preventionLiftingPlans).where(eq(preventionLiftingPlans.permitId, permit.id)).limit(1)
    : []
  const operatorId = plan?.operatorWorkerId ?? null

  const workerIds = [...new Set([...crew.map((member) => member.workerId), ...(operatorId ? [operatorId] : [])])]
  const licenses = workerIds.length === 0 ? [] : await reader.select().from(workerDriverLicenses)
    .where(inArray(workerDriverLicenses.workerId, workerIds))
  const licenseByWorker = new Map(licenses.map((row) => [row.workerId, { classes: row.classes, expiresOn: row.expiresAt }]))

  const members: CrewCompetenceInput[] = await Promise.all(crew.map(async (member) => {
    // `null` = no se consultó o no se ve: la fila lo dice, no inventa un estado.
    let art16Status: string | null = null
    let art16ExpiresOn: string | null = null
    if (canSeeTraining) {
      const status = await getWorkerTrainingStatus(member.workerId, access, { today, recentLimit: 1 })
      art16Status = status?.art16.status ?? null
      art16ExpiresOn = status?.art16.expiresOn ?? null
    }
    return { workerId: member.workerId, label: member.label, art16Status, art16ExpiresOn, license: licenseByWorker.get(member.workerId) ?? null }
  }))

  let operator: { label: string; license: CrewCompetenceInput["license"] } | null = null
  if (operatorId) {
    const [row] = await reader.select({ firstName: workers.firstName, lastName: workers.lastName })
      .from(workers).where(eq(workers.id, operatorId)).limit(1)
    operator = { label: row ? `${row.lastName}, ${row.firstName}` : "sin nombre", license: licenseByWorker.get(operatorId) ?? null }
  }

  return assessCrewCompetence({ members, category: permit.category, operator, today })
}
