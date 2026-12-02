"use client"

import { useEffect, useState } from "react"
import { fetchPublishedVersion, isOtherBuild } from "@/lib/mantencion/client/app-update"

/** Cada cuánto se pregunta, además de al abrir, al volver a la app y al volver la señal. */
export const UPDATE_CHECK_MS = 10 * 60_000

/**
 * Una versión publicada distinta de la que corre. `seenAt` cambia en cada consulta que la confirma: así quien la usa
 * en un efecto vuelve a intentar cuando el freno de 10 minutos ya venció (el mismo `version` por sí solo no lo haría).
 */
export interface AppUpdateOffer {
  version: string
  seenAt: number
}

/**
 * Pregunta al servidor qué versión de la app publicó: al abrir, cada vez que la app vuelve a verse (`visibilitychange`
 * visible), al volver la señal (`online`) y cada 10 minutos. Devuelve la oferta, o `null` si el teléfono corre la
 * misma versión. Una consulta que no pudo saber nada (sin señal, sin credencial, servidor caído) no cambia lo que ya
 * se sabía. No recarga nada: quién y cuándo aplica la actualización es de `MantApp` (`applyUpdate`).
 */
export function useAppUpdate({ userId, runningVersion, enabled }: { userId: string | null; runningVersion: string; enabled: boolean }): AppUpdateOffer | null {
  const [offer, setOffer] = useState<AppUpdateOffer | null>(null)

  useEffect(() => {
    if (!enabled || !userId) return
    let cancelled = false
    let checking = false
    const check = async () => {
      if (checking) return
      checking = true
      try {
        const published = await fetchPublishedVersion(userId)
        if (cancelled || published === null) return
        setOffer(isOtherBuild(runningVersion, published) ? { version: published, seenAt: Date.now() } : null)
      } finally {
        checking = false
      }
    }
    void check()
    const onVisible = () => { if (document.visibilityState === "visible") void check() }
    const onOnline = () => { void check() }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("online", onOnline)
    const timer = setInterval(() => { void check() }, UPDATE_CHECK_MS)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("online", onOnline)
      clearInterval(timer)
    }
  }, [enabled, userId, runningVersion])

  return offer
}
