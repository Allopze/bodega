"use client"

import * as React from "react"
import { BellRinging } from "@phosphor-icons/react"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  browserSupportsPush, currentPermission, currentSubscription, derivePushUiState, PLATFORM_PUSH_SW_SCOPE, PLATFORM_PUSH_SW_URL,
  subscribeBrowser, subscribeFailureMessage, unsubscribeBrowser, waitForActiveWorker, type PushUiState,
} from "@/lib/push/client"

const loadActions = () => import("@/app/(app)/notificaciones/actions")

/** El worker de avisos, exactamente el de alcance «/» (no el que controle la página abierta). */
const existingRegistration = () => navigator.serviceWorker.getRegistration(PLATFORM_PUSH_SW_SCOPE)

async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  const registration = await navigator.serviceWorker.register(PLATFORM_PUSH_SW_URL, { scope: PLATFORM_PUSH_SW_SCOPE })
  return (await waitForActiveWorker(registration)) ? registration : null
}

const NOTES: Partial<Record<PushUiState, string>> = {
  blocked: "Bloqueaste los avisos en este navegador. Para recibirlos, permítelos en los ajustes del sitio (el candado junto a la dirección).",
}

/**
 * «Activar avisos en este dispositivo» (AV-6), al pie de la campana. Lo urgente (PPA detenido, permiso detenido,
 * accidente grave o fatal) suena en el dispositivo aunque la plataforma esté cerrada; el resto sigue en la campana y el
 * correo. Sólo aparece si el servidor tiene los avisos habilitados y el navegador los admite; nada se registra hasta
 * que la persona lo pide. Un equipo compartido queda con quien los activó último.
 */
export function PushToggle() {
  const [ui, setUi] = React.useState<PushUiState | null>(null)
  const [publicKey, setPublicKey] = React.useState<string | null>(null)
  const { pending, message, run } = useOperation()

  /** Lee el navegador y pregunta al servidor si ese equipo ya es de esta persona. `null`: no hay nada que ofrecer. */
  const refresh = React.useCallback(async () => {
    if (!browserSupportsPush()) { setUi(null); return }
    const subscription = await currentSubscription(await existingRegistration())
    const { getPushStatusAction } = await loadActions()
    const status = await getPushStatusAction(subscription?.endpoint ?? null)
    if (!status.ok || !status.data?.enabled || !status.data.publicKey) { setUi(null); return }
    setPublicKey(status.data.publicKey)
    const next = derivePushUiState({
      browserSupport: true,
      platform: "other",
      standalone: false,
      permission: currentPermission(),
      subscribed: Boolean(subscription) && status.data.registered,
      online: navigator.onLine,
    })
    setUi(next)
  }, [])

  React.useEffect(() => {
    let cancelled = false
    void refresh().catch(() => { if (!cancelled) setUi(null) })
    return () => { cancelled = true }
  }, [refresh])

  if (ui === null) return null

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

  const note = NOTES[ui]
  return (
    <div className="flex flex-col gap-1 border-t border-[var(--color-border)] px-3 py-2.5" role="group" aria-label="Avisos en este dispositivo">
      {ui === "off" || ui === "offline" ? (
        <button
          type="button"
          onClick={activate}
          disabled={pending || ui === "offline"}
          className="inline-flex min-h-11 items-center gap-1.5 text-left text-xs text-[var(--color-primary)] transition-colors hover:text-[var(--color-primary-ink)] disabled:opacity-50 sm:min-h-0"
        >
          <BellRinging size={14} aria-hidden="true" />
          Activar avisos en este dispositivo
        </button>
      ) : null}
      {ui === "on" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            <BellRinging size={14} aria-hidden="true" />
            Avisos activados en este dispositivo
          </p>
          <button
            type="button"
            onClick={deactivate}
            disabled={pending}
            className="min-h-11 text-xs text-[var(--color-primary)] transition-colors hover:text-[var(--color-primary-ink)] disabled:opacity-50 sm:min-h-0"
          >
            Desactivar
          </button>
        </div>
      ) : null}
      {note ? <p className="text-xs text-[var(--color-text-muted)]">{note}</p> : null}
      {ui === "off" || ui === "offline" ? (
        <p className="text-2xs text-[var(--color-text-subtle)]">
          {ui === "offline" ? "Sin conexión: para activarlos necesitas señal." : "Lo urgente (un PPA o un permiso detenido, un accidente grave) te suena aquí aunque la plataforma esté cerrada."}
        </p>
      ) : null}
      {message ? <p role="alert" className="text-xs text-[var(--color-danger)]">{message}</p> : null}
    </div>
  )
}
