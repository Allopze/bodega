import { sql } from "drizzle-orm"
import type { DB } from "@/db"
import { generateCode } from "@/lib/id"

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0]

/** El driver postgres.js devuelve un array y el de PGlite `{ rows }`. */
function driverRows<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows?: T[] }).rows) ?? []
}

/**
 * Siguiente folio de Prevención sin huecos (INC-25): incrementa
 * `prevention_folio_counters` dentro de la transacción del alta. Si el alta se
 * revierte, el número vuelve a quedar libre. Dos altas simultáneas del mismo
 * prefijo y año se serializan en la fila del contador, que es lo buscado: el
 * folio legal no puede saltarse.
 *
 * Usar sólo dentro de una transacción: fuera de ella no hay a qué atar el
 * número.
 */
export async function nextPreventionFolioTx(tx: Tx, prefix: string, year: number): Promise<string> {
  const result = await tx.execute(sql`
    INSERT INTO prevention_folio_counters (prefix, year, last)
    VALUES (${prefix}, ${year}, 1)
    ON CONFLICT (prefix, year) DO UPDATE SET last = prevention_folio_counters.last + 1
    RETURNING last
  `)
  const row = driverRows<{ last: number | string }>(result)[0]
  if (!row) throw new Error(`No se pudo reservar el folio ${prefix}-${year}.`)
  return generateCode(prefix, Number(row.last), year)
}
