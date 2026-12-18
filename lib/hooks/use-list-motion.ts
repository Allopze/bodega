"use client"

import type { RefCallback } from "react"
import { useAutoAnimate } from "@formkit/auto-animate/react"
import { MOTION_EASE, MOTION_MS } from "@/lib/motion"

/**
 * Duración y curva de AutoAnimate: los tokens de DESIGN.md § Motion, no los de la librería (250 ms,
 * `ease-in-out`). Es un objeto de módulo y no uno nuevo por render porque `useAutoAnimate` lo
 * captura una sola vez al montar.
 *
 * Se usa `--duration-fast` (140 ms) y no el default porque la librería alarga la entrada a
 * `duration × 1,5`: así la entrada dura 210 ms, dentro de `--duration-slow`, en vez de 270 ms. El
 * movimiento de los hermanos que se corren y la salida duran `duration`. `easing` rige el
 * desplazamiento de los hermanos; entrada y salida llevan su propia curva dentro de la librería.
 *
 * No se pasa `disrespectUserMotionPreference`: con `prefers-reduced-motion: reduce` la librería no
 * anima y los elementos entran y salen de golpe (DESIGN.md § Movimiento reducido).
 */
const LIST_MOTION_OPTIONS = {
  duration: MOTION_MS.fast,
  easing: MOTION_EASE.out,
} as const

/**
 * Anima las altas, bajas y cambios de orden de una lista corta (AutoAnimate).
 *
 * Ponle el ref al contenedor **padre directo** de los elementos, que deben tener `key` estable:
 *
 * ```tsx
 * const listRef = useListMotion<HTMLUListElement>()
 * return <ul ref={listRef}>{items.map((item) => <li key={item.id}>…</li>)}</ul>
 * ```
 *
 * Sólo para listas de hasta ~100 elementos: AutoAnimate observa cada hijo. Nunca en `DataTable`
 * ni en listas paginadas largas (DESIGN.md § Motion › Prohibido). Es el único módulo que puede
 * importar `@formkit/auto-animate` (ESLint `local/motion-imports`).
 */
export function useListMotion<T extends Element = HTMLElement>(): RefCallback<T> {
  const [ref] = useAutoAnimate<T>(LIST_MOTION_OPTIONS)
  return ref
}
