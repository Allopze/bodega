import { plural } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import { formatQty } from "@/lib/utils"
import { first, type Raw } from "./filters"

/**
 * La unidad con que abre Planificación cuando la URL no trae `unidad` (crítica 2026-12-01, tercera tanda, R1). Abría
 * siempre en kilómetros: con 14 equipos y «Vencidas 0», mientras los 114 equipos por horas (7 vencidas) quedaban detrás
 * de un segmento sin cifras. Módulo PURO (sin base de datos): lo usan la página, la barra de filtros y las pruebas.
 */

/** Equipos activos de una unidad y cuántos de ellos están vencidos (`remaining ≤ 0`, la regla de la tira de cifras). */
export interface PlanningUnitCount {
  total: number
  overdue: number
}

export type PlanningUnitCounts = Record<MantUnit, PlanningUnitCount>

/**
 * Qué unidad abre cuando nadie eligió una: la que tiene equipos vencidos; si las dos los tienen o ninguna, la que tiene
 * más equipos. Un empate queda en kilómetros, lo de siempre. Una función pura: la misma flota da siempre la misma unidad.
 */
export function pickPlanningUnit(counts: PlanningUnitCounts): MantUnit {
  const kmDue = counts.km.overdue > 0
  const hoursDue = counts.h.overdue > 0
  if (kmDue !== hoursDue) return kmDue ? "km" : "h"
  return counts.h.total > counts.km.total ? "h" : "km"
}

/** `unidad=km|h` en la URL. Cualquier otro valor (o ninguno) deja que la pestaña elija. */
export function hasExplicitUnit(raw: Raw): boolean {
  const value = first(raw, "unidad")
  return value === "km" || value === "h"
}

/**
 * La misma URL con la unidad elegida: es el destino al que la página redirige cuando Planificación se abre sin unidad,
 * para que la unidad que se ve quede escrita y no cambie sola al tocar la faena o un filtro. El resto de los
 * parámetros se conserva tal cual, en el mismo orden.
 */
export function withUnitHref(pathname: string, raw: Raw, unit: MantUnit): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    if (key === "unidad") continue
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item)
  }
  params.set("unidad", unit)
  return `${pathname}?${params.toString()}`
}

/**
 * Cuenta los equipos de cada unidad y los vencidos. Un equipo sin unidad (su tipo no mide) no entra en ninguna: no
 * aparece en Planificación. Recibe sólo lo que necesita de una fila de la flota.
 */
export function countPlanningUnits(rows: ReadonlyArray<{ unit: MantUnit | null; status: { remaining: number | null } }>): PlanningUnitCounts {
  const counts: PlanningUnitCounts = { km: { total: 0, overdue: 0 }, h: { total: 0, overdue: 0 } }
  for (const row of rows) {
    if (!row.unit) continue
    counts[row.unit].total += 1
    if (row.status.remaining != null && row.status.remaining <= 0) counts[row.unit].overdue += 1
  }
  return counts
}

/**
 * El segmento de la unidad con lo que hay detrás: «Kilómetros · 14», «Horas · 114 · 7 vencidas». Las vencidas van en
 * palabras (nunca sólo en color) y sólo cuando las hay.
 */
export function unitSegmentLabel(name: string, count: PlanningUnitCount | undefined): string {
  if (!count) return name
  const overdue = count.overdue > 0 ? ` · ${plural(count.overdue, "vencida", "vencidas")}` : ""
  return `${name} · ${formatQty(count.total)}${overdue}`
}
