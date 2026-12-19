import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  fleetVehicleDocuments, fuelVehicles, mantRecordCorrectives, mantRecordMilestones, mantRecordVoids, mantRecords, mantWorkOrders, mantWorkshopUpdates, users, worksites,
} from "@/db/schema"
import { expiryState, type ExpiryState } from "@/lib/expiry"
import type { MilestoneInfo } from "@/lib/mantencion/milestone-text"
import type { MilestoneBasis } from "@/lib/mantencion/milestones"
import { workshopState } from "@/lib/mantencion/status"
import { ALERTS_DEFAULTS, getMaintenanceDocumentWarningDays } from "@/lib/settings/alerts"
import type { MantExecutorKind, MantRecordKind, MantRecordStatus, MantReview, MantUnit } from "@/lib/mantencion/types"
import { OT_OPEN_STATUSES, OT_PERMISSIONS, type OtStatus } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import type { MantViewer } from "./access"
import { workOrderVisibility, workOrderVisibilitySql } from "./work-orders/access"
import { loadWorkshopEvents, workshopDays, workshopSpells } from "./work-orders/workshop-time"

/**
 * Hoja de vida del equipo: el historial COMPLETO de mantenciones (preventivas y
 * correctivas, vigentes y anuladas) más los antecedentes de seguro que la flota
 * ya guarda. Es lo único que lee; no escribe nada.
 *
 * Quien llama pasa `visibility` (`recordVisibilitySql` de `access.ts`): un
 * supervisor ve los registros de su faena y los propios, no los de otra faena
 * del mismo equipo. Las anuladas NO se excluyen —se ven marcadas (regla 13)—
 * pero los totales sólo cuentan las vigentes.
 */

export interface LifeRow {
  id: string
  folio: string | null
  kind: MantRecordKind
  status: MantRecordStatus
  review: MantReview
  workDate: string
  signedAt: string
  receivedAt: string
  reading: number
  unit: MantUnit
  intervalValue: number | null
  suggestedIntervalValue: number | null
  scheduleName: string | null
  worksiteName: string
  executorKind: MantExecutorKind
  executorName: string
  registeredByName: string
  notes: string | null
  /** Sólo correctivas. */
  hours: number | null
  inWorkshop: boolean
  workshopEntryDate: string | null
  workshopExitDate: string | null
  /** Días en taller (ingreso → salida, o hasta hoy si sigue en taller); `null` si no pasó por taller. */
  daysInWorkshop: number | null
  voidReason: string | null
  voidedAt: string | null
  voidedByName: string | null
  /** Hito de la preventiva (UI-PAN-6): lo que cubrió, lo que tocaba y quién decidió un salto. `null` = sin fila (anterior a los hitos) o correctiva. */
  milestone?: MilestoneInfo | null
}

export interface LifeTotals {
  /** Vigentes. */
  active: number
  activeCorrective: number
  activePreventive: number
  /** Horas de taller (suma de las horas de las correctivas vigentes). */
  activeHours: number
  /** Anuladas: se cuentan aparte para que no se confundan con el total. */
  voided: number
}

export async function loadLifeTotals(vehicleId: string, visibility: SQL): Promise<LifeTotals> {
  const [row] = await db
    .select({
      active: sql<number>`count(*) filter (where ${mantRecords.status} = 'vigente')::int`,
      activeCorrective: sql<number>`count(*) filter (where ${mantRecords.status} = 'vigente' and ${mantRecords.kind} = 'C')::int`,
      activePreventive: sql<number>`count(*) filter (where ${mantRecords.status} = 'vigente' and ${mantRecords.kind} = 'P')::int`,
      activeHours: sql<number>`coalesce(sum(${mantRecordCorrectives.hours}) filter (where ${mantRecords.status} = 'vigente'), 0)::float8`,
      voided: sql<number>`count(*) filter (where ${mantRecords.status} = 'anulado')::int`,
    })
    .from(mantRecords)
    .leftJoin(mantRecordCorrectives, eq(mantRecordCorrectives.recordId, mantRecords.id))
    .where(and(eq(mantRecords.vehicleId, vehicleId), visibility))
  return row ?? { active: 0, activeCorrective: 0, activePreventive: 0, activeHours: 0, voided: 0 }
}

