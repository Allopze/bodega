import { and, eq, exists, inArray, isNotNull, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { mantEquipmentProfiles, mantRecords } from "@/db/schema"
import { MILESTONE_BASES, type MilestoneBasis } from "@/lib/mantencion/milestones"
import { chainBefore, type ChainDecision } from "@/lib/mantencion/milestones-resolve"
import { baseInterval } from "@/lib/mantencion/schedule"
import { equipmentStatus } from "@/lib/mantencion/status"
import type { MantEquipmentState } from "@/lib/mantencion/types"
import { countRecordsWithoutMilestone, resolveVehicleChain, type ChainResult } from "./milestones-chain"
import { loadFleet } from "./fleet"

/**
 * Backfill de los hitos de las preventivas que ya existen (UI-PAN-6, plan §3). Una fila de
 * `mant_record_milestones` por preventiva vigente y `prior_preventive_milestone` por declarada, sin
 * adivinar: sólo se escribe lo que los datos determinan; lo demás queda `por_confirmar` con su
 * código para que jefatura lo resuelva. La regla vive en `lib/mantencion/milestones-resolve.ts`.
 *
 * - Una transacción por equipo, con el candado del perfil (el mismo de `createRecord`): no compite con
 *   un registro que llegue durante el deploy.
 * - Idempotente: las filas que no están por confirmar no se reescriben; dos corridas seguidas dejan
 *   cero diferencias.
 * - `dryRun` calcula lo mismo y no escribe; su informe (con el antes y el después de cada equipo) es lo
 *   que se revisa con jefatura ANTES del despliegue.
 * - El informe trae conteos y códigos; el detalle por equipo sólo se pide con `detail` (el log del
 *   despliegue nunca imprime datos de equipos).
 */

export interface MilestonesBackfillOptions {
  dryRun: boolean
  vehicleIds?: string[]
  /** Trae el detalle por equipo y por registro (para el libro del ensayo). */
  detail?: boolean
  /** Desvío máximo, en bases, con que se asigna solo un hito (decisión 5B: más va a revisión). */
  maxDeviationBases?: number
}

export interface MilestoneEquipmentDetail {
  vehicleId: string
  code: string
  plate: string
  worksite: string
  unit: "km" | "h"
  before: { state: MantEquipmentState; next: number | null; remaining: number | null }
  after: { state: MantEquipmentState; next: number | null; remaining: number | null; unresolved: boolean }
}

export interface MilestoneRecordDetail {
  recordId: string
  vehicleId: string
  code: string
  folio: string | null
  workDate: string
  reading: number
  service: number
  base: number | null
  basis: MilestoneBasis
  covered: number | null
  due: number | null
  reviewCode: string | null
  /** lectura − hito (positivo = hecha después de lo que tocaba). */
  lateness: number | null
}

export interface MilestonesBackfillReport {
  modo: "ensayo (sin escribir)" | "aplicado"
  equipos: number
  preventivas: {
    total: number
    /** Cómo queda cada preventiva vigente (las que ya tenían fila cuentan con la suya). */
    porBase: Record<string, number>
    porRevision: Record<string, number>
    /** Filas que esta corrida escribió (en un ensayo, las que escribiría). */
    escritas: number
  }
  declaradas: { total: number; conHito: number; fijadasAhora: number; porConfirmar: number }
  estados: { cambianEstado: number; cambianProxima: number }
  /** Preventivas vigentes que quedan sin fila de hito tras la corrida: debe ser 0 (en un ensayo, las que ya existen sin fila). */
  sinFila: number
  equiposDetalle?: MilestoneEquipmentDetail[]
  registrosDetalle?: MilestoneRecordDetail[]
}

const emptyReport = (dryRun: boolean): MilestonesBackfillReport => ({
  modo: dryRun ? "ensayo (sin escribir)" : "aplicado",
  equipos: 0,
  preventivas: { total: 0, porBase: Object.fromEntries(MILESTONE_BASES.map((basis) => [basis, 0])), porRevision: {}, escritas: 0 },
  declaradas: { total: 0, conHito: 0, fijadasAhora: 0, porConfirmar: 0 },
  estados: { cambianEstado: 0, cambianProxima: 0 },
  sinFila: 0,
})

/** Los equipos con algo que resolver: alguna preventiva vigente o una preventiva declarada. */
async function vehiclesToResolve(vehicleIds?: string[]): Promise<string[]> {
  const rows = await db
    .select({ id: mantEquipmentProfiles.vehicleId })
    .from(mantEquipmentProfiles)
    .where(and(
      or(
        isNotNull(mantEquipmentProfiles.priorPreventiveDate),
        exists(db.select({ one: sql`1` }).from(mantRecords).where(and(eq(mantRecords.vehicleId, mantEquipmentProfiles.vehicleId), eq(mantRecords.kind, "P"), eq(mantRecords.status, "vigente")))),
      ),
      vehicleIds ? inArray(mantEquipmentProfiles.vehicleId, vehicleIds.length ? vehicleIds : ["__none__"]) : undefined,
    ))
    .orderBy(mantEquipmentProfiles.vehicleId)
  return rows.map((row) => row.id)
}

/** Lo que queda de cada preventiva tras aplicar las decisiones (las que no cambian conservan su fila). */
function effectiveRows(result: ChainResult) {
  const byId = new Map<string, ChainDecision>(result.decisions.map((decision) => [decision.recordId, decision]))
  return result.source.records.map((record) => {
    const decided = byId.get(record.id)
    const basis = (decided?.basis ?? record.current?.basis ?? "por_confirmar") as MilestoneBasis
    const covered = decided ? decided.covered : record.current?.covered ?? null
    const due = decided ? decided.due : record.current?.due ?? null
    const reviewCode = decided ? decided.reviewCode : record.current?.reviewCode ?? null
    return { record, basis, covered, due, reviewCode, written: Boolean(decided) }
  })
}

export async function backfillMilestones(options: MilestonesBackfillOptions): Promise<MilestonesBackfillReport> {
  const report = emptyReport(options.dryRun)
  const ids = await vehiclesToResolve(options.vehicleIds)
  report.equipos = ids.length
  if (ids.length === 0) return report

  // El «antes» de cada equipo: el estado que hoy calcula `loadFleet` (sin hitos guardados, regla vieja marcada).
  const fleet = new Map((await loadFleet({ scope: "all", vehicleIds: ids, includeRetired: true })).map((row) => [row.vehicleId, row]))
  const equipos: MilestoneEquipmentDetail[] = []
  const registros: MilestoneRecordDetail[] = []

  for (const vehicleId of ids) {
    // El ensayo corre en una transacción de SÓLO LECTURA: la base misma impide que escriba (y no toma el candado, que es una escritura).
    // La corrida real toma el candado del perfil, que serializa con un registro que llegue durante el deploy (el mismo de `createRecord`).
    const result = await db.transaction(async (tx) => {
      if (!options.dryRun) await tx.select({ id: mantEquipmentProfiles.vehicleId }).from(mantEquipmentProfiles).where(eq(mantEquipmentProfiles.vehicleId, vehicleId)).for("update")
      return resolveVehicleChain(tx, vehicleId, { dryRun: options.dryRun, maxDeviationBases: options.maxDeviationBases })
    }, options.dryRun ? { accessMode: "read only" } : undefined)
    const effective = effectiveRows(result)
    for (const row of effective) {
      report.preventivas.total += 1
      report.preventivas.porBase[row.basis] = (report.preventivas.porBase[row.basis] ?? 0) + 1
      if (row.basis === "por_confirmar" && row.reviewCode) report.preventivas.porRevision[row.reviewCode] = (report.preventivas.porRevision[row.reviewCode] ?? 0) + 1
      if (row.written) report.preventivas.escritas += 1
    }
    const declared = result.declared
    if (declared.present) {
      report.declaradas.total += 1
      if (declared.milestone !== null) report.declaradas.conHito += 1
      else report.declaradas.porConfirmar += 1
      if (result.declaredFixed !== null) report.declaradas.fijadasAhora += 1
    }

    const row = fleet.get(vehicleId)
    const code = row?.code ?? vehicleId
    if (options.detail) {
      for (const item of effective) {
        const base = row?.intervals.length ? baseInterval(row.intervals) : null
        registros.push({
          recordId: item.record.id, vehicleId, code, folio: item.record.folio, workDate: item.record.workDate, reading: item.record.reading,
          service: item.record.intervalValue, base, basis: item.basis, covered: item.covered, due: item.due, reviewCode: item.reviewCode,
          lateness: item.covered === null ? null : item.record.reading - item.covered,
        })
      }
    }
    if (!row) continue
    const projected = chainBefore({
      declared: { present: declared.present, milestone: declared.milestone, date: declared.date, reading: declared.reading },
      records: effective.map((item) => ({ workDate: item.record.workDate, reading: item.record.reading, covered: item.basis === "por_confirmar" ? null : item.covered })),
      at: { workDate: "9999-12-31", reading: Number.MAX_SAFE_INTEGER },
    })
    const after = equipmentStatus({
      retired: row.retired,
      intervals: row.scheduleId && row.intervals.length ? row.intervals : null,
      cyclic: row.cyclic,
      readings: row.readings,
      initial: row.initialReading ? { ...row.initialReading, source: "Lectura inicial" } : null,
      lastPreventive: row.status.lastPreventive,
      coveredMilestone: projected.covered,
      milestoneUnresolved: projected.broken,
    })
    if (row.status.state !== after.state) report.estados.cambianEstado += 1
    if (row.status.nextReading !== after.nextReading) report.estados.cambianProxima += 1
    equipos.push({
      vehicleId, code, plate: row.plate, worksite: row.worksiteName, unit: row.unit,
      before: { state: row.status.state, next: row.status.nextReading, remaining: row.status.remaining },
      after: { state: after.state, next: after.nextReading, remaining: after.remaining, unresolved: projected.broken },
    })
  }

  report.sinFila = await db.transaction((tx) => countRecordsWithoutMilestone(tx, ids), { accessMode: "read only" })
  if (options.detail) {
    report.equiposDetalle = equipos
    report.registrosDetalle = registros
  }
  return report
}
