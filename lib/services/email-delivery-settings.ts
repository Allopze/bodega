/**
 * lib/services/email-delivery-settings.ts
 *
 * Cómo sale el correo: qué proveedor va primero, cuál de respaldo y con qué
 * claves. Administrable desde Administración › Correo, con el `.env` del
 * servidor como respaldo.
 *
 * Brevo es el proveedor principal y Resend el secundario automático: la fachada
 * `lib/email/smtp.ts` recorre `readEmailDeliveryConfig().chain` y pasa al
 * siguiente cuando uno falla. Este módulo decide el orden y entrega las claves;
 * no envía nada.
 *
 * | Ajuste                | Se guarda en               | `.env`                     | Defecto  |
 * | --------------------- | -------------------------- | -------------------------- | -------- |
 * | Clave de Brevo        | `email.brevo.api_key`      | `BREVO_API_KEY`            | —        |
 * | Clave de Resend       | `email.resend.api_key`     | `RESEND_API_KEY`           | —        |
 * | Proveedor principal   | `email.delivery.primary`   | `EMAIL_PROVIDER_PRIMARY`   | `brevo`  |
 * | Proveedor secundario  | `email.delivery.secondary` | `EMAIL_PROVIDER_SECONDARY` | `resend` |
 *
 * La clave de Resend sigue siendo de `resend-settings.ts` (su grupo y su key no
 * cambian: lo ya guardado sigue valiendo); acá sólo se lee junto con las demás.
 *
 * ## Reglas
 *
 * - **Lo guardado gana; el `.env` es el respaldo, campo por campo.** Mientras
 *   nadie guarde nada desde la pantalla rige el `.env`, y sin `.env` los defectos.
 * - **Valor inválido → defecto.** Un orden mal escrito no apaga el correo: cae a
 *   Brevo → Resend. `none` apaga el secundario a propósito.
 * - **Principal == secundario → secundario `none`.** Reintentar con el mismo
 *   proveedor no es un respaldo. Se normaliza al leer Y al guardar.
 * - **Sobre ilegible → sin clave, no el `.env`.** Caer al entorno ahí sería
 *   enviar con la credencial ANTIGUA que la rotación vino a reemplazar. El
 *   proveedor queda `unreadable` y la cadena sigue con el otro.
 * - **Las claves jamás cruzan al navegador.** Ni enteras ni un prefijo: la
 *   pantalla recibe sólo `EmailDeliveryAdminStatus`.
 *
 * ## Caché
 *
 * `readEmailDeliveryConfig()` se consulta en CADA envío y un lote de
 * notificaciones son decenas. Una consulta por correo no es razonable: el
 * resultado se guarda 30 s en memoria del proceso (una recarga son tres lecturas
 * de `system_settings`, una por grupo) y se invalida al guardar o restaurar
 * cualquiera de los tres grupos, incluido el de Resend. Misma lógica que
 * `resend-settings.ts`: la caché es por proceso, sólo `app` envía correo y ante
 * varios workers el resto lo ve en ≤30 s. Si la BD no responde se usa el `.env`
 * (semántica del helper) y ese resultado también queda 30 s en caché.
 */

import {
  EMAIL_PROVIDER_IDS,
  isEmailProviderId,
  type EmailDeliveryConfig,
  type EmailProviderId,
  type SecondaryProviderChoice,
} from "@/lib/email/providers/types"
import {
  clearSettingsGroup,
  defineSettingsGroup,
  readSettingsAdminStatus,
  readSettingsGroup,
  saveSettingsGroup,
  type SettingSource,
  type SettingsActor,
  type SettingsEnvValues,
} from "@/lib/services/encrypted-settings"
import { RESEND_SETTINGS_GROUP } from "@/lib/services/resend-settings"

/* ── Definición de los grupos ────────────────────────────────────────────── */

