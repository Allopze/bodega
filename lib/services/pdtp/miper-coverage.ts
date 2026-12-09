import { and, asc, eq, inArray, ne } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpActivities,
  preventionPdtpSourceLinks,
  preventionPdtpUpdateObligations,
  preventionRiskControls,
  preventionRiskEntries,
  preventionRiskMatrices,
  worksites,
} from "@/db/schema"
import { requiresProgramLink } from "@/lib/prevention/miper/critical-control"
import { countOf } from "@/lib/utils"
import { pdtpSourceLinkSchema } from "@/lib/validation/prevention-module/risk-legal"
import type { RiskLegalAccess } from "@/lib/services/prevention-risk-legal"
import { listPdtpProgramOperatingWorksiteIds } from "./worksites"
import {
  matrixLabelOf,
  NO_CURRENT_MIPER_LABEL,
  type MiperUncoveredRisk,
  type PdtpMiperClock,
  type PdtpMiperCoverageTotals,
  type PdtpMiperWorksiteCoverage,
} from "@/lib/prevention/pdtp/miper-coverage-shared"

export * from "@/lib/prevention/pdtp/miper-coverage-shared"

type Client = DB | Tx

/**
 * PRG-01 / PRG-07 (art. 8 inc. 1 DS 44): el programa se elabora o actualiza a
 * partir de la MIPER. Cada riesgo Importante (no controlado) o Intolerable de la
 * MIPER vigente de una faena debe tener alguna medida vinculada a una actividad
 * del programa. Una sola definición para la compuerta de envío y activación, la
 * ficha del programa y el cierre del reloj de 30 días.
 */
/** Riesgos exigidos de una matriz y cuáles quedan sin medida vinculada a las actividades dadas. */
export async function loadMatrixCoverage(
  client: Client,
  args: { matrixId: string; worksiteId: string; activityIds: readonly string[] },
): Promise<{ required: number; covered: number; uncovered: MiperUncoveredRisk[] }> {
  const entries = await client.select({
    id: preventionRiskEntries.id,
    rowNumber: preventionRiskEntries.rowNumber,
    hazard: preventionRiskEntries.hazard,
    hazardCode: preventionRiskEntries.hazardCode,
    classification: preventionRiskEntries.classification,
    controlledStatus: preventionRiskEntries.controlledStatus,
  }).from(preventionRiskEntries)
    .where(eq(preventionRiskEntries.matrixId, args.matrixId))
    .orderBy(asc(preventionRiskEntries.rowNumber), asc(preventionRiskEntries.createdAt))
  const exigidos = entries.filter((entry) => requiresProgramLink(entry))
  if (exigidos.length === 0) return { required: 0, covered: 0, uncovered: [] }

  const controls = await client.select({
    id: preventionRiskControls.id,
    riskEntryId: preventionRiskControls.riskEntryId,
    description: preventionRiskControls.description,
  }).from(preventionRiskControls)
    .where(and(
      inArray(preventionRiskControls.riskEntryId, exigidos.map((entry) => entry.id)),
      ne(preventionRiskControls.status, "retired"),
    ))
    .orderBy(asc(preventionRiskControls.createdAt))
  const links = controls.length > 0 && args.activityIds.length > 0
    ? await client.select({ sourceId: preventionPdtpSourceLinks.sourceId }).from(preventionPdtpSourceLinks)
      .where(and(
        inArray(preventionPdtpSourceLinks.activityId, [...args.activityIds]),
        eq(preventionPdtpSourceLinks.worksiteId, args.worksiteId),
        eq(preventionPdtpSourceLinks.sourceType, "risk_control"),
        inArray(preventionPdtpSourceLinks.sourceId, controls.map((control) => control.id)),
        eq(preventionPdtpSourceLinks.isActive, true),
      ))
    : []
  const linked = new Set(links.map((link) => link.sourceId))
  const controlsByEntry = new Map<string, typeof controls>()
  for (const control of controls) controlsByEntry.set(control.riskEntryId, [...(controlsByEntry.get(control.riskEntryId) ?? []), control])

  const uncovered: MiperUncoveredRisk[] = []
  for (const entry of exigidos) {
    const own = controlsByEntry.get(entry.id) ?? []
    if (own.some((control) => linked.has(control.id))) continue
    uncovered.push({
      entryId: entry.id,
      rowNumber: entry.rowNumber,
      hazard: entry.hazard?.trim() || entry.hazardCode,
      classification: entry.classification ?? "important",
      controls: own.map((control) => ({ id: control.id, description: control.description })),
    })
  }
  return { required: exigidos.length, covered: exigidos.length - uncovered.length, uncovered }
}

