import { sql } from "drizzle-orm"
import { check, foreignKey, index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"
import { mantWorkOrders } from "./mantencion-work-orders"
import { users } from "./users"
import { worksites } from "./worksites"

/**
 * Lo que la sincronización de la app del mecánico NO aceptó (Oleada 4, MEC-REJ-1, F8). El teléfono guarda lo que el servidor
 * rechaza («Rechazado», con su motivo) y ahí se queda: la jefatura veía la OT «En taller» sin saber por qué no avanzaba. Esta
 * bitácora lo deja también en la plataforma, con quién, qué equipo, qué OT, el motivo y cuándo.
 *
 * Sólo entra un rechazo DEFINITIVO del servidor (los `code` que la app lee como «Rechazado»: `rejected`, `invalid`,
 * `missing_photos`, `not_found`) y con estado 403, 409, 413 o 422. Se quedan fuera lo que no es un veredicto sobre el envío: los
 * 401 (credencial), 429 (límite), 408/5xx (la plataforma no pudo) y el 409 `retry` de una foto que llegó alterada.
 *
 * `operation_id` es el id que genera el teléfono para ese envío (el del registro, de la operación de OT, de la nota, del pedido,
 * del taller; para una respuesta a una observación, el id de la observación). Reenviar lo mismo y que lo rechacen otra vez no
 * duplica la fila: suma `attempts`. Sin id (el cuerpo no se pudo leer), o con la persona sobre el tope diario de filas, los envíos del
 * día se juntan en UNA fila por persona y clase con el id `sin-id:AAAA-MM-DD`: la bitácora no crece con lo que alguien mande.
 *
 * `worksite_id`, `vehicle_id` y `work_order_id` se resuelven en el servidor (nunca se confía en lo que dice el cuerpo): quedan
 * nulos si el cuerpo no los trae, no existen o no son de una faena de quien envía (ni la OT, nota o registro suyo). `worksite_id` es la
 * faena del destino y de ella sale quién decide; sin destino válido, la primera faena de quien envía.
 *
 * `reviewed_at` / `reviewed_by_user_id`: la jefatura lo marcó «Revisado» y sale de la lista de pendientes. No se borra nada.
 */
export const mantSyncRejections = pgTable("mant_sync_rejections", {
  id:               text("id").primaryKey(),
  /** `record`, `work_order`, `parts_note`, `request`, `workshop`, `observation` o `photo`. */
  kind:             text("kind").notNull(),
  operationId:      text("operation_id"),
  /** Quien envió: el dueño de la credencial del teléfono. */
  userId:           text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  deviceId:         text("device_id"),
  worksiteId:       text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  vehicleId:        text("vehicle_id").references(() => fuelVehicles.id, { onDelete: "set null" }),
  workOrderId:      text("work_order_id"),
  /** Una operación de OT: `start`, `estimate`, `items`, `finish`; un pedido: `work_order` o `correction`; el taller: `sigue` o `salio`. */
  action:           text("action"),
  httpStatus:       integer("http_status").notNull(),
  code:             text("code").notNull(),
  field:            text("field"),
  /** El motivo, tal como lo mostró el teléfono (español, mostrable). */
  message:          text("message").notNull(),
  /** Cuántas veces llegó este mismo envío y se rechazó. */
  attempts:         integer("attempts").notNull().default(1),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  lastRejectedAt:   timestamp("last_rejected_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  reviewedAt:       timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  reviewedByUserId: text("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  // Nombre explícito: el autogenerado de esta FK pasa de 63 bytes y Postgres lo truncaría.
  foreignKey({ columns: [table.workOrderId], foreignColumns: [mantWorkOrders.id], name: "mant_sync_rejections_work_order_fk" }).onDelete("set null"),
  uniqueIndex("mant_sync_rejections_operation_unique").on(table.userId, table.kind, table.operationId).where(sql`${table.operationId} IS NOT NULL`),
  index("mant_sync_rejections_work_order_idx").on(table.workOrderId, table.lastRejectedAt.desc()).where(sql`${table.workOrderId} IS NOT NULL`),
  index("mant_sync_rejections_open_idx").on(table.worksiteId, table.lastRejectedAt.desc()).where(sql`${table.reviewedAt} IS NULL`),
  index("mant_sync_rejections_user_idx").on(table.userId, table.lastRejectedAt.desc()),
  check("mant_sync_rejections_kind_valid", sql`${table.kind} IN ('record', 'work_order', 'parts_note', 'request', 'workshop', 'observation', 'photo')`),
  check("mant_sync_rejections_status_valid", sql`${table.httpStatus} IN (403, 409, 413, 422)`),
  check("mant_sync_rejections_message_valid", sql`char_length(trim(${table.message})) > 0`),
  check("mant_sync_rejections_attempts_valid", sql`${table.attempts} >= 1`),
])
