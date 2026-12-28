/**
 * Cada cuánto se renueva la cookie de sesión.
 *
 * Auth.js vuelve a firmar la sesión y la manda en CADA respuesta que pasa por el proxy, y cada vez que la página consulta su sesión
 * (`app/api/auth`). Eso hacía dos daños:
 *
 * - **Cerrar sesión no la cerraba.** Las respuestas que venían en camino (las precargas de los enlaces del tablero son decenas) llegaban
 *   después del cierre y volvían a escribir la cookie: la persona esperaba varios segundos o seguía dentro, en un equipo compartido. Por
 *   lo mismo, entrar con otra cuenta podía terminar con la sesión de la anterior.
 * - **Peso.** Con muchos permisos la sesión ocupa tres cookies: 12 KB más por respuesta, con la señal de una faena.
 *
 * La sesión dura 30 días desde su última renovación, así que basta renovarla una vez al día, que es lo que Auth.js hace cuando la guarda
 * en la base. Nada más depende de esto: los permisos y la revocación se releen de la base en cada petición (`jwt` en `auth.ts`).
 */
export const SESSION_RENEWAL_INTERVAL_MS = 24 * 60 * 60 * 1000

const SESSION_COOKIE = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?=/
/** Una cookie se borra mandándola vacía. */
const WITH_VALUE = /^[^=]+=[^;]/

/** Quita de la respuesta la sesión vuelta a escribir, si se renovó hace menos de un día. `renewedAt`: `sessionRenewedAt` de la sesión. */
export function dropEarlyRenewal(response: Response, renewedAt: number | undefined, now = Date.now()): void {
  if (renewedAt === undefined || now - renewedAt >= SESSION_RENEWAL_INTERVAL_MS) return
  const cookies = response.headers.getSetCookie()
  // Todas o ninguna: si la sesión se achicó, la misma respuesta borra las partes que sobran. Sólo borrar es una revocación y se respeta.
  if (!cookies.some((cookie) => SESSION_COOKIE.test(cookie) && WITH_VALUE.test(cookie))) return
  response.headers.delete("set-cookie")
  for (const cookie of cookies) if (!SESSION_COOKIE.test(cookie)) response.headers.append("set-cookie", cookie)
}