/**
 * Cobertura de la MIPER vigente por faena del programa. Las faenas son las
 * activas de su membresía o, con alcance corporativo, todas las activas.
 */
export async function getPdtpMiperCoverage(programId: string, client: Client = db): Promise<PdtpMiperWorksiteCoverage[]> {
  const worksiteIds = await listPdtpProgramOperatingWorksiteIds(programId, client)
  if (worksiteIds.length === 0) return []
  const [sites, matrices, activities] = await Promise.all([
    client.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(inArray(worksites.id, worksiteIds)).orderBy(asc(worksites.name)),
    client.select().from(preventionRiskMatrices)
      .where(and(inArray(preventionRiskMatrices.worksiteId, worksiteIds), eq(preventionRiskMatrices.status, "published"))),
    client.select({ id: pdtpActivities.id }).from(pdtpActivities)
      .where(and(eq(pdtpActivities.programId, programId), eq(pdtpActivities.status, "active"))),
  ])
  const matrixByWorksite = new Map(matrices.map((matrix) => [matrix.worksiteId, matrix]))
  const activityIds = activities.map((activity) => activity.id)
  const rows: PdtpMiperWorksiteCoverage[] = []
  for (const site of sites) {
    const matrix = matrixByWorksite.get(site.id)
    if (!matrix) {
      rows.push({
        worksiteId: site.id, worksiteName: site.name, matrixId: null, matrixLabel: NO_CURRENT_MIPER_LABEL,
        matrixVersion: null, validFrom: null, required: 0, covered: 0, uncovered: [],
      })
      continue
    }
    const coverage = await loadMatrixCoverage(client, { matrixId: matrix.id, worksiteId: site.id, activityIds })
    rows.push({
      worksiteId: site.id,
      worksiteName: site.name,
      matrixId: matrix.id,
      matrixLabel: matrixLabelOf(matrix),
      matrixVersion: matrix.matrixVersion,
      validFrom: matrix.effectiveFrom ?? (matrix.publishedAt ? matrix.publishedAt.slice(0, 10) : null),
      ...coverage,
    })
  }
  return rows
}

export function summarizePdtpMiperCoverage(rows: readonly PdtpMiperWorksiteCoverage[]): PdtpMiperCoverageTotals {
  return {
    worksitesWithoutMatrix: rows.filter((row) => row.matrixId === null).length,
    required: rows.reduce((sum, row) => sum + row.required, 0),
    covered: rows.reduce((sum, row) => sum + row.covered, 0),
  }
}

const LISTED = 5

function listFirst(items: string[]): string {
  const shown = items.slice(0, LISTED).join("; ")
  return items.length > LISTED ? `${shown}; y ${items.length - LISTED} más` : shown
}

/**
 * Lo que impide enviar a revisión o activar: faenas sin MIPER vigente y riesgos
 * sin medida vinculada. Cada mensaje lista los primeros y dice cuántos son en
 * total. Sin retroactividad: sólo se consulta al enviar y al activar.
 */
export function pdtpMiperCoverageBlockers(
  allRows: readonly PdtpMiperWorksiteCoverage[],
  /** Faenas que la persona puede ver; las demás sólo aparecen como conteo, sin nombre. */
  visibleWorksiteIds: "all" | readonly string[] = "all",
): string[] {
  const visible = visibleWorksiteIds === "all" ? null : new Set(visibleWorksiteIds)
  const rows = visible ? allRows.filter((row) => visible.has(row.worksiteId)) : allRows
  const hiddenRows = visible ? allRows.filter((row) => !visible.has(row.worksiteId)) : []
  const blockers: string[] = []
  const without = rows.filter((row) => row.matrixId === null)
  if (without.length > 0) {
    blockers.push(
      `${countOf(without.length, "faena", "faenas")} sin MIPER vigente: ${listFirst(without.map((row) => row.worksiteName))}. `
      + "El programa se elabora a partir de la MIPER: publícala antes de enviarlo.",
    )
  }
  const missing = rows.flatMap((row) => row.uncovered.map((risk) => ({ row, risk })))
  if (missing.length > 0) {
    const totals = summarizePdtpMiperCoverage(rows)
    blockers.push(
      `${missing.length} de ${totals.required} riesgos Importantes e Intolerables de la MIPER vigente no tienen una medida vinculada a una actividad del programa: `
      + `${listFirst(missing.map(({ row, risk }) => `«${risk.hazard}» (${row.worksiteName})`))}. `
      + "Vincúlalos desde «Cobertura de la MIPER vigente» en la ficha del programa.",
    )
  }
  const hiddenWithout = hiddenRows.filter((row) => row.matrixId === null).length
  const hiddenMissing = hiddenRows.reduce((sum, row) => sum + row.uncovered.length, 0)
  if (hiddenWithout > 0 || hiddenMissing > 0) {
    const parts = [
      hiddenWithout > 0 ? `${countOf(hiddenWithout, "faena", "faenas")} sin MIPER vigente` : null,
      hiddenMissing > 0 ? `${countOf(hiddenMissing, "riesgo", "riesgos")} sin medida vinculada` : null,
    ].filter(Boolean).join(" y ")
    blockers.push(`Además hay ${parts} en faenas fuera de tu alcance: pide a quien las administra que los resuelva antes de continuar.`)
  }
  return blockers
}

