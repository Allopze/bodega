"use client"

import * as React from "react"

/** Aire mínimo entre la lista y el borde de la pantalla. */
const VIEWPORT_MARGIN = 8

/**
 * Coloca la lista de un combobox (`Combobox`, `ProductPicker`) con
 * `position: fixed` pegada a su campo, en vez de `absolute` dentro del flujo.
 *
 * Existe porque una lista `absolute` queda recortada por el primer ancestro
 * con `overflow` distinto de `visible`: dentro de un Dialog o Sheet (que
 * scrollean su contenido) se veían dos filas y el resto se escondía bajo el
 * borde del modal. Una capa `fixed` no la recorta ese ancestro, siempre que
 * ninguno tenga `transform` (por eso Dialog y Sheet se centran con
 * `inset-0 m-auto` y no con `translate`).
 *
 * No se porta a `document.body`: dentro de un Dialog de Radix la lista debe
 * seguir en el DOM del contenido, o el bloqueo de scroll del diálogo se come la
 * rueda del mouse sobre ella y el foco atrapado la deja fuera.
 *
 * Abre hacia abajo; si abajo no cabe y arriba hay más espacio, hacia arriba. Se
 * recoloca al scrollear cualquier ancestro y al cambiar el tamaño de la ventana.
 */
export function useAnchoredPopup({
  open,
  anchorRef,
  popupRef,
  maxHeight = 208,
  gap = 4,
}: {
  open: boolean
  anchorRef: React.RefObject<HTMLElement | null>
  popupRef: React.RefObject<HTMLElement | null>
  /** Alto máximo de la lista en px (antes `max-h-52`). */
  maxHeight?: number
  /** Separación con el campo en px (antes `mt-1`). */
  gap?: number
}) {
  React.useLayoutEffect(() => {
    if (!open) return
    const anchor = anchorRef.current
    const popup = popupRef.current
    if (!anchor || !popup) return

    function place() {
      if (!anchor || !popup) return
      const rect = anchor.getBoundingClientRect()
      const viewport = window.visualViewport
      const viewTop = viewport?.offsetTop ?? 0
      const viewBottom = viewTop + (viewport?.height ?? window.innerHeight)
      const below = viewBottom - rect.bottom - gap - VIEWPORT_MARGIN
      const above = rect.top - viewTop - gap - VIEWPORT_MARGIN

      popup.style.position = "fixed"
      popup.style.left = `${rect.left}px`
      popup.style.width = `${rect.width}px`
      popup.style.right = "auto"
      popup.style.bottom = "auto"
      popup.style.marginTop = "0"
      // Alto natural, para decidir si cabe abajo.
      popup.style.maxHeight = `${maxHeight}px`
      popup.style.top = `${rect.bottom + gap}px`
      const natural = popup.offsetHeight

      const flip = below < natural && above > below
      const room = Math.max(0, flip ? above : below)
      popup.style.maxHeight = `${Math.min(maxHeight, room)}px`
      const height = Math.min(natural, room)
      const top = flip ? rect.top - gap - height : rect.bottom + gap
      popup.style.top = `${top}px`
      popup.dataset.side = flip ? "top" : "bottom"

      // Si algún ancestro igual crea un bloque contenedor para `fixed`
      // (`transform`, `filter`, `contain`), las coordenadas quedan corridas:
      // se corrige por la diferencia medida.
      const placed = popup.getBoundingClientRect()
      const dx = placed.left - rect.left
      const dy = placed.top - top
      if (Math.abs(dx) > 0.5) popup.style.left = `${rect.left - dx}px`
      if (Math.abs(dy) > 0.5) popup.style.top = `${top - dy}px`
    }

    // El scroll de la propia lista no mueve el campo.
    function onScroll(event: Event) {
      if (event.target !== popup) place()
    }

    place()
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", place)
    window.visualViewport?.addEventListener("resize", place)
    window.visualViewport?.addEventListener("scroll", place)
    // El campo puede moverse sin scroll (un error de validación que aparece
    // arriba) y la lista cambia de alto al filtrar.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
    observer?.observe(anchor)
    observer?.observe(popup)
    return () => {
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", place)
      window.visualViewport?.removeEventListener("resize", place)
      window.visualViewport?.removeEventListener("scroll", place)
      observer?.disconnect()
    }
  }, [open, anchorRef, popupRef, maxHeight, gap])
}
