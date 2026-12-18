import { and, asc, desc, eq, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import { fuelVehicles, mantPartsNotes, mantWorkOrderItems, mantWorkOrders, users, worksites } from "@/db/schema"
import { FLEET_STOPPED_STATUSES } from "@/lib/fleet-overview-filters"
import { isActionType } from "@/lib/mantencion/action-type"
import type { PartsWait } from "@/lib/mantencion/parts-wait"
import { OT_OPEN_STATUSES, type OtStatus } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import { type MantViewer } from "../../access"
import { loadFleet } from "../../fleet"
import { noteVisibility, noteVisibilitySql } from "../../parts-notes/access"
import { OPEN_NOTE_STATUSES } from "../../parts-notes/status"
import { vehicleNowInWorksitesSql, workOrderVisibility, workOrderVisibilitySql } from "../access"
import { partsPendingExistsSql, partsPendingRankSql, partsPendingSinceSql, partsWaitFromSql } from "../parts-requests"
import type { WorkOrderListRow } from "../types"
import { loadWorkshopEvents, workshopDays, workshopSpells, type WorkshopEventRow, type WorkshopOtFacts } from "../workshop-time"
import { isOpenSql, isoOrNull, iso, equipmentWorksite } from "./common"

/** Pestañas de la lista (StageTabs, `?estado=`). `abiertas` agrupa todo lo no cerrado ni anulado. */
export const WORK_ORDER_TABS = ["abiertas", "solicitada", "asignada", "en_ejecucion", "trabajo_terminado", "recepcionada", "cerrada", "anulada"] as const

export type WorkOrderTab = (typeof WORK_ORDER_TABS)[number]

export interface WorkOrderListFilters {
  tab: WorkOrderTab
  worksiteId?: string
  vehicleId?: string
  assignedToUserId?: string
  /** Período sobre la fecha de la orden (`request_date`, «pedida»), YYYY-MM-DD. */
  from?: string
  to?: string
  /** Día de cierre (`closed_at`, hora de Chile, inclusivo), YYYY-MM-DD: el Panel enlaza «Cerradas» con su período. */
  closedFrom?: string
  closedTo?: string
  /** Búsqueda en el servidor: folio, código o patente del equipo, solicitante. */
  q?: string
  /** Sólo las OT abiertas que esperan un repuesto (`?repuestos=pendientes`). */
  partsPending?: boolean
  /**
   * Resultados de una búsqueda (SIM-OT-10): ignora `tab` y trae las coincidencias de todos los estados. `counts` sigue
   * midiendo cada pestaña con el mismo filtro y `total` suma todas. La visibilidad de quien mira no cambia.
   */
  allStates?: boolean
  page: number
  pageSize: number
}

export interface WorkOrderListResult {
  rows: WorkOrderListRow[]
  total: number
  /** Conteo por pestaña con los mismos filtros (sin la pestaña). */
  counts: Record<WorkOrderTab, number>
}

const MAX_PAGE_SIZE = 200

function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

/** Día calendario de Chile de una marca de tiempo (`closed_at`), para comparar con un YYYY-MM-DD. */
const chileDay = (column: typeof mantWorkOrders.closedAt) => sql`(${column} AT TIME ZONE 'America/Santiago')::date`

/**
 * Filtros comunes a la lista y a los conteos (todo menos la pestaña).
 *
 * El filtro `faena` de la LISTA incluye también las OT cuyo equipo está hoy en esa faena (la OT sigue al
 * equipo tras un traslado). Los conteos del Panel (`equipmentToo: false`) siguen midiendo la faena de
 * imputación: las métricas por faena no cambian con un traslado.
 */
function baseWhere(viewer: MantViewer, filters: Omit<WorkOrderListFilters, "tab" | "page" | "pageSize">, equipmentToo = true): SQL {
  const q = filters.q?.trim()
  return and(
    workOrderVisibilitySql(workOrderVisibility(viewer)),
    filters.worksiteId
      ? equipmentToo
        ? or(eq(mantWorkOrders.worksiteId, filters.worksiteId), vehicleNowInWorksitesSql([filters.worksiteId]))
        : eq(mantWorkOrders.worksiteId, filters.worksiteId)
      : undefined,
    filters.vehicleId ? eq(mantWorkOrders.vehicleId, filters.vehicleId) : undefined,
    filters.assignedToUserId ? eq(mantWorkOrders.assignedToUserId, filters.assignedToUserId) : undefined,
    filters.from ? gte(mantWorkOrders.requestDate, filters.from) : undefined,
    filters.to ? lte(mantWorkOrders.requestDate, filters.to) : undefined,
    filters.closedFrom ? sql`${chileDay(mantWorkOrders.closedAt)} >= ${filters.closedFrom}::date` : undefined,
    filters.closedTo ? sql`${chileDay(mantWorkOrders.closedAt)} <= ${filters.closedTo}::date` : undefined,
    q
      ? sql`(${mantWorkOrders.folio} ilike ${likePattern(q)}
          or ${mantWorkOrders.equipmentSnapshot}->>'code' ilike ${likePattern(q)}
          or ${mantWorkOrders.equipmentSnapshot}->>'plate' ilike ${likePattern(q)}
          or ${mantWorkOrders.requesterName} ilike ${likePattern(q)})`
      : undefined,
    // Misma regla que la columna `waitingParts` y que la cifra del tile: abierta y con una línea pendiente.
    filters.partsPending ? and(isOpenSql(), partsPendingExistsSql(mantWorkOrders.id)) : undefined,
  )!
}

function tabWhere(tab: WorkOrderTab, allStates = false): SQL | undefined {
  if (allStates) return undefined
  if (tab === "abiertas") return inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES])
  return eq(mantWorkOrders.status, tab)
}

