import { addDaysToPlainDate, trailingDaysRange } from "@/lib/utils"
import type { MantUnit } from "@/lib/mantencion/types"
import { multiValue, type Raw } from "./filters"
import type { FilterChip, LookerTab, PlanningState } from "./types"

/**
 * Enlaces del tablero Looker: el clic de un filtro cruzado, quitar un chip, «Borrar filtros», cambiar de
 * pestaña o de unidad, la tira de estados y los atajos de fecha de Planificación, y abrir o cerrar la ficha
 * de Preventivo. Módulo PURO (lo usan el servidor y el cliente).
 */

function hrefOf(pathname: string, params: URLSearchParams): string {
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

function copy(current: URLSearchParams): URLSearchParams {
  return new URLSearchParams(Array.from(current.entries()))
}

/* ── Filtro cruzado ──────────────────────────────────────────────────────── */

export interface CrossFilterAction {
  /** Parámetros que se fijan al activar el filtro. */
  values: Record<string, string>
  /** `true` = el clic quita el filtro. */
  active: boolean
  /** Parámetros que se quitan siempre (las alternativas de nivel equipo). */
  clear?: string[]
}

export function crossFilterActive(params: URLSearchParams, values: Record<string, string>): boolean {
  return Object.entries(values).every(([key, value]) => params.get(key) === value)
}

export function buildCrossFilterHref(pathname: string, current: URLSearchParams, action: CrossFilterAction): string {
  const params = copy(current)
  const toggle = { ...action.values }
  if (action.active) {
    for (const key of Object.keys(toggle)) params.delete(key)
  } else {
    for (const [key, value] of Object.entries(toggle)) params.set(key, value)
  }
  for (const key of action.clear ?? []) params.delete(key)
  params.delete("page")
  return hrefOf(pathname, params)
}

export function equipmentAction(equipmentId: string, active: boolean): CrossFilterAction {
  return { values: { x_equipo: equipmentId }, active, clear: ["x_ot", "x_check"] }
}

export function workAction(workId: string, active: boolean): CrossFilterAction {
  return { values: { x_ot: workId }, active, clear: ["x_equipo", "x_check"] }
}

export function checkAction(checkId: string, active: boolean): CrossFilterAction {
  return { values: { x_check: checkId }, active, clear: ["x_equipo", "x_ot"] }
}

export function conductorAction(label: string, active: boolean): CrossFilterAction {
  // La URL guarda el nombre legible: el `nameKey` se deriva al resolver y el chip
  // muestra «Conductor: CID SOTO NORA DEL C.», no la clave en minúsculas.
  return { values: { x_conductor: label }, active }
}

export function monthAction(key: string, active: boolean): CrossFilterAction {
  return { values: { x_mes: key }, active }
}

export function worksiteAction(worksiteId: string, active: boolean): CrossFilterAction {
  return { values: { x_faena: worksiteId }, active }
}

export function mechanicAction(worksiteId: string, mechanicLabel: string, active: boolean): CrossFilterAction {
  return { values: { x_faena: worksiteId, x_mecanico: mechanicLabel }, active }
}

/* ── Chips y «Borrar filtros» ────────────────────────────────────────────── */

/** Parámetros que un chip quita junto con el suyo: el rango de Planificación es un solo filtro. */
const CHIP_COMPANIONS: Record<string, string[]> = {
  fecha_hasta: ["fecha_desde", "fecha"],
  fecha_desde: ["fecha_hasta", "fecha"],
}

/** Href para quitar un chip: los filtros múltiples quitan sólo su valor. */
export function removeChipHref(pathname: string, current: URLSearchParams, chip: FilterChip): string {
  const params = copy(current)
  if (["faena", "equipo", "frecuencia"].includes(chip.param)) {
    const values = multiValue(Object.fromEntries(params.entries()), chip.param).filter((value) => value !== chip.value)
    if (values.length) params.set(chip.param, values.join(","))
    else params.delete(chip.param)
  } else {
    params.delete(chip.param)
    for (const key of CHIP_COMPANIONS[chip.param] ?? []) params.delete(key)
  }
  params.delete("page")
  return hrefOf(pathname, params)
}

/**
 * «Borrar filtros»: quedan la pestaña y la unidad (que no es un filtro sino la vista de la pestaña). En Planificación la
 * unidad va SIEMPRE escrita, también en kilómetros: sin `unidad` esa pestaña elige sola la que tiene vencidas
 * (`pickPlanningUnit`), y «Borrar filtros» no puede cambiarte de unidad.
 */
export function clearFiltersHref(pathname: string, tab: LookerTab, unit: MantUnit = "km"): string {
  if (tab === "hoy") return pathname
  const params = new URLSearchParams({ pestana: tab })
  if (unit === "h" || tab === "planificacion") params.set("unidad", unit)
  return hrefOf(pathname, params)
}

/* ── Pestañas y unidad ───────────────────────────────────────────────────── */

/**
 * Parámetros que viajan al cambiar de pestaña: la unidad, el período, la faena y el equipo son el contexto del Panel
 * entero (los mismos nombres en todas las pestañas, y «Hoy» los lee igual). Todo lo demás pertenece a la pestaña que
 * se deja: la frecuencia, los filtros cruzados `x_*`, la página, el estado y las fechas de Planificación y la ficha.
 * El equipo viaja desde UI-PAN-12: antes se perdía al abrir otra pestaña, sin aviso. «Hoy» lee una sola faena y un solo
 * equipo (SIM-PAN-5): al ir a «Hoy» sólo viaja el primero de cada uno.
 */
export const TAB_CARRY_PARAMS = ["unidad", "desde", "hasta", "faena", "equipo"] as const

/**
 * Enlace a una pestaña del Panel. `current` son los parámetros de la URL donde se está: de ellos sólo se conservan
 * los de `TAB_CARRY_PARAMS`. Sin `current` lleva sólo `pestana` (la pestaña «Hoy» es la página sin parámetro).
 */
export function tabHref(pathname: string, tab: LookerTab, current: Raw = {}): string {
  const params = new URLSearchParams()
  if (tab !== "hoy") params.set("pestana", tab)
  for (const key of TAB_CARRY_PARAMS) {
    const value = current[key]
    const list = Array.isArray(value) ? value : value === undefined ? [] : [value]
    // «Hoy» es de selección única en faena y equipo: la primera elegida (los valores van repetidos o separados por coma).
    if (tab === "hoy" && (key === "faena" || key === "equipo")) {
      const [firstValue] = multiValue(current, key)
      if (firstValue) params.append(key, firstValue)
      continue
    }
    for (const item of list) {
      if (item.trim() === "") continue
      // La unidad que está en la URL es una elección y viaja entera, también kilómetros: Planificación, sin unidad, abre en la que
      // tiene vencidas, y quien eligió kilómetros no puede perderlos al ir a otra pestaña y volver. Un valor inválido no viaja.
      if (key === "unidad" && item !== "h" && item !== "km") continue
      params.append(key, item)
    }
  }
  return hrefOf(pathname, params)
}

/**
 * Parámetros que se sueltan al cambiar la unidad: todo lo que nombra un equipo (los de una unidad no existen en la
 * otra), sus frecuencias, el estado de Planificación, la ficha y la página.
 */
export const UNIT_DROP_PARAMS = ["equipo", "frecuencia", "x_equipo", "x_ot", "x_check", "estado", "ficha", "pauta", "page"] as const

export function unitHref(pathname: string, current: URLSearchParams, unit: MantUnit): string {
  const params = copy(current)
  for (const key of UNIT_DROP_PARAMS) params.delete(key)
  // En Planificación, kilómetros también se escribe: sin `unidad` la pestaña abre en la que tiene vencidas, que puede ser horas.
  if (unit === "h" || params.get("pestana") === "planificacion") params.set("unidad", unit)
  else params.delete("unidad")
  return hrefOf(pathname, params)
}

/* ── Planificación ───────────────────────────────────────────────────────── */

/** La otra unidad con el MISMO estado: el enlace del aviso «también hay N en horas» (lo demás se suelta como en `unitHref`). */
export function unitStateHref(pathname: string, current: URLSearchParams, unit: MantUnit, state: PlanningState): string {
  const params = copy(current)
  for (const key of UNIT_DROP_PARAMS) params.delete(key)
  params.set("unidad", unit)
  params.set("estado", state)
  return hrefOf(pathname, params)
}

/** Clic en una cifra de la tira: fija el estado; un segundo clic sobre la vigente lo quita. `null` = «Equipos controlados». */
export function planningStateHref(pathname: string, current: URLSearchParams, state: PlanningState | null): string {
  const params = copy(current)
  if (state === null || params.get("estado") === state) params.delete("estado")
  else params.set("estado", state)
  params.delete("page")
  return hrefOf(pathname, params)
}

/** Atajos de la próxima mantención. Fijan sólo el término, sin `fecha_desde`, para que entren las vencidas. */
export const DATE_SHORTCUT_DAYS = [7, 30, 90] as const

export function dateShortcutTo(today: string, days: number): string {
  return addDaysToPlainDate(today, days)
}

/** El atajo vigente: `fecha=proxima`, sin inicio y con el término en hoy + N. */
export function activeDateShortcut(current: URLSearchParams, today: string): number | null {
  if (current.get("fecha") === "ultima" || current.get("fecha_desde")) return null
  const to = current.get("fecha_hasta")
  return DATE_SHORTCUT_DAYS.find((days) => dateShortcutTo(today, days) === to) ?? null
}

/** `active`: si se ve marcado, y entonces el clic lo quita. */
export function dateShortcutHref(
  pathname: string, current: URLSearchParams, today: string, days: number, active = activeDateShortcut(current, today) === days,
): string {
  const params = copy(current)
  params.delete("fecha")
  params.delete("fecha_desde")
  if (active) params.delete("fecha_hasta")
  else params.set("fecha_hasta", dateShortcutTo(today, days))
  params.delete("page")
  return hrefOf(pathname, params)
}

/** Cambiar qué fecha filtra: el rango anterior pertenece a la otra fecha y se suelta. */
export function dateFieldHref(pathname: string, current: URLSearchParams, field: "proxima" | "ultima"): string {
  const params = copy(current)
  params.delete("fecha_desde")
  params.delete("fecha_hasta")
  if (field === "ultima") params.set("fecha", "ultima")
  else params.delete("fecha")
  params.delete("page")
  return hrefOf(pathname, params)
}

/* ── Ficha de Preventivo ─────────────────────────────────────────────────── */

/** Abre la ficha de un equipo (y, si se pide, en una pauta). Conserva los filtros: cerrar vuelve a la misma vista. */
export function sheetHref(pathname: string, current: URLSearchParams, vehicleId: string, checkId?: string | null): string {
  const params = copy(current)
  params.set("ficha", vehicleId)
  if (checkId) params.set("pauta", checkId)
  else params.delete("pauta")
  return hrefOf(pathname, params)
}

export function closeSheetHref(pathname: string, current: URLSearchParams): string {
  const params = copy(current)
  params.delete("ficha")
  params.delete("pauta")
  return hrefOf(pathname, params)
}

/* ── Estado vacío por período: ver un rango más amplio ───────────────────── */

/** Ventanas que ofrece un vacío por período, de la más corta a la más larga: los atajos de 30 y 90 días del control. */
export const WIDER_PERIOD_DAYS = [30, 90] as const

/**
 * La acción de un estado vacío *por período* del Panel (crítica 2026-12-01, R2): «Ver últimos 30 días» si el período
 * vigente no los cubre; si ya los cubre, «Ver últimos 90 días»; si cubre ambos, `null` (otro rango no va a llenar la
 * celda: queda «Borrar filtros»). Conserva la pestaña, la unidad, la faena, el equipo y los demás filtros; suelta la
 * página y el mes elegido con un clic (`x_mes`), que podría quedar fuera del rango nuevo. Las ventanas son las de
 * `trailingDaysRange`, la definición de los atajos del control: al llegar, el control marca el atajo.
 */
export function widerPeriodAction(
  pathname: string,
  current: URLSearchParams,
  requested: { from: string; to: string },
  today: string,
): { label: string; href: string } | null {
  for (const days of WIDER_PERIOD_DAYS) {
    const window = trailingDaysRange(days, today)
    if (requested.from <= window.from && requested.to >= window.to) continue
    const params = copy(current)
    params.set("desde", window.from)
    params.set("hasta", window.to)
    params.delete("page")
    params.delete("x_mes")
    return { label: `Ver últimos ${days} días`, href: hrefOf(pathname, params) }
  }
  return null
}