export async function getPdtpMiperGateBlockers(
  programId: string,
  client: Client = db,
  visibleWorksiteIds: "all" | readonly string[] = "all",
): Promise<string[]> {
  return pdtpMiperCoverageBlockers(await getPdtpMiperCoverage(programId, client), visibleWorksiteIds)
}

/**
 * Reloj de 30 días (art. 8 inc. 1): lo que falta cubrir de la MIPER y faena de
 * una obligación `risk_matrix`. La obligación se cierra sólo con cero faltantes.
 */
export async function getPdtpMiperObligationGaps(
  client: Client,
  args: { programId: string; worksiteId: string; matrixId: string },
): Promise<{ required: number; covered: number; uncovered: MiperUncoveredRisk[] }> {
  const activities = await client.select({ id: pdtpActivities.id }).from(pdtpActivities)
    .where(and(eq(pdtpActivities.programId, args.programId), eq(pdtpActivities.status, "active")))
  return loadMatrixCoverage(client, { matrixId: args.matrixId, worksiteId: args.worksiteId, activityIds: activities.map((a) => a.id) })
}

/**
 * Vincula varias medidas de la MIPER a una misma actividad en UNA transacción,
 * con las reglas de `linkPdtpActivitySource` (alcance, matriz vigente, programa
 * no en revisión). Si una falla, no se vincula ninguna. Una medida que ya estaba
 * vinculada a esa actividad se omite.
 */
export async function linkPdtpMiperControlsBulk(
  input: { activityId: string; worksiteId: string; controlIds: string[]; justification: string },
  access: RiskLegalAccess,
) {
  const controlIds = [...new Set(input.controlIds)]
  if (controlIds.length === 0) throw new Error("Elige al menos una medida para vincular.")
  if (controlIds.length > 100) throw new Error("Se pueden vincular hasta 100 medidas por vez.")
  // Importación diferida: `prevention-risk-legal` consulta esta cobertura al
  // cerrar el reloj, así que un import estático formaría un ciclo.
  const { linkPdtpActivitySourceTx } = await import("@/lib/services/prevention-risk-legal")
  return db.transaction(async (tx) => {
    const already = await tx.select({ sourceId: preventionPdtpSourceLinks.sourceId }).from(preventionPdtpSourceLinks)
      .where(and(
        eq(preventionPdtpSourceLinks.activityId, input.activityId),
        eq(preventionPdtpSourceLinks.worksiteId, input.worksiteId),
        eq(preventionPdtpSourceLinks.sourceType, "risk_control"),
        inArray(preventionPdtpSourceLinks.sourceId, controlIds),
        eq(preventionPdtpSourceLinks.isActive, true),
      ))
    const skip = new Set(already.map((row) => row.sourceId))
    const created = []
    for (const controlId of controlIds) {
      if (skip.has(controlId)) continue
      created.push(await linkPdtpActivitySourceTx(tx, pdtpSourceLinkSchema.parse({
        activityId: input.activityId,
        worksiteId: input.worksiteId,
        sourceType: "risk_control",
        sourceId: controlId,
        justification: input.justification,
      }), access))
    }
    return { linked: created.length, skipped: skip.size }
  })
}

