"use server"

import { safeActionMessage } from "@/lib/action-error"

import { requireAuth } from "@/lib/auth/can"
import { getVapidPublicKey, isPushConfigured } from "@/lib/push/webpush"
import { markNotificationRead, markAllNotificationsRead } from "@/lib/services/notifications"
import {
  isPushEndpointOwnedBy, pushSubscriptionInputSchema, pushUnsubscribeInputSchema, removePushSubscription, upsertPushSubscription,
} from "@/lib/services/push-subscriptions"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"
import { revalidatePath } from "next/cache"

/**
 * Mark a single notification as read.
 * Server Action (CSRF-safe) — replaces the former POST /api/notifications.
 */
export async function markReadAction(notificationId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const session = await requireAuth()
    await markNotificationRead(notificationId, session.user.id)
    revalidatePath("/") // notifications appear in the global layout
    return { ok: true }
  } catch (e) {
    return { ok: false, error: safeActionMessage(e, "Error al marcar como leída") }
  }
}

/**
 * Mark all notifications as read.
 * Server Action (CSRF-safe) — replaces the former POST /api/notifications markAll.
 */
export async function markAllReadAction(): Promise<{ ok: boolean; error?: string }> {
  try {
    const session = await requireAuth()
    await markAllNotificationsRead(session.user.id)
    revalidatePath("/")
    return { ok: true }
  } catch (e) {
    return { ok: false, error: safeActionMessage(e, "Error al marcar como leídas") }
  }
}

/* ── Avisos al teléfono (web push, AV-6) ───────────────────────────────────
 * La campana ofrece activarlos en este dispositivo. El navegador crea la suscripción (`public/push-sw.js`) y estas
 * acciones la guardan o la quitan A NOMBRE de quien tiene la sesión: un equipo compartido queda con el último que la
 * activó. La app del mecánico tiene su propia ruta (`/api/mantencion/push`, con la credencial de dispositivo).
 */

export interface PushStatus {
  /** El servidor tiene claves VAPID: sin ellas no hay nada que ofrecer. */
  enabled: boolean
  publicKey: string | null
  /** Este navegador ya está registrado a nombre de quien pregunta. */
  registered: boolean
}

/** Dar de alta o de baja avisos no es algo que se haga seguido: 20 por hora y cuenta sobran. */
const PUSH_CHANGE_LIMIT = { maxAttempts: 20, lockMs: 60 * 60_000 } as const

/** Si el servidor puede enviar avisos al dispositivo y si `endpoint` (el de este navegador, si ya tiene) es de quien pregunta. */
export async function getPushStatusAction(endpoint?: string | null): Promise<{ ok: boolean; message?: string; data?: PushStatus }> {
  try {
    const session = await requireAuth()
    const enabled = isPushConfigured()
    const registered = enabled && typeof endpoint === "string" && endpoint.length > 0
      ? await isPushEndpointOwnedBy(session.user.id, endpoint)
      : false
    return { ok: true, data: { enabled, publicKey: enabled ? getVapidPublicKey() : null, registered } }
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "No se pudo consultar los avisos del dispositivo") }
  }
}

/** Guarda la suscripción de este navegador (`PushSubscription.toJSON()`) a nombre de quien tiene la sesión. */
export async function subscribePushAction(subscription: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const session = await requireAuth()
    if (!isPushConfigured()) return { ok: false, message: "Los avisos al teléfono todavía no están habilitados en la plataforma." }
    const limit = await consumeFixedWindowLimit(`push-change:${session.user.id}`, PUSH_CHANGE_LIMIT)
    if (!limit.allowed) return { ok: false, message: "Cambiaste los avisos demasiadas veces seguidas. Espera un rato y vuelve a intentarlo." }
    const parsed = pushSubscriptionInputSchema.safeParse(subscription)
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "La suscripción del dispositivo no es válida." }
    await upsertPushSubscription({ userId: session.user.id, subscription: parsed.data, channel: "platform" })
    return { ok: true, message: "Avisos activados en este dispositivo." }
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "No se pudieron activar los avisos") }
  }
}

/** Quita la suscripción de este navegador de quien tiene la sesión. */
export async function unsubscribePushAction(endpoint: string): Promise<{ ok: boolean; message?: string }> {
  try {
    const session = await requireAuth()
    const parsed = pushUnsubscribeInputSchema.safeParse({ endpoint })
    if (!parsed.success) return { ok: false, message: "Falta el dispositivo que se quiere dar de baja." }
    await removePushSubscription(session.user.id, parsed.data.endpoint)
    return { ok: true, message: "Avisos desactivados en este dispositivo." }
  } catch (e) {
    return { ok: false, message: safeActionMessage(e, "No se pudieron desactivar los avisos") }
  }
}
