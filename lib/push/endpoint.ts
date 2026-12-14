/**
 * Qué endpoints de push acepta la plataforma.
 *
 * El `endpoint` de una suscripción lo escribe el navegador del usuario y el servidor le hace un POST
 * (`web-push`), así que sin lista blanca cualquiera con sesión podría apuntar al servidor a un destino
 * interno o de su elección (SSRF). Sólo se aceptan los servicios de push de los navegadores:
 *
 *  - Chrome, Edge y Android: `fcm.googleapis.com`
 *  - Safari y iOS (PWA instalada): `web.push.apple.com` y `*.push.apple.com`
 *  - Firefox: `updates.push.services.mozilla.com`
 *  - Edge/Windows (WNS): `*.notify.windows.com`
 *
 * Siempre `https` en el puerto 443 y sin credenciales en la URL. El comodín cubre sólo subdominios (`*.push.apple.com`
 * no calza con `push.apple.com` ni con `evilpush.apple.com`).
 */

const EXACT_HOSTS: ReadonlySet<string> = new Set([
  "fcm.googleapis.com",
  "web.push.apple.com",
  "updates.push.services.mozilla.com",
])

/** Sufijos con comodín: el host debe tener al menos una etiqueta DNS válida antes del sufijo. */
const WILDCARD_SUFFIXES = [".push.apple.com", ".notify.windows.com"] as const

const LABELS = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

/** Largo máximo del endpoint: los reales andan en 200-500 caracteres; el tope evita basura en la tabla. */
export const PUSH_ENDPOINT_MAX = 2048

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > PUSH_ENDPOINT_MAX) return false
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== "https:") return false
  if (url.username || url.password) return false
  if (url.port && url.port !== "443") return false
  const host = url.hostname.toLowerCase()
  if (!LABELS.test(host)) return false
  if (EXACT_HOSTS.has(host)) return true
  return WILDCARD_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length)
}

/** Sólo el host, para los logs: el resto del endpoint es un secreto del teléfono. */
export function pushEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname
  } catch {
    return "(endpoint inválido)"
  }
}