/** Relojes de 30 días de las MIPER de las faenas dadas, con su avance de cobertura. */
export async function listPdtpMiperClocks(
  programId: string,
  obligations: ReadonlyArray<{ id: string; worksiteId: string; sourceType: string; sourceId: string; dueAt: string; status: string }>,
  client: Client = db,
): Promise<PdtpMiperClock[]> {
  const matrixObligations = obligations.filter((item) => item.sourceType === "risk_matrix")
  if (matrixObligations.length === 0) return []
  const [matrices, sites] = await Promise.all([
    client.select({ id: preventionRiskMatrices.id, period: preventionRiskMatrices.period, matrixVersion: preventionRiskMatrices.matrixVersion })
      .from(preventionRiskMatrices).where(inArray(preventionRiskMatrices.id, matrixObligations.map((item) => item.sourceId))),
    client.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(inArray(worksites.id, [...new Set(matrixObligations.map((item) => item.worksiteId))])),
  ])
  const matrixById = new Map(matrices.map((matrix) => [matrix.id, matrix]))
  const siteById = new Map(sites.map((site) => [site.id, site.name]))
  const clocks: PdtpMiperClock[] = []
  for (const item of matrixObligations) {
    const gaps = await getPdtpMiperObligationGaps(client, { programId, worksiteId: item.worksiteId, matrixId: item.sourceId })
    const matrix = matrixById.get(item.sourceId)
    clocks.push({
      obligationId: item.id,
      worksiteId: item.worksiteId,
      worksiteName: siteById.get(item.worksiteId) ?? "Faena",
      matrixId: item.sourceId,
      matrixLabel: matrix ? matrixLabelOf(matrix) : "MIPER",
      dueAt: item.dueAt,
      required: gaps.required,
      covered: gaps.covered,
      status: item.status,
    })
  }
  return clocks
}

/**
 * Lo que la ficha del programa muestra de la MIPER: cobertura por faena, relojes
 * de 30 días de esas faenas y las actividades activas a las que se vincula.
 * `scope` acota por faena (`"all"` no acota).
 */
export async function getPdtpMiperOverview(programId: string, scope: readonly string[] | "all", client: Client = db) {
  const allowed = scope === "all" ? null : new Set(scope)
  const [coverageAll, activities, obligations] = await Promise.all([
    getPdtpMiperCoverage(programId, client),
    client.select({ id: pdtpActivities.id, n: pdtpActivities.n, activity: pdtpActivities.activity }).from(pdtpActivities)
      .where(and(eq(pdtpActivities.programId, programId), eq(pdtpActivities.status, "active"))).orderBy(asc(pdtpActivities.n)),
    client.select().from(preventionPdtpUpdateObligations)
      .where(and(eq(preventionPdtpUpdateObligations.sourceType, "risk_matrix"), inArray(preventionPdtpUpdateObligations.status, ["pending", "overdue", "addressed"]))),
  ])
  const rows = coverageAll.filter((row) => !allowed || allowed.has(row.worksiteId))
  const clocks = await listPdtpMiperClocks(
    programId,
    obligations.filter((item) => rows.some((row) => row.worksiteId === item.worksiteId && row.matrixId === item.sourceId)),
    client,
  )
  return { coverageAll, rows, clocks, activities }
}

export type CurrentMiperOfWorksite = {
  worksiteId: string
  worksiteName: string
  matrixId: string | null
  matrixLabel: string
  validFrom: string | null
}

/**
 * PRG-16: la MIPER vigente de cada faena activa, para mostrarla al crear un
 * programa (el programa se elabora a partir de ella). `scope` acota por faena.
 */
export async function listCurrentMiperByWorksite(scope: readonly string[] | "all", client: Client = db): Promise<CurrentMiperOfWorksite[]> {
  if (scope !== "all" && scope.length === 0) return []
  const sites = await client.select({ id: worksites.id, name: worksites.name }).from(worksites)
    .where(scope === "all" ? eq(worksites.isActive, true) : and(eq(worksites.isActive, true), inArray(worksites.id, [...scope])))
    .orderBy(asc(worksites.name))
  if (sites.length === 0) return []
  const matrices = await client.select().from(preventionRiskMatrices)
    .where(and(inArray(preventionRiskMatrices.worksiteId, sites.map((site) => site.id)), eq(preventionRiskMatrices.status, "published")))
  const byWorksite = new Map(matrices.map((matrix) => [matrix.worksiteId, matrix]))
  return sites.map((site) => {
    const matrix = byWorksite.get(site.id)
    return {
      worksiteId: site.id,
      worksiteName: site.name,
      matrixId: matrix?.id ?? null,
      matrixLabel: matrix ? matrixLabelOf(matrix) : NO_CURRENT_MIPER_LABEL,
      validFrom: matrix ? matrix.effectiveFrom ?? (matrix.publishedAt ? matrix.publishedAt.slice(0, 10) : null) : null,
    }
  })
}
