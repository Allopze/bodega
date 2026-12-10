import { and, asc, desc, eq, inArray, isNull, lte, sql, type SQL } from "drizzle-orm"
import { db } from "@/db"
import {
  fuelEquipmentTypes, fuelMeterReadings, fuelVehicles, mantBrands, mantEquipmentProfiles, mantRecordCorrectives, mantRecords,
  mantRecordMilestones, mantSchedules, mantWorkOrders, mantWorkshopUpdates, worksites,
} from "@/db/schema"
import { daysBetween } from "@/lib/mantencion/readings"
import { todayInChile } from "@/lib/utils"
import { getCurrentScheduleSnapshots } from "./schedule-versions"
import { effectiveMeterSql } from "./unit-sql"
import { equipmentStatus, newerPreventive, WORKSHOP_UPDATE_DAYS, workshopState, type WorkshopState } from "@/lib/mantencion/status"
import { getMantNextThreshold } from "@/lib/settings/maintenance"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantEquipmentStatus, MantPreventiveSummary, MantReading, MantUnit } from "@/lib/mantencion/types"
import { mergeLatestGpsByVehicle } from "@/lib/integrations/fleet-gps/merge-latest"
import { loadLatestGpsRowsForVehicles } from "@/lib/services/fleet-gps-latest"
import { MANT_GPS_SOURCE_LABEL, pickGpsEstimateReading, type MantGpsReadingSource } from "@/lib/mantencion/gps-estimate"
import { logger } from "@/lib/logger"
import type { MilestoneBasis } from "@/lib/mantencion/milestones"
import { loadMilestoneAggregates } from "./fleet-milestones"

/**
 * Estado de la flota de mantención, calculado en el servidor con las reglas
 * puras de `lib/mantencion/` (reglas 1, 6 y 11). Es la ÚNICA fuente del estado
 * de un equipo: la usan el catálogo de la app, el panel, la lista y la ficha de
 * equipos, y las exportaciones. Se calcula por consulta: con ~120 equipos son
 * tres lecturas indexadas, y así nunca hay un estado en caché desfasado de un
 * registro recién recibido o anulado.
 */

/** `"all"` = sin filtro de faena; un arreglo vacío = ninguna faena (cero filas). */
export type MantWorksiteScope = string[] | "all"

export interface FleetRow {
  vehicleId: string
  code: string
  plate: string
  noPlate: boolean
  typeId: string
  typeName: string
  unit: MantUnit
  brandId: string
  brandName: string
  model: string | null
  year: number | null
  worksiteId: string
  worksiteName: string
  scheduleId: string | null
  scheduleName: string | null
  /** Características del equipo (2026-12): decide qué puntos de la pauta le tocan (`checklistFor`). */
  features: MantEquipmentFeature[]
  /** Intervalos activos de su pauta, ordenados. */
  intervals: number[]
  /** Pauta cíclica (ver `serviceOfPoint`). */
  cyclic: boolean
  retired: boolean
  retiredReason: string | null
  initialReading: { value: number; date: string } | null
  /** Lecturas vigentes más recientes (hasta `readingsPerEquipment`), de mayor a menor fecha. */
  readings: MantReading[]
  recentPreventives: Array<{
    id: string
    folio: string | null
    reading: number
    date: string
    intervalValue: number
    /** Intervalo que la regla sugería al firmar; distinto de `intervalValue` = elección manual. */
    suggestedIntervalValue: number | null
    manualScheduleReason: string | null
    /** Hito que cubrió (UI-PAN-6); `null` = sin fila de hito o por confirmar. */
    milestone: number | null
    /** Hito que tocaba al firmar. */
    dueMilestone: number | null
    milestoneBasis: MilestoneBasis | null
    /** Motivo de un salto o de una confirmación. */
    milestoneReason: string | null
  }>
  /**
   * Cadena de hitos del equipo (UI-PAN-6, la pendiente se hace siempre): el mayor hito cubierto por
   * sus preventivas vigentes y la declarada, si la cadena está sin resolver (la preventiva más
   * reciente no tiene hito: su estado usa la regla vieja, marcado) y cuántas preventivas esperan que
   * jefatura confirme el hito.
   */
  milestone: { covered: number | null; unresolved: boolean; toConfirm: number; declaredToConfirm: boolean }
  status: MantEquipmentStatus
  /**
   * Estimación de la próxima mantención con la última lectura GPS, cuando es
   * más nueva que la lectura oficial. Es advisory: no reemplaza `status` ni se
   * escribe en `mant_records`.
   */
  gpsStatus: MantEquipmentStatus | null
  gpsReading: number | null
  gpsReadingAt: string | null
  /**
   * De dónde salió la estimación: el GPS o el horómetro de Cat (VisionLink).
   * `null` cuando no hay estimación.
   */
  gpsReadingSource: MantGpsReadingSource | null
  /**
   * Equipo en taller: por una OT en ejecución (la OT manda y gana) o por una correctiva abierta.
   * Con una OT, `recordId` es el id de la OT, `folio` el `OT-…` y `workOrderId` viene fijo: no es un
   * registro, así que «Sigue en taller» / «Ya salió» (que apuntan a un registro) no le aplican.
   */
  workshop: (WorkshopState & { recordId: string; folio: string | null; entryDate: string | null; hours: number; workOrderId?: string }) | null
}

