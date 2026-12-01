import { and, asc, eq, inArray, sql } from "drizzle-orm"
import type { Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantRecordMilestones, mantRecords } from "@/db/schema"
import { formatNumber } from "@/lib/mantencion/format"
import {
  candidateMilestones, pickNearest, serviceOfMilestone, type MilestoneBasis,
} from "@/lib/mantencion/milestones"
import { resolveChain, type ChainDecision, type ChainRecord, type ChainSchedule } from "@/lib/mantencion/milestones-resolve"
import { baseInterval } from "@/lib/mantencion/schedule"
import { writeEquipmentHistory } from "./equipment-history"
import { effectiveUnitSql } from "./fleet"
import { getCurrentScheduleSnapshots, getScheduleSnapshot } from "./schedule-versions"

/**
 * Cadena de hitos de un equipo contra la base (UI-PAN-6). La regla pura vive en
 * `lib/mantencion/milestones-resolve.ts`; aquí sólo se lee la cadena, se persisten sus decisiones y
 * se fija el hito de la preventiva declarada. Todo va por la transacción recibida, y quien llama
 * debe haber bloqueado el perfil del equipo (`SELECT … FOR UPDATE`, como `lockAndLoadVehicle`).
 *
 * Lo usan el backfill (`milestones-backfill.ts`) y la confirmación de jefatura
 * (`confirmRecordMilestone`): ambos retoman la cadena con esta misma función.
 */

export interface DeclaredPreventive {
  present: boolean
  date: string | null
  reading: number | null
  interval: number | null
  milestone: number | null
}

export interface ChainSource {
  declared: DeclaredPreventive
  records: Array<ChainRecord & { receivedAt: string; folio: string | null }>
}

/** Preventivas vigentes del equipo EN SU UNIDAD ACTUAL, en el orden de la cadena, y su declarada. */
export async function loadChainSource(tx: Tx, vehicleId: string): Promise<ChainSource> {
  const [profile] = await tx
    .select({
      date: mantEquipmentProfiles.priorPreventiveDate,
      reading: mantEquipmentProfiles.priorPreventiveReading,
      interval: mantEquipmentProfiles.priorPreventiveInterval,
      milestone: mantEquipmentProfiles.priorPreventiveMilestone,
    })
    .from(mantEquipmentProfiles)
    .where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
    .limit(1)
  const rows = await tx
    .select({
      id: mantRecords.id,
      folio: mantRecords.folio,
      reading: mantRecords.reading,
      workDate: mantRecords.workDate,
      receivedAt: mantRecords.receivedAt,
      intervalValue: mantRecords.intervalValue,
      scheduleId: mantRecords.scheduleId,
      scheduleVersion: mantRecords.scheduleVersion,
      basis: mantRecordMilestones.basis,
      covered: mantRecordMilestones.covered,
      due: mantRecordMilestones.due,
      reviewCode: mantRecordMilestones.reviewCode,
    })
    .from(mantRecords)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, mantRecords.vehicleId))
    .leftJoin(mantRecordMilestones, eq(mantRecordMilestones.recordId, mantRecords.id))
    .where(and(
      eq(mantRecords.vehicleId, vehicleId),
      eq(mantRecords.status, "vigente"),
      eq(mantRecords.kind, "P"),
      eq(mantRecords.unit, effectiveUnitSql),
    ))
    .orderBy(asc(mantRecords.workDate), asc(mantRecords.reading), asc(mantRecords.receivedAt), asc(mantRecords.id))

  const schedules = new Map<string, ChainSchedule | null>()
  const records: ChainSource["records"] = []
  for (const row of rows) {
    if (row.intervalValue == null) continue
    const key = `${row.scheduleId}:${row.scheduleVersion}`
    if (!schedules.has(key)) {
      const snapshot = row.scheduleId && row.scheduleVersion != null ? await getScheduleSnapshot(row.scheduleId, row.scheduleVersion, tx) : null
      schedules.set(key, snapshot ? { intervals: snapshot.intervals, cyclic: snapshot.cyclic === true } : null)
    }
    records.push({
      id: row.id,
      folio: row.folio,
      reading: row.reading,
      workDate: row.workDate,
      receivedAt: row.receivedAt,
      intervalValue: row.intervalValue,
      schedule: schedules.get(key) ?? null,
      current: row.basis ? { basis: row.basis as MilestoneBasis, covered: row.covered, due: row.due, reviewCode: row.reviewCode } : null,
    })
  }
  const present = profile?.date != null && profile.reading != null && profile.interval != null
  return {
    declared: { present, date: profile?.date ?? null, reading: profile?.reading ?? null, interval: profile?.interval ?? null, milestone: profile?.milestone ?? null },
    records,
  }
}

