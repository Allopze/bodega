import { sql } from "drizzle-orm"
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "../users"
import { worksites } from "../worksites"

/* ── Calor (Tanda 3, RIE-16) ───────────────────────────────────────────────
 * Art. 98 bis DS 594 (desde el 16-01-2026): a) informarse a diario de las
 * alertas de la Dirección Meteorológica y de SENAPRED; b) identificar y evaluar
 * la exposición por puesto con herramientas del OAL; c) plan de gestión,
 * reducción y respuesta frente a altas temperaturas, con el OAL y la
 * participación de las personas trabajadoras; d) cumplir la norma técnica MINSAL.
 *
 * `obligations` guarda, por letra, si está cumplida, su evidencia y una nota:
 * `{ a: { done, evidencePath, note }, b: …, c: …, d: … }`.
 */
export type HeatObligationKey = "a" | "b" | "c" | "d"
export type HeatObligation = { done: boolean; evidencePath: string | null; note: string | null }

export const preventionHeatPlans = pgTable("prevention_heat_plans", {
  id:               text("id").primaryKey(),
  worksiteId:       text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  /** Temporada (año en que empieza el verano: 2026 = verano 2026-2027). */
  season:           integer("season").notNull(),
  obligations:      jsonb("obligations").$type<Record<HeatObligationKey, HeatObligation>>().notNull(),
  measures:         text("measures"),
  /** `borrador` | `vigente` | `archivado`. */
  status:           text("status").notNull().default("borrador"),
  approvedByUserId: text("approved_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  approvedAt:       timestamp("approved_at", { withTimezone: true, mode: "string" }),
  createdByUserId:  text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_heat_plans_worksite_season_unique").on(table.worksiteId, table.season),
  check("prevention_heat_plans_status_valid", sql`${table.status} IN ('borrador', 'vigente', 'archivado')`),
  check("prevention_heat_plans_season_valid", sql`${table.season} BETWEEN 2025 AND 2100`),
  check("prevention_heat_plans_approved_consistent", sql`${table.status} <> 'vigente' OR (${table.approvedByUserId} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`),
])

/** Registro diario de la alerta de calor consultada (letra a): uno por faena y día. */
export const preventionHeatAlertLog = pgTable("prevention_heat_alert_log", {
  id:              text("id").primaryKey(),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  alertDate:       text("alert_date").notNull(),
  /** `dmc` (Dirección Meteorológica) | `senapred` | `otra`. */
  source:          text("source").notNull(),
  /** `sin_alerta` | `aviso` | `alerta` | `alarma` (DMC); para SENAPRED: `temprana_preventiva` | `amarilla` | `roja`. */
  level:           text("level").notNull(),
  maxTemperatureC: integer("max_temperature_c"),
  measures:        text("measures"),
  recordedByUserId: text("recorded_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_heat_alert_log_worksite_day_unique").on(table.worksiteId, table.alertDate),
  index("prevention_heat_alert_log_date_idx").on(table.alertDate),
  check("prevention_heat_alert_log_source_valid", sql`${table.source} IN ('dmc', 'senapred', 'otra')`),
  check("prevention_heat_alert_log_level_valid", sql`${table.level} IN ('sin_alerta', 'aviso', 'alerta', 'alarma', 'temprana_preventiva', 'amarilla', 'roja')`),
  // Con alerta, las medidas que se tomaron tienen que quedar escritas.
  check("prevention_heat_alert_log_measures_required", sql`${table.level} = 'sin_alerta' OR length(trim(coalesce(${table.measures}, ''))) >= 5`),
])

export type PreventionHeatPlan = typeof preventionHeatPlans.$inferSelect
export type PreventionHeatAlert = typeof preventionHeatAlertLog.$inferSelect