export interface LoadFleetOptions {
  scope: MantWorksiteScope
  includeRetired?: boolean
  vehicleIds?: string[]
  readingsPerEquipment?: number
  today?: string
  /** Calcula también la estimación GPS (no altera el estado oficial). */
  includeGpsEstimate?: boolean
}

export function unitFromMeter(meterType: string): MantUnit | null {
  if (meterType === "odometer") return "km"
  if (meterType === "hour_meter") return "h"
  return null
}

/**
 * La unidad EFECTIVA del equipo (`km` / `h`, o nulo si no tiene medidor legible) en SQL: la que
 * fija su perfil o, si no, la de su tipo. Una consulta que la use debe unir `mant_equipment_profiles`.
 */
export const effectiveUnitSql = sql<string | null>`case ${effectiveMeterSql} when 'odometer' then 'km' when 'hour_meter' then 'h' end`

/** Filtro de faena de `loadFleet` sobre `fuel_vehicles.worksite_id`; otras lecturas por equipo lo reutilizan para no inventar otro alcance. */
export function scopeFilter(scope: MantWorksiteScope): SQL | undefined {
  if (scope === "all") return undefined
  if (scope.length === 0) return sql`false`
  return inArray(fuelVehicles.worksiteId, scope)
}

export async function loadFleet(options: LoadFleetOptions): Promise<FleetRow[]> {
  const today = options.today ?? todayInChile()
  const perEquipment = options.readingsPerEquipment ?? 12
  // El umbral de «Próxima» es un ajuste de negocio (`mant.next_threshold_pct`), no una constante:
  // el Panel, la lista, la ficha y las exportaciones tienen que decir lo mismo que la pantalla de
  // parámetros. Se lee una vez por consulta y se pasa a la función pura.
  const nextThreshold = await getMantNextThreshold()
  const base = await db
    .select({
      vehicleId: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      model: fuelVehicles.model,
      year: fuelVehicles.year,
      isActive: fuelVehicles.isActive,
      worksiteId: fuelVehicles.worksiteId,
      worksiteName: worksites.name,
      typeId: fuelEquipmentTypes.id,
      typeName: fuelEquipmentTypes.name,
      // La unidad del equipo (perfil o tipo), no la del tipo: un camión puede medir en horas aunque su tipo sea odómetro.
      meterType: effectiveMeterSql,
      brandId: mantBrands.id,
      brandName: mantBrands.name,
      scheduleId: mantSchedules.id,
      scheduleName: mantSchedules.name,
      noPlate: mantEquipmentProfiles.noPlate,
      features: mantEquipmentProfiles.features,
      retiredReason: mantEquipmentProfiles.retiredReason,
      initialReading: mantEquipmentProfiles.initialReading,
      initialReadingDate: mantEquipmentProfiles.initialReadingDate,
      priorPreventiveDate: mantEquipmentProfiles.priorPreventiveDate,
      priorPreventiveReading: mantEquipmentProfiles.priorPreventiveReading,
      priorPreventiveInterval: mantEquipmentProfiles.priorPreventiveInterval,
      priorPreventiveMilestone: mantEquipmentProfiles.priorPreventiveMilestone,
      priorPreventiveEvidence: mantEquipmentProfiles.priorPreventiveEvidence,
    })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .innerJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .leftJoin(mantSchedules, and(eq(mantSchedules.id, mantEquipmentProfiles.scheduleId), isNull(mantSchedules.deletedAt)))
    .where(and(
      scopeFilter(options.scope),
      options.includeRetired ? undefined : eq(fuelVehicles.isActive, true),
      options.vehicleIds ? inArray(fuelVehicles.id, options.vehicleIds.length ? options.vehicleIds : ["__none__"]) : undefined,
    ))
    .orderBy(asc(fuelVehicles.code))

  const vehicleIds = base.map((row) => row.vehicleId)
  if (vehicleIds.length === 0) return []
  const scheduleIds = [...new Set(base.map((row) => row.scheduleId).filter((value): value is string => !!value))]

  // Nombre e intervalos salen del snapshot VIGENTE de cada pauta, no de las tablas vivas: lo que
  // la jefatura edita en el borrador no cambia el estado de los equipos hasta que lo publica.
  const hourVehicleIds = base.filter((row) => unitFromMeter(row.meterType) === "h").map((row) => row.vehicleId)
  const [snapshots, readingRows, preventiveRows, milestoneAggregates, workshopRows, workOrderRows, gpsRows, visionlinkRows] = await Promise.all([
    getCurrentScheduleSnapshots(scheduleIds),
    recentRecords(vehicleIds, perEquipment, false),
    recentRecords(vehicleIds, 5, true),
    loadMilestoneAggregates(vehicleIds),
    openWorkshopRecords(vehicleIds),
    openWorkshopOrders(vehicleIds),
    options.includeGpsEstimate
      ? loadLatestGpsRowsForVehicles(vehicleIds).catch(() => {
          // La telemetría es un complemento: si falla, la lista de equipos
          // sigue con sus lecturas oficiales en vez de caerse completa.
          logger.warn("[mantencion/fleet] no se pudo leer GPS para la estimación", { code: "MANT_GPS_UNAVAILABLE" })
          return []
        })
      : Promise.resolve([]),
    // Último horómetro acumulado de Cat por equipo (VisionLink, un valor por día).
    options.includeGpsEstimate && hourVehicleIds.length > 0
      ? db
        .selectDistinctOn([fuelMeterReadings.vehicleId], {
          vehicleId: fuelMeterReadings.vehicleId,
          value: fuelMeterReadings.value,
          occurredAt: fuelMeterReadings.occurredAt,
        })
        .from(fuelMeterReadings)
        .where(and(
          inArray(fuelMeterReadings.vehicleId, hourVehicleIds),
          eq(fuelMeterReadings.source, "visionlink_api"),
          eq(fuelMeterReadings.meterType, "hour_meter"),
        ))
        .orderBy(fuelMeterReadings.vehicleId, desc(fuelMeterReadings.occurredAt))
        .catch(() => {
          logger.warn("[mantencion/fleet] no se pudo leer VisionLink para la estimación", { code: "MANT_VISIONLINK_UNAVAILABLE" })
          return []
        })
      : Promise.resolve([]),
  ])

  const visionlinkByVehicle = new Map(visionlinkRows.flatMap((row) => row.vehicleId
    ? [[row.vehicleId, { value: Number(row.value), at: row.occurredAt }] as const]
    : []))

  const snapshotBySchedule = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]))
  const readingsByVehicle = groupBy(readingRows, (row) => row.vehicleId)
  const preventivesByVehicle = groupBy(preventiveRows, (row) => row.vehicleId)
  const gpsByVehicle = new Map(
    mergeLatestGpsByVehicle(gpsRows, { staleMinutes: 24 * 60 }).map((row) => [row.vehicleId, row]),
  )
  const workshopByVehicle = new Map<string, FleetRow["workshop"]>()
  for (const row of workshopRows) {
    if (workshopByVehicle.has(row.vehicleId)) continue
    const state = workshopState({
      inWorkshop: true,
      entryDate: row.entryDate,
      workDate: row.workDate,
      updates: row.updates,
    }, today)
    if (state.inWorkshop) {
      workshopByVehicle.set(row.vehicleId, { ...state, recordId: row.recordId, folio: row.folio, entryDate: row.entryDate, hours: row.hours })
    }
  }

  // Una OT en ejecución (con ingreso y sin salida) es la fuente del taller y reemplaza a la correctiva.
  for (const row of workOrderRows) {
    const entryDate = todayInChile(row.entryAt)
    // La OT no tiene novedades de taller: su «última actividad» es la modificación de
    // la propia OT, y con ella se enciende (o no) el aviso de «sin actualizar».
    const lastActivityDate = todayInChile(row.updatedAt)
    workshopByVehicle.set(row.vehicleId, {
      inWorkshop: true,
      stale: daysBetween(lastActivityDate, today) > WORKSHOP_UPDATE_DAYS,
      lastActivityDate,
      exitDate: null,
      daysStopped: Math.max(0, daysBetween(entryDate, today)),
      recordId: row.id,
      folio: row.folio,
      entryDate,
      hours: 0,
      workOrderId: row.id,
    })
  }

  const rows: FleetRow[] = []
  for (const row of base) {
    const unit = unitFromMeter(row.meterType)
    if (!unit) continue
    const published = row.scheduleId ? snapshotBySchedule.get(row.scheduleId) : undefined
    const intervals = published?.intervals ?? []
    const cyclic = published?.cyclic === true
    const readings: MantReading[] = (readingsByVehicle.get(row.vehicleId) ?? [])
      .map((item) => ({ value: item.reading, date: item.workDate, source: item.folio ?? "Registro sin folio" }))
    const initial = row.initialReading != null && row.initialReadingDate
      ? { value: row.initialReading, date: row.initialReadingDate }
      : null
    const preventives = (preventivesByVehicle.get(row.vehicleId) ?? [])
      .map((item) => ({
        id: item.id,
        folio: item.folio,
        reading: item.reading,
        date: item.workDate,
        intervalValue: item.intervalValue ?? 0,
        suggestedIntervalValue: item.suggestedIntervalValue,
        manualScheduleReason: item.manualScheduleReason,
        milestone: item.milestoneCovered,
        dueMilestone: item.milestoneDue,
        milestoneBasis: item.milestoneBasis as MilestoneBasis | null,
        milestoneReason: item.milestoneReason,
      }))
    const signed = preventives[0]
    // La declarada (anterior a la plataforma) manda sólo si es más reciente que la última firmada.
    const declared: MantPreventiveSummary | null = row.priorPreventiveDate != null && row.priorPreventiveReading != null && row.priorPreventiveInterval != null
      ? { reading: row.priorPreventiveReading, date: row.priorPreventiveDate, intervalValue: row.priorPreventiveInterval, milestone: row.priorPreventiveMilestone, origin: "declarada" as const, evidence: row.priorPreventiveEvidence }
      : null
    const last = newerPreventive<MantPreventiveSummary>(
      signed ? { reading: signed.reading, date: signed.date, intervalValue: signed.intervalValue, milestone: signed.milestone, origin: "firmada", evidence: signed.folio } satisfies MantPreventiveSummary : null,
      declared,
    )
    // La cadena: el mayor hito cubierto (vigentes + declarada) y, si la preventiva que manda no tiene hito, sin resolver.
    const aggregate = milestoneAggregates.get(row.vehicleId)
    const covered = [aggregate?.maxCovered ?? null, declared?.milestone ?? null].reduce<number | null>((max, value) => (value === null ? max : Math.max(max ?? 0, value)), null)
    const unresolved = last !== null && (last.milestone ?? null) === null
    const milestone = { covered, unresolved, toConfirm: aggregate?.toConfirm ?? 0, declaredToConfirm: declared !== null && declared.milestone === null }
    const status = equipmentStatus({
      retired: !row.isActive,
      intervals: row.scheduleId && intervals.length ? intervals : null,
      cyclic,
      readings,
      initial: initial ? { ...initial, source: "Lectura inicial" } : null,
      lastPreventive: last,
      coveredMilestone: covered,
      milestoneUnresolved: unresolved,
    }, { nextThreshold })
    const gps = gpsByVehicle.get(row.vehicleId)
    const gpsValue = unit === "km" ? (gps?.odometer ?? null) : (gps?.hourMeter ?? null)
    const gpsAt = unit === "km" ? (gps?.odometerAt ?? null) : (gps?.hourMeterAt ?? null)
    const estimate = pickGpsEstimateReading({
      unit,
      official: status.currentReading,
      gps: gpsValue != null && gpsAt ? { value: gpsValue, at: gpsAt } : null,
      visionlink: visionlinkByVehicle.get(row.vehicleId) ?? null,
      active: row.isActive,
      hasIntervals: intervals.length > 0,
    })
    const gpsStatus = estimate
      ? equipmentStatus({
          retired: false,
          intervals,
          cyclic,
          readings: [{ value: estimate.value, date: todayInChile(estimate.at), source: MANT_GPS_SOURCE_LABEL[estimate.source] }],
          initial: initial ? { ...initial, source: "Lectura inicial" } : null,
          lastPreventive: last,
          coveredMilestone: covered,
          milestoneUnresolved: unresolved,
        }, { nextThreshold })
      : null
    rows.push({
      vehicleId: row.vehicleId,
      code: row.code ?? row.plate,
      plate: row.plate,
      noPlate: row.noPlate,
      typeId: row.typeId,
      typeName: row.typeName,
      unit,
      brandId: row.brandId,
      brandName: row.brandName,
      model: row.model,
      year: row.year,
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      scheduleId: row.scheduleId,
      scheduleName: published?.name ?? row.scheduleName,
      features: row.features as MantEquipmentFeature[],
      intervals,
      cyclic,
      retired: !row.isActive,
      retiredReason: row.retiredReason,
      initialReading: initial,
      readings,
      recentPreventives: preventives,
      milestone,
      status,
      gpsStatus,
      gpsReading: estimate?.value ?? null,
      gpsReadingAt: estimate?.at ?? null,
      gpsReadingSource: estimate?.source ?? null,
      workshop: workshopByVehicle.get(row.vehicleId) ?? null,
    })
  }
  return rows
}

