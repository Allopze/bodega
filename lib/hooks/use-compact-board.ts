"use client"

import * as React from "react"
import { useMediaQuery } from "@/lib/hooks/use-media-query"

/** El mismo corte que `xl` de Tailwind: desde ahí el tablero compacto achica las filas. */
const XL_QUERY = "(min-width: 1280px)"
/** Alto de fila de un ranking en un tablero compacto: 24 px, el mínimo de WCAG 2.2 para un objetivo. */
export const COMPACT_ROW_HEIGHT = 24

/**
 * ¿El gráfico está dentro de un tablero compacto (`COMPACT_BOARD`) y la pantalla es `xl` o más? Para los gráficos que
 * calculan su alto en JS por cantidad de filas (`BarRankingChart`): el tope de alto de `ChartContainer` los aplastaría
 * y dejaría superpuestas las zonas clicables de los rótulos, así que quedan fuera del tope y achican la fila aquí.
 *
 * Devuelve el `ref` que va en el contenedor del gráfico; en el servidor y en el primer render responde `false`.
 */
export function useCompactBoard<T extends HTMLElement>(): [React.RefCallback<T>, boolean] {
  const [inBoard, setInBoard] = React.useState(false)
  const ref = React.useCallback((element: T | null) => {
    if (element) setInBoard(element.closest('[data-board-density="compact"]') !== null)
  }, [])
  const xl = useMediaQuery(XL_QUERY)
  return [ref, inBoard && xl]
}
