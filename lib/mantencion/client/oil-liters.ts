import type { AppHistoryRecord } from "../contracts"
import { nameKey } from "../normalize"

/** Cuántos litros sugeridos se ofrecen por componente: con guantes, más de tres opciones ya es buscar. */
export const FREQUENT_LITERS_MAX = 3

/**
 * Los litros que ESTE equipo ya puso en un componente (Motor, Transmisión…) en sus registros anteriores, para ofrecerlos
 * con un toque en vez de teclearlos (F62): los más repetidos primero y, a igual cantidad, el más reciente. `records` viene
 * del más reciente al más antiguo (`useFleetHistory`). Sin historial del componente no hay sugerencia: nada se inventa.
 * El componente se compara por nombre (el registro guarda el nombre del aceite que tenía al firmarse).
 */
export function frequentLiters(records: readonly AppHistoryRecord[] | null | undefined, component: string, max: number = FREQUENT_LITERS_MAX): number[] {
  const key = nameKey(component)
  const seen = new Map<number, { count: number; first: number }>()
  let order = 0
  for (const record of records ?? []) {
    for (const change of record.oilChanges ?? []) {
      if (change.liters === null || !(change.liters > 0) || nameKey(change.component) !== key) continue
      const known = seen.get(change.liters)
      if (known) known.count += 1
      else seen.set(change.liters, { count: 1, first: order++ })
    }
  }
  return [...seen.entries()]
    .sort(([, a], [, b]) => b.count - a.count || a.first - b.first)
    .slice(0, max)
    .map(([liters]) => liters)
}

/** El valor como se teclea en el campo: «40», «37,5» (coma decimal). */
export function litersText(liters: number): string {
  return String(liters).replace(".", ",")
}