export const BREVO_API_KEY_SETTING_KEY = "email.brevo.api_key"
export const EMAIL_PRIMARY_SETTING_KEY = "email.delivery.primary"
export const EMAIL_SECONDARY_SETTING_KEY = "email.delivery.secondary"

export const BREVO_SETTINGS_GROUP = defineSettingsGroup({
  name: "brevo",
  entityType: "brevo_settings",
  entityId: "brevo",
  fields: {
    apiKey: { key: BREVO_API_KEY_SETTING_KEY, secret: true },
  },
})

/** El orden de los proveedores no es un secreto: se guarda en claro y se audita con su valor. */
export const EMAIL_ROUTING_SETTINGS_GROUP = defineSettingsGroup({
  name: "email_routing",
  entityType: "email_routing_settings",
  entityId: "email_routing",
  fields: {
    primary: { key: EMAIL_PRIMARY_SETTING_KEY, secret: false },
    secondary: { key: EMAIL_SECONDARY_SETTING_KEY, secret: false },
  },
})

export const DEFAULT_PRIMARY_PROVIDER: EmailProviderId = "brevo"
export const DEFAULT_SECONDARY_PROVIDER: SecondaryProviderChoice = "resend"

type BrevoField = keyof typeof BREVO_SETTINGS_GROUP.fields
type RoutingField = keyof typeof EMAIL_ROUTING_SETTINGS_GROUP.fields
type ResendField = keyof typeof RESEND_SETTINGS_GROUP.fields

/* ── Normalización (pura) ────────────────────────────────────────────────── */

function clean(raw: string | null | undefined): string {
  return raw?.trim().toLowerCase() ?? ""
}

/** Principal válido, o `brevo` si el valor falta o no es un proveedor conocido. */
export function normalizePrimary(raw: string | null | undefined): EmailProviderId {
  const value = clean(raw)
  return isEmailProviderId(value) ? value : DEFAULT_PRIMARY_PROVIDER
}

/**
 * Secundario válido (`resend`, `brevo` o `none`). Si el valor falta o es
 * inválido, el respaldo es el OTRO proveedor (con el principal por defecto,
 * `resend`): poner sólo `EMAIL_PROVIDER_PRIMARY=resend` no debe apagar el
 * respaldo en silencio. Si se eligió explícitamente el mismo que el principal
 * queda `none`: no hay respaldo posible con el mismo proveedor.
 */
export function normalizeSecondary(raw: string | null | undefined, primary: EmailProviderId): SecondaryProviderChoice {
  const value = clean(raw)
  if (value === "none") return "none"
  if (!isEmailProviderId(value)) {
    return primary === DEFAULT_SECONDARY_PROVIDER ? DEFAULT_PRIMARY_PROVIDER : DEFAULT_SECONDARY_PROVIDER
  }
  return value === primary ? "none" : value
}

/* ── Valores del .env (el respaldo) ──────────────────────────────────────── */

function brevoEnvValues(): SettingsEnvValues<BrevoField> {
  return { apiKey: process.env.BREVO_API_KEY?.trim() || undefined }
}

function resendEnvValues(): SettingsEnvValues<ResendField> {
  return { apiKey: process.env.RESEND_API_KEY?.trim() || undefined }
}

function routingEnvValues(): SettingsEnvValues<RoutingField> {
  return {
    primary: process.env.EMAIL_PROVIDER_PRIMARY?.trim() || undefined,
    secondary: process.env.EMAIL_PROVIDER_SECONDARY?.trim() || undefined,
  }
}

/* ── Lectura para el envío (con caché) ───────────────────────────────────── */

const CACHE_TTL_MS = 30_000
let cached: { value: EmailDeliveryConfig; at: number } | null = null
let inFlight: Promise<EmailDeliveryConfig> | null = null
// Una lectura que empezó antes de una invalidación no puede repoblar la caché
// con el valor viejo cuando termina.
let generation = 0

