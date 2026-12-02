import type { MantEquipmentFeature } from "./features"
import type { MantChecklistItem, MantScheduleSnapshot, MantSuggestion } from "./types"

/**
 * Pautas (reglas 4, 5 y 15).
 */

/**
 * Regla 4 (servicio de un punto): con el punto `p` (un múltiplo de la base) se elige el MAYOR
 * intervalo que divide exacto a `p`; si ninguno lo divide, la base. 5.400 h en maquinaria
 * (300/600/900/1.200) → 900 h.
 *
 * Pauta cíclica (`cyclic`, 2026-11-26): el ciclo es el mayor intervalo y la secuencia vuelve al
 * primero al cerrarlo. El punto se lleva al ciclo (`punto mod ciclo`, 0 = el ciclo completo) y se
 * elige el intervalo igual a esa posición: 1.500 h → 300 y 1.800 h → 600 en 300/600/900/1.200;
 * 160.000 km → 40.000 en 40/80/120 mil. Con intervalos b, 2b … nb es la fórmula
 * `((punto / b − 1) mod n) + 1`. Si la posición no coincide con un intervalo (pauta editada con
 * saltos irregulares) se aplica la regla 4 sobre esa posición.
 *
 * Recibe un PUNTO, no una lectura: el hito de una preventiva es un dato que se guarda
 * (`lib/mantencion/milestones.ts`), nunca se deduce de la lectura redondeada.
 */
export function serviceOfPoint(intervals: readonly number[], point: number, cyclic = false): { index: number; intervalValue: number } {
  if (intervals.length === 0) throw new Error("La pauta no tiene intervalos")
  const sorted = [...intervals].sort((a, b) => a - b)
  const base = sorted[0]!
  if (cyclic) {
    const cycle = sorted[sorted.length - 1]!
    const position = point % cycle === 0 ? cycle : point % cycle
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i] === position) return { index: i, intervalValue: position }
    }
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (position % sorted[i]! === 0) return { index: i, intervalValue: sorted[i]! }
    }
    return { index: 0, intervalValue: base }
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const value = sorted[i]!
    if (point % value === 0) return { index: i, intervalValue: value }
  }
  return { index: 0, intervalValue: base }
}

/**
 * LEGADO (UI-PAN-6, 2026-11-30): el punto es la lectura redondeada al múltiplo más cercano de la
 * base, y de ahí sale el intervalo. Así se deducía antes qué hito se había hecho, y falla en las
 * dos direcciones (más de medio intervalo tarde sube un hito; más de medio adelantado baja uno).
 *
 * Sólo se conserva para lo que no tiene cadena de hitos que consultar: la sugerencia del ANCLA
 * (primera preventiva sin anterior), los payloads de teléfonos con la app vieja, el backfill y el
 * estado marcado «por confirmar». Una regla de ESLint (`no-restricted-imports`) y una prueba
 * arquitectónica de `schedule.test.ts` impiden importarla desde cualquier otro archivo.
 */
export function legacyPointForReading(intervals: readonly number[], reading: number, cyclic = false): MantSuggestion {
  if (intervals.length === 0) throw new Error("La pauta no tiene intervalos")
  const base = baseInterval(intervals)
  const point = Math.max(base, Math.round(reading / base) * base)
  return { ...serviceOfPoint(intervals, point, cyclic), point }
}

export function baseInterval(intervals: readonly number[]): number {
  return Math.min(...intervals)
}

/**
 * Regla 5: los ítems activos que aplican en el intervalo elegido, con la regla
 * por marca del equipo aplicada (X oculta, W avisa). Una marca sin reglas en la
 * pauta aplica todo. La marca llega como id del catálogo cerrado: nunca se
 * compara texto libre.
 *
 * Condición por característica (matrices de pautas, 2026-12): un ítem con `requires` no vacío aplica sólo si el equipo
 * tiene ALGUNA de esas características. `features` es la lista con que se arma el checklist (la del equipo, o la congelada
 * en el borrador o en el registro): por eso es obligatoria, para que ningún llamador la olvide y deje fuera puntos sin aviso.
 * Un ítem lleva su detalle (`detail`) y la nota de la marca (`brandNote`); un snapshot anterior a 2026-12 no los trae y
 * da `null`.
 */