/**
 * Días en taller de la lista: la suma de los tramos (OT-2). Una OT en taller cuenta hasta hoy; `null` si nunca entró.
 */
function daysInWorkshop(row: WorkshopOtFacts, events: readonly WorkshopEventRow[], today: string): number | null {
  return workshopDays(workshopSpells(events, row), today)
}

type ListSource = {
  id: string; folio: string; status: string; vehicleId: string; equipmentSnapshot: typeof mantWorkOrders.$inferSelect["equipmentSnapshot"]
  worksiteId: string; worksiteName: string; equipmentWorksiteId: string; equipmentWorksiteName: string; repair: boolean; maintenance: boolean; requestDate: string; requesterName: string
  assignedToUserId: string | null; assignedToName: string | null; workshopEntryAt: string | null; estimatedDeliveryDate: string | null
  /** Tipo de acción declarado (null = no declarado). Lo lee la lista (UI-OT-13). */
  actionType?: string | null
  workshopExitAt: string | null; rejectionCount: number; waitingParts: boolean; createdAt: string
  /** Qué espera la OT (M4). La lista lo arma con `waitingStageRank` y `waitingSince`; el detalle lo pasa ya hecho. */
  partsWait?: PartsWait | null; waitingStageRank?: number | null; waitingSince?: string | null
  /** Sólo la lista los trae (el detalle tiene los suyos). */
  version?: number; problem?: string | null; operationalStatus?: string | null
}

function toListRow(row: ListSource, today: string, events: readonly WorkshopEventRow[] = []): WorkOrderListRow {
  return {
    id: row.id,
    folio: row.folio,
    status: row.status as OtStatus,
    vehicleId: row.vehicleId,
    equipmentCode: row.equipmentSnapshot.code,
    equipmentPlate: row.equipmentSnapshot.plate,
    equipmentType: row.equipmentSnapshot.type,
    worksiteId: row.worksiteId,
    worksiteName: row.worksiteName,
    equipmentWorksiteId: row.equipmentWorksiteId,
    equipmentWorksiteName: row.equipmentWorksiteName,
    repair: row.repair,
    maintenance: row.maintenance,
    actionType: isActionType(row.actionType) ? row.actionType : null,
    requestDate: row.requestDate,
    requesterName: row.requesterName,
    assignedToUserId: row.assignedToUserId,
    assignedToName: row.assignedToName,
    workshopEntryAt: isoOrNull(row.workshopEntryAt),
    estimatedDeliveryDate: row.estimatedDeliveryDate,
    workshopExitAt: isoOrNull(row.workshopExitAt),
    estimateOverdue: row.status === "en_ejecucion" && !!row.estimatedDeliveryDate && row.estimatedDeliveryDate < today,
    daysInWorkshop: daysInWorkshop(row, events, today),
    rejectionCount: row.rejectionCount,
    waitingParts: row.waitingParts,
    partsWait: row.waitingParts ? row.partsWait ?? partsWaitFromSql(row.waitingStageRank, row.waitingSince) : null,
    createdAt: iso(row.createdAt),
    ...(row.version !== undefined ? { version: row.version } : {}),
    ...(row.problem !== undefined ? { problem: row.problem?.trim() || null } : {}),
    ...(row.operationalStatus !== undefined
      ? { equipmentStopped: (FLEET_STOPPED_STATUSES as readonly string[]).includes(row.operationalStatus ?? "") }
      : {}),
  }
}