/**
 * Filas de la hoja de vida, de la más reciente a la más antigua. `limit` trae
 * una fila de más para saber si hay otra página sin un segundo conteo.
 */
export async function loadLifeRows(
  vehicleId: string,
  visibility: SQL,
  opts: { limit?: number } = {},
): Promise<{ rows: LifeRow[]; hasMore: boolean }> {
  const registrar = alias(users, "registrar")
  const voider = alias(users, "voider")
  const decider = alias(users, "decider")
  const query = db
    .select({
      record: mantRecords,
      worksiteName: worksites.name,
      registeredByName: registrar.name,
      corrective: mantRecordCorrectives,
      voidReason: mantRecordVoids.reason,
      voidedAt: mantRecordVoids.createdAt,
      voidedByName: voider.name,
      milestone: mantRecordMilestones,
      milestoneDecidedBy: decider.name,
    })
    .from(mantRecords)
    .innerJoin(worksites, eq(worksites.id, mantRecords.worksiteId))
    .innerJoin(registrar, eq(registrar.id, mantRecords.registeredBy))
    .leftJoin(mantRecordCorrectives, eq(mantRecordCorrectives.recordId, mantRecords.id))
    .leftJoin(mantRecordMilestones, eq(mantRecordMilestones.recordId, mantRecords.id))
    .leftJoin(decider, eq(decider.id, mantRecordMilestones.decidedBy))
    .leftJoin(mantRecordVoids, eq(mantRecordVoids.recordId, mantRecords.id))
    .leftJoin(voider, eq(voider.id, mantRecordVoids.userId))
    .where(and(eq(mantRecords.vehicleId, vehicleId), visibility))
    .orderBy(desc(mantRecords.workDate), desc(mantRecords.receivedAt), asc(mantRecords.id))
  const fetched = opts.limit ? await query.limit(opts.limit + 1) : await query
  const hasMore = opts.limit != null && fetched.length > opts.limit
  const kept = hasMore ? fetched.slice(0, opts.limit) : fetched

  // Las novedades de taller sólo importan a las correctivas que pasaron por taller.
  const inWorkshopIds = kept.filter((row) => row.corrective?.inWorkshop).map((row) => row.record.id)
  const updates = inWorkshopIds.length
    ? await db.select().from(mantWorkshopUpdates).where(inArray(mantWorkshopUpdates.recordId, inWorkshopIds)).orderBy(asc(mantWorkshopUpdates.createdAt))
    : []
  const updatesByRecord = new Map<string, Array<{ kind: "sigue" | "salio"; createdDate: string; exitDate: string | null }>>()
  for (const update of updates) {
    const list = updatesByRecord.get(update.recordId) ?? []
    list.push({ kind: update.kind as "sigue" | "salio", createdDate: todayInChile(update.createdAt), exitDate: update.exitDate })
    updatesByRecord.set(update.recordId, list)
  }
  const today = todayInChile()

  const rows = kept.map<LifeRow>(({ record: r, corrective: c, worksiteName, registeredByName, voidReason, voidedAt, voidedByName, milestone, milestoneDecidedBy }) => {
    // Un anulado no deja el equipo en taller ni acumula «días en taller»: sólo el vigente tiene estado.
    const inWorkshopNow = !!c?.inWorkshop && r.status === "vigente"
    const workshop = inWorkshopNow
      ? workshopState({ inWorkshop: true, entryDate: c.workshopEntryDate, workDate: r.workDate, updates: updatesByRecord.get(r.id) ?? [] }, today)
      : null
    return {
      id: r.id, folio: r.folio, kind: r.kind as MantRecordKind, status: r.status as MantRecordStatus, review: r.review as MantReview,
      workDate: r.workDate, signedAt: r.signedAt, receivedAt: r.receivedAt, reading: r.reading, unit: r.unit as MantUnit,
      intervalValue: r.intervalValue, suggestedIntervalValue: r.suggestedIntervalValue, scheduleName: r.scheduleNameSnapshot,
      worksiteName, executorKind: r.executorKind as MantExecutorKind, executorName: r.executorName, registeredByName, notes: r.notes,
      hours: c?.hours ?? null,
      inWorkshop: inWorkshopNow,
      workshopEntryDate: c?.workshopEntryDate ?? null,
      workshopExitDate: workshop?.exitDate ?? null,
      daysInWorkshop: workshop?.daysStopped ?? null,
      voidReason, voidedAt, voidedByName,
      milestone: milestone && r.kind === "P"
        ? { covered: milestone.covered, due: milestone.due, basis: milestone.basis as MilestoneBasis, reviewCode: milestone.reviewCode, reason: milestone.reason, decidedByName: milestoneDecidedBy, decidedAt: milestone.decidedAt }
        : null,
    }
  })
  return { rows, hasMore }
}

