import { and, asc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionRiskEntries, preventionRiskMatrices, preventionRiskPositions, workerPositionAliases, workerPositions, workers,
} from "@/db/schema"
import { normalizeWorkerPositionKey } from "@/lib/services/worker-positions/normalization"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { type Client, assertEditable, lockMatrix, type MiperAccess, miperHistory, nowIso, requireAccess, scopeAllows } from "./shared"

/**
 * Puestos de la MIPER y su relación con los cargos de la nómina (RIE-02).
 *
 * El «puesto» de un riesgo es un nombre del diccionario de la faena
 * (`prevention_risk_positions`). `worker_position_key` guarda la clave normalizada
 * (`worker_positions.normalized_key`) del cargo de la nómina al que corresponde.
 * Mientras nadie lo mapea, un puesto cuyo nombre normalizado coincide con el de un
 * cargo (o con uno de sus sinónimos) se da por asociado «por nombre»; el mapeo
 * explícito siempre manda. Un puesto apunta a un solo cargo (mejora posterior: varios).
 */

const VIEW = "prevention:risk:view"
const EDIT = "prevention:risk:edit"

export type PositionMapping = "manual" | "nombre"

export type MiperPositionRow = {
  riskPositionId: string
  name: string
  /** Filas de esta MIPER que usan el puesto. */
  riskCount: number
  workerPositionId: string | null
  workerPositionName: string | null
  mappedBy: PositionMapping | null
  /** Personas activas de la faena con ese cargo. */
  headcount: number
}

export type MiperRosterRow = { workerPositionId: string; name: string; headcount: number; covered: boolean }

export type MiperPositionsView = {
  positions: MiperPositionRow[]
  roster: MiperRosterRow[]
  /** Cargos activos del catálogo, para el selector del mapeo. */
  options: Array<{ id: string; name: string }>
  /** Cargos alcanzados por algún puesto con filas: la base de la fila (a) de cobertura. */
  coveredPositionIds: string[]
}

type CatalogPosition = { id: string; name: string; normalizedKey: string; isActive: boolean }

/** Resuelve un puesto de la MIPER a un cargo de la nómina: clave explícita primero, nombre y sinónimos después. */
export function resolveWorkerPosition(
  risk: { name: string; workerPositionKey: string | null },
  catalog: { byKey: ReadonlyMap<string, CatalogPosition>; aliasKeyToId: ReadonlyMap<string, string>; byId: ReadonlyMap<string, CatalogPosition> },
): { position: CatalogPosition; by: PositionMapping } | null {
  if (risk.workerPositionKey) {
    const explicit = catalog.byKey.get(risk.workerPositionKey)
    return explicit ? { position: explicit, by: "manual" } : null
  }
  const key = normalizeWorkerPositionKey(risk.name)
  if (!key) return null
  const byName = catalog.byKey.get(key)
  if (byName) return { position: byName, by: "nombre" }
  const aliasId = catalog.aliasKeyToId.get(key)
  const viaAlias = aliasId ? catalog.byId.get(aliasId) : undefined
  return viaAlias ? { position: viaAlias, by: "nombre" } : null
}

async function loadCatalog(client: Client) {
  const [positions, aliases] = await Promise.all([
    client.select({ id: workerPositions.id, name: workerPositions.name, normalizedKey: workerPositions.normalizedKey, isActive: workerPositions.isActive }).from(workerPositions),
    client.select({ positionId: workerPositionAliases.positionId, normalizedKey: workerPositionAliases.normalizedKey }).from(workerPositionAliases),
  ])
  return {
    byKey: new Map(positions.map((position) => [position.normalizedKey, position])),
    byId: new Map(positions.map((position) => [position.id, position])),
    aliasKeyToId: new Map(aliases.map((alias) => [alias.normalizedKey, alias.positionId])),
    all: positions,
  }
}

/**
 * Cargos de la nómina que alcanza una MIPER, con el mismo criterio que la vista
 * «Por puesto» (clave explícita, nombre o sinónimo). Lo usa el art. 15 para
 * abrir la información de riesgos de los puestos afectados. No autoriza: el
 * llamador ya comprobó permiso y alcance.
 */
export async function workerPositionIdsForMatrix(client: Client, matrixId: string): Promise<{ positions: number; workerPositionIds: string[] }> {
  const [catalog, used] = await Promise.all([
    loadCatalog(client),
    client.selectDistinct({ id: preventionRiskPositions.id, name: preventionRiskPositions.name, key: preventionRiskPositions.workerPositionKey })
      .from(preventionRiskEntries).innerJoin(preventionRiskPositions, eq(preventionRiskPositions.id, preventionRiskEntries.positionId))
      .where(eq(preventionRiskEntries.matrixId, matrixId)),
  ])
  const ids = new Set<string>()
  for (const row of used) {
    const resolved = resolveWorkerPosition({ name: row.name, workerPositionKey: row.key }, catalog)
    if (resolved) ids.add(resolved.position.id)
  }
  return { positions: used.length, workerPositionIds: [...ids] }
}

/** Personas activas por cargo de la faena. Las que no tienen cargo asignado no se pueden contar por puesto. */
async function loadHeadcounts(client: Client, worksiteId: string): Promise<Map<string, number>> {
  const rows = await client.select({ positionId: workers.positionId, count: sql<number>`count(*)::int` }).from(workers)
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true), sql`${workers.positionId} is not null`)).groupBy(workers.positionId)
  return new Map(rows.flatMap((row) => (row.positionId ? [[row.positionId, row.count] as const] : [])))
}

