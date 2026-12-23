"use client"

import * as React from "react"

/**
 * A dónde vuelve el foco al cerrar un panel que se abrió desde otro panel.
 *
 * `Dialog`/`Sheet` recuerdan el último control FUERA de los diálogos (`dialog-focus.ts`): si el
 * disparador está dentro de otro panel (el «Vincular curso» del panel de la actividad, que a su vez
 * está dentro de «Configurar»), no lo reconocen y el foco volvía a un botón que quedó detrás del
 * panel que sigue abierto. Aquí se recuerda el control enfocado al abrir —sea cual sea su capa— y
 * se le devuelve el foco al cerrar. Si ese control ya no existe (un ítem de menú) o no había
 * ninguno, se deja el comportamiento del primitivo, que sabe volver al botón del menú.
 *
 * Se usa pasando el resultado a `onCloseAutoFocus` del contenido del panel.
 */
export function useReturnFocusTarget(open: boolean): (event: Event) => void {
  const target = React.useRef<HTMLElement | null>(null)

  // Antes de que el panel mueva el foco hacia dentro (los efectos de Radix corren después).
  React.useLayoutEffect(() => {
    if (!open) return
    const active = document.activeElement
    target.current = active instanceof HTMLElement && active !== document.body && !active.closest('[role="menu"]') ? active : null
  }, [open])

  return React.useCallback((event: Event) => {
    const element = target.current
    target.current = null
    if (!element || !element.isConnected) return
    event.preventDefault()
    element.focus()
  }, [])
}
