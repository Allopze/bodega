import { sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers, worksites } from "../worksites"
import { preventionWorkPermits } from "./permits"

/* ── Izaje (Tanda 3, CTL-01) ───────────────────────────────────────────────
 * Fuera de la minería no hay una ley general que fije el plan de izaje: es
 * exigencia del mandante [MANDANTE] o buena práctica [BP], y la obligación legal
 * de fondo es el deber de protección (art. 184 CT) con la matriz y el programa
 * (arts. 7, 8 y 10 DS 44). Por eso el plan vive pegado al permiso de trabajo de
 * tipo izaje y su ausencia bloquea la activación, no el alta.
 */
export const preventionLiftingPlans = pgTable("prevention_lifting_plans", {
  id:                 text("id").primaryKey(),
  /** Un plan por permiso: el izaje se planifica para esa maniobra. */
  permitId:           text("permit_id").notNull(),
  /** Equipo de izaje (texto: grúa móvil 25 t, grúa pluma, plataforma, horquilla…) y su patente o N° interno. */
  craneDescription:   text("crane_description").notNull(),
  craneIdentifier:    text("crane_identifier"),
  /** Peso de la carga y de los accesorios, en kilos. */
  loadWeightKg:       numeric("load_weight_kg", { precision: 12, scale: 2, mode: "number" }).notNull(),
  riggingWeightKg:    numeric("rigging_weight_kg", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  /** Radio de trabajo (m) y configuración (pluma, contrapeso, estabilizadores). */
  radiusM:            numeric("radius_m", { precision: 8, scale: 2, mode: "number" }).notNull(),
  configuration:      text("configuration").notNull(),
  /** Capacidad según la tabla de carga del fabricante para ese radio y configuración (kg). */
  chartCapacityKg:    numeric("chart_capacity_kg", { precision: 12, scale: 2, mode: "number" }).notNull(),
  /** Viento máximo admitido (km/h) y si hay anemómetro en la maniobra. */
  maxWindKmh:         numeric("max_wind_kmh", { precision: 6, scale: 1, mode: "number" }),
  hasAnemometer:      boolean("has_anemometer").notNull().default(false),
  /** Líneas eléctricas cercanas y la distancia de seguridad que se respeta. */
  powerLinesNearby:   boolean("power_lines_nearby").notNull().default(false),
  powerLineClearanceM: numeric("power_line_clearance_m", { precision: 6, scale: 2, mode: "number" }),
  operatorWorkerId:   text("operator_worker_id").references(() => workers.id, { onDelete: "restrict" }),
  riggerWorkerId:     text("rigger_worker_id").references(() => workers.id, { onDelete: "restrict" }),
  signalerWorkerId:   text("signaler_worker_id").references(() => workers.id, { onDelete: "restrict" }),
  notes:              text("notes"),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  version:            integer("version").notNull().default(1),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.permitId], foreignColumns: [preventionWorkPermits.id], name: "lifting_plan_permit_id_fk" }).onDelete("cascade"),
  uniqueIndex("prevention_lifting_plans_permit_unique").on(table.permitId),
  check("prevention_lifting_plans_weights_valid", sql`${table.loadWeightKg} > 0 AND ${table.riggingWeightKg} >= 0 AND ${table.chartCapacityKg} > 0`),
  check("prevention_lifting_plans_radius_valid", sql`${table.radiusM} > 0`),
  check("prevention_lifting_plans_wind_valid", sql`${table.maxWindKmh} IS NULL OR ${table.maxWindKmh} > 0`),
  // Con líneas cerca, la distancia que se respeta tiene que estar escrita.
  check("prevention_lifting_plans_power_lines_consistent", sql`${table.powerLinesNearby} = false OR ${table.powerLineClearanceM} > 0`),
  check("prevention_lifting_plans_version_positive", sql`${table.version} >= 1`),
])

/** Accesorio de izaje (eslinga, grillete, gancho, estrobo, balancín…) con su certificado y vencimiento. */
export const preventionLiftingAccessories = pgTable("prevention_lifting_accessories", {
  id:                 text("id").primaryKey(),
  worksiteId:         text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  kind:               text("kind").notNull(),
  /** Marca o código pintado en el accesorio: con eso se lo encuentra en terreno. */
  identifier:         text("identifier").notNull(),
  description:        text("description"),
  /** Carga de trabajo segura (SWL / WLL), en kilos. */
  workingLoadLimitKg: numeric("working_load_limit_kg", { precision: 12, scale: 2, mode: "number" }).notNull(),
  certificatePath:    text("certificate_path"),
  certificateExpiresOn: text("certificate_expires_on"),
  /** `operativo` | `observado` | `fuera_de_servicio` (retirado por inspección) | `dado_de_baja`. */
  status:             text("status").notNull().default("operativo"),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_lifting_accessories_identifier_unique").on(sql`lower(${table.identifier})`),
  index("prevention_lifting_accessories_worksite_idx").on(table.worksiteId, table.status),
  check("prevention_lifting_accessories_kind_valid", sql`${table.kind} IN ('eslinga', 'estrobo', 'grillete', 'gancho', 'cadena', 'balancin', 'otro')`),
  check("prevention_lifting_accessories_status_valid", sql`${table.status} IN ('operativo', 'observado', 'fuera_de_servicio', 'dado_de_baja')`),
  check("prevention_lifting_accessories_wll_valid", sql`${table.workingLoadLimitKg} > 0`),
])

/** Inspección de un accesorio: la que lo deja fuera de servicio lo marca así. */
export const preventionLiftingAccessoryInspections = pgTable("prevention_lifting_accessory_inspections", {
  id:              text("id").primaryKey(),
  accessoryId:     text("accessory_id").notNull(),
  inspectedOn:     text("inspected_on").notNull(),
  result:          text("result").notNull(),
  notes:           text("notes"),
  inspectedByUserId: text("inspected_by_user_id").notNull(),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.accessoryId], foreignColumns: [preventionLiftingAccessories.id], name: "lifting_acc_insp_accessory_id_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.inspectedByUserId], foreignColumns: [users.id], name: "lifting_acc_insp_inspected_by_user_id_fk" }).onDelete("restrict"),
  index("prevention_lifting_accessory_inspections_accessory_idx").on(table.accessoryId, table.inspectedOn),
  check("prevention_lifting_accessory_inspections_result_valid", sql`${table.result} IN ('conforme', 'observado', 'rechazado')`),
  check("prevention_lifting_accessory_inspections_notes_required", sql`${table.result} = 'conforme' OR length(trim(coalesce(${table.notes}, ''))) >= 5`),
])

/** Accesorios que usa un plan de izaje. */
export const preventionLiftingPlanAccessories = pgTable("prevention_lifting_plan_accessories", {
  planId:      text("plan_id").notNull(),
  accessoryId: text("accessory_id").notNull(),
}, (table) => [
  foreignKey({ columns: [table.planId], foreignColumns: [preventionLiftingPlans.id], name: "lifting_plan_acc_plan_id_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.accessoryId], foreignColumns: [preventionLiftingAccessories.id], name: "lifting_plan_acc_accessory_id_fk" }).onDelete("restrict"),
  primaryKey({ columns: [table.planId, table.accessoryId] }),
])

export type PreventionLiftingPlan = typeof preventionLiftingPlans.$inferSelect
export type PreventionLiftingAccessory = typeof preventionLiftingAccessories.$inferSelect
export type PreventionLiftingAccessoryInspection = typeof preventionLiftingAccessoryInspections.$inferSelect