const assignee = alias(users, "assignee")

const listColumns = {
  id: mantWorkOrders.id,
  folio: mantWorkOrders.folio,
  status: mantWorkOrders.status,
  vehicleId: mantWorkOrders.vehicleId,
  equipmentSnapshot: mantWorkOrders.equipmentSnapshot,
  worksiteId: mantWorkOrders.worksiteId,
  worksiteName: worksites.name,
  equipmentWorksiteId: fuelVehicles.worksiteId,
  equipmentWorksiteName: equipmentWorksite.name,
  repair: mantWorkOrders.repair,
  maintenance: mantWorkOrders.maintenance,
  actionType: mantWorkOrders.actionType,
  requestDate: mantWorkOrders.requestDate,
  requesterName: mantWorkOrders.requesterName,
  assignedToUserId: mantWorkOrders.assignedToUserId,
  assignedToName: assignee.name,
  workshopEntryAt: mantWorkOrders.workshopEntryAt,
  estimatedDeliveryDate: mantWorkOrders.estimatedDeliveryDate,
  workshopExitAt: mantWorkOrders.workshopExitAt,
  rejectionCount: mantWorkOrders.rejectionCount,
  // Una OT cerrada ya soltó el equipo: no espera repuesto aunque le queden líneas sin recibir.
  waitingParts: sql<boolean>`(${isOpenSql()} AND ${partsPendingExistsSql(mantWorkOrders.id)})`,
  // Qué espera (M4): etapa y fecha, de las mismas líneas pendientes. Sólo importan con `waitingParts`; `toListRow` lo respeta.
  waitingStageRank: partsPendingRankSql(mantWorkOrders.id),
  waitingSince: partsPendingSinceSql(mantWorkOrders.id),
  version: mantWorkOrders.version,
  // «Problema» de «Por asignar»: lo que la OT ya guarda, en este orden. Una subconsulta por fila de la página (≤200).
  problem: sql<string | null>`coalesce(
    nullif(btrim(${mantWorkOrders.repairDescription}), ''),
    (select string_agg(${mantWorkOrderItems.description}, ' · ' order by ${mantWorkOrderItems.kind}, ${mantWorkOrderItems.sortOrder})
       from ${mantWorkOrderItems}
      where ${mantWorkOrderItems.workOrderId} = ${mantWorkOrders.id} and ${mantWorkOrderItems.origin} = 'solicitud'),
    nullif(btrim(${mantWorkOrders.observations}), '')
  )`,
  operationalStatus: fuelVehicles.operationalStatus,
  createdAt: mantWorkOrders.createdAt,
}

/** `WHERE` de la lista con la pestaña elegida: lo comparten la lista y el Excel. */
export function workOrdersWhere(viewer: MantViewer, filters: Omit<WorkOrderListFilters, "page" | "pageSize">): SQL {
  return and(baseWhere(viewer, filters), tabWhere(filters.tab, filters.allStates))!
}

/**
 * Marcas del equipo para «Por asignar» (crítica 2026-12-01, P9): la preventiva vencida (el estado de Equipos, el mismo
 * `loadFleet`) y una nota de pedido abierta urgente o con el equipo detenido. Una consulta por página: sólo los equipos
 * de esas filas, y las notas con el alcance de quien mira (`noteVisibility`).
 */