/**
 * Registros vigentes más recientes por equipo (ventana por `row_number`). Sólo cuentan los de la
 * unidad EFECTIVA del equipo: un registro en km no lee ni decide el estado de una pauta en horas (y
 * al revés); los de otra unidad quedan como historia. Se filtra ANTES de la ventana, para que las
 * 12 lecturas o las 5 preventivas sean de la unidad vigente.
 */
async function recentRecords(vehicleIds: string[], limit: number, preventiveOnly: boolean) {
  const ranked = db
    .select({
      id: mantRecords.id,
      folio: mantRecords.folio,
      vehicleId: mantRecords.vehicleId,
      reading: mantRecords.reading,
      workDate: mantRecords.workDate,
      intervalValue: mantRecords.intervalValue,
      suggestedIntervalValue: mantRecords.suggestedIntervalValue,
      manualScheduleReason: mantRecords.manualScheduleReason,
      milestoneCovered: mantRecordMilestones.covered,
      milestoneDue: mantRecordMilestones.due,
      milestoneBasis: mantRecordMilestones.basis,
      milestoneReason: mantRecordMilestones.reason,
      rn: sql<number>`row_number() over (partition by ${mantRecords.vehicleId} order by ${mantRecords.workDate} desc, ${mantRecords.reading} desc)`.as("rn"),
    })
    .from(mantRecords)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, mantRecords.vehicleId))
    .leftJoin(mantRecordMilestones, eq(mantRecordMilestones.recordId, mantRecords.id))
    .where(and(
      inArray(mantRecords.vehicleId, vehicleIds),
      eq(mantRecords.status, "vigente"),
      eq(mantRecords.unit, effectiveUnitSql),
      preventiveOnly ? eq(mantRecords.kind, "P") : undefined,
    ))
    .as("ranked")
  return db.select().from(ranked).where(lte(ranked.rn, limit)).orderBy(asc(ranked.vehicleId), asc(ranked.rn))
}

