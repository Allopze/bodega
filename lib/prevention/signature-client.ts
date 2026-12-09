/**
 * lib/prevention/signature-client.ts
 *
 * Rastro mínimo del dispositivo donde se firma (plan normativo, Tanda 1): IP
 * truncada y agente de usuario acotado. Sirve para impugnar una firma en
 * pantalla sin guardar un dato personal más fino de lo necesario.
 */
import { isIP } from "node:net"
import { trustedAuditIp } from "@/lib/security/login-rate-limit-ip"

export const USER_AGENT_MAX_LENGTH = 200

/** IPv4: último octeto en 0. IPv6: sólo los primeros 48 bits (3 grupos). Otra cosa: `null`. */
export function truncateClientIp(ip: string | null | undefined): string | null {
  const value = ip?.trim()
  if (!value) return null
  const kind = isIP(value)
  if (kind === 4) {
    const parts = value.split(".")
    return `${parts[0]}.${parts[1]}.${parts[2]}.0`
  }
  if (kind === 6) {
    // Expande «::» para quedarnos con los tres primeros grupos reales.
    const [head = "", tail = ""] = value.split("::")
    const headGroups = head ? head.split(":") : []
    const tailGroups = tail ? tail.split(":") : []
    const missing = value.includes("::") ? Math.max(0, 8 - headGroups.length - tailGroups.length) : 0
    const groups = [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups]
    return `${groups.slice(0, 3).map((g) => g.toLowerCase()).join(":")}::`
  }
  return null
}

export function clipUserAgent(userAgent: string | null | undefined): string | null {
  const value = userAgent?.trim()
  if (!value) return null
  return value.slice(0, USER_AGENT_MAX_LENGTH)
}

/** Rastro tomado de los headers de la petición en curso; sin petición (cron, tests) devuelve nulos. */
export async function readSignatureClientTrace(): Promise<{ clientIp: string | null; userAgent: string | null }> {
  try {
    const { headers } = await import("next/headers")
    const h = await headers()
    return { clientIp: truncateClientIp(trustedAuditIp(h)), userAgent: clipUserAgent(h.get("user-agent")) }
  } catch {
    return { clientIp: null, userAgent: null }
  }
}
