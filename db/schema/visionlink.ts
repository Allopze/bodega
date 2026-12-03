import { doublePrecision, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/*
 * Telemetría de Cat VisionLink: fallas (Faults History) y foto actual del equipo (Asset Summary).
 *
 * La llave de ambas tablas es el NÚMERO DE SERIE (en mayúsculas), no el vehículo: el vínculo
 * `fuel_vehicles.serial_number` puede cargarse después de que VisionLink ya reporte el equipo, y las
 * fallas no deben perderse mientras tanto. Por eso no hay FK a `fuel_vehicles`: el equipo se resuelve
 * al leer, cruzando `upper(trim(fuel_vehicles.serial_number))` con `serial_number`.
 */

/**
 * Una falla (código de diagnóstico o evento) reportada por el equipo.
 *
 * - `fault_key` identifica la falla de forma estable entre corridas (marca, serie, hora de ocurrencia,
 *   tipo y código `mid|cid|eid|fmi|spn`): el sync horario vuelve a traer la misma falla y debe
 *   actualizar la fila, no duplicarla. Si cambian `occurrences` o `received_at`, se reescriben.
 * - `description` y `source_description` quedan tal como llegan (en inglés): la API no traduce.
 * - Los campos ausentes en la respuesta se guardan `NULL`, nunca 0.
 */
export const visionlinkFaults = pgTable("visionlink_faults", {
  id: text("id").primaryKey(),
  faultKey: text("fault_key").notNull().unique(),
  serialNumber: text("serial_number").notNull(),
  make: text("make").notNull(),
  equipmentName: text("equipment_name"),
  model: text("model"),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true, mode: "string" }),
  severity: text("severity"),
  faultType: text("fault_type"),
  description: text("description").notNull().default(""),
  sourceDescription: text("source_description"),
  mid: integer("mid"),
  cid: integer("cid"),
  eid: integer("eid"),
  fmi: integer("fmi"),
  spn: integer("spn"),
  occurrences: integer("occurrences"),
  hourMeter: doublePrecision("hour_meter"),
  odometerKm: doublePrecision("odometer_km"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  address: text("address"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("visionlink_faults_serial_occurred_idx").on(table.serialNumber, table.occurredAt.desc()),
])

/**
 * Última foto conocida de cada equipo, desde Asset Summary: una fila por serie, reescrita en cada corrida.
 *
 * Cada medición trae su propia hora de reporte (`*_at`): un horómetro viejo con ubicación nueva es normal,
 * y con ellas se decide si el equipo está «sin reportar». Lo que la API no entrega se guarda `NULL`, nunca 0.
 */
export const visionlinkAssetStatus = pgTable("visionlink_asset_status", {
  serialNumber: text("serial_number").primaryKey(),
  make: text("make"),
  equipmentName: text("equipment_name"),
  model: text("model"),
  subscription: text("subscription"),
  assetStatus: text("asset_status"),
  deviceStatus: text("device_status"),
  deviceType: text("device_type"),
  hourMeter: doublePrecision("hour_meter"),
  hourMeterAt: timestamp("hour_meter_at", { withTimezone: true, mode: "string" }),
  odometerKm: doublePrecision("odometer_km"),
  odometerAt: timestamp("odometer_at", { withTimezone: true, mode: "string" }),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  address: text("address"),
  locationAt: timestamp("location_at", { withTimezone: true, mode: "string" }),
  fuelLevelPct: doublePrecision("fuel_level_pct"),
  fuelLevelAt: timestamp("fuel_level_at", { withTimezone: true, mode: "string" }),
  lifetimeFuelLiters: doublePrecision("lifetime_fuel_liters"),
  batteryVolts: doublePrecision("battery_volts"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true, mode: "string" }).notNull(),
})
