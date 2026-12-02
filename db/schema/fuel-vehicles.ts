import { pgTable, text, integer, boolean, timestamp, index, numeric, jsonb, check, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core"
import { relations, sql } from "drizzle-orm"
import { worksites } from "./worksites"
import { fuelLoads } from "./fuel-invoices"
import { users } from "./users"
import { fuelSuppliers } from "./fuel-suppliers"
import { fuelEquipmentTypes } from "./fuel-equipment-types"
import { fleetOwners } from "./fleet-owners"

/* ── Fuel Vehicles (catálogo propio del módulo combustibles) ─────────────── */
export const fuelVehicles = pgTable("fuel_vehicles", {
  id:        text("id").primaryKey(),
  plate:     text("plate").notNull().unique(),       // Patente
  code:      text("code"),                            // Código interno de equipo (ej. KA-63)
  type:      text("type").notNull(),                  // Snapshot legacy; la fuente canónica es equipmentTypeId.
  equipmentTypeId: text("equipment_type_id").notNull().references(() => fuelEquipmentTypes.id),
  meterType: text("meter_type").notNull().default("none"),
  performanceUnit: text("performance_unit").notNull().default("not_applicable"),
  tankCapacityLiters: numeric("tank_capacity_liters", { precision: 12, scale: 2, mode: "number" }),
  comparisonGroup: text("comparison_group"),
  usualFuelSupplierId: text("usual_fuel_supplier_id").references(() => fuelSuppliers.id),
  operatingSchedule: jsonb("operating_schedule").$type<{ timezone: string; days: number[]; start: string; end: string } | null>(),
  brand:     text("brand"),                           // Marca
  model:     text("model"),                           // Modelo
  year:      integer("year"),                         // Año
  // N.º de serie del fabricante (PIN Cat, VIN). Es la llave con que se cruza la
  // telemetría de VisionLink: el nombre del equipo allá es texto libre.
  serialNumber: text("serial_number"),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id),  // Faena asignada
  responsibleUserId: text("responsible_user_id").references(() => users.id),
  operationalStatus: text("operational_status").notNull().default("operativo"),
  soapExpiresAt: text("soap_expires_at"),
  technicalReviewExpiresAt: text("technical_review_expires_at"),
  circulationPermitExpiresAt: text("circulation_permit_expires_at"),
  insurancePolicyNumber: text("insurance_policy_number"),
  insuranceExpiresAt: text("insurance_expires_at"),
  isActive:  boolean("is_active").notNull().default(true),
  /** Empresa propietaria (2026-11-21, Trinorma). Null = sin informar. */
  ownerId:   text("owner_id").references(() => fleetOwners.id, { onDelete: "restrict" }),
  /**
   * Nadie sabe dónde está físicamente el equipo (2026-11-21, Trinorma). Es una
   * marca, no una ubicación: la faena sigue siendo `worksite_id` y sólo cambia
   * con `transferVehiclesTx`. La ubicación física se deriva de la OT abierta en
   * taller (decisión C3-A del usuario).
   */
  locationPendingConfirmation: boolean("location_pending_confirmation").notNull().default(false),
  notes:     text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("fuel_vehicles_worksite_idx").on(table.worksiteId),
  uniqueIndex("fuel_vehicles_id_worksite_key").on(table.id, table.worksiteId),
  index("fuel_vehicles_responsible_idx").on(table.responsibleUserId),
  index("fuel_vehicles_status_idx").on(table.operationalStatus),
  index("fuel_vehicles_type_idx").on(table.type),
  index("fuel_vehicles_equipment_type_idx").on(table.equipmentTypeId),
  index("fuel_vehicles_performance_unit_idx").on(table.performanceUnit),
  index("fuel_vehicles_usual_supplier_idx").on(table.usualFuelSupplierId),
  index("fuel_vehicles_code_idx").on(table.code),
  /*
   * Código único tras normalizar (R2, 2026-11-21): mayúsculas, sólo letras y
   * dígitos, sin ceros a la izquierda en la parte numérica. «KA-071», «ka71» y
   * «KA.71» son el mismo equipo. Es la misma regla que `equipmentCodeKey`
   * (`lib/mantencion/equipment-identity.ts`); si cambia una, cambia la otra.
   * Prod no tenía duplicados al crearlo (lectura del 2026-11-20).
   */
  uniqueIndex("fuel_vehicles_code_key_unique")
    .on(sql`regexp_replace(upper(regexp_replace(${table.code}, '[^A-Za-z0-9]', '', 'g')), '^([A-Z]+)0+([0-9])', '\\1\\2')`)
    .where(sql`${table.code} IS NOT NULL AND btrim(${table.code}) <> ''`),
  index("fuel_vehicles_owner_idx").on(table.ownerId),
  uniqueIndex("fuel_vehicles_serial_number_key").on(table.serialNumber),
  check("fuel_vehicles_meter_type_valid", sql`${table.meterType} IN ('odometer', 'hour_meter', 'none')`),
  check("fuel_vehicles_performance_unit_valid", sql`${table.performanceUnit} IN ('km_per_liter', 'liters_per_hour', 'not_applicable')`),
  check("fuel_vehicles_tank_capacity_positive", sql`${table.tankCapacityLiters} IS NULL OR ${table.tankCapacityLiters} > 0`),
  // Estados del vehículo (2026-12-02): «reparacion» y «baja» se suman a los de mantención; «fuera_servicio»
  // se retira (la migración lo convierte). El estado lo deriva la OT abierta, salvo la baja y su reactivación.
  check("fuel_vehicles_operational_status_valid", sql`${table.operationalStatus} IN ('operativo', 'mantencion', 'reparacion', 'baja')`),
])