/** Escribe las decisiones del resolvedor: inserta la fila o la actualiza (sólo las por confirmar o inexistentes llegan aquí). */
export async function persistDecisions(tx: Tx, decisions: readonly ChainDecision[]): Promise<void> {
  for (const decision of decisions) {
    await tx.insert(mantRecordMilestones).values({
      recordId: decision.recordId,
      covered: decision.covered,
      due: decision.due,
      basis: decision.basis,
      reviewCode: decision.reviewCode,
    }).onConflictDoUpdate({
      target: mantRecordMilestones.recordId,
      // Una fila de otra base (`salto`, `confirmada`…) jamás se pisa: el resolvedor no las emite, y esto lo garantiza.
      set: { covered: decision.covered, due: decision.due, basis: decision.basis, reviewCode: decision.reviewCode, updatedAt: sql`now()` },
      setWhere: eq(mantRecordMilestones.basis, "por_confirmar"),
    })
  }
}

/**
 * El hito de la preventiva declarada: el más cercano a su lectura con el servicio declarado, sólo si
 * queda a no más de media base y sin empate (es exactamente el hito que la regla vieja habría
 * asignado, así que no mueve ninguna cifra que hoy se muestre bien). `null` = por confirmar.
 */
export async function declaredMilestoneFor(tx: Tx, vehicleId: string, declared: DeclaredPreventive): Promise<number | null> {
  if (!declared.present || declared.reading === null || declared.interval === null) return null
  const [profile] = await tx.select({ scheduleId: mantEquipmentProfiles.scheduleId }).from(mantEquipmentProfiles).where(eq(mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  if (!profile?.scheduleId) return null
  const [snapshot] = await getCurrentScheduleSnapshots([profile.scheduleId], tx)
  if (!snapshot || snapshot.intervals.length === 0) return null
  const base = baseInterval(snapshot.intervals)
  const candidates = candidateMilestones(snapshot.intervals, snapshot.cyclic, declared.interval, declared.reading)
  const milestone = pickNearest(candidates, declared.reading, base / 2)
  return milestone !== null && serviceOfMilestone(snapshot.intervals, snapshot.cyclic, milestone) === declared.interval ? milestone : null
}

export interface ChainResult {
  /** Decisiones sobre las preventivas (escritas, salvo `dryRun`). */
  decisions: ChainDecision[]
  /** Hito fijado a la declarada por esta pasada (`null` si no se tocó). */
  declaredFixed: number | null
  /** Lo que se leyó (antes de escribir) y la declarada con el hito que le quedó: sirven para proyectar el estado. */
  source: ChainSource
  declared: DeclaredPreventive
}

/**
 * Retoma la cadena de un equipo: fija el hito de la declarada si ahora queda determinado y resuelve
 * las preventivas que no lo tienen o están por confirmar. Idempotente: sin cambios en los datos, una
 * segunda pasada no escribe nada. Con `dryRun` calcula lo mismo y no escribe.
 */
export async function resolveVehicleChain(
  tx: Tx,
  vehicleId: string,
  options: { dryRun?: boolean; maxDeviationBases?: number } = {},
): Promise<ChainResult> {
  const source = await loadChainSource(tx, vehicleId)
  let { declared } = source
  let declaredFixed: number | null = null
  if (declared.present && declared.milestone === null) {
    const milestone = await declaredMilestoneFor(tx, vehicleId, declared)
    if (milestone !== null) {
      declaredFixed = milestone
      declared = { ...declared, milestone }
      if (!options.dryRun) {
        await tx.update(mantEquipmentProfiles).set({ priorPreventiveMilestone: milestone }).where(eq(mantEquipmentProfiles.vehicleId, vehicleId))
        await writeEquipmentHistory(tx, {
          vehicleId,
          action: "update",
          summary: `Hito de la preventiva declarada fijado por la migración de hitos: ${formatNumber(milestone)}`,
          changes: { "Hito de la preventiva declarada": { from: null, to: milestone } },
          userId: null,
        })
      }
    }
  }
  const { decisions } = resolveChain({ declared, records: source.records, maxDeviationBases: options.maxDeviationBases })
  if (!options.dryRun) await persistDecisions(tx, decisions)
  return { decisions, declaredFixed, source, declared }
}

/** Las preventivas vigentes de los equipos dados que todavía no tienen fila de hito (verificación post-deploy). */
export async function countRecordsWithoutMilestone(tx: Tx, vehicleIds?: string[]): Promise<number> {
  const rows = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(mantRecords)
    .leftJoin(mantRecordMilestones, eq(mantRecordMilestones.recordId, mantRecords.id))
    .where(and(
      eq(mantRecords.kind, "P"),
      eq(mantRecords.status, "vigente"),
      sql`${mantRecordMilestones.recordId} is null`,
      vehicleIds ? inArray(mantRecords.vehicleId, vehicleIds.length ? vehicleIds : ["__none__"]) : undefined,
    ))
  return Number(rows[0]?.n ?? 0)
}
