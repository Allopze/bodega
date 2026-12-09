import { sql } from "drizzle-orm"
import { boolean, check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers } from "../worksites"

/**
 * Experto en prevención de riesgos (arts. 50-55 DS 44; art. 1° transitorio).
 * Una fila por designación con su vigencia: el informe mensual del programa y
 * el Departamento de Prevención leen al experto vigente con `getActiveExpert()`.
 * La inscripción en la SEREMI se respalda con archivo (dominio 'expert').
 */
export const preventionExperts = pgTable("prevention_experts", {
  id:                     text("id").primaryKey(),
  userId:                 text("user_id").references(() => users.id, { onDelete: "set null" }),
  workerId:               text("worker_id").references(() => workers.id, { onDelete: "set null" }),
  fullName:               text("full_name").notNull(),
  rut:                    text("rut"),
  seremiRegistration:     text("seremi_registration"),
  seremiRegistrationPath: text("seremi_registration_path"),
  category:               text("category").notNull(),
  weeklyHours:            integer("weekly_hours"),
  contractKind:           text("contract_kind").notNull(),
  /** Contratado antes del 27-07-2024 bajo el DS 40: mantiene su calidad (art. 1° transitorio DS 44). */
  transitoryArt1:         boolean("transitory_art1").notNull().default(false),
  validFrom:              text("valid_from").notNull(),
  validTo:                text("valid_to"),
  isActive:               boolean("is_active").notNull().default(true),
  createdByUserId:        text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:              timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:              timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_experts_active_idx").on(table.isActive, table.validFrom),
  check("prevention_experts_name_valid", sql`length(trim(${table.fullName})) >= 3`),
  check("prevention_experts_category_valid", sql`${table.category} IN ('tecnico', 'profesional')`),
  check("prevention_experts_contract_valid", sql`${table.contractKind} IN ('planta', 'honorarios', 'externo')`),
  check("prevention_experts_hours_valid", sql`${table.weeklyHours} IS NULL OR (${table.weeklyHours} > 0 AND ${table.weeklyHours} <= 60)`),
  check("prevention_experts_validity_valid", sql`${table.validTo} IS NULL OR ${table.validTo} >= ${table.validFrom}`),
])

export type PreventionExpert = typeof preventionExperts.$inferSelect
