"use client"

import { useCallback, useEffect, useState } from "react"
import { environmentSnapshot, parseEnvironment } from "@/lib/mantencion/client/install"
import { SW_SCOPE } from "@/lib/mantencion/client/pwa"
import {
  clearPushOwner, getPushConfig, readPushOwner, registerPush, unregisterPush, writePushOwner,
} from "@/lib/mantencion/client/push"
import {
  browserSupportsPush, currentPermission, currentSubscription, derivePushUiState, subscribeBrowser, subscribeFailureMessage,
  unsubscribeBrowser, type PushUiState,
} from "@/lib/push/client"
import { useAppData } from "./app-context"

const WORKER_REGISTRATION = () => navigator.serviceWorker.getRegistration(SW_SCOPE)

const TEXT: Record<Exclude<PushUiState, "off" | "on">, string> = {
  unsupported: "Este teléfono no permite avisos de la app. Lo nuevo lo seguirás viendo al abrirla.",
  "ios-install": "En iPhone y iPad los avisos sólo funcionan con la app instalada: toca Compartir, elige «Agregar a inicio» y ábrela desde ahí.",
  blocked: "Bloqueaste los avisos de esta app en el navegador. Para recibirlos, permítelos en los ajustes del sitio (el candado junto a la dirección) y vuelve aquí.",
  offline: "Para activar o quitar los avisos necesitas señal.",
}

/**
 * «Avisos en este teléfono» (AV-5): activa el web push de la app, para enterarse de una OT nueva, devuelta o de los
 * repuestos que llegaron aunque la app esté cerrada. Sólo se muestra si el servidor tiene los avisos habilitados.
 *
 * Estados: activado, desactivado, bloqueado por el navegador, no soportado, iPhone sin la app instalada y sin señal.
 * Un teléfono compartido queda con la última persona que los activó: si el navegador ya tiene la suscripción pero
 * es de otra cuenta, aquí se ofrece «Activar» de nuevo.
 */
export function PushOptIn() {
  const { account, online } = useAppData()
  const [config, setConfig] = useState<{ publicKey: string } | null>(null)
  const [ui, setUi] = useState<PushUiState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const token = account.token

  /** Lee el navegador y recalcula el estado. */
  const refresh = useCallback(async (isOnline: boolean) => {
    const environment = parseEnvironment(environmentSnapshot())
    const browserSupport = browserSupportsPush()
    const permission = currentPermission()
    const subscribed = browserSupport && permission === "granted" && readPushOwner() === account.userId
      && Boolean(await currentSubscription(await WORKER_REGISTRATION()))
    setUi(derivePushUiState({
      browserSupport,
      platform: environment?.platform ?? "other",
      standalone: environment?.standalone ?? false,
      permission,
      subscribed,
      online: isOnline,
    }))
  }, [account.userId])

  // ¿El servidor tiene los avisos habilitados? Si no, o sin credencial, no hay nada que ofrecer.
  useEffect(() => {
    if (!token || account.status === "needs_login" || !online) return
    let cancelled = false
    void getPushConfig(token).then((result) => {
      if (cancelled) return
      setConfig(result.kind === "ok" && result.value.enabled && result.value.publicKey ? { publicKey: result.value.publicKey } : null)
    })
    return () => { cancelled = true }
  }, [token, account.status, online])

  useEffect(() => {
    if (!config) return
    void refresh(online)
  }, [config, online, refresh])

  if (!config || ui === null) return null

  const activate = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await subscribeBrowser(WORKER_REGISTRATION, config.publicKey)
      if (!result.ok) {
        setMessage(subscribeFailureMessage(result.reason))
        await refresh(online)
        return
      }
      const saved = await registerPush(token, result.subscription)
      if (saved.kind !== "ok") {
        // Sin alta en el servidor la suscripción no sirve: se deshace para no dejarla huérfana en el teléfono.
        await unsubscribeBrowser(await WORKER_REGISTRATION())
        setMessage(saved.message)
        await refresh(online)
        return
      }
      writePushOwner(account.userId)
      await refresh(online)
    } finally {
      setBusy(false)
    }
  }

  const deactivate = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const endpoint = await unsubscribeBrowser(await WORKER_REGISTRATION())
      clearPushOwner()
      // Si no llega al servidor, la suscripción ya no existe en el teléfono: el servicio de push la dará de baja solo.
      if (endpoint) await unregisterPush(token, endpoint)
      await refresh(online)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div role="group" aria-label="Avisos en este teléfono" style={{ display: "grid", gap: 6 }}>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Avisos en este teléfono</p>
      {ui === "off" ? (
        <>
          <p className="hint" style={{ margin: 0 }}>Te avisamos aquí cuando te asignan o te devuelven una OT, o llegan los repuestos que pediste, aunque la app esté cerrada.</p>
          <button type="button" className="btns wide" disabled={busy} onClick={() => { void activate() }}>Activar avisos en este teléfono</button>
        </>
      ) : ui === "on" ? (
        <>
          <p className="hint" style={{ margin: 0 }}>Avisos activados: te llegan a este teléfono aunque la app esté cerrada.</p>
          <button type="button" className="btns wide" disabled={busy} onClick={() => { void deactivate() }}>Desactivar los avisos</button>
        </>
      ) : (
        <p className="hint" style={{ margin: 0 }}>{TEXT[ui]}</p>
      )}
      {message ? <p className="hint" role="alert" style={{ margin: 0 }}>{message}</p> : null}
    </div>
  )
}
