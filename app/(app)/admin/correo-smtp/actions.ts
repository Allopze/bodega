"use server"

import { safeActionMessage } from "@/lib/action-error"

import { revalidatePath } from "next/cache"
import { requirePermission } from "@/lib/auth/can"
import { setEmailsEnabled } from "@/lib/services/system-settings"
import { testProviderConnection } from "@/lib/services/smtp-settings"
import { clearResendSettings, saveResendSettings } from "@/lib/services/resend-settings"
import {
  clearBrevoSettings,
  clearEmailRoutingSettings,
  EmailRoutingValidationError,
  saveBrevoSettings,
  saveEmailRoutingSettings,
} from "@/lib/services/email-delivery-settings"
import { EncryptedSettingsError, type SettingsActor } from "@/lib/services/encrypted-settings"
import { EMAIL_PROVIDER_LABELS, isEmailProviderId, type EmailProviderId } from "@/lib/email/providers/types"
import { recordAudit } from "@/lib/audit"
import type { ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/correo-smtp"

/** Tope razonable: las claves reales de los proveedores miden unas decenas de caracteres. */
const API_KEY_MAX_LENGTH = 256

/** Los errores tipificados del helper de ajustes tienen un texto propio y accionable. */
function providerSettingsErrorMessage(provider: EmailProviderId, error: unknown, fallback: string): string {
  if (error instanceof EncryptedSettingsError) {
    switch (error.code) {
      case "SETTINGS_KEYRING_REQUIRED":
        return `No hay llavero de cifrado activo en el servidor (DTE_SETTINGS_KEYRING): no se guardan claves en texto plano. Mientras tanto se sigue usando la clave de ${EMAIL_PROVIDER_LABELS[provider]} del servidor (.env).`
      case "SETTINGS_FIELD_CONFLICT":
        return "Escribe una clave nueva o marca «Borrar», no ambas cosas a la vez."
    }
  }
  return safeActionMessage(error, fallback)
}

type KeyInput = { apiKey: string; clearApiKey: boolean }
type KeySaver = (input: KeyInput, actor: SettingsActor) => Promise<{ changed: boolean }>

/**
 * Guarda (o borra) la clave de API de un proveedor. Es de solo escritura: vacío
 * conserva la guardada y borrar es explícito (`clearApiKey`). La clave nunca
 * vuelve en la respuesta. Brevo y Resend comparten esta lógica a propósito:
 * una clave con un formato aceptado en uno y rechazado en el otro sería una
 * sorpresa que sólo se descubre al rotar credenciales.
 */
async function saveProviderApiKey(
  provider: EmailProviderId,
  save: KeySaver,
  formData: FormData,
): Promise<ActionState> {
  const label = EMAIL_PROVIDER_LABELS[provider]
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos para configurar el correo" }
  }

  const rawKey = formData.get("apiKey")
  // Se recorta: una clave pegada con un salto de línea final es el error más común.
  const apiKey = typeof rawKey === "string" ? rawKey.trim() : ""
  const clearApiKey = formData.get("clearApiKey") === "on"

  if (apiKey && (/\s/.test(apiKey) || apiKey.length > API_KEY_MAX_LENGTH)) {
    return { ok: false, message: "La clave de API no tiene un formato válido: no debe llevar espacios." }
  }
  if (!apiKey && !clearApiKey) {
    return { ok: true, unchanged: true, message: "No hay cambios que guardar" }
  }

  try {
    const result = await save(
      { apiKey, clearApiKey },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
    revalidatePath(REVALIDATE)
    if (!result.changed) return { ok: true, unchanged: true, message: "No hay cambios que guardar" }
    return {
      ok: true,
      message: clearApiKey
        ? `Clave de ${label} borrada; se usa la del servidor (.env) si existe`
        : `Clave de ${label} guardada`,
    }
  } catch (error) {
    return { ok: false, message: providerSettingsErrorMessage(provider, error, `No fue posible guardar la clave de ${label}.`) }
  }
}

/** Borra lo guardado de un proveedor: el envío vuelve a su clave del `.env`, si hay. */
async function restoreProviderSettings(
  provider: EmailProviderId,
  clear: (actor: SettingsActor) => Promise<unknown>,
): Promise<{ ok: boolean; message: string }> {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos para configurar el correo" }
  }

  try {
    await clear({ userId: session.user.id, userEmail: session.user.email ?? undefined })
  } catch (error) {
    return { ok: false, message: providerSettingsErrorMessage(provider, error, "No fue posible restaurar la configuración del servidor.") }
  }

  revalidatePath(REVALIDATE)
  return {
    ok: true,
    message: `Se restauró la configuración del servidor: ${EMAIL_PROVIDER_LABELS[provider]} usa la clave del .env, si existe`,
  }
}

/** Guarda (o borra) la clave de API de Resend. */
export async function saveResendApiKeyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return saveProviderApiKey("resend", saveResendSettings, formData)
}

/** Borra lo guardado de Resend en la plataforma: vuelve a la clave del `.env`, si hay. */
export async function restoreResendSettingsAction(): Promise<{ ok: boolean; message: string }> {
  return restoreProviderSettings("resend", clearResendSettings)
}

/** Guarda (o borra) la clave de API de Brevo. */
export async function saveBrevoApiKeyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return saveProviderApiKey("brevo", saveBrevoSettings, formData)
}

