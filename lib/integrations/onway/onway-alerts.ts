/**
 * Avisos de OnWay cuando la integración queda esperando a una persona.
 *
 * El antecedente que los motiva: entre el 2026-11-22 y el 2026-11-24 el GPS
 * estuvo detenido 2 días y 16 h con 2 873 corridas fallidas seguidas. La única
 * señal existía, pero sólo se veía entrando a TI › Integraciones o a Monitoreo
 * GPS; nadie pasa por ahí a menos que ya sospeche. Las 46 unidades que sólo
 * reportan por OnWay quedaron sin posición y nadie se enteró.
 *
 * Usa la infraestructura que ya existe —`createNotifications` deja la campana y
 * manda el correo por `lib/email/smtp.ts`, respetando `emails_enabled` y la
 * preferencia de cada persona—. No se agregó proveedor ni ajuste nuevo.
 *
 * Destinatarios: `flota:manage_gps`, el mismo permiso que gobierna
 * «Resolver verificación», para que quien recibe el aviso sea exactamente quien
 * puede hacer algo al respecto.
 *
 * Deduplicación por código de error y día chileno: mientras el problema dure se
 * avisa como máximo una vez al día, igual que `backup-health` y las alertas de
 * Prevención. El índice parcial `(user_id, dedupe_key)` de `notifications`
 * evita también el correo repetido.
 *
 * Nada de esto puede tumbar la corrida que lo invoca: cada función atrapa y
 * registra sus propios errores.
 */
import { logger } from "@/lib/logger"
import { formatDateTime, todayInChile } from "@/lib/utils"
import { createNotifications } from "@/lib/services/notification-create"
import { getTechAlertRecipientIds } from "@/lib/services/notification-targeting"
import type { OnwayClientErrorCode } from "./onway-client"
import { countOnwayCronFailuresSinceSuccess } from "./onway-run-attempts"

/** Quien puede resolver la verificación asistida es quien debe enterarse; además debe tener el rol tecnico_ti. */
export const ONWAY_ALERT_RECIPIENT_PERMISSION = "flota:manage_gps"

const MONITORING_HREF = "/flota/monitoreo"

/**
 * Qué códigos ameritan interrumpir a una persona.
 *
 * `ONWAY_INTERACTIVE_AUTH_REQUIRED` es el caso central: la automatización no
 * puede avanzar sola y el remedio es un clic humano. Los otros dejan la
 * integración igual de detenida y con la misma causa probable —credenciales o
 * cuenta—, así que también avisan. Un hipo de red (`ONWAY_PORTAL_TIMEOUT`) no:
 * el siguiente intento suele pasar y avisarlo sería ruido.
 */
const ACTIONABLE_CODES: ReadonlySet<OnwayClientErrorCode> = new Set<OnwayClientErrorCode>([
  "ONWAY_INTERACTIVE_AUTH_REQUIRED",
  "ONWAY_AUTH_REJECTED",
  "ONWAY_LOGIN_INCOMPLETE",
  "ONWAY_CREDENTIALS_REQUIRED",
  "ONWAY_SNAPSHOT_EMPTY",
])

/**
 * Fallas del inicio de sesión: un intento suelto suele arreglarse en el
 * siguiente. El 2026-12-21 y el 2026-12-23 el correo salió por una sola corrida
 * y a los 5 minutos el GPS ya leía los 50 equipos. Se cuentan juntas porque un
 * mismo problema puede dejar una u otra según lo que alcance a mostrar Auth0.
 */
const LOGIN_FAILURE_CODES: readonly OnwayClientErrorCode[] = ["ONWAY_AUTH_REJECTED", "ONWAY_LOGIN_INCOMPLETE"]

/** Con el cron cada 5 minutos, la tercera falla llega unos 10 minutos después de la primera. */
export const ONWAY_LOGIN_FAILURES_BEFORE_ALERT = 3

export interface OnwayAlertInput {
  code: OnwayClientErrorCode
  /** Última captura con datos, para decir cuánto lleva detenido. */
  latestObservedAt?: string | null
  now?: Date
}

