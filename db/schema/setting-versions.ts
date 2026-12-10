import { sql } from "drizzle-orm"
import { check, date, numeric, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"
import { users } from "./users"

/**
 * Vigencias de una tasa que la ley cambia cada tanto (IVA, IEC fijo y variable).
 *
 * El ajuste **no** es un número: una OC de marzo se liquida con el IVA vigente
 * en marzo, no con el de hoy. Por eso la identidad es `(key, effective_from)`
 * —una fila por vigencia— y la lectura es «la más reciente con
 * `effective_from <= fecha del documento`», con fallback al valor de entorno o
 * al default cuando el documento es anterior a la primera vigencia.
 *
 * Una vigencia pasada no se edita ni se borra (`lib/settings/versioned-rates.ts`):
 * reescribirla cambiaría el pasado. La corrección se hace agregando otra
 * vigencia con la fecha correcta.
 *
 * `value` se guarda como `numeric` y no como `double precision`: 0,19 no tiene
 * representación binaria exacta, y un IVA calculado con un céntimo de deriva en
 * un total de factura es un problema de plata.
 */
export const settingRateVersions = pgTable("setting_rate_versions", {
  /** Clave del ajuste (`tax.iva`, `fuel.iec_fixed`, `fuel.iec_variable`). */
  key:            text("key").notNull(),
  /** Primer día desde el que rige la tasa, en la fecha del documento (`YYYY-MM-DD`). */
  effectiveFrom:  date("effective_from", { mode: "string" }).notNull(),
  /** El valor de la tasa: factor (0,19 = 19 %) o CLP por unidad, según la clave. */
  value:          numeric("value", { precision: 14, scale: 4 }).notNull(),
  /** Por qué cambió: la ley, el decreto o la razón operativa. */
  note:           text("note"),
  createdAt:      timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  createdBy:      text("created_by").references(() => users.id, { onDelete: "set null" }),
  /** Correo del actor al momento del alta: sobrevive si la cuenta se borra. */
  createdByEmail: text("created_by_email"),
}, (table) => [
  primaryKey({ columns: [table.key, table.effectiveFrom], name: "setting_rate_versions_pk" }),
  // Una tasa negativa no existe; que la base lo impida evita depender del
  // camino que insertó el dato (servicio, script o migración).
  check("setting_rate_versions_value_non_negative", sql`${table.value} >= 0`),
])
