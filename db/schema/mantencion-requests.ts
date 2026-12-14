import { sql } from "drizzle-orm"
import { check, foreignKey, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "./fuel-vehicles"
import { users } from "./users"
import { worksites } from "./worksites"
import { mantWorkOrders } from "./mantencion-work-orders"

/**
 * Lo que el mecánico le pide a su jefatura desde la app (Oleada 3, MEC-OT-REQ y MEC-COR-1). Es una bitácora que sólo se
 * agrega: ninguna fila se edita ni se borra; si algo está «abierto» o «resuelto» se deduce del estado de aquello a lo que
 * apunta (el registro, la OT, la nota), nunca de una marca guardada aquí.
 *
 * `id` lo genera el teléfono (UUID) y es la clave de idempotencia del envío: el mismo pedido llega tres veces por mala
 * señal y queda una sola fila (y, si pedía una OT, una sola OT).
 *
 * Dos clases de pedido:
 * - `work_order`: «Avisar a mi jefatura». El mecánico no tiene `mant:ot:create`; en vez de pedirla de palabra, la OT nace
 *   «por asignar» con su equipo y su línea de texto (`work_order_id`), y `requested_by_user_id` es quien la pide: la OT queda a
 *   nombre de quien la pide; la jefatura elige a quién asignar.
 * - `correction`: «Pedir corrección» de algo que ya envió y no puede editar (un registro firmado, el ingreso de una OT o una
 *   nota de pedido). `target_type` y `target_id` dicen qué (para `entry`, el id de la OT); `text` es el motivo.
 *
 * `worksite_id` es la faena del destino: de ella sale quién decide (`resolveWorksiteOwners`, la misma regla de la cola).
 */
export const mantMechanicRequests = pgTable("mant_mechanic_requests", {
  id:                text("id").primaryKey(),
  kind:              text("kind").notNull(),
  requestedByUserId: text("requested_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  worksiteId:        text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  vehicleId:         text("vehicle_id").references(() => fuelVehicles.id, { onDelete: "restrict" }),
  /** La OT que nació del pedido (`work_order`) o la del ingreso que se pide corregir (`correction` sobre `entry`). */
  workOrderId:       text("work_order_id"),
  /** Sólo `correction`: `record`, `entry` o `note`. */
  targetType:        text("target_type"),
  /** Sólo `correction`: el registro, la OT (del ingreso) o la nota. */
  targetId:          text("target_id"),
  /** La línea que escribió el mecánico (pedido de OT) o el motivo de la corrección. */
  text:              text("text").notNull(),
  deviceId:          text("device_id"),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  // Nombre explícito: el autogenerado de esta FK pasa de 63 bytes y Postgres lo truncaría.
  foreignKey({ columns: [table.workOrderId], foreignColumns: [mantWorkOrders.id], name: "mant_mechanic_requests_work_order_fk" }).onDelete("restrict"),
  index("mant_mechanic_requests_user_idx").on(table.requestedByUserId, table.createdAt.desc()),
  index("mant_mechanic_requests_worksite_idx").on(table.worksiteId, table.kind),
  index("mant_mechanic_requests_vehicle_idx").on(table.vehicleId),
  // Una OT nace de a lo más un pedido: el reenvío con otro id no la duplica.
  uniqueIndex("mant_mechanic_requests_work_order_unique").on(table.workOrderId).where(sql`${table.kind} = 'work_order'`),
  index("mant_mechanic_requests_target_idx").on(table.targetType, table.targetId).where(sql`${table.kind} = 'correction'`),
  check("mant_mechanic_requests_kind_valid", sql`${table.kind} IN ('work_order', 'correction')`),
  check("mant_mechanic_requests_shape_valid", sql`
    (${table.kind} = 'work_order' AND ${table.workOrderId} IS NOT NULL AND ${table.vehicleId} IS NOT NULL
      AND ${table.targetType} IS NULL AND ${table.targetId} IS NULL)
    OR (${table.kind} = 'correction' AND ${table.targetType} IN ('record', 'entry', 'note') AND ${table.targetId} IS NOT NULL
      AND (${table.targetType} <> 'entry' OR ${table.workOrderId} IS NOT NULL))
  `),
  check("mant_mechanic_requests_text_valid", sql`char_length(trim(${table.text})) >= 5`),
])
