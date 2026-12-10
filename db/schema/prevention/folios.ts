import { sql } from "drizzle-orm"
import { check, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core"

/**
 * Contador de folios de Prevención sin huecos (INC-25). A diferencia de
 * `next_document_code` (una secuencia: `nextval` no se revierte con la
 * transacción), el incremento vive dentro de la transacción del alta: si el
 * alta falla, el número no se consume. Mismo patrón que `mant_folio_counters`.
 */
export const preventionFolioCounters = pgTable("prevention_folio_counters", {
  prefix: text("prefix").notNull(),
  year:   integer("year").notNull(),
  last:   integer("last").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.prefix, table.year], name: "prevention_folio_counters_pk" }),
  check("prevention_folio_counters_last_nonneg", sql`${table.last} >= 0`),
])
