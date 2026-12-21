"use client"

import * as React from "react"
import { isOfflineFailure } from "@/lib/hooks/use-operation"

/**
 * La forma que devuelven las acciones de `actions/instrument-links.ts` y `actions/calculation.ts`.
 * `conflict` marca el rechazo por huella desactualizada: alguien más cambió los vínculos de la
 * actividad mientras la persona los editaba, y lo que corresponde es recargar, no reintentar.
 */
export type ActionData<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; conflict?: boolean; offline?: boolean }

const OFFLINE_MESSAGE = "Sin conexión: no se pudo completar. Revisa la señal e inténtalo de nuevo."
const GENERIC_MESSAGE = "No se pudo completar la acción. Inténtalo de nuevo."

/**
 * Llama a una acción y nunca lanza: una caída de red o un error del servidor vuelven como
 * resultado. Sin esto la excepción llegaba al error boundary de la página y desmontaba el
 * panel con todo lo que la persona había escrito.
 */
export async function settle<T>(call: () => Promise<ActionData<T>>): Promise<ActionData<T>> {
  try {
    return await call()
  } catch (error) {
    const offline = isOfflineFailure(error)
    if (!offline) console.error(error)
    return { ok: false, offline, message: offline ? OFFLINE_MESSAGE : GENERIC_MESSAGE }
  }
}

export type LoadStatus = "idle" | "loading" | "ready" | "error"

export type ActionDataState<T> = {
  status: LoadStatus
  data: T | null
  message: string
  /** Vuelve a pedir lo mismo sin vaciar lo que ya se ve. */
  reload: () => void
}

/**
 * Carga datos con una acción de servidor al montar y cada vez que cambia `deps`.
 *
 * Conserva lo ya cargado mientras recarga (la lista no parpadea a vacío tras una edición) y
 * descarta la respuesta de una petición vieja si ya salió otra (escribir rápido en un
 * buscador no deja resultados de hace dos teclas).
 */
export function useActionData<T>(
  load: () => Promise<ActionData<T>>,
  deps: React.DependencyList,
  enabled = true,
): ActionDataState<T> {
  const [state, setState] = React.useState<{ status: LoadStatus; data: T | null; message: string }>({
    status: enabled ? "loading" : "idle",
    data: null,
    message: "",
  })
  const [token, setToken] = React.useState(0)
  const requestId = React.useRef(0)
  const loadRef = React.useRef(load)
  React.useEffect(() => { loadRef.current = load })

  React.useEffect(() => {
    if (!enabled) return
    const id = ++requestId.current
    setState((previous) => ({ status: "loading", data: previous.data, message: "" }))
    void settle(() => loadRef.current()).then((result) => {
      if (id !== requestId.current) return
      if (result.ok) setState({ status: "ready", data: result.data, message: "" })
      else setState((previous) => ({ status: "error", data: previous.data, message: result.message }))
    })
    // `deps` lo decide quien llama: son los parámetros de la consulta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, token, ...deps])

  React.useEffect(() => () => { requestId.current += 1 }, [])

  const reload = React.useCallback(() => setToken((value) => value + 1), [])
  return { status: state.status, data: state.data, message: state.message, reload }
}