/** Texto de usuario: qué pasó y qué hacer, sin códigos técnicos en el título. */
function messageFor(input: OnwayAlertInput): { title: string; body: string } {
  // En hora de Chile, como el resto de la plataforma: el ISO cortado decía
  // «01:30 UTC» para una posición que en Monitoreo GPS figura a las 22:30.
  const stale = input.latestObservedAt
    ? ` La última posición recibida es del ${formatDateTime(input.latestObservedAt)}.`
    : ""
  switch (input.code) {
    case "ONWAY_INTERACTIVE_AUTH_REQUIRED":
      return {
        title: "El GPS OnWay está esperando una verificación",
        body: `Entel OnWay pide un CAPTCHA u OTP y la actualización automática quedó en pausa: no se resuelve sola. Entra a Monitoreo GPS y usa «Resolver verificación»; mientras no se resuelva, las unidades que sólo reportan por OnWay no actualizan su posición.${stale}`,
      }
    case "ONWAY_AUTH_REJECTED":
      return {
        title: "Entel OnWay rechazó las credenciales del GPS",
        body: `El portal rechazó el usuario o la contraseña configurados en varios intentos seguidos, así que el monitoreo está detenido. Revisa las credenciales en Monitoreo GPS › Configuración de OnWay.${stale}`,
      }
    case "ONWAY_LOGIN_INCOMPLETE":
      return {
        title: "El GPS OnWay no logra iniciar sesión",
        body: `Entel OnWay no completó el inicio de sesión en varios intentos seguidos y no dijo por qué, así que el monitoreo está detenido. Prueba entrar al portal con la misma cuenta: si no te deja, corrige las credenciales en Monitoreo GPS › Configuración de OnWay; si entras sin problema, es una demora del portal y la plataforma sigue reintentando.${stale}`,
      }
    case "ONWAY_CREDENTIALS_REQUIRED":
      return {
        title: "Faltan las credenciales del GPS OnWay",
        body: `La sincronización con Entel OnWay está activa pero no hay usuario y contraseña utilizables. Configúralos en Monitoreo GPS › Configuración de OnWay.${stale}`,
      }
    default:
      return {
        title: "Entel OnWay no devolvió ningún equipo",
        body: `El portal aceptó la sesión pero respondió con cero equipos: la cuenta perdió la flota o no es la que corresponde. Revisa la cuenta configurada en Monitoreo GPS › Configuración de OnWay; mientras tanto no se actualiza ninguna posición.${stale}`,
      }
  }
}

/**
 * Avisa que OnWay necesita intervención humana. Se llama desde el cron cuando
 * el intento automático se rindió con un código accionable.
 */
export async function alertOnwayNeedsAttention(input: OnwayAlertInput): Promise<void> {
  if (!ACTIONABLE_CODES.has(input.code)) return
  const now = input.now ?? new Date()
  try {
    // La corrida que acaba de fallar ya está en la bitácora y cuenta.
    if (
      LOGIN_FAILURE_CODES.includes(input.code)
      && await countOnwayCronFailuresSinceSuccess(LOGIN_FAILURE_CODES) < ONWAY_LOGIN_FAILURES_BEFORE_ALERT
    ) return
    const recipients = await getTechAlertRecipientIds(ONWAY_ALERT_RECIPIENT_PERMISSION)
    if (recipients.length === 0) {
      logger.error("[flota/onway/alerta] nadie a quien avisar: ningún usuario activo con rol tecnico_ti tiene flota:manage_gps")
      return
    }
    const { title, body } = messageFor({ ...input, now })
    await createNotifications(recipients, {
      type: "system_alert",
      title,
      body,
      entityType: "fleet_gps_sync_run",
      entityId: "fleet-onway-sync",
      entityHref: MONITORING_HREF,
      dedupeKey: `onway-attention:${input.code}:${todayInChile(now)}`,
    })
  } catch (error) {
    logger.error("[flota/onway/alerta] no se pudo avisar que OnWay necesita atención", error)
  }
}