/** Correctivas vigentes que dejaron el equipo en taller, con sus actualizaciones. */
async function openWorkshopRecords(vehicleIds: string[]) {
  const rows = await db
    .select({
      recordId: mantRecords.id,
      folio: mantRecords.folio,
      vehicleId: mantRecords.vehicleId,
      workDate: mantRecords.workDate,
      entryDate: mantRecordCorrectives.workshopEntryDate,
      hours: mantRecordCorrectives.hours,
    })
    .from(mantRecords)
    .innerJoin(mantRecordCorrectives, eq(mantRecordCorrectives.recordId, mantRecords.id))
    .where(and(
      inArray(mantRecords.vehicleId, vehicleIds),
      eq(mantRecords.status, "vigente"),
      eq(mantRecordCorrectives.inWorkshop, true),
      sql`not exists (select 1 from ${mantWorkshopUpdates} u where u.record_id = ${mantRecords.id} and u.kind = 'salio')`,
    ))
    .orderBy(desc(mantRecords.workDate))
  if (rows.length === 0) return []
  const updates = await db
    .select({
      recordId: mantWorkshopUpdates.recordId,
      kind: mantWorkshopUpdates.kind,
      createdAt: mantWorkshopUpdates.createdAt,
      exitDate: mantWorkshopUpdates.exitDate,
    })
    .from(mantWorkshopUpdates)
    .where(inArray(mantWorkshopUpdates.recordId, rows.map((row) => row.recordId)))
    // Orden explícito: con dos salidas la fecha del tramo no puede depender del plan de la consulta.
    .orderBy(asc(mantWorkshopUpdates.createdAt))
  const byRecord = groupBy(updates, (update) => update.recordId)
  return rows.map((row) => ({
    ...row,
    updates: (byRecord.get(row.recordId) ?? []).map((update) => ({
      kind: update.kind as "sigue" | "salio",
      createdDate: todayInChile(update.createdAt),
      exitDate: update.exitDate,
    })),
  }))
}

/** OT en taller: en ejecución, con ingreso registrado. Una por equipo (la más antigua manda). */
async function openWorkshopOrders(vehicleIds: string[]) {
  const rows = await db
    .select({
      id: mantWorkOrders.id,
      folio: mantWorkOrders.folio,
      vehicleId: mantWorkOrders.vehicleId,
      entryAt: mantWorkOrders.workshopEntryAt,
      updatedAt: mantWorkOrders.updatedAt,
    })
    .from(mantWorkOrders)
    .where(and(
      inArray(mantWorkOrders.vehicleId, vehicleIds),
      eq(mantWorkOrders.status, "en_ejecucion"),
      sql`${mantWorkOrders.workshopEntryAt} is not null`,
    ))
    .orderBy(desc(mantWorkOrders.workshopEntryAt))
  return rows.flatMap((row) => (row.entryAt ? [{ ...row, entryAt: row.entryAt }] : []))
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}
