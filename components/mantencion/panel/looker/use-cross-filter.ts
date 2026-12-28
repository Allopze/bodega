"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { buildCrossFilterHref, crossFilterActive, type CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"

/**
 * Navegación de las pestañas Looker. Todo gesto que cambia la URL (la barra, los atajos, un clic en un gráfico o en una
 * fila) va por `useUrlNavigation`: no llena el historial, no devuelve la página al inicio y parte de lo último que se
 * pidió, así que elegir la faena y enseguida el equipo conserva las dos.
 *
 * `LookerNavigationProvider` comparte el estado de carga (`pending`) entre la barra, los filtros cruzados y la región de
 * contenido, para que el contenido se atenúe mientras el servidor recalcula (UI-PAN-13), cualquiera que sea el control
 * que se pulsó. Sin proveedor, cada control lleva el suyo, como antes.
 */

export interface LookerNavigation {
  navigate: (build: (params: URLSearchParams) => string) => void
  pending: boolean
}

const LookerNavigationContext = React.createContext<LookerNavigation | null>(null)

export function LookerNavigationProvider({ children }: { children: React.ReactNode }) {
  const { navigate, isPending: pending } = useUrlNavigation()
  const value = React.useMemo(() => ({ navigate, pending }), [navigate, pending])
  // Archivo `.ts`: sin JSX, el proveedor se crea con `createElement`.
  return React.createElement(LookerNavigationContext.Provider, { value }, children)
}

/** La navegación compartida de la pestaña, o, fuera de un proveedor, una propia. */
export function useLookerNavigation(): LookerNavigation {
  const shared = React.useContext(LookerNavigationContext)
  const { navigate, isPending: pending } = useUrlNavigation()
  return shared ?? { navigate, pending }
}

export function useCrossFilter() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { navigate, pending } = useLookerNavigation()
  const current = React.useMemo(
    () => new URLSearchParams(Array.from(searchParams.entries())),
    [searchParams],
  )

  const isActive = React.useCallback(
    (values: Record<string, string>) => crossFilterActive(current, values),
    [current],
  )

  const toggle = React.useCallback((action: CrossFilterAction) => {
    // Poner o quitar lo decide lo que se ve marcado: un doble clic mientras carga no deshace el primero.
    const active = crossFilterActive(current, action.values)
    navigate((params) => buildCrossFilterHref(pathname, params, { ...action, active }))
  }, [current, pathname, navigate])

  return { toggle, isActive, pending }
}
