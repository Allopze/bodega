/**
 * Filtros, orden y paginación de «Registros» (§10), tal como viajan en la URL.
 *
 * Módulo PURO (sin `@/db` ni `next/*`): lo importan la página (servidor), la
 * barra de filtros (cliente) y las exportaciones, para que la lista, los
 * indicadores y el Excel lean EXACTAMENTE los mismos parámetros. Un valor fuera
 * de las listas cerradas se descarta en vez de filtrar por algo que no existe:
 * un filtro inválido que da «cero registros» se lee como «no hay», no como
 * «la URL está mal».
 */

import { isCivilDate } from "@/lib/validation/dates"
import type { SummaryStat } from "@/components/ui/summary-bar"
import { plural } from "@/lib/mantencion/format"

export const RECORD_SORT_KEYS = ["fecha", "folio", "equipo", "faena", "lectura", "alerta"] as const
export type RecordSortKey = (typeof RECORD_SORT_KEYS)[number]
export type SortDirection = "asc" | "desc"

export const RECORD_ALERTS = ["salto", "fuera", "pauta", "hito", "duplicado", "sin_ot"] as const
export type RecordAlertFilter = (typeof RECORD_ALERTS)[number]

export const RECORD_SITUATIONS = ["en_taller", "paso_taller", "no_realizados"] as const
export type RecordSituationFilter = (typeof RECORD_SITUATIONS)[number]

export const RECORD_ALERT_LABEL: Record<RecordAlertFilter, string> = {
  salto: "Salto de lectura",
  fuera: "Fuera de faena",
  pauta: "Salto de hito o intervalo a mano",
  hito: "Hito por confirmar",
  duplicado: "Preventiva duplicada",
  sin_ot: "Registro sin OT",
}

/**
 * La acción que resuelve cada alerta (TB3): la lista nombra lo que hay que hacer y deja el estado en el `title`.
 * El texto coincide con la acción que el detalle del registro ya ofrece para esa misma alerta.
 */
export const RECORD_ALERT_ACTION: Record<RecordAlertFilter, string> = {
  salto: "Revisar lectura",
  fuera: "Confirmar faena",
  pauta: "Revisar pauta",
  hito: "Confirmar hito",
  duplicado: "Revisar duplicado",
  sin_ot: "Asignar OT",
}

/**
 * Desde esta hora de RECEPCIÓN (Chile, UTC-3 en diciembre) un registro de preventiva o correctiva sin OT es «Registro
 * sin OT». Antes no se marca: son registros de antes de la regla. Sin columna propia: se deriva de `work_order_id` nulo
 * y de `received_at`. Desde esta fecha, sólo una cola guardada de la app anterior (sin `appRulesVersion`) puede dejar un
 * registro sin OT: la app nueva exige OT y la web de jefatura también (`createRecord` es el único que inserta).
 */
export const SIN_OT_ALERT_SINCE_ISO = "2026-12-02T00:00:00-03:00"

/** Un registro (ya leído) es «Registro sin OT». La misma regla que `withoutWorkOrderSql` (records-query.ts). */
export function isWithoutWorkOrderAlert(record: { kind: string; status: string; workOrderId: string | null; receivedAt: string }): boolean {
  return record.status === "vigente"
    && (record.kind === "P" || record.kind === "C")
    && !record.workOrderId
    && new Date(record.receivedAt).getTime() >= new Date(SIN_OT_ALERT_SINCE_ISO).getTime()
}

/**
 * Las alertas de una fila de la lista (`RecordListRow.alerts`) con el filtro que les corresponde: la columna «Alerta»
 * las nombra con el mismo rótulo que el filtro de «Más filtros», así la lista y el filtro hablan igual.
 */
export const RECORD_ROW_ALERTS = [
  ["jump", "salto"],
  ["outOfWorksite", "fuera"],
  ["manualSchedule", "pauta"],
  ["milestoneToConfirm", "hito"],
  ["duplicate", "duplicado"],
  ["withoutWorkOrder", "sin_ot"],
] as const satisfies ReadonlyArray<readonly [string, RecordAlertFilter]>