/**
 * Purga la caché. Los guardados y restauraciones de Brevo, del orden y de Resend
 * la llaman; también las pruebas.
 */
export function invalidateEmailDeliveryConfigCache(): void {
  generation += 1
  cached = null
  inFlight = null
}

async function loadEmailDeliveryConfig(): Promise<EmailDeliveryConfig> {
  const [brevo, resend, routing] = await Promise.all([
    readSettingsGroup(BREVO_SETTINGS_GROUP, brevoEnvValues()),
    readSettingsGroup(RESEND_SETTINGS_GROUP, resendEnvValues()),
    readSettingsGroup(EMAIL_ROUTING_SETTINGS_GROUP, routingEnvValues()),
  ])

  const primary = normalizePrimary(routing.values.primary)
  const secondary = normalizeSecondary(routing.values.secondary, primary)
  const apiKeys: Record<EmailProviderId, string> = {
    brevo: brevo.values.apiKey.trim(),
    resend: resend.values.apiKey.trim(),
  }

  const order: EmailProviderId[] = secondary === "none" ? [primary] : [primary, secondary]
  return {
    primary,
    secondary,
    chain: order.filter((id) => apiKeys[id] !== "").map((id) => ({ id, apiKey: apiKeys[id] })),
    apiKeys,
    providers: {
      brevo: { configured: apiKeys.brevo !== "", unreadable: brevo.unreadable.includes("apiKey") },
      resend: { configured: apiKeys.resend !== "", unreadable: resend.unreadable.includes("apiKey") },
    },
  }
}

/**
 * Orden y claves vigentes para enviar correo. Nunca lanza: una BD caída cae al
 * `.env` (ver el helper), un valor inválido al defecto y un sobre ilegible
 * devuelve «sin clave» para ese proveedor.
 */
export async function readEmailDeliveryConfig(): Promise<EmailDeliveryConfig> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value
  if (inFlight) return inFlight

  const startedAt = generation
  const pending = loadEmailDeliveryConfig()
    .then((value) => {
      if (startedAt === generation) cached = { value, at: Date.now() }
      return value
    })
    .finally(() => {
      if (inFlight === pending) inFlight = null
    })
  inFlight = pending
  return pending
}

/* ── Estado para la pantalla ─────────────────────────────────────────────── */

export interface EmailProviderAdminStatus {
  configured: boolean
  source: SettingSource
  /** Hay una clave guardada (habilita «Restaurar» de ese proveedor). */
  hasStoredSettings: boolean
}

/**
 * DTO seguro para Administración › Correo: el orden vigente, de dónde sale cada
 * dato y si hay clave por proveedor. Nunca una clave ni parte de ella.
 */
export interface EmailDeliveryAdminStatus {
  primary: EmailProviderId
  secondary: SecondaryProviderChoice
  /** De dónde sale el valor de cada campo (`missing` = rige el defecto). */
  routingSource: { primary: SettingSource; secondary: SettingSource }
  /** Hay un orden guardado (habilita «Restaurar» del orden). */
  hasStoredRouting: boolean
  providers: Record<EmailProviderId, EmailProviderAdminStatus>
  /** False sin llavero activo: sin él no se puede guardar ninguna clave. */
  canStoreSecrets: boolean
}

/** Lectura fresca (sin caché): la pantalla tiene que reflejar lo recién guardado. */
export async function readEmailDeliveryAdminStatus(): Promise<EmailDeliveryAdminStatus> {
  const [brevo, resend, routing] = await Promise.all([
    readSettingsAdminStatus(BREVO_SETTINGS_GROUP, brevoEnvValues()),
    readSettingsAdminStatus(RESEND_SETTINGS_GROUP, resendEnvValues()),
    readSettingsAdminStatus(EMAIL_ROUTING_SETTINGS_GROUP, routingEnvValues()),
  ])

  const primary = normalizePrimary(routing.fields.primary.value)
  return {
    primary,
    secondary: normalizeSecondary(routing.fields.secondary.value, primary),
    routingSource: {
      primary: routing.fields.primary.source,
      secondary: routing.fields.secondary.source,
    },
    hasStoredRouting: routing.hasStoredSettings,
    providers: {
      brevo: {
        configured: brevo.fields.apiKey.configured,
        source: brevo.fields.apiKey.source,
        hasStoredSettings: brevo.hasStoredSettings,
      },
      resend: {
        configured: resend.fields.apiKey.configured,
        source: resend.fields.apiKey.source,
        hasStoredSettings: resend.hasStoredSettings,
      },
    },
    canStoreSecrets: brevo.canStoreSecrets,
  }
}

