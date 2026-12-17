/**
 * Estado del envío de correo para Administración › Correo.
 *
 * El correo sale por Brevo (principal) con Resend de respaldo automático; el
 * orden y las claves se administran desde la pantalla y, como respaldo, desde el
 * `.env` (ver `email-delivery-settings.ts` y `resend-settings.ts`). Lo que sale
 * de acá hacia la pantalla dice SI hay clave y de DÓNDE viene, nunca la clave
 * ni un prefijo. El remitente es fijo: el dominio está verificado en ambos
 * proveedores.
 */
import { and, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { auditLog } from "@/db/schema"
import { sendViaProvider } from "@/lib/email/smtp"
import {
  EMAIL_FROM_ADDRESS,
  EMAIL_PROVIDER_LABELS,
  isEmailProviderId,
  type EmailProviderId,
} from "@/lib/email/providers/types"
import {
  readEmailDeliveryAdminStatus,
  type EmailDeliveryAdminStatus,
} from "@/lib/services/email-delivery-settings"

export type EmailDeliveryStatus = EmailDeliveryAdminStatus & {
  from: string
  /**
   * Hay al menos un proveedor con clave en la ruta activa (principal o
   * secundario ≠ none). Una clave guardada de un proveedor que quedó fuera de la
   * ruta no cuenta: ese proveedor no va a enviar nada.
   */
  configured: boolean
  /**
   * Proveedores de la ruta activa en orden (principal y luego secundario si no es
   * `none`), tengan o no clave: la pantalla muestra «Brevo → Resend» tal cual.
   */
  route: EmailProviderId[]
}

export async function getEmailDeliveryStatus(): Promise<EmailDeliveryStatus> {
  const status = await readEmailDeliveryAdminStatus()
  const route: EmailProviderId[] =
    status.secondary === "none" ? [status.primary] : [status.primary, status.secondary]
  return {
    ...status,
    from: EMAIL_FROM_ADDRESS,
    configured: route.some((id) => status.providers[id].configured),
    route,
  }
}

export type LastDeliveryTest = {
  attemptedAt: string
  recipient:   string | null
  ok:          boolean
  error:       string | null
  /** Proveedor probado (`entityId` de la auditoría); `null` si la fila no lo identifica. */
  provider:    EmailProviderId | null
}

/**
 * Última prueba de envío, leída de la auditoría (TASK-UI-011).
 *
 * La prueba ya se registraba, pero sólo hacia dentro: la pantalla seguía
 * diciendo "prueba de envío pendiente" para siempre, aunque se hubiera enviado
 * un correo con éxito cinco minutos antes. Un estado que nunca cambia no es un
 * estado, y obligaba a repetir la prueba para saber algo que el sistema ya
 * sabía. No se crea tabla nueva: la auditoría **es** el registro.
 *
 * Sin argumento devuelve la última prueba de cualquier proveedor; con uno, la
 * última de ESE proveedor (cada tarjeta muestra la suya). Las pruebas anteriores
 * a Brevo ya quedaron con `entityId: "resend"`, así que siguen contando.
 */
export async function getLastDeliveryTest(provider?: EmailProviderId): Promise<LastDeliveryTest | null> {
  const byType = eq(auditLog.entityType, "smtp_delivery_test")
  const [row] = await db
    .select({ createdAt: auditLog.createdAt, newState: auditLog.newState, entityId: auditLog.entityId })
    .from(auditLog)
    .where(provider ? and(byType, eq(auditLog.entityId, provider)) : byType)
    .orderBy(desc(auditLog.createdAt))
    .limit(1)

  if (!row) return null

  // `newState` es texto JSON escrito por esta misma aplicación, pero una
  // entrada corrupta no debe tumbar la pantalla de diagnóstico.
  let parsed: Record<string, unknown> = {}
  try {
    parsed = row.newState ? (JSON.parse(row.newState) as Record<string, unknown>) : {}
  } catch {
    parsed = {}
  }

  return {
    attemptedAt: typeof parsed.attemptedAt === "string" ? parsed.attemptedAt : String(row.createdAt),
    recipient:   typeof parsed.recipient === "string" ? parsed.recipient : null,
    ok:          parsed.result === "sent",
    error:       typeof parsed.error === "string" ? parsed.error : null,
    provider:    isEmailProviderId(row.entityId) ? row.entityId : null,
  }
}

/**
 * Prueba directa por UN proveedor, sin respaldo: si Brevo falla, la prueba de
 * Brevo falla (no se disfraza con un envío de Resend). `sendViaProvider` respeta
 * el interruptor global de correos y no filtra la clave en el motivo.
 */
export async function testProviderConnection(
  provider: EmailProviderId,
  to: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const label = EMAIL_PROVIDER_LABELS[provider]
  const result = await sendViaProvider(provider, {
    to,
    subject: "Correo de prueba de Plataforma Chome",
    text: `Este es un correo de prueba enviado desde Plataforma Chome para verificar que ${label} está correctamente configurado.`,
    html: `
      <p>Este es un correo de prueba enviado desde <strong>Plataforma Chome</strong>.</p>
      <p style="color:#6b7280;font-size:13px">Puedes ignorar este mensaje.</p>
    `,
  })
  if (result.sent) return { ok: true }
  return { ok: false, error: result.reason }
}
