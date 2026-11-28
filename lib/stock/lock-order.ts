/**
 * Orden global de bloqueo de las filas de stock (ADR 0001, NP-3).
 *
 * Las filas (faena, producto) de `worksite_stock` se bloquean por `product_id` en
 * un único orden para todos los caminos: en SQL con `COLLATE "C"` y en JS con
 * unidades de código. La collation de la base (en_US en el contenedor) ignora
 * «-» y «_» al primer nivel, así que un `ORDER BY` sin collation y un `.sort()`
 * de JS no coinciden y dos transacciones que tocan el mismo par de productos
 * pueden bloquearse en cruz (40P01).
 *
 * Quien ordene filas de stock por producto usa `compareLockKeys` o
 * `sortLockKeys` y, en SQL, `lockKeyOrder(column)`. No usar `localeCompare`.
 */

import { sql, type SQL, type SQLWrapper } from "drizzle-orm"

/** Comparador en unidades de código: el mismo orden que `COLLATE "C"` (bytes UTF-8, sin collation). */
export function compareLockKeys(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/** Ids sin repetir, ordenados para bloquear. No muta la entrada. */
export function sortLockKeys(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort(compareLockKeys)
}

/** La misma clave en SQL: `ORDER BY` de la columna en `COLLATE "C"`, sin depender de la collation de la base. */
export function lockKeyOrder(column: SQLWrapper): SQL {
  return sql`${column} COLLATE "C"`
}
