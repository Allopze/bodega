import { RENEW_BEFORE_MS, canSync, getAccount, saveAccount } from "./accounts"
import { postCredentialRenewal } from "./api"

/**
 * Renovación deslizante de la credencial del teléfono (M11). La credencial dura 30 días; con sesión de la plataforma la app ya la
 * renueva al abrir (`bootstrap.ts`), pero sin ella —cookie vencida, HTML del caché— el mecánico llegaba a «Tu sesión venció» y a
 * la contraseña aunque usara la app a diario. Ahora, con señal y a la primera respuesta buena del servidor, si a la credencial le
 * quedan menos de `RENEW_BEFORE_MS` el teléfono le pide al servidor que le sume la vigencia (`/api/mantencion/sync/renovar`):
 * el token es el mismo, sólo cambia la fecha que el teléfono guarda.
 *
 * Nunca decide la renovación el teléfono: si el servidor dice que la credencial ya no vale (revocada, vencida, cuenta inactiva),
 * no se toca nada aquí; lo anterior sigue su camino (`needs_login` / «Acceso revocado») cuando un envío o el catálogo lo reciben.
 */
export type RenewalOutcome = "renewed" | "not_due" | "skipped" | "failed"

const inFlight = new Map<string, Promise<RenewalOutcome>>()

async function renewNow(userId: string, fetchImpl: typeof fetch | undefined, now: number): Promise<RenewalOutcome> {
  const account = await getAccount(userId)
  if (!account || !canSync(account, now)) return "skipped"
  if (Date.parse(account.expiresAt) - now >= RENEW_BEFORE_MS) return "not_due"
  const result = await postCredentialRenewal(account.token, fetchImpl)
  if (result.kind !== "ok" || !result.value) return "failed"
  // Se vuelve a leer: durante la petición pudo entrar de nuevo (otro token) o cambiar el PIN. Sólo se actualiza la MISMA credencial.
  const current = await getAccount(userId)
  if (!current || current.token !== account.token) return "skipped"
  await saveAccount({ ...current, expiresAt: result.value })
  return "renewed"
}

/**
 * Pide la renovación de la cuenta si le quedan menos de `RENEW_BEFORE_MS`. No lanza: una falla (sin señal, servidor caído) se
 * reintenta en el próximo refresco del catálogo. Una sola petición a la vez por cuenta.
 */
export function renewCredentialIfDue(userId: string, options: { fetchImpl?: typeof fetch; now?: number } = {}): Promise<RenewalOutcome> {
  const existing = inFlight.get(userId)
  if (existing) return existing
  const promise = renewNow(userId, options.fetchImpl, options.now ?? Date.now())
    .catch((): RenewalOutcome => "failed")
    .finally(() => { inFlight.delete(userId) })
  inFlight.set(userId, promise)
  return promise
}
