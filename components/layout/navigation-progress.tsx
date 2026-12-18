"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { MOTION_MS } from "@/lib/motion"
import { staysOnPage } from "@/lib/navigation/stays-on-page"

/**
 * Barra de navegación (tipo NProgress).
 *
 * Antes arrancaba al cambiar el `pathname`, o sea cuando la página nueva YA había llegado: pintaba
 * 1,7 s de una carga que no existía y durante la espera real no había nada. Ahora arranca con el
 * clic que inicia la navegación y termina cuando cambia el `pathname`.
 *
 * - Un clic en un `<a>` del mismo origen la arranca (escucha en captura sobre `document`, así que
 *   cubre `<Link>`, enlaces de tabla y el menú sin tocar cada uno). Quien navega con
 *   `router.push` llama a `startNavigationProgress()`.
 * - No se muestra si la navegación termina antes de `SHOW_DELAY_MS` (ruta ya precargada): un
 *   destello de barra en una navegación instantánea es ruido.
 * - Tope de seguridad: si la navegación nunca llega (un `onNavigate` la canceló, el servidor no
 *   contestó), la barra se va sola a los `SAFETY_MS`.
 */

const START_EVENT = "chome:navigation-start"
export const SHOW_DELAY_MS = 120
const TICK_MS = 200
export const SAFETY_MS = 10_000

/** Arranca la barra desde una navegación por código (`router.push`). */
export function startNavigationProgress(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(START_EVENT))
}

/**
 * ¿Este clic inicia una navegación a otra página dentro de la app? Exportada para probarla sin DOM
 * de Next. Descarta lo que abre otra pestaña o descarga, los enlaces externos y los que sólo cambian
 * la query o el hash de la página actual (filtros, pestañas: no hay página que esperar).
 */
export function navigationTargetOf(event: MouseEvent, pathname: string | null): string | null {
  if (event.defaultPrevented || event.button !== 0) return null
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null
  if (!(anchor instanceof HTMLAnchorElement)) return null
  if (anchor.hasAttribute("download")) return null
  const target = anchor.getAttribute("target")
  if (target && target !== "_self") return null
  let url: URL
  try {
    url = new URL(anchor.href, window.location.href)
  } catch {
    return null
  }
  if (url.origin !== window.location.origin) return null
  if (staysOnPage(url.pathname + url.search + url.hash, pathname)) return null
  return url.pathname
}

/** Avance asintótico: se acerca al 90 % sin llegar nunca; el 100 % lo pone la llegada. */
export function nextProgress(current: number): number {
  return current + (0.9 - current) * 0.12
}

export function NavigationProgress() {
  const pathname = usePathname()
  const [progress, setProgress] = React.useState<number | null>(null)
  const [visible, setVisible] = React.useState(false)
  const timers = React.useRef<{ show?: number; tick?: number; safety?: number; hide?: number }>({})
  const running = React.useRef(false)

  const clearTimers = React.useCallback(() => {
    const t = timers.current
    window.clearTimeout(t.show)
    window.clearInterval(t.tick)
    window.clearTimeout(t.safety)
    window.clearTimeout(t.hide)
    timers.current = {}
  }, [])

  const reset = React.useCallback(() => {
    clearTimers()
    running.current = false
    setVisible(false)
    setProgress(null)
  }, [clearTimers])

  const start = React.useCallback(() => {
    clearTimers()
    running.current = true
    setProgress(0.08)
    setVisible(false)
    timers.current.show = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS)
    timers.current.tick = window.setInterval(() => setProgress((p) => (p === null ? p : nextProgress(p))), TICK_MS)
    timers.current.safety = window.setTimeout(reset, SAFETY_MS)
  }, [clearTimers, reset])

  const pathnameRef = React.useRef(pathname)
  React.useEffect(() => {
    pathnameRef.current = pathname
  })

  React.useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (navigationTargetOf(event, pathnameRef.current) !== null) start()
    }
    document.addEventListener("click", onClick, true)
    window.addEventListener(START_EVENT, start)
    return () => {
      document.removeEventListener("click", onClick, true)
      window.removeEventListener(START_EVENT, start)
      clearTimers()
    }
  }, [start, clearTimers])

  // Llegó la página: si la barra ya se veía, completa y se desvanece; si no alcanzó a mostrarse
  // (ruta precargada), se descarta sin pintar nada.
  const visibleRef = React.useRef(visible)
  React.useEffect(() => {
    visibleRef.current = visible
  })
  const previousPath = React.useRef(pathname)
  React.useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    if (!running.current) return
    if (!visibleRef.current) {
      reset()
      return
    }
    running.current = false
    const t = timers.current
    window.clearTimeout(t.show)
    window.clearInterval(t.tick)
    window.clearTimeout(t.safety)
    setProgress(1)
    timers.current.hide = window.setTimeout(reset, MOTION_MS.default + MOTION_MS.slow)
  }, [pathname, reset])

  if (progress === null || !visible) return null

  const done = progress >= 1
  return (
    <div
      role="progressbar"
      aria-label="Cargando página"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      className="fixed top-0 left-0 z-60 h-[2.5px] w-full pointer-events-none"
    >
      <div
        data-testid="navigation-progress-fill"
        className="h-full w-full origin-left rounded-r-sm bg-[var(--color-primary)] transition-[transform,opacity] duration-[var(--duration-default)] ease-[var(--ease-out)]"
        style={{ transform: `scaleX(${progress})`, opacity: done ? 0 : 1, transitionDelay: done ? `0ms, ${MOTION_MS.default}ms` : undefined }}
      />
    </div>
  )
}
