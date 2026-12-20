"use client"

import * as React from "react"

/** Margen de píxeles bajo el cual el cuerpo se da por llegado al fondo (subpíxeles y redondeos). */
const TOLERANCE = 2

/**
 * Degradado sutil que `SheetBody` pone sobre su borde inferior mientras quede contenido por bajar. Mismo
 * tono que `--shadow-*` (oklch 0.18, matiz 90): no depende del fondo donde vive. `DialogFooter` lo repite
 * con el prefijo `before:` (Tailwind no ve una clase armada con una plantilla, hay que escribirla entera).
 */
export const MORE_BELOW_SHADE = "bg-gradient-to-t from-[oklch(0.18_0.004_90/0.10)] to-transparent"

/**
 * ¿Queda contenido por bajar dentro de un contenedor con `overflow-y: auto`?
 *
 * Un panel con scroll interno (`SheetBody`, el cuerpo de un `Dialog`) no dice
 * por sí solo que sigue: sin barra visible —macOS, teléfono— el pie parecía el
 * fin del formulario y los últimos campos o botones quedaban sin ver (revisión
 * de administración 2026-12-19). Mide como `TableRegion`: al desplazar, al
 * redimensionar el contenedor o sus hijos directos (que crecen con el
 * contenido) y al agregarse o quitarse un hijo.
 *
 * `attach` es un callback ref (el setter de un estado), no un `useRef`, y no se
 * llama `ref`: la regla `react-hooks/refs` marcaría leer `moreBelow` en el
 * render. Mismo patrón de `useScrollEdges`.
 */
export function useMoreBelow<T extends HTMLElement>() {
  const [element, attach] = React.useState<T | null>(null)
  const [moreBelow, setMoreBelow] = React.useState(false)

  React.useEffect(() => {
    if (!element) return
    const update = () => {
      setMoreBelow(element.scrollHeight - element.scrollTop - element.clientHeight > TOLERANCE)
    }
    update()
    element.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)

    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update)
    const observeChildren = () => {
      resizeObserver?.disconnect()
      resizeObserver?.observe(element)
      for (const child of Array.from(element.children)) resizeObserver?.observe(child)
    }
    observeChildren()
    const mutationObserver = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(() => { observeChildren(); update() })
    mutationObserver?.observe(element, { childList: true })

    return () => {
      element.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
    }
  }, [element])

  return { attach, moreBelow }
}
