"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { buildCrossFilterHref, crossFilterActive, type CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"

/**
 * Navegación de las pestañas Looker. Todo gesto que cambia la URL (la barra, los atajos, un clic en un gráfico o en una
 * fila) va por `router.replace(..., { scroll: false })`: no llena el historial y no devuelve la página al inicio.
 *
 * `LookerNavigationProvider` comparte el estado de carga (`pending`) entre la barra, los filtros cruzados y la región de
 * contenido, para que el contenido se atenúe mientras el servidor recalcula (UI-PAN-13), cualquiera que sea el control
 * que se pulsó. Sin proveedor, cada control lleva el suyo, como antes.
 */

export interface LookerNavigation {
  navigate: (href: string) => void
  pending: boolean
}

const LookerNavigationContext = React.createContext<LookerNavigation | null>(null)

export function LookerNavigationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const navigate = React.useCallback((href: string) => {
    startTransition(() => router.replace(href, { scroll: false }))
  }, [router])
  const value = React.useMemo(() => ({ navigate, pending }), [navigate, pending])
  // Archivo `.ts`: sin JSX, el proveedor se crea con `createElement`.
  return React.createElement(LookerNavigationContext.Provider, { value }, children)
}

/** La navegación compartida de la pestaña, o, fuera de un proveedor, una propia. */
export function useLookerNavigation(): LookerNavigation {
  const shared = React.useContext(LookerNavigationContext)
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()
  const navigate = React.useCallback((href: string) => {
    startTransition(() => router.replace(href, { scroll: false }))
  }, [router])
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
    const href = buildCrossFilterHref(pathname, current, {
      ...action,
      active: crossFilterActive(current, action.values),
    })
    navigate(href)
  }, [current, pathname, navigate])

  return { toggle, isActive, pending }
}
