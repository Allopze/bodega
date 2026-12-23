import { sql } from "drizzle-orm"
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"

const created = () => timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow()

// Publicaciones completas e inmutables. Un cambio de geometría y sus tarifas se activa en conjunto.
export const tollCatalogs = pgTable("fleet_toll_catalogs", {
  id: text("id").primaryKey(),
  author: text("author").notNull(),
  catalog: jsonb("catalog").notNull(),
  createdAt: created(),
})

export const tollProfiles = pgTable(
  "fleet_vehicle_toll_profiles",
  {
    id: text("id").primaryKey(),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => fuelVehicles.id),
    since: text("since").notNull(),
    category: text("category").notNull(),
    payment: text("payment").notNull(),
    author: text("author").notNull(),
    createdAt: created(),
  },
  (t) => [index("toll_profiles_by_vehicle").on(t.vehicleId, t.since)],
)

export const tollPassages = pgTable(
  "fleet_toll_passages",
  {
    id: text("id").primaryKey(),
    vehicleId: text("vehicle_id")
      .notNull()
      .references(() => fuelVehicles.id),
    day: text("day").notNull(),
    instant: timestamp("instant", { withTimezone: true, mode: "string" }).notNull(),
    start: timestamp("start_at", { withTimezone: true, mode: "string" }).notNull(),
    end: timestamp("end_at", { withTimezone: true, mode: "string" }).notNull(),
    provider: text("provider").notNull(),
    point: text("point").notNull(),
    direction: text("direction").notNull(),
    confidence: text("confidence").notNull(),
    catalog: text("catalog").notNull(),
  },
  (t) => [index("toll_passages_day").on(t.day, t.vehicleId), index("toll_passages_time").on(t.instant)],
)

export const tollImports = pgTable("fleet_toll_imports", {
  revision: text("revision").primaryKey(),
  previous: text("previous"),
  digest: text("digest").notNull(),
  month: text("month").notNull(),
  official: boolean("official").notNull(),
  author: text("author").notNull(),
  coverage: jsonb("coverage").$type<Record<string, string>>().notNull(),
  createdAt: created(),
})

export const tollCharges = pgTable(
  "fleet_toll_charges",
  {
    revision: text("revision")
      .notNull()
      .references(() => tollImports.revision),
    key: text("key").notNull(),
    account: text("account").notNull(),
    plate: text("plate").notNull(),
    day: text("day").notNull(),
    local: text("local").notNull(),
    timeKnown: boolean("time_known"),
    point: text("point").notNull(),
    direction: text("direction"),
    // Categoría con que cobró la concesionaria, tal como la escribe su portal. No todas la informan.
    category: text("category"),
    amount: integer("amount").notNull(),
  },
  (t) => [uniqueIndex("toll_charge_once").on(t.revision, t.key), index("toll_charge_day").on(t.day, t.plate)],
)

/**
 * Cola de consultas a los portales de las concesionarias. La llena la página de Peajes o el cron y
 * la vacía el servicio `peajes` (scripts/peajes-worker.ts), que es el único con navegador.
 */
export const tollQueries = pgTable(
  "fleet_toll_queries",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull(),
    month: text("month").notNull(),
    status: text("status").$type<"pending" | "running" | "done" | "failed">().notNull().default("pending"),
    /** Quién la pidió; `null` si la encoló el cron. */
    author: text("author"),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
    /** El servicio la renueva mientras trabaja. Sin latido reciente, otra vuelta la recupera. */
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true, mode: "string" }),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    coverage: text("coverage"),
    passes: integer("passes"),
    /** Motivo por el que no terminó. */
    error: text("error"),
    /** Avisos que dejaron la consulta incompleta. */
    notices: jsonb("notices").$type<string[]>().notNull().default([]),
    /** Cobros que una misma factura trae más de una vez. No suman al total: son por reclamar. */
    repeated: jsonb("repeated").$type<{ plate: string; at: string; point: string; amount: number; invoice: string }[]>().notNull().default([]),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("toll_query_active").on(t.account, t.month).where(sql`${t.status} in ('pending', 'running')`),
    index("toll_query_month").on(t.month, t.account, t.createdAt),
  ],
)