export const fleetVehicleDocuments = pgTable("fleet_vehicle_documents", {
  id:           text("id").primaryKey(),
  vehicleId:    text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "cascade" }),
  documentType: text("document_type").notNull(),
  fileName:     text("file_name").notNull(),
  filePath:     text("file_path").notNull(),
  fileSize:     integer("file_size"),
  mimeType:     text("mime_type"),
  expiresAt:    text("expires_at"),
  /* Vigencia del documento dentro de su tipo. Subir la póliza de este año no
   * borraba la del anterior, y el "próximo vencimiento" salía de un MIN sobre
   * TODAS las versiones: el equipo quedaba en atraso perpetuo contra una fecha
   * que ya nadie usa. La historia se conserva como `replaced`. */
  status:       text("status").notNull().default("current"),
  supersededAt: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  supersededBy: text("superseded_by").references((): AnyPgColumn => fleetVehicleDocuments.id, { onDelete: "set null" }),
  /*
   * FLO-003 (auditoría 2026-09-14), patrón P5: eliminar un documento era un
   * `DELETE` de la fila más un `unlink` del archivo. La póliza o la revisión
   * técnica desaparecían —justo lo que puede pedirse en una fiscalización— en un
   * módulo que por lo demás versiona con cuidado.
   *
   * Se anula, no se borra, con el mismo contrato que `deliveries`: motivo de
   * diez caracteres, responsable y fecha, los tres juntos o ninguno. El archivo
   * se conserva.
   */
  voidedAt:     timestamp("voided_at", { withTimezone: true, mode: "string" }),
  voidedBy:     text("voided_by").references(() => users.id, { onDelete: "set null" }),
  voidReason:   text("void_reason"),
  uploadedBy:   text("uploaded_by").notNull().references(() => users.id),
  createdAt:    timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  check("fleet_vehicle_documents_status_valid", sql`${table.status} IN ('current', 'replaced', 'voided')`),
  // FLO-003: anular es un acto con responsable y motivo. Mismo `check` que
  // `deliveries_void_complete`, y `status` coherente con las tres columnas.
  check("fleet_vehicle_documents_void_complete", sql`
    (${table.voidedAt} IS NULL AND ${table.voidedBy} IS NULL AND ${table.voidReason} IS NULL
      AND ${table.status} <> 'voided')
    OR (${table.voidedAt} IS NOT NULL AND ${table.voidedBy} IS NOT NULL
      AND char_length(trim(${table.voidReason})) >= 10
      AND ${table.status} = 'voided')
  `),
  index("fleet_vehicle_documents_vehicle_idx").on(table.vehicleId),
  index("fleet_vehicle_documents_expires_idx").on(table.expiresAt),
  // Un solo documento vigente por equipo y tipo: es lo que sostiene que la
  // vigencia sea un valor y no el mínimo de una pila de versiones.
  uniqueIndex("fleet_vehicle_documents_current_unique")
    .on(table.vehicleId, table.documentType)
    .where(sql`${table.status} = 'current'`),
])

