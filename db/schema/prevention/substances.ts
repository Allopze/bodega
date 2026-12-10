import { sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "../fuel-vehicles"
import { products } from "../products"
import { users } from "../users"
import { workerPositions } from "../worker-positions"
import { worksites } from "../worksites"
import { preventionRiskEntries } from "./risk-legal"

/* ── Sustancias peligrosas y lodos (Tanda 3, RIE-17) ───────────────────────
 * - HDS y etiqueta SGA: DS 57/2019.
 * - Transporte: DS 298/1994 MTT. El transportista no recibe carga sin la HDS
 *   del expedidor y deja constancia en la guía de despacho o la factura (art. 31).
 * - Lodos: DS 4/2009 SEGPRES (vehículo estanco y cerrado, art. 15; relleno
 *   sanitario sólo clase A o B, con autorización sanitaria, art. 16).
 */
export const preventionHazardousSubstances = pgTable("prevention_hazardous_substances", {
  id:              text("id").primaryKey(),
  /** Producto de bodega, si existe: así la sustancia se reconoce al entregarla. */
  productId:       text("product_id").references(() => products.id, { onDelete: "set null" }),
  name:            text("name").notNull(),
  /** Hoja de datos de seguridad: archivo, fecha de emisión y versión. */
  sdsPath:         text("sds_path"),
  sdsIssuedOn:     text("sds_issued_on"),
  sdsVersion:      text("sds_version"),
  /** Clases de peligro SGA (p. ej. `inflamable`, `corrosivo`, `toxico_agudo`). */
  hazardClasses:   text("hazard_classes").array().notNull().default(sql`'{}'::text[]`),
  unNumber:        text("un_number"),
  storage:         text("storage"),
  incompatibilities: text("incompatibilities"),
  /** Riesgo de la MIPER que controla su uso. */
  riskEntryId:     text("risk_entry_id"),
  /** `vigente` | `retirada`. */
  status:          text("status").notNull().default("vigente"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.riskEntryId], foreignColumns: [preventionRiskEntries.id], name: "hazsub_risk_entry_id_fk" }).onDelete("set null"),
  uniqueIndex("prevention_hazardous_substances_name_unique").on(sql`lower(${table.name})`).where(sql`${table.status} = 'vigente'`),
  index("prevention_hazardous_substances_product_idx").on(table.productId),
  check("prevention_hazardous_substances_status_valid", sql`${table.status} IN ('vigente', 'retirada')`),
  check("prevention_hazardous_substances_un_valid", sql`${table.unNumber} IS NULL OR ${table.unNumber} ~ '^(UN)?[0-9]{4}$'`),
])

/** Puestos que usan la sustancia: alimenta el bloque N°4 del registro del art. 15. */
export const preventionSubstancePositions = pgTable("prevention_substance_positions", {
  substanceId:      text("substance_id").notNull(),
  workerPositionId: text("worker_position_id").notNull(),
}, (table) => [
  foreignKey({ columns: [table.substanceId], foreignColumns: [preventionHazardousSubstances.id], name: "hazsub_position_substance_id_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.workerPositionId], foreignColumns: [workerPositions.id], name: "hazsub_position_worker_position_id_fk" }).onDelete("cascade"),
  primaryKey({ name: "prevention_substance_positions_pk", columns: [table.substanceId, table.workerPositionId] }),
])

/** Constancia de entrega de la HDS al transportar (art. 31 DS 298): por viaje o cliente. */
export const preventionSdsDeliveries = pgTable("prevention_sds_deliveries", {
  id:              text("id").primaryKey(),
  substanceId:     text("substance_id").notNull(),
  worksiteId:      text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  deliveredOn:     text("delivered_on").notNull(),
  /** Viaje, cliente o destino. */
  tripOrClient:    text("trip_or_client").notNull(),
  /** `guia_despacho` | `factura`. */
  documentType:    text("document_type").notNull(),
  documentNumber:  text("document_number").notNull(),
  recordedByUserId: text("recorded_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.substanceId], foreignColumns: [preventionHazardousSubstances.id], name: "sds_delivery_substance_id_fk" }).onDelete("restrict"),
  index("prevention_sds_deliveries_substance_idx").on(table.substanceId, table.deliveredOn),
  check("prevention_sds_deliveries_document_type_valid", sql`${table.documentType} IN ('guia_despacho', 'factura')`),
])

/** Generador de lodos sanitarios (DS 4/2009): clase y autorización sanitaria con vencimiento. */
export const preventionSludgeGenerators = pgTable("prevention_sludge_generators", {
  id:              text("id").primaryKey(),
  name:            text("name").notNull(),
  worksiteId:      text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  /** `A` | `B` | `sin_clasificar`. */
  sludgeClass:     text("sludge_class").notNull(),
  authorizationNumber: text("authorization_number"),
  authorizationPath: text("authorization_path"),
  authorizationExpiresOn: text("authorization_expires_on"),
  /** `vigente` | `retirado`. */
  status:          text("status").notNull().default("vigente"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  check("prevention_sludge_generators_class_valid", sql`${table.sludgeClass} IN ('A', 'B', 'sin_clasificar')`),
  check("prevention_sludge_generators_status_valid", sql`${table.status} IN ('vigente', 'retirado')`),
])

/**
 * RIE-17: registro de residuos peligrosos (DS 148/2003 MINSAL). Una fila por
 * retiro; el N° de declaración SIDREP queda como referencia.
 */
export const preventionWasteRecords = pgTable("prevention_waste_records", {
  id:              text("id").primaryKey(),
  worksiteId:      text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  wasteName:       text("waste_name").notNull(),
  /** Característica de peligrosidad (DS 148 art. 11): toxicidad, inflamabilidad, reactividad, corrosividad. */
  hazardClass:     text("hazard_class").notNull(),
  quantity:        text("quantity").notNull(),
  unit:            text("unit").notNull(),
  generatedOn:     text("generated_on"),
  removedOn:       text("removed_on"),
  carrierName:     text("carrier_name"),
  destinationName: text("destination_name"),
  sidrepReference: text("sidrep_reference"),
  evidencePath:    text("evidence_path"),
  notes:           text("notes"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_waste_records_worksite_idx").on(table.worksiteId, table.removedOn),
  check("prevention_waste_records_class_valid", sql`${table.hazardClass} IN ('toxicidad', 'inflamabilidad', 'reactividad', 'corrosividad', 'otra')`),
])

/**
 * RIE-17: control DS 298 de los equipos que transportan sustancias peligrosas
 * que la flota no registra (tacógrafo u otro registrador de velocidad y
 * distancia). Tabla propia de Prevención: no escribe `fuel_vehicles`.
 */
export const preventionTransportVehicleChecks = pgTable("prevention_transport_vehicle_checks", {
  vehicleId:       text("vehicle_id").primaryKey(),
  hasSpeedRecorder: boolean("has_speed_recorder").notNull(),
  notes:           text("notes"),
  checkedByUserId: text("checked_by_user_id").notNull(),
  checkedAt:       timestamp("checked_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.vehicleId], foreignColumns: [fuelVehicles.id], name: "prev_transport_check_vehicle_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.checkedByUserId], foreignColumns: [users.id], name: "prev_transport_check_user_fk" }).onDelete("restrict"),
])

export type PreventionWasteRecord = typeof preventionWasteRecords.$inferSelect
export type PreventionHazardousSubstance = typeof preventionHazardousSubstances.$inferSelect
export type PreventionSdsDelivery = typeof preventionSdsDeliveries.$inferSelect
export type PreventionSludgeGenerator = typeof preventionSludgeGenerators.$inferSelect
