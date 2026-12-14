/* Service worker de la app del mecánico (/m/mantencion).
 *
 * Qué hace:
 *  - Deja abrir la app sin señal: navegación network-first con respaldo al HTML
 *    que quedó guardado la última vez que cargó con sesión. La app misma espera a
 *    la red como máximo `SHELL_TIMEOUT_MS`: con un wifi sin salida el `fetch` no
 *    falla, se cuelga, y sin tope la pantalla quedaba en blanco aunque el HTML
 *    guardado estuviera ahí (APP-7).
 *  - Guarda los archivos versionados de Next (`/_next/static/*`) para que la app
 *    arranque sin señal (cache-first, con tope).
 *  - Despierta a la app abierta cuando el sistema avisa que volvió la señal
 *    (Background Sync, donde exista).
 *  - Cuando la app abierta detecta que el servidor publicó otra versión, le pide
 *    al worker (`refresh-shell`) que guarde el HTML nuevo ANTES de recargar. Sólo
 *    lo guarda si de verdad trae la versión esperada: durante un deploy a medias
 *    el servidor aún puede entregar el HTML de la versión vieja, y recargar hacia
 *    él dejaría al teléfono atrasado y sin otro intento por 10 minutos.
 *  - Muestra los avisos urgentes del servidor (web push, AV-5) aunque la app esté
 *    cerrada y, al tocarlos, abre la OT del aviso (`?ot=`). El mensaje llega
 *    cifrado y sin sesión: el worker no consulta nada, sólo lo muestra.
 *
 * Qué NO hace, a propósito:
 *  - Jamás toca `/api/`, `_rsc` ni `/_next/data`: los datos viajan por la propia
 *    app con la credencial de dispositivo y nunca se guardan aquí.
 *  - No guarda redirecciones al login ni respuestas que no sean HTML 200: una
 *    página de login guardada como «la app» dejaría al mecánico sin poder abrirla.
 *
 * Revisión del worker: 4 (2026-12-14, avisos push: `push` y `notificationclick`). La revisión NO es
 * `VERSION`: cambiar `VERSION` vacía `mant-shell-v2` y `mant-static-v2` al activarse
 * (ver `activate`) y un teléfono sin señal se quedaría sin la app. `VERSION` sólo se
 * toca si cambia el FORMATO de lo guardado. Un cambio de este archivo basta para que
 * el navegador instale la revisión nueva (compara el script byte a byte).
 *
 * Alcance: `/m/mantencion` (ver components/mantencion/app/sw-register.tsx).
 */
