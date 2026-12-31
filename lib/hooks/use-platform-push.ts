"use client"

import * as React from "react"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  browserSupportsPush, currentPermission, currentSubscription, derivePushUiState, PLATFORM_PUSH_SW_SCOPE, PLATFORM_PUSH_SW_URL,
  subscribeBrowser, subscribeFailureMessage, unsubscribeBrowser, waitForActiveWorker, type PushUiState,
} from "@/lib/push/client"
import { environmentSnapshot, parseEnvironment } from "@/lib/pwa/install"

const loadActions = () => import("@/app/(app)/notificaciones/actions")

/** El worker de avisos, exactamente el de alcance «/» (no el que controle la página abierta). */
const existingRegistration = () => navigator.serviceWorker.getRegistration(PLATFORM_PUSH_SW_SCOPE)

async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  const registration = await navigator.serviceWorker.register(PLATFORM_PUSH_SW_URL, { scope: PLATFORM_PUSH_SW_SCOPE })
  return (await waitForActiveWorker(registration)) ? registration : null
}

/**
 * Los avisos de la plataforma en este dispositivo: en qué están y cómo activarlos o quitarlos. Lo usan la campana y
 * `/mi`, y es una sola suscripción por navegador: quien los activa en una los ve activados en la otra.
 *
 * `ui` es nulo mientras no se sabe, o si el servidor no los tiene habilitados: no hay nada que ofrecer.
 */
export function usePlatformPush() {
  const [ui, setUi] = React.useState<PushUiState | null>(null)
  const [publicKey, setPublicKey] = React.useState<string | null>(null)
  const { pending, message, run } = useOperation()

  /** Lee el navegador y pregunta al servidor si ese equipo ya es de esta persona. */
  const refresh = React.useCallback(async () => {
    const environment = parseEnvironment(environmentSnapshot())
    const base = {
      platform: environment?.platform ?? "other" as const,
      standalone: environment?.standalone ?? false,
      permission: currentPermission(),
      online: navigator.onLine,
    }
    if (!browserSupportsPush()) { setUi(derivePushUiState({ ...base, browserSupport: false, subscribed: false })); return }
    const subscription = await currentSubscription(await existingRegistration())
    const { getPushStatusAction } = await loadActions()
    const status = await getPushStatusAction(subscription?.endpoint ?? null)
    if (!status.ok || !status.data?.enabled || !status.data.publicKey) { setUi(null); return }
    setPublicKey(status.data.publicKey)
    setUi(derivePushUiState({ ...base, browserSupport: true, subscribed: Boolean(subscription) && status.data.registered }))
  }, [])

  React.useEffect(() => {
    let cancelled = false
    void refresh().catch(() => { if (!cancelled) setUi(null) })
    return () => { cancelled = true }
  }, [refresh])

  /** Hay que llamarla directo desde el toque: Safari sólo muestra el permiso si sale del gesto. */
  const activate = () => {
    if (!publicKey) return
    run(async () => {
      const result = await subscribeBrowser(async () => registerWorker(), publicKey)
      if (!result.ok) return { ok: false, message: subscribeFailureMessage(result.reason) }
      const { subscribePushAction } = await loadActions()
      const saved = await subscribePushAction(result.subscription)
      if (!saved.ok) {
        // Sin alta en el servidor la suscripción no sirve: se deshace para no dejarla huérfana en el navegador.
        await unsubscribeBrowser(await existingRegistration())
        return { ok: false, message: saved.message }
      }
      return { ok: true }
    }, () => { void refresh() }, () => { void refresh() })
  }

  const deactivate = () => {
    run(async () => {
      const endpoint = await unsubscribeBrowser(await existingRegistration())
      if (endpoint) {
        const { unsubscribePushAction } = await loadActions()
        await unsubscribePushAction(endpoint)
      }
      return { ok: true }
    }, () => { void refresh() })
  }

  return { ui, pending, message, activate, deactivate }
}
