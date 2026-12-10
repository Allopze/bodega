import { sql } from "drizzle-orm"
import { check, numeric, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { users } from "./users"
import { worksites } from "./worksites"

/**
 * Tolerancia de la cuadratura de combustible **por faena**.
 *
 * El porcentaje de diferencia aceptable entre lo cargado y lo consumido no es
 * el mismo en una faena con estanque propio que en una con camión aljibe: la
 * comparación de ciclo tiene que poder afinarse por faena sin cambiar el
 * criterio global.
 *
 * Sin fila = usa los ajustes globales (`fuel.cycle.normal_pct`,
 * `fuel.cycle.warning_pct`). Una columna nula dentro de una fila con datos =
 * «usar el global» para ese umbral, así se puede afinar sólo la advertencia y
 * dejar la normal heredada.
 */
export const worksiteFuelSettings = pgTable("worksite_fuel_settings", {
  worksiteId:      text("worksite_id").primaryKey().references(() => worksites.id, { onDelete: "cascade" }),
  /** Diferencia (%) hasta la que la cuadratura se considera normal. Null = global. */
  cycleNormalPct:  numeric("cycle_normal_pct", { precision: 5, scale: 2, mode: "number" }),
  /** Diferencia (%) desde la que la cuadratura pasa a advertencia. Null = global. */
  cycleWarningPct: numeric("cycle_warning_pct", { precision: 5, scale: 2, mode: "number" }),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedBy:       text("updated_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  check("worksite_fuel_settings_cycle_normal_range", sql`${table.cycleNormalPct} IS NULL OR ${table.cycleNormalPct} >= 0`),
  check("worksite_fuel_settings_cycle_warning_range", sql`${table.cycleWarningPct} IS NULL OR ${table.cycleWarningPct} >= 0`),
])