/**
 * Los puestos de una MIPER, la nómina de su faena y qué cargo cubre cada
 * puesto. Autoriza solo: permiso de lectura y alcance de la faena de la MIPER.
 */
export async function getMiperPositions(matrixId: string, access: MiperAccess): Promise<MiperPositionsView> {
  requireAccess(access, VIEW)
  const [matrix] = await db.select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId }).from(preventionRiskMatrices).where(eq(preventionRiskMatrices.id, matrixId)).limit(1)
  if (!matrix || !scopeAllows(access.scope, matrix.worksiteId)) throw new RiskLegalDomainError("MIPER no encontrada o fuera de alcance.")
  const [catalog, headcounts, used] = await Promise.all([
    loadCatalog(db),
    loadHeadcounts(db, matrix.worksiteId),
    db.select({ id: preventionRiskPositions.id, name: preventionRiskPositions.name, key: preventionRiskPositions.workerPositionKey, count: sql<number>`count(${preventionRiskEntries.id})::int` })
      .from(preventionRiskEntries).innerJoin(preventionRiskPositions, eq(preventionRiskPositions.id, preventionRiskEntries.positionId))
      .where(eq(preventionRiskEntries.matrixId, matrix.id)).groupBy(preventionRiskPositions.id, preventionRiskPositions.name, preventionRiskPositions.workerPositionKey)
      .orderBy(asc(preventionRiskPositions.name)),
  ])
  const covered = new Set<string>()
  const positions: MiperPositionRow[] = used.map((row) => {
    const resolved = resolveWorkerPosition({ name: row.name, workerPositionKey: row.key }, catalog)
    if (resolved) covered.add(resolved.position.id)
    return {
      riskPositionId: row.id, name: row.name, riskCount: row.count,
      workerPositionId: resolved?.position.id ?? null, workerPositionName: resolved?.position.name ?? null, mappedBy: resolved?.by ?? null,
      headcount: resolved ? headcounts.get(resolved.position.id) ?? 0 : 0,
    }
  })
  const roster = [...headcounts].flatMap(([positionId, headcount]) => {
    const position = catalog.byId.get(positionId)
    return position ? [{ workerPositionId: position.id, name: position.name, headcount, covered: covered.has(position.id) }] : []
  }).sort((a, b) => a.name.localeCompare(b.name, "es"))
  return {
    positions, roster, coveredPositionIds: [...covered],
    options: catalog.all.filter((position) => position.isActive).map((position) => ({ id: position.id, name: position.name })).sort((a, b) => a.name.localeCompare(b.name, "es")),
  }
}

/**
 * Asocia un puesto de la MIPER con un cargo de la nómina (o quita la
 * asociación con `workerPositionId: null`). Misma autorización que editar la
 * MIPER: permiso `prevention:risk:edit` y faena en el alcance. El puesto tiene
 * que ser de la faena de la MIPER. El diccionario de puestos es de la faena:
 * la asociación vale para todas sus MIPER.
 */
export async function mapRiskPosition(input: { matrixId: string; riskPositionId: string; workerPositionId: string | null }, access: MiperAccess): Promise<{ riskPositionId: string; workerPositionId: string | null }> {
  if (typeof input?.matrixId !== "string" || typeof input?.riskPositionId !== "string" || !input.matrixId || !input.riskPositionId) throw new RiskLegalDomainError("Indica el puesto que quieres asociar.")
  return db.transaction(async (tx) => {
    const matrix = await lockMatrix(tx, input.matrixId)
    requireAccess(access, EDIT, matrix.worksiteId)
    assertEditable(matrix)
    const [risk] = await tx.select().from(preventionRiskPositions).where(and(eq(preventionRiskPositions.id, input.riskPositionId), eq(preventionRiskPositions.worksiteId, matrix.worksiteId))).limit(1)
    if (!risk) throw new RiskLegalDomainError("El puesto no existe en la faena de esta MIPER.")
    let key: string | null = null
    if (input.workerPositionId) {
      const [target] = await tx.select({ normalizedKey: workerPositions.normalizedKey, isActive: workerPositions.isActive, name: workerPositions.name }).from(workerPositions).where(eq(workerPositions.id, input.workerPositionId)).limit(1)
      if (!target || !target.isActive) throw new RiskLegalDomainError("El cargo elegido no existe o está desactivado.")
      key = target.normalizedKey
    }
    if (risk.workerPositionKey === key) return { riskPositionId: risk.id, workerPositionId: input.workerPositionId }
    const now = nowIso()
    await tx.update(preventionRiskPositions).set({ workerPositionKey: key, updatedAt: now }).where(eq(preventionRiskPositions.id, risk.id))
    await miperHistory(tx, {
      matrixId: matrix.id, worksiteId: matrix.worksiteId, object: "matrix", objectId: matrix.id, changeType: "position_mapped",
      reason: key ? `El puesto «${risk.name}» se asoció a un cargo de la nómina.` : `Se quitó la asociación del puesto «${risk.name}» con la nómina.`,
      before: { riskPositionId: risk.id, workerPositionKey: risk.workerPositionKey }, after: { riskPositionId: risk.id, workerPositionKey: key },
      actorUserId: access.userId, actingAs: EDIT,
    })
    return { riskPositionId: risk.id, workerPositionId: input.workerPositionId }
  })
}

export { loadCatalog as loadWorkerPositionCatalog, loadHeadcounts as loadWorksiteHeadcounts }
