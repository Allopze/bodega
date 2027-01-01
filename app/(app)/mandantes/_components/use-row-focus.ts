"use client"

import * as React from "react"

/**
 * El foco después de resolver algo desde una fila (WCAG 2.4.3). El botón que lo hizo desaparece, y con un filtro puesto se
 * va la fila entera: sin esto el foco queda en `<body>` y quien usa el teclado empieza la página otra vez. Va a `selector`
 * en la misma fila o, si ya no está, al filtro puesto.
 */
export function useRowFocus(rows: unknown) {
  const root = React.useRef<HTMLDivElement>(null)
  const from = React.useRef<{ trigger: HTMLElement; selector: string } | null>(null)

  /** Para `onCloseAutoFocus`. Si el botón sigue ahí, el foco vuelve a él y no hay nada que hacer. */
  const recover = React.useCallback((event?: Event) => {
    if (!from.current || from.current.trigger.isConnected) return
    const { selector } = from.current
    from.current = null
    event?.preventDefault()
    // La fila está dos veces en el DOM: en la tabla y en la tarjeta del teléfono.
    const inRow = [...(root.current?.querySelectorAll<HTMLElement>(selector) ?? [])].find((node) => node.offsetParent !== null)
    const fallback = root.current?.querySelector<HTMLElement>('[data-listing-views] [aria-current="page"]') ?? root.current?.querySelector<HTMLElement>("a[href], button")
    ;(inRow ?? fallback)?.focus()
  }, [])
  // Si no se abrió ninguna ventana, el botón se va cuando llegan las filas nuevas.
  React.useEffect(() => { if (document.activeElement === document.body) recover() }, [rows, recover])

  const remember = React.useCallback((trigger: HTMLElement, selector: string) => { from.current = { trigger, selector } }, [])
  return { root, remember, recover }
}