// ── Seguro ───────────────────────────────────────────────────────────────────

/**
 * Días de aviso del seguro por defecto. El valor EFECTIVO es el ajuste
 * `alerts.maintenance_document_warning_days` (`lib/settings/alerts.ts`), que se
 * edita en `/admin/parametros/alertas`; esta constante sólo es el respaldo que
 * usan la función pura y la tarjeta de cliente cuando nadie les pasa el valor.
 */
export const INSURANCE_WARNING_DAYS = ALERTS_DEFAULTS.maintenanceDocumentWarningDays

/** Los cuatro estados son los de `lib/expiry.ts`: un vencimiento se lee igual en flota, licencias y mantención. */
export type InsuranceState = ExpiryState

/**
 * `today` es `todayInChile()` del llamador y `warningDays` el ajuste de días de aviso: la función queda pura.
 * Delega en `expiryState` (`lib/expiry.ts`).
 */
export function insuranceState(
  expiresAt: string | null,
  today: string,
  warningDays: number = INSURANCE_WARNING_DAYS,
): { state: InsuranceState; days: number | null } {
  const { state, days } = expiryState(expiresAt, today, warningDays)
  return { state, days }
}

export interface InsuranceDocument {
  id: string
  fileName: string
  expiresAt: string | null
  /** `current` rige hoy; `replaced` es una versión anterior que se conserva. */
  current: boolean
}

export interface EquipmentInsurance {
  policyNumber: string | null
  expiresAt: string | null
  state: InsuranceState
  days: number | null
  documents: InsuranceDocument[]
  /** Hay algo que mostrar: póliza, vencimiento o documentos. */
  hasData: boolean
}

/**
 * Antecedentes de seguro de la flota: póliza y vencimiento de `fuel_vehicles` y
 * los documentos de tipo «Seguro» (vigentes y reemplazados; los anulados no son
 * versiones, son errores corregidos y no se listan).
 *
 * PENDIENTE DE DEFINICIÓN (no hay tablas nuevas): qué más registrar de los
 * seguros —siniestros, deducibles, aseguradora, cobertura— lo decide el negocio;
 * hoy sólo se muestra lo que la flota ya guarda.
 */
