import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { isCivilDate } from "@/lib/validation/dates"
import type { StageTab } from "@/components/ui/stage-tabs"
import type { WorkOrderListFilters, WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"

// Ojo: sólo `import type` del servicio. Este módulo lo importan componentes de cliente y el
// servicio (`query.ts`) trae la base de datos; un import de valor la metería en el bundle.
export type RawSearchParams = Record<string, string | string[] | undefined>

export const OT_PAGE_SIZE = 25

/**
 * Parámetros de la URL que son filtros (los que limpia «Limpiar filtros»; la pestaña `estado` no).
 * `repuestos` (`?repuestos=pendientes`) y `cerradaDesde`/`cerradaHasta` (el día de cierre, que enlaza el
 * Panel) no tienen control en la barra (A2: ya hay seis primarios): se llega por un enlace y viven como
 * chip removible. `desde`/`hasta` son la fecha de la orden («pedida»), no la de cierre (OTN-16).
 */
export const OT_FILTER_PARAMS = ["faena", "equipo", "mecanico", "desde", "hasta", "cerradaDesde", "cerradaHasta", "q", "repuestos"] as const


function first(raw: RawSearchParams, key: string): string | undefined {
  const value = raw[key]
  const text = Array.isArray(value) ? value[0] : value
  const trimmed = text?.trim()
  return trimmed ? trimmed : undefined
}

export function isWorkOrderTab(value: string | undefined): value is WorkOrderTab {
  return !!value && Object.hasOwn(OT_TAB_LABELS, value)
}

/**
 * La URL de la lista (`?estado=&faena=&equipo=&mecanico=&desde=&hasta=&cerradaDesde=&cerradaHasta=&q=&repuestos=&pagina=`)
 * como filtros del servicio. Sin `estado` rige «Por asignar» (la página redirige a
 * la primera pestaña con trabajo: `defaultOtTab`). Un valor de fecha mal formado se
 * ignora en vez de llegar a la consulta.
 */
export function parseWorkOrderQuery(raw: RawSearchParams): WorkOrderListFilters {
  const estado = first(raw, "estado")
  const desde = first(raw, "desde")
  const hasta = first(raw, "hasta")
  const cerradaDesde = first(raw, "cerradaDesde")
  const cerradaHasta = first(raw, "cerradaHasta")
  const page = Number.parseInt(first(raw, "pagina") ?? "1", 10)
  const q = first(raw, "q")
  const vehicleId = first(raw, "equipo")
  return {
    tab: isWorkOrderTab(estado) ? estado : "solicitada",
    worksiteId: first(raw, "faena"),
    vehicleId,
    assignedToUserId: first(raw, "mecanico"),
    from: isCivilDate(desde) ? desde : undefined,
    to: isCivilDate(hasta) ? hasta : undefined,
    closedFrom: isCivilDate(cerradaDesde) ? cerradaDesde : undefined,
    closedTo: isCivilDate(cerradaHasta) ? cerradaHasta : undefined,
    q,
    partsPending: first(raw, "repuestos") === "pendientes",
    // SIM-OT-10: con búsqueda o equipo y sin pestaña elegida, la lista trae todos los estados.
    ...(isSearchResults(raw, { q, vehicleId }) ? { allStates: true } : {}),
    page: Number.isFinite(page) && page > 0 ? page : 1,
    pageSize: OT_PAGE_SIZE,
  }
}

/**
 * La lista muestra los resultados de una búsqueda (SIM-OT-10): hay texto (`q`) o equipo (`equipo=`) y la URL no eligió una
 * pestaña. Entonces se ignora la pestaña y se listan las coincidencias de todos los estados. Quien elige una pestaña
 * (o llega con `?estado=` desde la ficha del equipo) sigue viendo esa pestaña filtrada.
 */
export function isSearchResults(raw: RawSearchParams, filters: Pick<WorkOrderListFilters, "q" | "vehicleId">): boolean {
  return !!(filters.q || filters.vehicleId) && !hasExplicitTab(raw)
}

/** La URL trae una pestaña válida (`?estado=`); sin ella la página elige una (`defaultOtTab`). */
export function hasExplicitTab(raw: RawSearchParams): boolean {
  return isWorkOrderTab(first(raw, "estado"))
}

/**
 * Pestañas que se ofrecen, en el orden del flujo. «Abiertas» ya no es una: era la suma de las cinco
 * primeras y repetía cada cifra (A5, auditoría 2026-11-13, M5). Sigue siendo un valor válido de `?estado=`
 * porque los tiles del tablero y del panel operacional enlazan a «todas las abiertas».
 */
export const OT_VISIBLE_TABS = ["solicitada", "asignada", "en_ejecucion", "trabajo_terminado", "recepcionada", "cerrada", "anulada"] as const satisfies readonly WorkOrderTab[]

/**
 * La pestaña con la que abre la lista cuando la URL no elige ninguna: «Por asignar» —lo primero que hace la
 * jefatura— o, si no hay nada por asignar, la primera etapa del flujo con trabajo. Con todo vacío, la primera.
 * Quien sólo ejecuta no ve «Por asignar» (`hide`).
 *
 * `own`: lo que le toca a ESA persona por pestaña (su cola). Si lo pasa, abre en la primera pestaña donde tiene una
 * acción pendiente (crítica 2026-12-01, P11: la administradora de contrato no aterriza en «Por asignar»). Quien asigna
 * no lo pasa y sigue abriendo en «Por asignar».
 */
export function defaultOtTab(
  counts: Record<WorkOrderTab, number>,
  hide: readonly WorkOrderTab[] = [],
  own?: Partial<Record<WorkOrderTab, number>>,
): WorkOrderTab {
  const flow = OT_VISIBLE_TABS.filter((tab) => tab !== "cerrada" && tab !== "anulada" && !hide.includes(tab))
  if (own) {
    const mine = flow.find((tab) => (own[tab] ?? 0) > 0)
    if (mine) return mine
  }
  return flow.find((tab) => counts[tab] > 0) ?? flow[0] ?? "solicitada"
}

/** Hay algún filtro activo distinto de la pestaña. */
export function hasWorkOrderFilters(filters: WorkOrderListFilters): boolean {
  return !!(filters.worksiteId || filters.vehicleId || filters.assignedToUserId || filters.from || filters.to || filters.closedFrom || filters.closedTo || filters.q || filters.partsPending)
}

/** Número de filtros activos sin contar la búsqueda ni la pestaña. */
export function workOrderFilterCount(filters: WorkOrderListFilters): number {
  return [filters.worksiteId, filters.vehicleId, filters.assignedToUserId, filters.from, filters.to, filters.closedFrom || filters.closedTo, filters.partsPending].filter(Boolean).length
}

/** Rótulos de las pestañas, en el orden del flujo. «Abiertas» sólo se ve como aviso (`?estado=abiertas`), no como pestaña. */
export const OT_TAB_LABELS: Record<WorkOrderTab, string> = {
  abiertas: "Abiertas",
  solicitada: "Por asignar",
  asignada: "Asignadas",
  en_ejecucion: "En taller",
  trabajo_terminado: "Por recibir",
  recepcionada: "Por conformidad",
  cerrada: "Cerradas",
  anulada: "Anuladas",
}

/**
 * La pestaña donde actúa cada permiso de OT (la misma repartición de la cola: `work-queue-sources.ts`): asignar es de
 * `mant:ot:manage`; las suyas por ingresar y en taller, de `mant:ot:execute`; recibir y dar conformidad, de sus permisos.
 */
const OT_WORK_TAB_BY_PERMISSION: ReadonlyArray<{ permission: string; tabs: readonly WorkOrderTab[] }> = [
  { permission: OT_PERMISSIONS.manage, tabs: ["solicitada"] },
  { permission: OT_PERMISSIONS.execute, tabs: ["asignada", "en_ejecucion"] },
  { permission: OT_PERMISSIONS.receive, tabs: ["trabajo_terminado"] },
  { permission: OT_PERMISSIONS.conform, tabs: ["recepcionada"] },
]

/**
 * Las pestañas donde está el trabajo de quien mira, según sus permisos: llevan el naranja (SIM-OT-1). Un rol de sólo
 * lectura no tiene ninguna y no ve naranja: el aviso es «te toca a ti», no «hay algo».
 *
 * «Asignadas» y «En taller» son trabajo propio sólo para quien ve únicamente sus órdenes (el mecánico): a la jefatura
 * o al supervisor que también pueden ejecutar, esas pestañas les cuentan las órdenes de toda la faena, que son de
 * cada mecánico.
 */
export function otWorkTabs(permissions: readonly string[]): WorkOrderTab[] {
  const seesOthers = [OT_PERMISSIONS.manage, "mant:ot:view_worksite", "mant:ot:view_all"].some((permission) => permissions.includes(permission))
  return OT_WORK_TAB_BY_PERMISSION
    .filter((entry) => permissions.includes(entry.permission) && !(entry.permission === OT_PERMISSIONS.execute && seesOthers))
    .flatMap((entry) => entry.tabs)
}

/**
 * `hide`: pestañas que no aplican a quien mira (p. ej. «Por asignar» para el mecánico, que no ve OT sin asignar).
 * `work`: las pestañas de trabajo de quien mira (`otWorkTabs`): sólo sus conteos van en naranja.
 */
export function buildOtTabs(
  counts: Record<WorkOrderTab, number>,
  options: { hide?: readonly WorkOrderTab[]; work?: readonly WorkOrderTab[]; all?: { count: number } } = {},
): StageTab[] {
  const tabs: StageTab[] = OT_VISIBLE_TABS.filter((tab) => !options.hide?.includes(tab)).map((tab) => ({
    value: tab,
    label: OT_TAB_LABELS[tab],
    count: counts[tab],
    countTone: options.work?.includes(tab) ? "signal" : undefined,
  }))
  // Con una búsqueda, «Todas» encabeza las pestañas (valor vacío: quita `estado`) y es la activa mientras se ven los resultados (SIM-OT-10).
  return options.all ? [{ value: "", label: "Todas", count: options.all.count }, ...tabs] : tabs
}

/**
 * Las pestañas cuyo trabajo se reparte entre varias personas según la faena (asignar, recibir, dar conformidad): el número de
 * la cola del menú sólo cuenta las que le tocan a quien mira. «Asignadas» y «En taller» son del mecánico asignado y no se reparten.
 */
export const OT_SHARED_QUEUE_TABS = ["solicitada", "trabajo_terminado", "recepcionada"] as const satisfies readonly WorkOrderTab[]

/**
 * La línea bajo las pestañas cuando el número del menú (`queueCount`, la cola personal) es menor que lo que suman las pestañas
 * de trabajo repartidas (`tabsCount`): sin ella el menú dice 6 y las pestañas 11, y nada explica la diferencia (SIM-NAV-1).
 * `null` si coinciden o no hay nada que explicar.
 */
export function queueDifferenceNotice(queueCount: number, tabsCount: number): string | null {
  if (tabsCount <= 0 || queueCount >= tabsCount) return null
  return `Te ${queueCount === 1 ? "toca" : "tocan"} ${queueCount} de ${tabsCount}: el resto es de faenas con su propio responsable.`
}
