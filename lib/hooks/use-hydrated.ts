import * as React from "react"

const subscribe = () => () => {}

/** `false` en el servidor y mientras React toma el HTML que llegó; `true` después, y desde el inicio en lo que se abre navegando. */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(subscribe, () => true, () => false)
}