const VERSION = "v2"
const CACHE_PREFIX = "mant-"
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`
const APP_PATH = "/m/mantencion"
const MAX_STATIC_ENTRIES = 160
/**
 * Cuánto se espera a la red antes de abrir el HTML guardado. 4,5 s: una señal lenta pero viva
 * (3G) suele traer el HTML en ese tiempo; más allá, el mecánico prefiere su app a un blanco.
 * El `fetch` sigue su curso: si termina bien, deja el HTML nuevo guardado para la próxima.
 */
const SHELL_TIMEOUT_MS = 4500
const TIMED_OUT = Symbol("timed-out")

/** Sólo una respuesta que de verdad es la app: 200, HTML y sin haber pasado por una redirección. */
function isCacheableShell(response) {
  return response.ok
    && !response.redirected
    && (response.headers.get("content-type") || "").includes("text/html")
}

/** Cuánto espera el worker a la red al refrescar el HTML por pedido de la app (ella espera 20 s: el worker contesta antes). */
const REFRESH_TIMEOUT_MS = 15000

/**
 * Descarga la app y la deja guardada como el shell. Devuelve `true` sólo si quedó guardada.
 * Con `expected`, además exige que el HTML traiga esa cadena (la versión del build, que `page.tsx` entrega como
 * `appVersion` y viaja en el HTML): un servidor a medio deploy puede contestar 200 con la versión vieja, y eso no
 * es lo que se pidió guardar.
 */
async function storeShell(expected) {
  try {
    const response = await fetch(APP_PATH, { credentials: "same-origin", cache: "no-store" })
    if (!isCacheableShell(response)) return false
    if (expected && !(await response.clone().text()).includes(expected)) return false
    const cache = await caches.open(SHELL_CACHE)
    await cache.put(APP_PATH, response)
    return true
  } catch {
    return false
  }
}

/** `promise` o `false` si pasan `ms` sin que termine. */
function orFalseAfter(promise, ms) {
  let timer
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms) })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function trimStatic(cache) {
  const keys = await cache.keys()
  if (keys.length > MAX_STATIC_ENTRIES) {
    await Promise.all(keys.slice(0, keys.length - MAX_STATIC_ENTRIES).map((request) => cache.delete(request)))
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(storeShell())
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== STATIC_CACHE)
      .map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

function isNavigationToApp(request, url) {
  return request.mode === "navigate" && (url.pathname === APP_PATH || url.pathname.startsWith(`${APP_PATH}/`))
}

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/")
    || url.pathname === "/mant-manifest.json"
    || /^\/mant-icon-.*\.png$/.test(url.pathname)
}

function offlineResponse(isAppShell) {
  return new Response(
    isAppShell
      ? "Sin conexión y la app todavía no se guardó en este teléfono. Ábrela una vez con señal."
      : "Sin conexión. Para entrar hace falta señal.",
    { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
  )
}

async function cachedShell() {
  return (await caches.open(SHELL_CACHE)).match(APP_PATH, { ignoreSearch: true })
}

async function appNavigation(request, event) {
  // Sólo la app misma se guarda como «la app»: su login (`/m/mantencion/entrar`)
  // también está en el alcance, y abrir sin señal debe mostrar la app, no el login.
  // Y al revés: el login NUNCA recibe el shell guardado. Servirlo ahí mostraría la
  // sesión anterior en una tablet ya cerrada, y taparía un error del servidor. Por lo
  // mismo el login tampoco tiene tiempo máximo: nunca recibe el shell al que caer.
  const isAppShell = new URL(request.url).pathname === APP_PATH
  const network = fetch(request).then(async (response) => {
    if (isAppShell && isCacheableShell(response)) {
      try {
        const cache = await caches.open(SHELL_CACHE)
        await cache.put(APP_PATH, response.clone())
      } catch { /* sin espacio: se entrega igual la respuesta de la red */ }
    }
    return response
  })
  if (!isAppShell) {
    try {
      return await network
    } catch {
      return offlineResponse(false)
    }
  }

  let timer
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(TIMED_OUT), SHELL_TIMEOUT_MS) })
  let response
  try {
    response = await Promise.race([network, timeout])
  } catch {
    return (await cachedShell()) || offlineResponse(true)
  } finally {
    clearTimeout(timer)
  }

  if (response === TIMED_OUT) {
    // La red no contestó a tiempo. Con shell guardado se abre ese; sin él no hay nada mejor que seguir esperando.
    const cached = await cachedShell()
    if (cached) {
      // Que el worker no se duerma antes de que el `fetch` pendiente deje el HTML nuevo guardado.
      if (event) event.waitUntil(network.catch(() => undefined))
      return cached
    }
    try {
      return await network
    } catch {
      return offlineResponse(true)
    }
  }
  // El servidor respondió, pero caído (5xx): mejor la app guardada que la página de error.
  if (response.status >= 500) {
    const cached = await cachedShell()
    if (cached) return cached
  }
  return response
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    await trimStatic(cache)
  }
  return response
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  // Los datos jamás pasan por aquí.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/data/") || url.searchParams.has("_rsc")) return

  if (isNavigationToApp(request, url)) {
    event.respondWith(appNavigation(request, event))
    return
  }
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request).catch(() => fetch(request)))
})

/* La app, ya abierta con señal, nos manda la lista de archivos que cargó: así el
 * primer arranque sin señal ya los tiene (el worker recién toma el control después
 * de esa primera carga y no los vio pasar). */
self.addEventListener("message", (event) => {
  const data = event.data
  if (!data || typeof data !== "object") return
  if (data.type === "precache" && Array.isArray(data.urls)) {
    event.waitUntil((async () => {
      const cache = await caches.open(STATIC_CACHE)
      for (const raw of data.urls.slice(0, MAX_STATIC_ENTRIES)) {
        try {
          const url = new URL(raw, self.location.origin)
          if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) continue
          if (await cache.match(url.pathname + url.search)) continue
          const response = await fetch(url.pathname + url.search)
          if (response.ok) await cache.put(url.pathname + url.search, response)
        } catch { /* sin señal: se guardará la próxima vez */ }
      }
      await trimStatic(cache)
      await storeShell()
    })())
    return
  }
  /* La app detectó otra versión publicada: guarda el HTML nuevo y responde `{ ok }` por el puerto que trae el mensaje.
   * `ok` sólo es `true` si el HTML quedó guardado Y trae la versión esperada. Sin versión esperada no hay nada que
   * comprobar, así que no se guarda ni se confirma nada (la app no debe recargar hacia un HTML cualquiera). */
  if (data.type === "refresh-shell") {
    const port = event.ports && event.ports[0]
    const expected = typeof data.expected === "string" ? data.expected.trim() : ""
    event.waitUntil((async () => {
      let ok = false
      try {
        if (expected && expected.length <= 80) ok = await orFalseAfter(storeShell(expected), REFRESH_TIMEOUT_MS)
      } catch { ok = false }
      if (port) port.postMessage({ ok })
    })())
  }
})

/* Background Sync: avisa a las ventanas abiertas para que sincronicen. La cola vive
 * en IndexedDB y la mueve la propia app con la credencial de cada autor. */
self.addEventListener("sync", (event) => {
  if (event.tag !== "mant-sync") return
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    for (const client of clients) client.postMessage({ type: "mant-sync" })
  })())
})

/* Avisos al teléfono (web push, AV-5).
 *
 * El servidor manda `{ v, kind, title, body, url, tag }` cifrado (lib/push/urgent.ts). El navegador exige que cada
 * mensaje push muestre una notificación: si no, el sistema pone una genérica («este sitio se actualizó en segundo
 * plano»). Por eso, aunque el contenido no se entienda, siempre se muestra algo.
 *
 * `url` sólo se acepta si es una ruta propia (resuelta con `new URL` contra el origen, ver `safeNoticeUrl`): nada que el
 * servidor, o quien lo suplante, mande puede abrir otro sitio desde el aviso.
 */
function safeNoticeUrl(raw) {
  if (typeof raw !== "string" || raw.charAt(0) !== "/" || raw.charAt(1) === "/" || raw.indexOf("\\") !== -1) return APP_PATH
  try {
    // Se resuelve como lo hará el navegador: éste quita tabuladores y saltos de línea, así que «/\t/evil.com» pasa el filtro de arriba
    // y se vuelve «//evil.com». Lo que decide es el origen resultante; se entrega la ruta ya normalizada.
    const resolved = new URL(raw, self.location.origin)
    if (resolved.origin !== self.location.origin) return APP_PATH
    return resolved.pathname + resolved.search + resolved.hash
  } catch {
    return APP_PATH
  }
}

self.addEventListener("push", (event) => {
  let data = null
  try { data = event.data ? event.data.json() : null } catch { data = null }
  const valid = data && typeof data === "object"
  const title = valid && typeof data.title === "string" && data.title ? data.title.slice(0, 120) : "Tienes un aviso nuevo"
  const body = valid && typeof data.body === "string" ? data.body.slice(0, 200) : "Ábrelo en la app de mantención."
  const tag = valid && typeof data.tag === "string" && data.tag ? data.tag.slice(0, 64) : "mant-aviso"
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    icon: "/mant-icon-192.png",
    data: { url: safeNoticeUrl(valid ? data.url : null) },
  }))
})

/* Tocar el aviso lleva a su enlace. Si la app ya está abierta se reutiliza esa ventana (y, si el enlace es de la app,
 * se la lleva a él: `?ot=` abre la OT); si no, se abre una ventana nueva. Un enlace fuera de la app (una página de PC)
 * nunca se carga encima de la app abierta. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(safeNoticeUrl(event.notification.data && event.notification.data.url), self.location.origin)
  const inApp = target.pathname === APP_PATH || target.pathname.startsWith(APP_PATH + "/")
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    if (inApp) {
      for (const client of windows) {
        const open = new URL(client.url)
        if (open.pathname !== APP_PATH && !open.pathname.startsWith(APP_PATH + "/")) continue
        try {
          const focused = await client.focus()
          if (focused && focused.url !== target.href && "navigate" in focused) await focused.navigate(target.href)
          return
        } catch { /* esa ventana ya no responde: se abre otra */ }
      }
    }
    await self.clients.openWindow(target.href)
  })())
})