/* ── Escritura ───────────────────────────────────────────────────────────── */

export interface SaveBrevoSettingsInput {
  /** Clave nueva. Vacía o ausente conserva la guardada. */
  apiKey?: string
  /** Borra la clave guardada: vuelve la del `.env`, si hay. */
  clearApiKey?: boolean
}

/**
 * Guarda (o borra) la clave de Brevo. Sin llavero activo lanza
 * `EncryptedSettingsError` `SETTINGS_KEYRING_REQUIRED` sin tocar nada. Siempre
 * purga la caché.
 */
export async function saveBrevoSettings(input: SaveBrevoSettingsInput, actor: SettingsActor) {
  try {
    return await saveSettingsGroup(
      BREVO_SETTINGS_GROUP,
      {
        set: { apiKey: input.apiKey?.trim() },
        clear: input.clearApiKey ? ["apiKey"] : [],
      },
      actor,
    )
  } finally {
    invalidateEmailDeliveryConfigCache()
  }
}

/** Borra la clave guardada de Brevo y devuelve el mando al `.env`. Purga la caché. */
export async function clearBrevoSettings(actor: SettingsActor) {
  try {
    return await clearSettingsGroup(BREVO_SETTINGS_GROUP, actor)
  } finally {
    invalidateEmailDeliveryConfigCache()
  }
}

/** Para que la acción distinga un orden mal formado (mensaje para la persona) de un fallo del servidor. */
export class EmailRoutingValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EmailRoutingValidationError"
  }
}

export interface SaveEmailRoutingInput {
  primary: string
  secondary: string
}

/**
 * Guarda el orden de proveedores. Rechaza lo que no sea un proveedor conocido
 * (el secundario también admite `none`) y deja `none` cuando ambos coinciden:
 * lo que queda guardado es lo que realmente rige, no lo que el formulario mandó.
 * No necesita llavero (no hay secretos). Siempre purga la caché.
 */
export async function saveEmailRoutingSettings(input: SaveEmailRoutingInput, actor: SettingsActor) {
  const primary = clean(input.primary)
  const secondary = clean(input.secondary)
  if (!isEmailProviderId(primary)) {
    throw new EmailRoutingValidationError(
      `Proveedor principal inválido: debe ser ${EMAIL_PROVIDER_IDS.join(" o ")}.`,
    )
  }
  if (secondary !== "none" && !isEmailProviderId(secondary)) {
    throw new EmailRoutingValidationError(
      `Proveedor secundario inválido: debe ser ${EMAIL_PROVIDER_IDS.join(", ")} o none.`,
    )
  }
  try {
    return await saveSettingsGroup(
      EMAIL_ROUTING_SETTINGS_GROUP,
      { set: { primary, secondary: secondary === primary ? "none" : secondary } },
      actor,
    )
  } finally {
    invalidateEmailDeliveryConfigCache()
  }
}

/** Borra el orden guardado y devuelve el mando al `.env` (o a Brevo → Resend). Purga la caché. */
export async function clearEmailRoutingSettings(actor: SettingsActor) {
  try {
    return await clearSettingsGroup(EMAIL_ROUTING_SETTINGS_GROUP, actor)
  } finally {
    invalidateEmailDeliveryConfigCache()
  }
}