export const RECORD_SITUATION_LABEL: Record<RecordSituationFilter, string> = {
  en_taller: "Equipo aún en taller",
  paso_taller: "Pasó por taller",
  no_realizados: "Con ítems no realizados",
}

/**
 * Regla 8: diferencia máxima, en horas, entre el sello (o la firma) y la recepción
 * antes de advertirlo en el detalle. Vive aquí, en un módulo puro, porque lo leen
 * el servicio del detalle y las etiquetas de alerta (que también corren en el PDF).
 */
export const STAMP_GAP_LIMIT_HOURS = 72

/** Registros por página. Misma constante para la consulta y para el paginador. */
export const RECORDS_PAGE_SIZE = 25

/** La regla vive en `lib/mantencion/normalize.ts` (módulo puro, también lo usa el Historial). */
export { compactSearchKey } from "@/lib/mantencion/normalize"

export interface RecordFilters {
  worksiteId?: string
  kind?: "P" | "C"
  /**
   * Lo que se escribió en el buscador: folio, código o patente (texto parcial, sin importar mayúsculas, guiones ni
   * espacios). Viaja en la URL como `equipo` por compatibilidad con los enlaces que ya existen.
   */
  equipment?: string
  /** Quién hizo el trabajo: `u:<userId>` (mecánico) o `w:<workshopId>` (taller externo). */
  executor?: string
  /** Quién registró en el sistema (id de usuario). */
  registeredBy?: string
  /** Fecha del trabajo, `YYYY-MM-DD`, ambos extremos incluidos. */
  from?: string
  to?: string
  status?: "vigente" | "anulado"
  review?: "pendiente" | "observado" | "revisado"
  alert?: RecordAlertFilter
  situation?: RecordSituationFilter
}

export interface RecordListQuery {
  filters: RecordFilters
  sort: RecordSortKey
  dir: SortDirection
  page: number
}

export type RawSearchParams = Record<string, string | string[] | undefined>

const EXECUTOR = /^(u|w):[\w-]{1,64}$/

