/**
 * Cargadores de los trabajos del Panel, el Historial y la hoja de vida: unen las tres fuentes, aplican el alcance de quien
 * mira (equipos, faenas y visibilidad de OT y registros) y ordenan del más reciente al más antiguo.
 */
import { todayInChile } from "@/lib/utils"
import { equipmentScope, recordVisibility, recordVisibilitySql, type MantViewer } from "../access"
import { workOrderVisibility, workOrderVisibilitySql } from "../work-orders/access"
import type { EquipmentTimeline, MaintenanceHistoryResult, MaintenanceHistoryRow, MaintenanceWorkQuery, MaintenanceWorkResult, MaintenanceWorkRow, RowFilter } from "./common"
import { loadHistoricalRows } from "./historical-rows"
import { loadOrderRows } from "./order-rows"
import { loadRecordRows } from "./record-rows"

function sortRows(rows: MaintenanceWorkRow[]): MaintenanceWorkRow[] {
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.equipmentLabel.localeCompare(b.equipmentLabel, "es") || a.id.localeCompare(b.id))
}

/** El filtro de lectura de quien mira (alcance, visibilidad de OT y de registros); los extras son de cada vista. */
function viewerFilter(viewer: MantViewer, query: MaintenanceWorkQuery, extra: Pick<RowFilter, "mode"> & Partial<Pick<RowFilter, "detail" | "followEquipment">>): RowFilter {
  const visibility = workOrderVisibility(viewer)
  // Las OT entran sólo con visibilidad completa para el alcance (todas, o las de sus faenas). Quien ve únicamente
  // las propias no recibe un conteo parcial que parezca el de la faena: se trata como «no ve OT» y el Panel lo dice.
  const fullOrderView = visibility.kind === "all" || visibility.worksiteIds.length > 0
  return {
    from: query.from,
    to: query.to,
    scope: equipmentScope(viewer),
    ...(query.worksiteId ? { worksiteId: query.worksiteId } : {}),
    ...(query.vehicleId ? { vehicleIds: [query.vehicleId] } : {}),
    orderVisibility: fullOrderView ? workOrderVisibilitySql(visibility) : null,
    recordVisibility: recordVisibilitySql(recordVisibility(viewer)),
    today: query.today ?? todayInChile(),
    ...extra,
  }
}

async function loadRows(filter: RowFilter): Promise<MaintenanceWorkResult> {
  const [historial, orders, records] = await Promise.all([loadHistoricalRows(filter), loadOrderRows(filter), loadRecordRows(filter)])
  return { rows: sortRows([...historial, ...orders, ...records]), includesOrders: filter.orderVisibility !== null }
}

/** Los trabajos del rango dentro del alcance de quien mira, del más reciente al más antiguo. */
export async function loadMaintenanceWork(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<MaintenanceWorkResult> {
  return loadRows(viewerFilter(viewer, query, { mode: "panel" }))
}

/**
 * Lo mismo que `loadMaintenanceWork` (misma regla de corte, de alcance y de pruebas: su total es el «Trabajos del
 * período» del Panel) con el detalle de cada trabajo, para el Historial de mantenciones. Con un equipo elegido,
 * la hoja de vida sigue al equipo: también entra lo hecho en la faena donde estuvo antes.
 */
export async function loadMaintenanceHistory(viewer: MantViewer, query: MaintenanceWorkQuery): Promise<MaintenanceHistoryResult> {
  const result = await loadRows(viewerFilter(viewer, query, { mode: "panel", detail: true, followEquipment: !!query.vehicleId }))
  return { rows: result.rows as MaintenanceHistoryRow[], includesOrders: result.includesOrders }
}

const TIMELINE_FROM = "1900-01-01"
const TIMELINE_TO = "9999-12-31"

/**
 * La línea de tiempo de un equipo: historial (sin pruebas, de cualquier fecha), OT que entraron a taller y registros
 * sin OT que cuente (sin OT, o con una OT anulada o sin ingreso), de cualquier fecha. Es la evidencia de UN equipo,
 * no una cifra del Panel: no aplica el corte de los formularios, así que una respuesta posterior al 01-12-2026
 * o un registro anterior a él también aparecen.
 */
export async function loadEquipmentTimeline(viewer: MantViewer, vehicleId: string, options: { limit?: number; today?: string } = {}): Promise<EquipmentTimeline> {
  const query: MaintenanceWorkQuery = { from: TIMELINE_FROM, to: TIMELINE_TO, vehicleId, ...(options.today ? { today: options.today } : {}) }
  const result = await loadRows(viewerFilter(viewer, query, { mode: "timeline", detail: true, followEquipment: true }))
  const rows = result.rows as MaintenanceHistoryRow[]
  return { rows: options.limit ? rows.slice(0, options.limit) : rows, total: rows.length, includesOrders: result.includesOrders }
}