export function checklistFor(
  schedule: MantScheduleSnapshot,
  intervalValue: number,
  brandId: string | null,
  features: readonly MantEquipmentFeature[],
): MantChecklistItem[] {
  const column = schedule.intervals.indexOf(intervalValue)
  if (column < 0) return []
  const rules = new Map<string, { value: string; note: string | null }>()
  if (brandId) {
    for (const rule of schedule.brandRules) {
      if (rule.brandId === brandId) rules.set(rule.itemKey, { value: rule.value, note: rule.note || null })
    }
  }
  const owned = new Set<string>(features)
  const items: MantChecklistItem[] = []
  for (const group of schedule.groups) {
    for (const item of group.items) {
      if (!item.applies[column]) continue
      if (item.requires?.length && !item.requires.some((feature) => owned.has(feature))) continue
      const rule = rules.get(item.key)
      const value = rule?.value ?? "A"
      if (value === "X") continue
      items.push({
        key: item.key,
        name: item.name,
        group: group.name,
        manufacturerWarning: value === "W",
        detail: item.detail || null,
        brandNote: rule?.note ?? null,
      })
    }
  }
  return items
}

/** Agrupa una lista plana conservando el orden de aparición de los sistemas. */
export function groupChecklist(items: readonly MantChecklistItem[]): Array<{ group: string; items: MantChecklistItem[] }> {
  const groups: Array<{ group: string; items: MantChecklistItem[] }> = []
  const index = new Map<string, number>()
  for (const item of items) {
    let at = index.get(item.group)
    if (at === undefined) {
      at = groups.length
      index.set(item.group, at)
      groups.push({ group: item.group, items: [] })
    }
    groups[at]!.items.push(item)
  }
  return groups
}

/**
 * Regla 15: un intervalo nuevo hereda la columna del MAYOR intervalo existente
 * que lo divide exacto; si ninguno lo divide, la del intervalo base. Devuelve el
 * valor del intervalo del que hereda.
 */
export function inheritedIntervalFor(existing: readonly number[], newValue: number): number {
  if (existing.length === 0) throw new Error("La pauta no tiene intervalos de los que heredar")
  const sorted = [...existing].sort((a, b) => a - b)
  for (let i = sorted.length - 1; i >= 0; i--) {
    const value = sorted[i]!
    if (value !== newValue && newValue % value === 0) return value
  }
  return sorted[0]!
}

/**
 * Valida un conjunto de resultados contra el checklist de la versión usada:
 * mismos ítems, un valor por ítem y motivo de 3+ caracteres en cada «No
 * realizado». Devuelve el primer problema en lenguaje del mecánico.
 */
export function checkItemResults(
  checklist: readonly MantChecklistItem[],
  results: ReadonlyArray<{ itemKey: string; value: string; reason?: string | null }>,
): { ok: true } | { ok: false; message: string } {
  const byKey = new Map(results.map((result) => [result.itemKey, result]))
  if (byKey.size !== results.length) return { ok: false, message: "Hay ítems repetidos en la pauta." }
  for (const item of checklist) {
    const result = byKey.get(item.key)
    if (!result) return { ok: false, message: `Falta marcar «${item.name}» (${item.group}).` }
    if (!["R", "NR", "NA"].includes(result.value)) return { ok: false, message: `Valor inválido en «${item.name}».` }
    if (result.value === "NR" && (result.reason ?? "").trim().length < 3) {
      return { ok: false, message: `Falta el motivo de «${item.name}» (no realizado).` }
    }
  }
  const expected = new Set(checklist.map((item) => item.key))
  const extra = results.find((result) => !expected.has(result.itemKey))
  if (extra) return { ok: false, message: "La pauta enviada no corresponde a la versión usada." }
  return { ok: true }
}