/** Historial continuo del estado operacional de un equipo. Sólo puede existir un intervalo abierto por vehículo. */
export const fuelVehicleOperationalIntervals = pgTable("fuel_vehicle_operational_intervals", {
  id:        text("id").primaryKey(),
  vehicleId: text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "cascade" }),
  status:    text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
  endedAt:   timestamp("ended_at", { withTimezone: true, mode: "string" }),
  reason:    text("reason"),
  changedBy: text("changed_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  check("fuel_vehicle_operational_intervals_status_valid", sql`${table.status} IN ('operativo', 'mantencion', 'reparacion', 'baja')`),
  check("fuel_vehicle_operational_intervals_dates_valid", sql`${table.endedAt} IS NULL OR ${table.endedAt} > ${table.startedAt}`),
  uniqueIndex("fuel_vehicle_operational_intervals_open_unique").on(table.vehicleId).where(sql`${table.endedAt} IS NULL`),
  index("fuel_vehicle_operational_intervals_vehicle_started_idx").on(table.vehicleId, table.startedAt),
])

/* ── Relations ───────────────────────────────────────────────────────────── */
export const fuelVehiclesRelations = relations(fuelVehicles, ({ one, many }) => ({
  worksite: one(worksites, {
    fields: [fuelVehicles.worksiteId],
    references: [worksites.id],
  }),
  responsibleUser: one(users, {
    fields: [fuelVehicles.responsibleUserId],
    references: [users.id],
  }),
  equipmentType: one(fuelEquipmentTypes, {
    fields: [fuelVehicles.equipmentTypeId],
    references: [fuelEquipmentTypes.id],
  }),
  usualFuelSupplier: one(fuelSuppliers, {
    fields: [fuelVehicles.usualFuelSupplierId],
    references: [fuelSuppliers.id],
  }),
  loads: many(fuelLoads),
  documents: many(fleetVehicleDocuments),
  operationalIntervals: many(fuelVehicleOperationalIntervals),
}))

export const fuelEquipmentTypesRelations = relations(fuelEquipmentTypes, ({ many }) => ({
  vehicles: many(fuelVehicles),
}))

export const fleetVehicleDocumentsRelations = relations(fleetVehicleDocuments, ({ one }) => ({
  vehicle: one(fuelVehicles, {
    fields: [fleetVehicleDocuments.vehicleId],
    references: [fuelVehicles.id],
  }),
  uploader: one(users, {
    fields: [fleetVehicleDocuments.uploadedBy],
    references: [users.id],
  }),
}))

export const fuelVehicleOperationalIntervalsRelations = relations(fuelVehicleOperationalIntervals, ({ one }) => ({
  vehicle: one(fuelVehicles, {
    fields: [fuelVehicleOperationalIntervals.vehicleId],
    references: [fuelVehicles.id],
  }),
  changedByUser: one(users, {
    fields: [fuelVehicleOperationalIntervals.changedBy],
    references: [users.id],
  }),
}))
