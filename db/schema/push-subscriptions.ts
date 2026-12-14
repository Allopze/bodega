import { sql } from "drizzle-orm"
import { check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "./users"

/* ── Avisos al teléfono (web push) ─────────────────────────────────────────
 * Una fila por suscripción del navegador (`PushSubscription`): el `endpoint` lo
 * entrega el servicio de push del navegador (FCM, Apple, Mozilla, Windows) y
 * `p256dh` + `auth` son las llaves con que se cifra cada mensaje para ESE
 * teléfono. Sólo se avisa por aquí lo urgente (`lib/push/urgent.ts`); todo lo
 * demás sigue en la campana y el correo.
 *
 * `channel` dice desde dónde se suscribió el teléfono:
 *  - `platform`: la plataforma en el navegador (`public/push-sw.js`, scope «/»).
 *  - `mant_app`: la app del mecánico instalada (`public/mant-sw.js`, scope
 *    `/m/mantencion`); ahí `device_id` es el del teléfono y la suscripción nace y
 *    muere con su credencial de dispositivo (revocarla borra la suscripción).
 *
 * El `endpoint` es único: un teléfono compartido queda con el ÚLTIMO usuario que
 * activó los avisos (el upsert reasigna `user_id`), así el aviso de una persona
 * no suena en el teléfono de otra. Una suscripción que el servicio de push
 * declara muerta (404 o 410) se borra al intentar enviarle.
 *
 * Nada del trabajador vive aquí más allá de a quién pertenece el teléfono.
 */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id:         text("id").primaryKey(),
  userId:     text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint:   text("endpoint").notNull(),
  p256dh:     text("p256dh").notNull(),
  auth:       text("auth").notNull(),
  channel:    text("channel").notNull(),
  /** Sólo `mant_app`: el teléfono que acredita la credencial (`mant_device_credentials.device_id`). */
  deviceId:   text("device_id"),
  createdAt:  timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  /** Último alta o último mensaje entregado: dice si el teléfono sigue vivo. */
  lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
  index("push_subscriptions_user_idx").on(table.userId),
  index("push_subscriptions_user_device_idx").on(table.userId, table.deviceId),
  check("push_subscriptions_channel_valid", sql`${table.channel} IN ('platform', 'mant_app')`),
  check("push_subscriptions_device_for_app", sql`${table.channel} <> 'mant_app' OR ${table.deviceId} IS NOT NULL`),
])