export async function loadEquipmentInsurance(vehicleId: string): Promise<EquipmentInsurance> {
  const [[vehicle], docs] = await Promise.all([
    db.select({ policy: fuelVehicles.insurancePolicyNumber, expiresAt: fuelVehicles.insuranceExpiresAt })
      .from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1),
    db.select({ id: fleetVehicleDocuments.id, fileName: fleetVehicleDocuments.fileName, expiresAt: fleetVehicleDocuments.expiresAt, status: fleetVehicleDocuments.status })
      .from(fleetVehicleDocuments)
      .where(and(eq(fleetVehicleDocuments.vehicleId, vehicleId), eq(fleetVehicleDocuments.documentType, "Seguro"), ne(fleetVehicleDocuments.status, "voided")))
      // `current` antes que `replaced` (orden alfabético) y, dentro de cada grupo, el vencimiento más lejano primero.
      .orderBy(asc(fleetVehicleDocuments.status), desc(fleetVehicleDocuments.expiresAt)),
  ])
  const policyNumber = vehicle?.policy?.trim() || null
  const expiresAt = vehicle?.expiresAt || null
  // El vencimiento canónico es la columna de la ficha de flota; el del documento vigente sólo la suple si está vacía.
  const fromDocument = docs.find((doc) => doc.status === "current" && doc.expiresAt)?.expiresAt ?? null
  const effective = expiresAt ?? fromDocument
  const warningDays = await getMaintenanceDocumentWarningDays()
  const { state, days } = insuranceState(effective, todayInChile(), warningDays)
  return {
    policyNumber,
    expiresAt: effective,
    state,
    days,
    documents: docs.map((doc) => ({ id: doc.id, fileName: doc.fileName, expiresAt: doc.expiresAt, current: doc.status === "current" })),
    hasData: !!(policyNumber || effective || docs.length),
  }
}

// ── Órdenes de trabajo ───────────────────────────────────────────────────────

export interface LifeWorkOrderRow {
  id: string
  folio: string
  status: OtStatus
  repair: boolean
  maintenance: boolean
  requestDate: string
  workshopEntryAt: string | null
  workshopExitAt: string | null
  /** Días en taller (ingreso → salida, o hasta hoy si sigue allí); `null` si aún no ingresa. */
  daysInWorkshop: number | null
  /** Lectura de ingreso a taller que escribió la OT (km y horas, la que tenga). `null` si no se anotó. */
  entryOdometer: number | null
  entryHourmeter: number | null
  /**
   * Qué se hizo: el trabajo realizado, o la falla pedida, o las observaciones (lo primero que haya), como lo decía la línea
   * de tiempo antes de que la OT pasara a esta tarjeta (SIM-FIC-1). `null` si no hay texto.
   */
  description: string | null
  /** Horas hombre: las de la OT o, sin ellas, las del registro vigente que la sigue (la regla de la línea de tiempo). */
  laborHours: number | null
}

export interface LifeWorkOrders {
  rows: LifeWorkOrderRow[]
  /** Cuántas OT (no anuladas) tiene el equipo dentro del alcance de quien mira. */
  total: number
  /** De esas, cuántas siguen abiertas (no cerradas) y cuántas están cerradas: lo que abren «Ver abiertas» y «Ver cerradas». */
  openTotal: number
  closedTotal: number
}

/**
 * Las OT que el usuario puede ver en la ficha: EXACTAMENTE la regla de la lista de OT (`workOrderVisibilitySql`):
 * la faena de imputación o la faena ACTUAL del equipo, y las propias. Antes esta hoja usaba sólo la de imputación,
 * y tras un traslado la ficha y la lista mostraban conjuntos distintos (OT-14). `null` sin ningún permiso de OT: la
 * sección no se dibuja.
 */
function workOrderScopeWhere(viewer: MantViewer): SQL | null {
  const otPermissions = Object.values(OT_PERMISSIONS) as string[]
  if (!viewer.permissions.some((permission) => otPermissions.includes(permission))) return null
  return workOrderVisibilitySql(workOrderVisibility(viewer))
}

/**
 * Las OT abiertas del equipo para el «Resumen» de la ficha: cuántas hay y la más reciente, con
 * sus días en taller. Mismo alcance que la hoja de vida; `null` sin permiso de OT (la línea no
 * las menciona, en vez de decir «sin órdenes abiertas» a quien no puede verlas).
 */
