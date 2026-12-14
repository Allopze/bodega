import { and, eq, gt, inArray, isNull } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { mantDeviceCredentials, pushSubscriptions, users } from "@/db/schema"
import { isAllowedPushEndpoint, PUSH_ENDPOINT_MAX } from "@/lib/push/endpoint"
import { nanoid } from "@/lib/id"

/**
 * Suscripciones de web push: alta (upsert por endpoint), baja y la lista de a quién enviarle.
 * El envío mismo vive en `lib/push/` (`webpush.ts`, `dispatch.ts`).
 */

export type PushChannel = "platform" | "mant_app"

/** Largo en base64url de una llave P-256 sin comprimir (65 bytes) y del secreto de autenticación (16 bytes). */
const P256DH = /^[A-Za-z0-9_-]{86,88}={0,2}$/
const AUTH = /^[A-Za-z0-9_-]{22,24}={0,2}$/

/** La forma de `PushSubscription.toJSON()` del navegador, la única que acepta el servidor. */
export const pushSubscriptionInputSchema = z.object({
  /** Chrome lo manda siempre (casi siempre `null`); no se usa. */
  expirationTime: z.number().nullable().optional(),
  endpoint: z.string().max(PUSH_ENDPOINT_MAX).refine(isAllowedPushEndpoint, "Este navegador usa un servicio de avisos que la plataforma no admite."),
  keys: z.object({
    p256dh: z.string().regex(P256DH, "La suscripción del teléfono no es válida."),
    auth: z.string().regex(AUTH, "La suscripción del teléfono no es válida."),
  }),
}).strict()

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>

/** Cuerpo de la baja: sólo el endpoint del teléfono. */
export const pushUnsubscribeInputSchema = z.object({ endpoint: z.string().min(1).max(PUSH_ENDPOINT_MAX) }).strict()

/**
 * Alta o renovación de la suscripción de un teléfono. El `endpoint` es único: si ya estaba, la fila se REASIGNA a
 * quien llama (un teléfono compartido queda con el último usuario que activó los avisos) y se refrescan sus llaves.
 */
export async function upsertPushSubscription(input: {
  userId: string
  subscription: PushSubscriptionInput
  channel: PushChannel
  /** Obligatorio con `mant_app`: el teléfono que acredita la credencial. */
  deviceId?: string | null
}, client: Pick<Tx, "insert"> = db): Promise<void> {
  const { endpoint, keys } = input.subscription
  const deviceId = input.channel === "mant_app" ? input.deviceId ?? null : null
  if (input.channel === "mant_app" && !deviceId) throw new Error("La suscripción de la app del mecánico necesita el teléfono.")
  const now = new Date().toISOString()
  await client
    .insert(pushSubscriptions)
    .values({
      id: nanoid(),
      userId: input.userId,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      channel: input.channel,
      deviceId,
      createdAt: now,
      lastUsedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId: input.userId,
        p256dh: keys.p256dh,
        auth: keys.auth,
        channel: input.channel,
        deviceId,
        lastUsedAt: now,
      },
    })
}

/** Baja de la suscripción de quien llama. Si el teléfono ya pasó a otra persona (reasignado), no toca nada. */
export async function removePushSubscription(userId: string, endpoint: string): Promise<number> {
  const rows = await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
    .returning({ id: pushSubscriptions.id })
  return rows.length
}

/** El servicio de push la declaró muerta (404/410): se borra sin mirar de quién era. */
export async function deletePushSubscriptionById(id: string): Promise<void> {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id))
}

/**
 * Al revocar la credencial de un dispositivo de la app del mecánico, su suscripción muere con ella: ese teléfono ya
 * no debe recibir avisos. Corre dentro de la transacción de la revocación.
 */
export async function deleteMantAppPushForDevice(client: Pick<Tx, "delete">, userId: string, deviceId: string): Promise<void> {
  await client.delete(pushSubscriptions).where(and(
    eq(pushSubscriptions.userId, userId),
    eq(pushSubscriptions.deviceId, deviceId),
    eq(pushSubscriptions.channel, "mant_app"),
  ))
}

/** ¿Este teléfono ya está registrado a nombre de esta persona? (La interfaz lo usa para decir «activado».) */
export async function isPushEndpointOwnedBy(userId: string, endpoint: string): Promise<boolean> {
  if (!isAllowedPushEndpoint(endpoint)) return false
  const [row] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
    .limit(1)
  return Boolean(row)
}

export interface PushTarget {
  id: string
  userId: string
  endpoint: string
  p256dh: string
  auth: string
  channel: PushChannel
}

/**
 * A qué teléfonos enviarle lo de estas personas: sólo cuentas activas, y las suscripciones de la app del mecánico
 * únicamente mientras su credencial de dispositivo esté vigente (no revocada ni vencida).
 */
export async function listPushTargets(userIds: readonly string[]): Promise<PushTarget[]> {
  if (userIds.length === 0) return []
  const rows = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      channel: pushSubscriptions.channel,
      deviceId: pushSubscriptions.deviceId,
    })
    .from(pushSubscriptions)
    .innerJoin(users, and(eq(users.id, pushSubscriptions.userId), eq(users.isActive, true)))
    .where(inArray(pushSubscriptions.userId, [...userIds]))
  const appRows = rows.filter((row) => row.channel === "mant_app")
  const liveDevices = new Set<string>()
  if (appRows.length > 0) {
    const live = await db
      .select({ userId: mantDeviceCredentials.userId, deviceId: mantDeviceCredentials.deviceId })
      .from(mantDeviceCredentials)
      .where(and(
        inArray(mantDeviceCredentials.userId, [...new Set(appRows.map((row) => row.userId))]),
        isNull(mantDeviceCredentials.revokedAt),
        gt(mantDeviceCredentials.expiresAt, new Date().toISOString()),
      ))
    for (const row of live) liveDevices.add(`${row.userId}:${row.deviceId}`)
  }
  return rows
    .filter((row) => row.channel === "platform" || liveDevices.has(`${row.userId}:${row.deviceId}`))
    .map((row) => ({
      id: row.id,
      userId: row.userId,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      channel: row.channel as PushChannel,
    }))
}

/** Marca como vivas las suscripciones a las que sí se entregó un mensaje. */
export async function touchPushSubscriptions(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  await db
    .update(pushSubscriptions)
    .set({ lastUsedAt: new Date().toISOString() })
    .where(inArray(pushSubscriptions.id, [...ids]))
}
