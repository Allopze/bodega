"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"

interface RequestedQuery {
  /** Los parámetros que tendrá la página cuando llegue. */
  query: string
  /** La entrada del historial en que se pidió. Next la reescribe al mostrar una página: si ya es otra, ésta llegó o se descartó. */
  entry: unknown
  /** Abre una entrada nueva. Lo que se pida antes de que llegue la reemplaza y también la abre: si no, «Atrás» se saltaría la pestaña. */
  push: boolean
}

type ScopeValues = Record<string, string | number | null | undefined>

/**
 * El último cambio que pidió un control y que todavía no llega. Es uno para toda la pestaña porque la dirección también lo es: el
 * buscador, los selectores y el período son componentes distintos y ninguno ve lo que acaba de pedir el otro.
 */
let inFlight: RequestedQuery | null = null
let lastQuery = ""

/** Los parámetros del último cambio pedido, haya llegado o no. A quien pidió uno le dice si otro control lo quitó después. */
export const lastUrlRequest = () => lastQuery

/**
 * Cambia los parámetros de la dirección partiendo de lo último que se pidió, no de lo que se ve.
 *
 * Mientras la página nueva no llega, `useSearchParams` sigue entregando los de la anterior, y Next descarta la navegación en curso apenas
 * se pide otra. Un control que arma la suya desde lo que se ve borra el cambio previo: elegir faena y enseguida estado dejaba sólo el
 * estado, y el buscador, al vencer su espera, quitaba la casilla recién marcada. Con señal lenta esa ventana dura segundos (2026-12-28).
 *
 * Es el motor de `useUrlFilters`, que es lo que usan las pantallas. Directo sólo lo necesita quien arma la dirección con una función
 * propia. `history: "push"` es para lo que «Atrás» debe deshacer (las pestañas de etapa); un filtro no llena el historial.
 */
export function useUrlNavigation({ scroll = false, history = "replace" }: { scroll?: boolean; history?: "push" | "replace" } = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const visible = searchParams.toString()
  const [isPending, startTransition] = React.useTransition()
  const requested = React.useRef<RequestedQuery | null>(null)

  // Lo pedido vale mientras su navegación siga en curso. Quien lo pidió pudo cerrarse antes (un menú, «Más filtros») y ya no avisa que
  // terminó: por eso, además, se compara la entrada del historial. Antes de pintar, o borraría lo que se pida apenas se ve la página.
  React.useLayoutEffect(() => { if (!isPending && inFlight === requested.current) inFlight = null }, [isPending])

  /** `build` recibe los parámetros vigentes y devuelve la dirección, siempre de esta misma página. */
  const navigate = React.useCallback((build: (params: URLSearchParams) => string) => {
    const entry: unknown = window.history.state
    const pending = inFlight?.entry === entry ? inFlight : null
    const href = build(new URLSearchParams(pending ? pending.query : visible))
    const push = history === "push" || pending?.push === true
    lastQuery = href.split("?")[1] ?? ""
    inFlight = requested.current = { query: lastQuery, entry, push }
    startTransition(() => router[push ? "push" : "replace"](href, { scroll }))
  }, [router, history, scroll, visible])

  /**
   * Para las barras que escriben en la dirección todos sus valores, también los que eligió el servidor (el mes en curso, la primera
   * faena): `shown` es lo que se ve y `patch`, lo que cambia este control. Lo que pidió otro y todavía no llega se respeta.
   */
  const navigateScope = React.useCallback((path: string, shown: ScopeValues, patch: ScopeValues) => navigate((params) => {
    const before = new URLSearchParams(visible)
    const next = new URLSearchParams()
    for (const key of Object.keys({ ...shown, ...patch })) {
      const value = key in patch ? patch[key] : params.get(key) !== before.get(key) ? params.get(key) : shown[key]
      if (value !== undefined && value !== null && value !== "") next.set(key, String(value))
    }
    const query = next.toString()
    return query ? `${path}?${query}` : path
  }), [navigate, visible])

  return { searchParams, isPending, navigate, navigateScope }
}