function one(raw: RawSearchParams, key: string): string {
  const value = raw[key]
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function oneOf<T extends string>(value: string, allowed: readonly T[]): T | undefined {
  return (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

export function parseRecordFilters(raw: RawSearchParams): RecordFilters {
  const filters: RecordFilters = {}
  const worksite = one(raw, "faena")
  if (worksite && worksite.length <= 64) filters.worksiteId = worksite
  const kind = oneOf(one(raw, "tipo"), ["P", "C"] as const)
  if (kind) filters.kind = kind
  const equipment = one(raw, "equipo").slice(0, 60)
  if (equipment) filters.equipment = equipment
  const executor = one(raw, "hecho")
  if (EXECUTOR.test(executor)) filters.executor = executor
  const registeredBy = one(raw, "registro")
  if (registeredBy && registeredBy.length <= 64) filters.registeredBy = registeredBy
  const from = one(raw, "desde")
  if (isCivilDate(from)) filters.from = from
  const to = one(raw, "hasta")
  if (isCivilDate(to)) filters.to = to
  const status = oneOf(one(raw, "estado"), ["vigente", "anulado"] as const)
  if (status) filters.status = status
  const review = oneOf(one(raw, "revision"), ["pendiente", "observado", "revisado"] as const)
  if (review) filters.review = review
  const alert = oneOf(one(raw, "alerta"), RECORD_ALERTS)
  if (alert) filters.alert = alert
  const situation = oneOf(one(raw, "situacion"), RECORD_SITUATIONS)
  if (situation) filters.situation = situation
  return filters
}

/**
 * El orden de la lista cuando nadie eligió uno. «Por revisar» es una cola de trabajo: primero lo que tiene alguna
 * alerta y, dentro de cada grupo, lo más reciente (`alerta`). El resto de las pestañas, por fecha. El orden que se
 * elige en las cabeceras manda sobre éste (viaja en `orden`).
 */
export function defaultRecordSort(filters: Pick<RecordFilters, "review">): RecordSortKey {
  return filters.review === "pendiente" ? "alerta" : "fecha"
}

/** La fecha parte de lo más reciente y la alerta, de lo que la tiene; el resto de las columnas, de la A a la Z. */
export function defaultRecordDir(sort: RecordSortKey): SortDirection {
  return sort === "fecha" || sort === "alerta" ? "desc" : "asc"
}

export function parseRecordQuery(raw: RawSearchParams): RecordListQuery {
  const filters = parseRecordFilters(raw)
  const sort = oneOf(one(raw, "orden"), RECORD_SORT_KEYS) ?? defaultRecordSort(filters)
  const dirRaw = oneOf(one(raw, "dir"), ["asc", "desc"] as const)
  const dir: SortDirection = dirRaw ?? defaultRecordDir(sort)
  const page = Number.parseInt(one(raw, "page"), 10)
  return { filters, sort, dir, page: Number.isFinite(page) && page > 0 ? page : 1 }
}

/** Filtros → parámetros de URL (la inversa de `parseRecordFilters`). */
export function recordFiltersToParams(filters: RecordFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.worksiteId) params.set("faena", filters.worksiteId)
  if (filters.kind) params.set("tipo", filters.kind)
  if (filters.equipment) params.set("equipo", filters.equipment)
  if (filters.executor) params.set("hecho", filters.executor)
  if (filters.registeredBy) params.set("registro", filters.registeredBy)
  if (filters.from) params.set("desde", filters.from)
  if (filters.to) params.set("hasta", filters.to)
  if (filters.status) params.set("estado", filters.status)
  if (filters.review) params.set("revision", filters.review)
  if (filters.alert) params.set("alerta", filters.alert)
  if (filters.situation) params.set("situacion", filters.situation)
  return params
}

/**
 * Cuántos filtros de «Más filtros» están activos (el contador del botón). La
 * revisión no cuenta: tiene sus pestañas sobre la tabla y una dimensión se
 * representa una sola vez (regla A5).
 */
export function advancedFilterCount(filters: RecordFilters): number {
  return [filters.registeredBy, filters.status, filters.alert, filters.situation].filter(Boolean).length
}

export function hasRecordFilters(filters: RecordFilters): boolean {
  return Object.values(filters).some(Boolean)
}

/**
 * Los parámetros que escribe la barra de filtros: «Limpiar filtros» los quita todos.
 * No incluye `revision` (tiene sus pestañas) ni el orden: limpiar filtros no cambia
 * la pestaña en la que se está ni cómo se ordena la lista.
 */
export const RECORD_FILTER_PARAMS = ["faena", "tipo", "equipo", "hecho", "registro", "desde", "hasta", "estado", "alerta", "situacion"] as const

/** Las pestañas de revisión sobre la tabla (parámetro `revision`; sin parámetro = «Todos»). */
export const RECORD_REVIEW_TABS = ["pendiente", "observado", "revisado"] as const

/**
 * La lista tal como está en pantalla, en forma de parámetros de URL: filtros,
 * orden y sentido, sin la página. Lo omitido es lo que la lista ya haría por
 * omisión, así que la misma lista siempre produce el mismo texto.
 */
export function recordQueryToParams(query: Pick<RecordListQuery, "filters" | "sort" | "dir">): URLSearchParams {
  const params = recordFiltersToParams(query.filters)
  if (query.sort !== defaultRecordSort(query.filters)) params.set("orden", query.sort)
  if (query.dir !== defaultRecordDir(query.sort)) params.set("dir", query.dir)
  return params
}

/** Parámetro del detalle que recuerda de qué lista viene (`?lista=<parámetros de la lista>`). */
export const RECORD_LIST_PARAM = "lista"

const LIST_PATH = "/mantencion/registros"

/**
 * Enlace al detalle de un registro conservando la lista de la que se viene. La
 * lista sin filtros también viaja (`?lista=` vacío): lo que importa es que el
 * detalle sepa que se llegó desde ella para ofrecer anterior y siguiente.
 */
export function recordDetailHref(id: string, listQuery: string | null): string {
  const base = `${LIST_PATH}/${encodeURIComponent(id)}`
  return listQuery === null ? base : `${base}?${RECORD_LIST_PARAM}=${encodeURIComponent(listQuery)}`
}

/**
 * «Crear registro corregido»: la app del mecánico con el registro que se corrige y, si lo tiene, la OT a la que
 * daba el trabajo (`?corregir=<registro>&ot=<OT>`). Sin la OT, el borrador no ofrece «Disponibles para esta OT» ni
 * queda enlazado (UI-APP-11).
 */
export function correctionHref(recordId: string, workOrderId: string | null): string {
  const params = new URLSearchParams({ corregir: recordId })
  if (workOrderId) params.set("ot", workOrderId)
  return `/m/mantencion?${params.toString()}`
}

/**
 * Lee `?lista=` del detalle. `null` = se llegó al detalle por otro camino (sin
 * lista). La consulta se vuelve a interpretar con el mismo `parseRecordQuery`
 * de la lista: un valor inventado no filtra por algo que no existe, y el
 * alcance del usuario lo pone el servicio, no esta URL.
 */
export function parseRecordListContext(raw: RawSearchParams): { query: RecordListQuery; listQuery: string } | null {
  const value = raw[RECORD_LIST_PARAM]
  const text = (Array.isArray(value) ? value[0] : value)
  if (text === undefined) return null
  const parsed = new URLSearchParams(text.slice(0, 600))
  const query = parseRecordQuery(Object.fromEntries(parsed.entries()))
  // Se vuelve a escribir desde lo ya interpretado: lo que no se entiende no se reenvía.
  return { query, listQuery: recordQueryToParams(query).toString() }
}

/** La lista con sus filtros, en la página que corresponde a la posición del registro. */
/** Lo que la tira de indicadores de Registros toma de `loadRecordIndicators`. */
export interface RecordStatsInput {
  workshopEquipment: number
  workshopStale: number
  notDoneItems: number
  notDoneRecords: number
}

/**
 * La tira de indicadores de Registros. Sus cifras salen de los indicadores SIN la pestaña de revisión (UI-REG-13), así
 * que cada enlace abre la lista en «Todos» con la misma consulta: si no, la lista recortada por «Por revisar» no
 * coincidiría con la cifra. Un indicador en cero no se dibuja.
 */
export function recordIndicatorStats(indicators: RecordStatsInput, current: Record<string, string>): SummaryStat[] {
  const hrefWith = (overrides: Record<string, string>): string => {
    const params = new URLSearchParams(current)
    params.delete("page")
    for (const [key, value] of Object.entries(overrides)) params.set(key, value)
    return `${LIST_PATH}?${params.toString()}`
  }
  const stats: SummaryStat[] = []
  if (indicators.workshopEquipment > 0) {
    stats.push({
      key: "workshop",
      // Sólo los de una correctiva de esta lista: «Equipos en taller» a secas es la cifra del Panel, que suma
      // también los que están por una OT, y las dos se leían como el mismo número que no cuadraba.
      label: "Equipos en taller por correctiva",
      value: indicators.workshopEquipment,
      tone: indicators.workshopStale > 0 ? "signal" : undefined,
      secondary: indicators.workshopStale > 0 ? `${plural(indicators.workshopStale, "sin actualizar", "sin actualizar")} hace más de 2 días` : "Todos con estado al día",
      href: hrefWith({ tipo: "C", situacion: "en_taller", estado: "vigente", revision: "todos" }),
    })
  }
  if (indicators.notDoneItems > 0) {
    stats.push({
      key: "not-done",
      label: "Ítems no realizados",
      value: indicators.notDoneItems,
      tone: "signal",
      secondary: `En ${plural(indicators.notDoneRecords, "preventiva", "preventivas")}`,
      href: hrefWith({ tipo: "P", situacion: "no_realizados", estado: "vigente", revision: "todos" }),
    })
  }
  return stats
}

export function recordListHref(listQuery: string, position?: number | null): string {
  const params = new URLSearchParams(listQuery)
  // «Todos» no es un filtro, así que no viaja en `recordFiltersToParams`: sin pestaña explícita, la lista caería en
  // la pestaña por defecto de quien revisa («Por revisar») y perdería la que se dejó (UI-REG-1).
  if (!params.has("revision")) params.set("revision", "todos")
  const page = position && position > 0 ? Math.ceil(position / RECORDS_PAGE_SIZE) : 1
  if (page > 1) params.set("page", String(page))
  const query = params.toString()
  return query ? `${LIST_PATH}?${query}` : LIST_PATH
}