async function equipmentAlerts(viewer: MantViewer, vehicleIds: readonly string[]): Promise<{ overdue: Set<string>; urgentNote: Set<string> }> {
  const overdue = new Set<string>()
  const urgentNote = new Set<string>()
  if (vehicleIds.length === 0) return { overdue, urgentNote }
  const [fleet, notes] = await Promise.all([
    loadFleet({ scope: "all", vehicleIds: [...vehicleIds], includeRetired: false }),
    db.selectDistinct({ vehicleId: mantPartsNotes.vehicleId }).from(mantPartsNotes).where(and(
      inArray(mantPartsNotes.vehicleId, [...vehicleIds]),
      inArray(mantPartsNotes.status, [...OPEN_NOTE_STATUSES]),
      or(eq(mantPartsNotes.urgent, true), eq(mantPartsNotes.equipmentStopped, true)),
      noteVisibilitySql(noteVisibility(viewer)),
    )),
  ])
  for (const row of fleet) if (row.status.state === "vencida") overdue.add(row.vehicleId)
  for (const row of notes) if (row.vehicleId) urgentNote.add(row.vehicleId)
  return { overdue, urgentNote }
}

export async function listWorkOrders(viewer: MantViewer, filters: WorkOrderListFilters): Promise<WorkOrderListResult> {
  const base = baseWhere(viewer, filters)
  const pageSize = Math.min(Math.max(1, filters.pageSize), MAX_PAGE_SIZE)
  const page = Math.max(1, filters.page)
  const today = todayInChile()

  const pageRows = (pageNumber: number) => db.select(listColumns)
    .from(mantWorkOrders)
    .innerJoin(worksites, eq(worksites.id, mantWorkOrders.worksiteId))
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .innerJoin(equipmentWorksite, eq(equipmentWorksite.id, fuelVehicles.worksiteId))
    .leftJoin(assignee, eq(assignee.id, mantWorkOrders.assignedToUserId))
    .where(and(base, tabWhere(filters.tab, filters.allStates)))
    .orderBy(desc(mantWorkOrders.createdAt), asc(mantWorkOrders.id))
    .limit(pageSize)
    .offset((pageNumber - 1) * pageSize)
  const [countRows, firstRows] = await Promise.all([
    db.select({ status: mantWorkOrders.status, count: sql<number>`count(*)::int` })
      .from(mantWorkOrders).where(base).groupBy(mantWorkOrders.status),
    pageRows(page),
  ])
  let rows = firstRows

  const byStatus = new Map(countRows.map((row) => [row.status, row.count]))
  const counts = Object.fromEntries(WORK_ORDER_TABS.map((tab) => [
    tab,
    tab === "abiertas"
      ? OT_OPEN_STATUSES.reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0)
      : byStatus.get(tab) ?? 0,
  ])) as Record<WorkOrderTab, number>
  // Con `allStates` el total es el de todos los estados (cada fila cuenta en una sola pestaña real; «abiertas» no se suma).
  const total = filters.allStates
    ? countRows.reduce((sum, row) => sum + row.count, 0)
    : counts[filters.tab]
  // Una página más allá de la última (un enlace viejo, o filas que se movieron de pestaña) no
  // devuelve filas y mostraba el estado vacío con la lista llena: se sirve la última página.
  if (rows.length === 0 && page > 1 && total > 0) {
    rows = await pageRows(Math.ceil(total / pageSize))
  }
  const spellEvents = await loadWorkshopEvents(rows.map((row) => row.id))
  // Las marcas del equipo sólo se piden en «Por asignar», la única pestaña que las muestra.
  const alerts = filters.tab === "solicitada" && !filters.allStates ? await equipmentAlerts(viewer, rows.map((row) => row.vehicleId)) : null
  return {
    rows: rows.map((row) => ({
      ...toListRow(row, today, spellEvents.get(row.id)),
      ...(alerts ? { equipmentOverdue: alerts.overdue.has(row.vehicleId), equipmentUrgentNote: alerts.urgentNote.has(row.vehicleId) } : {}),
    })),
    total,
    counts,
  }
}

/**
 * Órdenes que esperan mecánico (`solicitada`) dentro del alcance de quien mira,
 * opcionalmente acotadas a una faena. Es la cifra del indicador «Órdenes por
 * asignar» del panel; la lista (`?estado=solicitada`) cuenta lo mismo.
 */
export async function countUnassignedWorkOrders(viewer: MantViewer, worksiteId?: string): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` })
    .from(mantWorkOrders)
    .where(and(baseWhere(viewer, { worksiteId }, false), tabWhere("solicitada")))
  return row?.count ?? 0
}

export { toListRow }
