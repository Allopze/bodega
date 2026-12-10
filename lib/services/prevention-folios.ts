import { sql } from "drizzle-orm"
import type { DB } from "@/db"
import { generateCode } from "@/lib/id"

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0]

/** El driver postgres.js devuelve un array y el de PGlite `{ rows }`. */
function driverRows<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows?: T[] }).rows) ?? []
}

/**
 * Series de Prevención que llevan contador transaccional y la tabla donde
 * queda cada folio ya emitido. De ahí sale el PISO del contador (ver
 * `nextPreventionFolioTx`): un prefijo sin entrada aquí no puede emitir, porque
 * sin saber dónde mirar no se puede garantizar que el número no repita uno ya
 * usado (mismo criterio fail-closed que `highestEmittedCodeSeq`, FOL-001).
 *
 * Quien agregue una serie la registra aquí; `lib/code-sequences.ts` la saca de
 * la administración de secuencias nativas por esta misma lista.
 *
 * Son nombres de tabla y columna, no objetos del esquema, a propósito: este
 * módulo lo importa `lib/code-sequences.ts` —que carga medio servidor— y no debe
 * arrastrar `@/db/schema`. Los identificadores salen de esta constante (nunca de
 * una entrada) y se emiten con `sql.identifier`.
 */
const EMITTED_FOLIOS = new Map<string, { table: string; column: string }>([
  // Incidentes (EV-AAAA-NNNN). INC ya es la serie de tickets de TI.
  ["EV", { table: "prevention_incidents", column: "code" }],
])

/** True si el prefijo se emite desde `prevention_folio_counters` y no desde una SEQUENCE `code_seq_*`. */
export function isPreventionFolioPrefix(prefix: string): boolean {
  return EMITTED_FOLIOS.has(prefix)
}

/**
 * Mayor correlativo ya emitido para el prefijo y año, leído de los documentos y
 * no del contador. Devuelve 0 si la serie no ha emitido nada.
 *
 * Sólo cuentan los códigos con forma `PREFIJO-AAAA-N…` (hasta 9 dígitos): un
 * código con un sufijo que no es un correlativo no puede romper la emisión
 * —el `::int` de un número gigante abortaría el alta— ni mover el piso.
 */
async function highestEmittedFolioSeqTx(tx: Tx, prefix: string, year: number): Promise<number> {
  const source = EMITTED_FOLIOS.get(prefix)
  if (!source) {
    throw new Error(
      `No hay una serie de folios de Prevención registrada para el prefijo ${prefix}: `
      + "sin saber dónde quedan los folios ya emitidos no se puede garantizar que el contador no los repita.",
    )
  }
  const code = sql.identifier(source.column)
  const result = await tx.execute(sql`
    SELECT COALESCE(MAX(substring(${code} from '[0-9]+$')::int), 0) AS max_seq
      FROM ${sql.identifier(source.table)}
     WHERE ${code} ~ ${`^${prefix}-${year}-[0-9]{1,9}$`}
  `)
  return Number(driverRows<{ max_seq: number | string }>(result)[0]?.max_seq ?? 0)
}

/**
 * Siguiente folio de Prevención sin huecos (INC-25): incrementa
 * `prevention_folio_counters` dentro de la transacción del alta. Si el alta se
 * revierte, el número vuelve a quedar libre. Dos altas simultáneas del mismo
 * prefijo y año se serializan en la fila del contador, que es lo buscado: el
 * folio legal no puede saltarse.
 *
 * El contador nunca baja del mayor folio YA EMITIDO (el piso): si alguien emitió
 * por otro camino un número mayor que el contador —la imagen anterior, que seguía
 * sacando EV de la SEQUENCE nativa durante el deploy, o un rollback de imagen—
 * el siguiente alta lo salta en vez de chocar con el índice único de `code`. Sin
 * piso, ese choque revertía la transacción, el contador volvía atrás y TODA alta
 * posterior chocaba igual: la serie quedaba trabada. El contador se corrige solo,
 * dentro de la misma transacción, y si el alta se revierte el piso vuelve a
 * calcularse la próxima vez.
 *
 * Usar sólo dentro de una transacción: fuera de ella no hay a qué atar el
 * número.
 */
export async function nextPreventionFolioTx(tx: Tx, prefix: string, year: number): Promise<string> {
  if (!Number.isInteger(year)) throw new Error(`Año inválido para el folio ${prefix}: ${String(year)}.`)
  // El piso se lee antes de tomar la fila del contador. Si otra alta del mismo
  // año confirma entre ambas lecturas, su número ya está en `last` cuando la fila
  // se libera, y `GREATEST` lo conserva: el piso viejo sólo puede ser MENOR.
  const emitted = await highestEmittedFolioSeqTx(tx, prefix, year)
  const result = await tx.execute(sql`
    INSERT INTO prevention_folio_counters (prefix, year, last)
    VALUES (${prefix}, ${year}, ${emitted + 1})
    ON CONFLICT (prefix, year) DO UPDATE
      SET last = GREATEST(prevention_folio_counters.last, ${emitted}) + 1
    RETURNING last
  `)
  const row = driverRows<{ last: number | string }>(result)[0]
  if (!row) throw new Error(`No se pudo reservar el folio ${prefix}-${year}.`)
  return generateCode(prefix, Number(row.last), year)
}