/** Borra lo guardado de Brevo en la plataforma: vuelve a la clave del `.env`, si hay. */
export async function restoreBrevoSettingsAction(): Promise<{ ok: boolean; message: string }> {
  return restoreProviderSettings("brevo", clearBrevoSettings)
}

/** «Brevo → Resend» o «sólo Brevo»: la ruta tal como queda, para confirmarla en el mensaje. */
function describeRoute(primary: EmailProviderId, secondary: EmailProviderId | "none"): string {
  const first = EMAIL_PROVIDER_LABELS[primary]
  return secondary === "none" ? `sólo ${first}` : `${first} → ${EMAIL_PROVIDER_LABELS[secondary]}`
}

/**
 * Guarda el orden de los proveedores. Los valores llegan del cliente: se validan
 * acá contra la lista cerrada de proveedores, y el servicio vuelve a validar (y a
 * normalizar principal == secundario a «sin respaldo») antes de escribir.
 */
export async function saveEmailRoutingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos para configurar el correo" }
  }

  const rawPrimary = formData.get("primary")
  const rawSecondary = formData.get("secondary")
  const primary = typeof rawPrimary === "string" ? rawPrimary.trim().toLowerCase() : ""
  const secondary = typeof rawSecondary === "string" ? rawSecondary.trim().toLowerCase() : ""

  if (!isEmailProviderId(primary)) {
    return {
      ok: false,
      message: "El proveedor principal no es válido.",
      fieldErrors: { primary: ["Elige Brevo o Resend como proveedor principal."] },
    }
  }
  if (secondary !== "none" && !isEmailProviderId(secondary)) {
    return {
      ok: false,
      message: "El proveedor secundario no es válido.",
      fieldErrors: { secondary: ["Elige Brevo, Resend o «Sin respaldo» como proveedor secundario."] },
    }
  }

  try {
    const result = await saveEmailRoutingSettings(
      { primary, secondary },
      { userId: session.user.id, userEmail: session.user.email ?? undefined },
    )
    revalidatePath(REVALIDATE)
    if (!result.changed) return { ok: true, unchanged: true, message: "No hay cambios que guardar" }
    // Lo que rige es lo que el servicio dejó guardado: con principal == secundario queda «sin respaldo».
    const effectiveSecondary = secondary === primary ? "none" : secondary
    return { ok: true, message: `Ruta de envío guardada: ${describeRoute(primary, effectiveSecondary)}` }
  } catch (error) {
    if (error instanceof EmailRoutingValidationError) {
      return { ok: false, message: error.message }
    }
    return { ok: false, message: safeActionMessage(error, "No fue posible guardar la ruta de envío.") }
  }
}

/** Borra el orden guardado: el envío vuelve al orden del `.env` o, sin él, a Brevo → Resend. */
export async function restoreEmailRoutingAction(): Promise<{ ok: boolean; message: string }> {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos para configurar el correo" }
  }

  try {
    await clearEmailRoutingSettings({ userId: session.user.id, userEmail: session.user.email ?? undefined })
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No fue posible restaurar el orden del servidor.") }
  }

  revalidatePath(REVALIDATE)
  return { ok: true, message: "Se restauró el orden del servidor: el envío usa el del .env o, sin él, Brevo → Resend" }
}

export async function setEmailsEnabledAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos para configurar el sistema" }
  }

  const enabled = formData.get("emailsEnabled") === "on"

  try {
    await setEmailsEnabled(enabled, session.user.id, session.user.email ?? undefined)
  } catch {
    return { ok: false, message: "No se pudo actualizar la configuración" }
  }

  revalidatePath(REVALIDATE)
  return { ok: true, message: enabled ? "Correos activados" : "Correos desactivados" }
}

/**
 * Prueba directa por un proveedor, sin respaldo: la tarjeta de Brevo prueba a
 * Brevo y la de Resend a Resend, aunque el otro estuviera sano. El id llega del
 * cliente, así que se valida contra la lista cerrada antes de enviar nada.
 */
export async function testProviderAction(provider: EmailProviderId): Promise<ActionState & { provider?: EmailProviderId }> {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    return { ok: false, message: "Sin permisos" }
  }

  if (!isEmailProviderId(provider)) {
    return { ok: false, message: "Proveedor de correo desconocido" }
  }
  const label = EMAIL_PROVIDER_LABELS[provider]

  const to = session.user.email
  if (!to) {
    return { ok: false, message: "El usuario autenticado no tiene correo registrado", provider }
  }

  let result: Awaited<ReturnType<typeof testProviderConnection>>
  try {
    result = await testProviderConnection(provider, to)
  } catch (error) {
    result = {
      ok: false,
      error: safeActionMessage(error, "No se pudo contactar al proveedor de correo"),
    }
  }
  try {
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "smtp_delivery_test",
      entityId: provider,
      newState: {
        attemptedAt: new Date().toISOString(),
        recipient: to,
        result: result.ok ? "sent" : "failed",
        error: result.ok ? undefined : result.error,
      },
    })
  } catch {
    return {
      ok: false,
      message: result.ok
        ? "El correo de prueba fue enviado, pero no se pudo registrar la auditoría."
        : "La prueba falló y no se pudo registrar la auditoría.",
      provider,
    }
  }
  // La pantalla lee la última prueba de la auditoría: sin esto el resultado recién
  // registrado no aparecería hasta recargar a mano.
  revalidatePath(REVALIDATE)
  if (result.ok) {
    return { ok: true, message: `Correo de prueba enviado por ${label} a ${to}`, provider }
  }
  return { ok: false, message: result.error, provider }
}