export async function loadOpenWorkOrdersSummary(vehicleId: string, viewer: MantViewer): Promise<{
  count: number
  latest: { id: string; folio: string; status: OtStatus; daysInWorkshop: number | null } | null
} | null> {
  const scope = workOrderScopeWhere(viewer)
  if (scope === null) return null
  const where = and(
    eq(mantWorkOrders.vehicleId, vehicleId),
    inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES]),
    scope,
  )
  const [[latest], [count]] = await Promise.all([
    db.select({
      id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status,
      workshopEntryAt: mantWorkOrders.workshopEntryAt, workshopExitAt: mantWorkOrders.workshopExitAt,
    })
      .from(mantWorkOrders)
      .where(where)
      .orderBy(desc(mantWorkOrders.createdAt), asc(mantWorkOrders.id))
      .limit(1),
    db.select({ total: sql<number>`count(*)::int` }).from(mantWorkOrders).where(where),
  ])
  const events = latest ? await loadWorkshopEvents([latest.id]) : new Map()
  const today = todayInChile()
  return {
    count: count?.total ?? 0,
    latest: latest
      ? {
          id: latest.id,
          folio: latest.folio,
          status: latest.status as OtStatus,
          daysInWorkshop: workshopDays(workshopSpells(events.get(latest.id) ?? [], latest), today),
        }
      : null,
  }
}

/**
 * Las OT del equipo para su hoja de vida, de la más reciente a la más antigua.
 * Las anuladas no se listan (no ocurrieron) y no cuentan en el total. `null` =
 * el usuario no tiene permiso de OT: la sección no se dibuja.
 */
export async function loadEquipmentWorkOrders(vehicleId: string, viewer: MantViewer, opts: { limit?: number } = {}): Promise<LifeWorkOrders | null> {
  const scope = workOrderScopeWhere(viewer)
  if (scope === null) return null
  const where = and(
    eq(mantWorkOrders.vehicleId, vehicleId),
    ne(mantWorkOrders.status, "anulada"),
    scope,
  )
  const limit = opts.limit ?? 10
  const openStatuses = sql.join(OT_OPEN_STATUSES.map((status) => sql`${status}`), sql`, `)
  const [rows, [count]] = await Promise.all([
    db.select({
      id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status, repair: mantWorkOrders.repair,
      maintenance: mantWorkOrders.maintenance, requestDate: mantWorkOrders.requestDate,
      workshopEntryAt: mantWorkOrders.workshopEntryAt, workshopExitAt: mantWorkOrders.workshopExitAt,
      entryOdometer: mantWorkOrders.entryOdometer, entryHourmeter: mantWorkOrders.entryHourmeter,
      description: sql<string | null>`coalesce(nullif(btrim(${mantWorkOrders.workPerformed}), ''), nullif(btrim(${mantWorkOrders.repairDescription}), ''), nullif(btrim(${mantWorkOrders.observations}), ''))`,
      // La misma regla que `work-sources/order-rows.ts` (y la pestaña Correctivo): las de la OT o las de su registro vigente.
      laborHours: sql<number | null>`coalesce(${mantWorkOrders.laborHours}, (select c.hours from mant_record_correctives c join mant_records r on r.id = c.record_id where r.work_order_id = ${mantWorkOrders.id} and r.status = 'vigente' order by r.work_date desc limit 1))::float8`,
    })
      .from(mantWorkOrders)
      .where(where)
      .orderBy(desc(mantWorkOrders.createdAt), asc(mantWorkOrders.id))
      .limit(limit),
    db.select({
      total: sql<number>`count(*)::int`,
      open: sql<number>`(count(*) filter (where ${mantWorkOrders.status} in (${openStatuses})))::int`,
      closed: sql<number>`(count(*) filter (where ${mantWorkOrders.status} = 'cerrada'))::int`,
    }).from(mantWorkOrders).where(where),
  ])
  const today = todayInChile()
  const events = await loadWorkshopEvents(rows.map((row) => row.id))
  return {
    total: count?.total ?? rows.length,
    openTotal: count?.open ?? 0,
    closedTotal: count?.closed ?? 0,
    rows: rows.map((row) => ({
      ...row,
      status: row.status as OtStatus,
      // Días por tramos (OT-2): un rechazo o una reapertura no cuenta el tiempo que el equipo estuvo operando.
      daysInWorkshop: workshopDays(workshopSpells(events.get(row.id) ?? [], row), today),
    })),
  }
}
