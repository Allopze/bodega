/**
 * Piezas del NAVEGADOR para activar los avisos al teléfono (web push). Las comparten la plataforma (campana,
 * `public/push-sw.js`) y la app del mecánico (`public/mant-sw.js`); cada una pone su service worker y su ruta de alta.
 * Nada de aquí toca el servidor ni importa módulos de servidor.
 */

/**
 * Worker de los avisos de la PLATAFORMA: sin `fetch`, alcance «/». Distinto del de la app del mecánico (`/m/mantencion`,
 * con sus propios avisos), PPA (`/ppa`), TAE (`/tae`) y RE-20 (`/prevencion/incidentes/`): el navegador asigna cada página
 * al worker de alcance más específico, así que ninguno le quita sus páginas a otro.
 */
export const PLATFORM_PUSH_SW_URL = "/push-sw.js"
export const PLATFORM_PUSH_SW_SCOPE = "/"

export type PushUiState =
  /** El navegador no sabe de avisos push (o el servidor aún no los habilita: no hay nada que ofrecer). */
  | "unsupported"
  /** iPhone/iPad con el navegador abierto en una pestaña: iOS sólo entrega push a la app instalada. */
  | "ios-install"
  /** El usuario los bloqueó desde el navegador: sólo él puede reactivarlos. */
  | "blocked"
  /** Todo en orden y todavía no están activados en este teléfono. */
  | "off"
  /** Activados en este teléfono para esta persona. */
  | "on"
  /** Sin señal: activar o quitar los avisos necesita hablar con el servidor. */
  | "offline"

export interface PushUiInput {
  /** `serviceWorker`, `PushManager` y `Notification` existen en este navegador. */
  browserSupport: boolean
  platform: "ios" | "android" | "other"
  standalone: boolean
  permission: NotificationPermission | "unsupported"
  /** El navegador ya tiene una suscripción a nombre de esta persona (el servidor la conoce). */
  subscribed: boolean
  online: boolean
}

/** Regla pura de qué decirle a la persona. El orden importa: lo que no se puede resolver desde aquí va primero. */
export function derivePushUiState(input: PushUiInput): PushUiState {
  if (!input.browserSupport) return input.platform === "ios" && !input.standalone ? "ios-install" : "unsupported"
  if (input.permission === "denied") return "blocked"
  if (input.subscribed && input.permission === "granted") return "on"
  return input.online ? "off" : "offline"
}

/** ¿Este navegador puede suscribirse a push? (`PushManager` no existe en Safari de iOS fuera de la app instalada.) */
export function browserSupportsPush(): boolean {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window
}

export function currentPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission
}

/** La clave pública VAPID viaja en base64url; `subscribe` la pide como bytes. */
export function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"))
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export type SubscribeFailure = "denied" | "dismissed" | "no-worker" | "failed"
export type SubscribeResult =
  | { ok: true; subscription: PushSubscriptionJSON & { endpoint: string; keys: { p256dh: string; auth: string } } }
  | { ok: false; reason: SubscribeFailure }

/**
 * Pide el permiso y crea la suscripción en el worker que entrega `getRegistration`. Debe llamarse DIRECTO desde el toque
 * del usuario: el permiso se pide antes de cualquier otra espera (Safari exige que salga del gesto), y por eso el
 * registro llega como función. Si ya había una suscripción con otra clave del servidor (se cambiaron las claves VAPID),
 * la reemplaza.
 */
export async function subscribeBrowser(
  getRegistration: () => Promise<ServiceWorkerRegistration | null | undefined>,
  publicKey: string,
): Promise<SubscribeResult> {
  try {
    const permission = await Notification.requestPermission()
    if (permission === "denied") return { ok: false, reason: "denied" }
    if (permission !== "granted") return { ok: false, reason: "dismissed" }
    const registration = await getRegistration()
    if (!registration) return { ok: false, reason: "no-worker" }
    const options = { userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey) }
    let subscription: PushSubscription
    try {
      subscription = await registration.pushManager.subscribe(options)
    } catch {
      // Una suscripción previa con otra clave hace fallar `subscribe`: se descarta y se vuelve a intentar una vez.
      await (await registration.pushManager.getSubscription())?.unsubscribe()
      subscription = await registration.pushManager.subscribe(options)
    }
    const json = subscription.toJSON()
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
      await subscription.unsubscribe().catch(() => false)
      return { ok: false, reason: "failed" }
    }
    return { ok: true, subscription: { ...json, endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } } }
  } catch {
    return { ok: false, reason: "failed" }
  }
}

/** Quita la suscripción del navegador; devuelve su endpoint (para borrarla también en el servidor) o `null` si no había. */
export async function unsubscribeBrowser(registration: ServiceWorkerRegistration | null | undefined): Promise<string | null> {
  try {
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return null
    const endpoint = subscription.endpoint
    await subscription.unsubscribe()
    return endpoint
  } catch {
    return null
  }
}

/** La suscripción que el navegador tiene hoy en `registration` (sin pedir permisos ni crear nada). */
export async function currentSubscription(registration: ServiceWorkerRegistration | null | undefined): Promise<PushSubscription | null> {
  try {
    return (await registration?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

/**
 * El worker ACTIVO de `registration`, esperando a que termine de instalarse (con tope). `pushManager.subscribe` falla sin
 * un worker activo. No se usa `navigator.serviceWorker.ready`: resuelve con el registro que controla ESTA página, que
 * en una ruta con worker propio (RE-20, PPA, TAE) no es el de los avisos.
 */
export function waitForActiveWorker(registration: ServiceWorkerRegistration, timeoutMs = 30_000): Promise<ServiceWorker | null> {
  if (registration.active) return Promise.resolve(registration.active)
  const pending = registration.installing ?? registration.waiting
  if (!pending) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(registration.active), timeoutMs)
    pending.addEventListener("statechange", () => {
      if (pending.state === "activated") { clearTimeout(timer); resolve(pending) }
      if (pending.state === "redundant") { clearTimeout(timer); resolve(registration.active) }
    })
  })
}

/**
 * Espera `work` como mucho `ms` y NUNCA lanza: para las limpiezas de «mejor esfuerzo» (quitar los avisos al cerrar sesión o
 * cambiar de cuenta) que no pueden retrasar ni impedir la salida. Si `work` no termina a tiempo se sigue sin él.
 */
export async function bestEffort(work: () => Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cap = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) })
  try {
    await Promise.race([work(), cap])
  } catch {
    /* mejor esfuerzo: quien llama ya no depende del resultado */
  } finally {
    clearTimeout(timer)
  }
}

/** Texto del motivo de un alta que no prosperó, en el vocabulario de quien usa la app. */
export function subscribeFailureMessage(reason: SubscribeFailure): string {
  switch (reason) {
    case "denied": return "El navegador bloqueó los avisos. Actívalos en los ajustes del sitio y vuelve a intentarlo."
    case "dismissed": return "No diste el permiso para los avisos. Puedes intentarlo de nuevo cuando quieras."
    case "no-worker": return "La app todavía se está preparando en este teléfono. Ciérrala, ábrela de nuevo con señal y vuelve a intentarlo."
    default: return "No pudimos activar los avisos en este teléfono. Inténtalo de nuevo."
  }
}
