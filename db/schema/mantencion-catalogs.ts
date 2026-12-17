import { relations, sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"
import { users } from "./users"
import { workers, worksites } from "./worksites"
import { mantSchedules } from "./mantencion-schedules"
import { MANT_EQUIPMENT_FEATURES } from "../../lib/mantencion/features"

/** Lista cerrada de características (`lib/mantencion/features.ts`): el CHECK de `features` la repite, y el test de features la compara con la migración. */
const FEATURE_LIST_SQL = sql.raw(`ARRAY[${MANT_EQUIPMENT_FEATURES.map((feature) => `'${feature}'`).join(", ")}]::text[]`)

/*
 * Módulo de mantención de equipos (preventiva y correctiva), 2026-10-28.
 *
 * Es un módulo **nuevo e independiente** del de `maintenance_*` (órdenes de
 * trabajo con costos), que no se toca. Todo lo suyo lleva el prefijo `mant_`.
 *
 * No duplica catálogos: el equipo es `fuel_vehicles` (la flota de la
 * plataforma) y la faena es `worksites`. Lo que este módulo necesita y esas
 * tablas no tienen vive en extensiones 1:1 (`mant_equipment_profiles`,
 * `mant_worksite_settings`), de modo que ningún otro módulo cambia de forma.
 */

/** Código de folio de cada faena: `MP-BIO-0001`. Tres letras, único. */
export const mantWorksiteSettings = pgTable("mant_worksite_settings", {
  worksiteId: text("worksite_id").primaryKey().references(() => worksites.id, { onDelete: "cascade" }),
  folioCode:  text("folio_code").notNull(),
  createdAt:  timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:  timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedBy:  text("updated_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  uniqueIndex("mant_worksite_settings_folio_code_unique").on(table.folioCode),
  check("mant_worksite_settings_folio_code_valid", sql`${table.folioCode} ~ '^[A-Z]{3}$'`),
])

/**
 * Catálogos cerrados. `name_key` es el nombre normalizado (minúsculas, sin
 * tildes ni espacios repetidos): «Cholguán» y «cholguan» son la misma fila.
 */
function catalogColumns() {
  return {
    id:        text("id").primaryKey(),
    name:      text("name").notNull(),
    nameKey:   text("name_key").notNull(),
    isActive:  boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  }
}

/** Marcas de equipo. Lista cerrada: una regla por marca nunca compara texto libre. */
export const mantBrands = pgTable("mant_brands", catalogColumns(), (table) => [
  uniqueIndex("mant_brands_name_key_unique").on(table.nameKey),
])

/**
 * Talleres donde se atiende un equipo (2026-12-17): los **propios** de Chome (`kind = 'interno'`, con su faena o
 * sueltos, sin faena) y los **externos** (`kind = 'externo'`, nunca con faena). `kind` usa el vocabulario de
 * `mant_work_orders.workshop_kind` para que las FK compuestas `(id, kind)` de la OT y del registro garanticen en la base
 * que una OT propia apunte a un taller propio y que una correctiva «hecha por un externo» apunte a un taller externo.
 * El tipo es fijo una vez que alguien usa el taller (lo cuida el servicio; las FK lo harían fallar de todos modos).
 */
export const mantWorkshops = pgTable("mant_workshops", {
  ...catalogColumns(),
  kind:       text("kind").notNull().default("externo"),
  /** Faena donde está el taller propio; null = taller suelto (o externo, que nunca la lleva). */
  worksiteId: text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
}, (table) => [
  uniqueIndex("mant_workshops_name_key_unique").on(table.nameKey),
  // Destino de las FK compuestas de `mant_work_orders` y `mant_records`.
  uniqueIndex("mant_workshops_id_kind_unique").on(table.id, table.kind),
  index("mant_workshops_worksite_idx").on(table.worksiteId),
  check("mant_workshops_kind_valid", sql`${table.kind} IN ('interno', 'externo')`),
  check("mant_workshops_worksite_only_own", sql`${table.kind} = 'interno' OR ${table.worksiteId} IS NULL`),
])

/** Tipos de trabajo de una correctiva (Mecánico, Soldadura…). */
export const mantWorkTypes = pgTable("mant_work_types", catalogColumns(), (table) => [
  uniqueIndex("mant_work_types_name_key_unique").on(table.nameKey),
])

/** Aceites que se pueden cambiar en una correctiva. */
export const mantOils = pgTable("mant_oils", catalogColumns(), (table) => [
  uniqueIndex("mant_oils_name_key_unique").on(table.nameKey),
])

/**
 * Conductores que el mecánico declara en una correctiva («conductores de las
 * últimas 24 h»). Se vinculan con la ficha de personal (`workers`) cuando el
 * nombre calza; la planilla de origen sólo trae «APELLIDO APELLIDO NOMBRE», sin
 * RUT, así que el vínculo es opcional y lo confirma una persona.
 */
export const mantDrivers = pgTable("mant_drivers", {
  ...catalogColumns(),
  workerId: text("worker_id").references(() => workers.id, { onDelete: "set null" }),
}, (table) => [
  uniqueIndex("mant_drivers_name_key_unique").on(table.nameKey),
  index("mant_drivers_worker_idx").on(table.workerId),
])

/**
 * Lo que la mantención necesita de un equipo de la flota y `fuel_vehicles` no
 * tiene. Un equipo entra al módulo cuando tiene esta fila.
 *
 * - La unidad (km/h) del equipo es `unit` cuando está fijada; si es nula se deriva del tipo
 *   (`fuel_equipment_types.default_meter_type`). Se guarda aquí, y no en `fuel_vehicles.meter_type`,
 *   porque ese medidor es de Combustible (cambiarlo recalcula el rendimiento y reabre decisiones de
 *   anomalías) y los camiones de producción miden en horas aunque su tipo sea de odómetro
 *   (decisión del usuario, 2026-11-25). Ver `lib/mantencion/equipment-unit.ts`.
 * - La baja es `fuel_vehicles.is_active = false`; aquí sólo queda el motivo.
 * - `no_plate`: equipo sin patente; `fuel_vehicles.plate` guarda el código.
 * - `prior_preventive_*`: la última preventiva ANTERIOR a la plataforma, DECLARADA por
 *   jefatura con su respaldo (orden de trabajo o factura). No es un registro firmado y
 *   nunca se muestra como tal. El estado la usa sólo mientras no haya una preventiva
 *   firmada más reciente (Trinorma, decisión del usuario del 2026-11-21, opción A).
 *   Van las cuatro juntas: fecha, lectura, servicio de la pauta y respaldo.
 */
export const mantEquipmentProfiles = pgTable("mant_equipment_profiles", {
  vehicleId:          text("vehicle_id").primaryKey().references(() => fuelVehicles.id, { onDelete: "restrict" }),
  brandId:            text("brand_id").notNull().references(() => mantBrands.id, { onDelete: "restrict" }),
  scheduleId:         text("schedule_id").references(() => mantSchedules.id, { onDelete: "set null" }),
  /** `km` u `h`; nulo = la del tipo del equipo. Las lecturas, la pauta y la lectura inicial van en esta unidad. */
  unit:               text("unit"),
  initialReading:     numeric("initial_reading", { precision: 14, scale: 1, mode: "number" }),
  initialReadingDate: text("initial_reading_date"),
  noPlate:            boolean("no_plate").notNull().default(false),
  retiredReason:      text("retired_reason"),
  /** `YYYY-MM-DD` de la última preventiva anterior a la plataforma (declarada). */
  priorPreventiveDate:       text("prior_preventive_date"),
  priorPreventiveReading:    numeric("prior_preventive_reading", { precision: 14, scale: 1, mode: "number" }),
  /** Servicio de la pauta que fue (10.000, 40.000…), en la unidad del equipo. */
  priorPreventiveInterval:   integer("prior_preventive_interval"),
  /**
   * Hito que cubrió esa preventiva (UI-PAN-6): lectura nominal, múltiplo de la base de la pauta,
   * cuyo servicio es `prior_preventive_interval`. Nulo = por confirmar (las declaradas anteriores a
   * este campo que el backfill no pudo fijar sin adivinar). Una declaración nueva lo exige en el
   * servidor; no entra al CHECK «las cuatro juntas» porque las ya cargadas no lo tenían.
   */
  priorPreventiveMilestone:  integer("prior_preventive_milestone"),
  /** Respaldo: número de orden de trabajo o de factura. Obligatorio. */
  priorPreventiveEvidence:   text("prior_preventive_evidence"),
  /** Quién la declaró (el Jefe de Mantención); quién la cargó queda en la bitácora. */
  priorPreventiveDeclaredBy: text("prior_preventive_declared_by"),
  /** De dónde salió: «Editar mantención» o el archivo de la planilla. */
  priorPreventiveSource:     text("prior_preventive_source"),
  /**
   * Características del equipo (matrices de pautas, 2026-12): `ampliroll`, `pluma`, `gas`… Un punto de la pauta con
   * `requires` aplica si el equipo tiene alguna. Lista cerrada: el CHECK rechaza cualquier otro valor.
   */
  features:                  text("features").array().notNull().default([]),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedBy:          text("updated_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  index("mant_equipment_profiles_schedule_idx").on(table.scheduleId),
  index("mant_equipment_profiles_brand_idx").on(table.brandId),
  check("mant_equipment_profiles_unit_valid", sql`${table.unit} IS NULL OR ${table.unit} IN ('km', 'h')`),
  check("mant_equipment_profiles_initial_reading_valid", sql`${table.initialReading} IS NULL OR ${table.initialReading} >= 0`),
  check("mant_equipment_profiles_initial_reading_date", sql`(${table.initialReading} IS NULL) = (${table.initialReadingDate} IS NULL)`),
  // Nombre explícito: el automático (`…_prior_preventive_declared_by_users_id_fk`) pasa de los 63 bytes.
  foreignKey({ name: "mant_equipment_profiles_prior_declared_by_fk", columns: [table.priorPreventiveDeclaredBy], foreignColumns: [users.id] }).onDelete("set null"),
  check("mant_equipment_profiles_prior_preventive_all", sql`(${table.priorPreventiveDate} IS NULL) = (${table.priorPreventiveReading} IS NULL)
    AND (${table.priorPreventiveDate} IS NULL) = (${table.priorPreventiveInterval} IS NULL)
    AND (${table.priorPreventiveDate} IS NULL) = (${table.priorPreventiveEvidence} IS NULL)`),
  check("mant_equipment_profiles_prior_milestone_valid", sql`${table.priorPreventiveMilestone} IS NULL OR (${table.priorPreventiveMilestone} > 0 AND ${table.priorPreventiveDate} IS NOT NULL)`),
  check("mant_equipment_profiles_features_valid", sql`${table.features} <@ ${FEATURE_LIST_SQL}`),
  check("mant_equipment_profiles_prior_preventive_valid", sql`(${table.priorPreventiveReading} IS NULL OR ${table.priorPreventiveReading} >= 0)
    AND (${table.priorPreventiveInterval} IS NULL OR ${table.priorPreventiveInterval} > 0)
    AND (${table.priorPreventiveEvidence} IS NULL OR btrim(${table.priorPreventiveEvidence}) <> '')`),
])

export const MANT_EQUIPMENT_HISTORY_ACTIONS = [
  "create", "update", "schedule_change", "retire", "reactivate", "import", "initial_reading",
] as const
export type MantEquipmentHistoryAction = (typeof MANT_EQUIPMENT_HISTORY_ACTIONS)[number]

/** Cambios por campo: `{ faena: { from: "Arauco", to: "Teno" } }`, con etiquetas legibles. */
export type MantFieldChanges = Record<string, { from: unknown; to: unknown }>

/** Historial de la ficha del equipo: quién cambió qué y cuándo. */
export const mantEquipmentHistory = pgTable("mant_equipment_history", {
  id:        text("id").primaryKey(),
  vehicleId: text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "cascade" }),
  action:    text("action").notNull(),
  summary:   text("summary").notNull(),
  changes:   jsonb("changes").$type<MantFieldChanges>().notNull().default({}),
  userId:    text("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("mant_equipment_history_vehicle_idx").on(table.vehicleId, table.createdAt),
  check("mant_equipment_history_action_valid", sql`${table.action} IN ('create', 'update', 'schedule_change', 'retire', 'reactivate', 'import', 'initial_reading')`),
])

export const mantEquipmentProfilesRelations = relations(mantEquipmentProfiles, ({ one }) => ({
  vehicle:  one(fuelVehicles, { fields: [mantEquipmentProfiles.vehicleId], references: [fuelVehicles.id] }),
  brand:    one(mantBrands, { fields: [mantEquipmentProfiles.brandId], references: [mantBrands.id] }),
  schedule: one(mantSchedules, { fields: [mantEquipmentProfiles.scheduleId], references: [mantSchedules.id] }),
}))

export const mantEquipmentHistoryRelations = relations(mantEquipmentHistory, ({ one }) => ({
  vehicle: one(fuelVehicles, { fields: [mantEquipmentHistory.vehicleId], references: [fuelVehicles.id] }),
  user:    one(users, { fields: [mantEquipmentHistory.userId], references: [users.id] }),
}))

export const mantDriversRelations = relations(mantDrivers, ({ one }) => ({
  worker: one(workers, { fields: [mantDrivers.workerId], references: [workers.id] }),
}))
