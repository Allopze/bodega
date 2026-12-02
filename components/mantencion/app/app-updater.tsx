"use client"

import { useEffect, useRef } from "react"
import { applyUpdate } from "@/lib/mantencion/client/app-update"
import { hasOpenModal, useHasOpenModal } from "./dialog"
import { useAppUpdate } from "./use-app-update"

export interface AppUpdaterProps {
  userId: string | null
  /** La versión que corre esta página (`appVersion`). */
  runningVersion: string
  /** Sólo con la app lista: con el PIN sin definir, el arranque sin terminar o sin datos no hay qué actualizar. */
  enabled: boolean
  /** La pantalla no está en el inicio, o hay un diálogo de `MantApp` abierto: un registro a medias, «Registro guardado», etc. */
  blocked: boolean
}

/**
 * Aplica solo la actualización de la app cuando el servidor publica otra versión (ver `lib/mantencion/client/app-update.ts`).
 * No dibuja nada. Vive aparte de `MantApp` para que abrir y cerrar una hoja re-dibuje sólo esto y no toda la app.
 *
 * Nunca recarga a mitad de un registro ni con una hoja o un diálogo abiertos: además de `blocked`, mira `hasOpenModal()`, que
 * cuenta TODA hoja y diálogo de cualquier pantalla. Al cerrarse el último, el efecto vuelve a correr y la actualización
 * pendiente se aplica en ese momento, con el mecánico de vuelta en el inicio.
 */
export function AppUpdater({ userId, runningVersion, enabled, blocked }: AppUpdaterProps): null {
  const offer = useAppUpdate({ userId, runningVersion, enabled })
  const modalOpen = useHasOpenModal()
  const stopped = blocked || modalOpen
  // Se lee JUSTO antes de recargar: bajar el HTML nuevo puede tardar y el mecánico pudo abrir un registro mientras tanto.
  const stoppedRef = useRef(stopped)
  useEffect(() => { stoppedRef.current = stopped })
  useEffect(() => {
    if (!offer || stopped) return
    void applyUpdate(offer.version, () => !stoppedRef.current && !hasOpenModal())
  }, [offer, stopped])
  return null
}
