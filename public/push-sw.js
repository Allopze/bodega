/* Service worker de los avisos al teléfono de la PLATAFORMA (web push, AV-6).
 *
 * Qué hace: muestra los avisos urgentes que el servidor manda cifrados (lib/push/urgent.ts: PPA detenido, permiso
 * detenido, accidente grave o fatal…) aunque la plataforma esté cerrada y, al tocarlos, abre su enlace.
 *
 * Qué NO hace, a propósito:
 *  - No tiene manejador `fetch`: no intercepta, guarda ni sirve NADA. La plataforma sigue funcionando exactamente igual
 *    con o sin este worker.
 *  - No se registra solo: lo registra el botón «Activar avisos en este dispositivo» de la campana
 *    (components/layout/push-toggle.tsx), y sólo cuando la persona lo pide.
 *
 * Alcance «/»: es el único que sirve para avisos de toda la plataforma. No choca con los demás workers, porque el
 * navegador asigna cada página al de alcance MÁS ESPECÍFICO: PPA (`/ppa`), TAE (`/tae`), RE-20
 * (`/prevencion/incidentes/`) y la app del mecánico (`/m/mantencion`, que tiene sus propios avisos) mandan en sus rutas.
 * Este archivo vive en la raíz de `public/` y el proxy no lo toca (su matcher excluye rutas con extensión), así que se
 * descarga sin sesión y sin la CSP de las páginas; el registro cae bajo `script-src 'self'` (sin `worker-src` aparte).
 */

const DEFAULT_PATH = "/dashboard"

self.addEventListener("install", () => { self.skipWaiting() })
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()) })

/* `url` sólo se acepta si es una ruta PROPIA. No basta mirar los primeros caracteres: el analizador de URL quita tabuladores y
 * saltos de línea, así que «/\t/evil.com» pasa un filtro de «empieza con / y no con //» y se resuelve a «//evil.com». Por eso
 * se resuelve igual que lo hará el navegador y se exige que el origen sea el nuestro; se entrega la ruta ya normalizada. */
function safeNoticeUrl(raw) {
  if (typeof raw !== "string" || raw.charAt(0) !== "/" || raw.charAt(1) === "/" || raw.indexOf("\\") !== -1) return DEFAULT_PATH
  try {
    const resolved = new URL(raw, self.location.origin)
    if (resolved.origin !== self.location.origin) return DEFAULT_PATH
    return resolved.pathname + resolved.search + resolved.hash
  } catch {
    return DEFAULT_PATH
  }
}

/* El servidor manda `{ v, kind, title, body, url, tag }`. El navegador exige que cada push muestre una notificación (si
 * no, el sistema pone una genérica), así que aunque el contenido no se entienda se muestra algo. */
self.addEventListener("push", (event) => {
  let data = null
  try { data = event.data ? event.data.json() : null } catch { data = null }
  const valid = data && typeof data === "object"
  const title = valid && typeof data.title === "string" && data.title ? data.title.slice(0, 120) : "Tienes un aviso nuevo"
  const body = valid && typeof data.body === "string" ? data.body.slice(0, 200) : "Ábrelo en la plataforma Chome."
  const tag = valid && typeof data.tag === "string" && data.tag ? data.tag.slice(0, 64) : "chome-aviso"
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    data: { url: safeNoticeUrl(valid ? data.url : null) },
  }))
})

/* Tocar el aviso abre su enlace. Si ya hay una ventana en ESE enlace se enfoca; si no, se abre otra: nunca se cambia la
 * página de una ventana abierta, que podría tener un formulario a medio llenar. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(safeNoticeUrl(event.notification.data && event.notification.data.url), self.location.origin)
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    for (const client of windows) {
      if (client.url !== target.href) continue
      try {
        await client.focus()
        return
      } catch { /* esa ventana ya no responde: se abre otra */ }
    }
    await self.clients.openWindow(target.href)
  })())
})
