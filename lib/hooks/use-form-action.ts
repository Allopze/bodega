"use client"

import * as React from "react"
import { unstable_rethrow } from "next/navigation"
import { reportBoundaryError } from "@/lib/observability/sentry-client"
import type { ActionState } from "@/lib/validation/masters"
import { withKeptValues } from "@/lib/validation/action-values"
import { SUCCESS_HOLD_MS } from "@/lib/motion"
import { isOfflineFailure } from "./use-operation"

/**
 * El resultado de un `<form action>`. Es el `ActionState` del servidor más
 * `offline`, que sólo puede fijar este módulo: una acción que responde
 * `ok: false` sí llegó al servidor y eso cambia lo que hay que pedirle a la
 * persona (guardar en el dispositivo vs. corregir un dato).
 */
export type FormActionState = ActionState & {
  offline?: boolean
}

/** La forma que React 19 espera de una acción de formulario. */
export type FormServerAction<State extends FormActionState = FormActionState> =
  (prev: State, formData: FormData) => Promise<State>

export type FormActionOptions<State extends FormActionState> = {
  /** El estado inicial que hoy cada formulario pasa a `useActionState`. */
  initialState?: State
  /**
   * `name=` de los campos de texto que se conservan cuando la acción rechaza,
   * para volver a pintarlos con `keptValues(state)("motivo")`. React 19
   * reinicia los no controlados al terminar la acción, aunque responda
   * `ok: false`. Una acción que ya devuelve `data.values` manda: lo suyo no se
   * pisa.
   */
  keep?: readonly string[]
}

const OFFLINE_MESSAGE = "Sin conexión: tus datos siguen aquí. Revisa la señal y vuelve a intentarlo."
const GENERIC_FAILURE_MESSAGE = "No se pudo completar la acción. Inténtalo de nuevo."

/**
 * Envuelve una Server Action de formulario para que una excepción no llegue al
 * error boundary de la página, que desmontaba el `<form>` entero con todo lo
 * tecleado. Sin conexión el `fetch` de la acción rechaza; el resultado vuelve
 * como estado y el formulario sigue montado.
 *
 * `redirect()` y `notFound()` no son fallos: Next rechaza la promesa de la acción
 * con su error de control y navega. Se relanzan para que los maneje su boundary,
 * como con `useActionState` a secas; atraparlos pintaba «No se pudo completar la
 * acción» sobre un guardado que sí ocurrió (y mandaba un evento falso a Sentry).
 *
 * Sirve para quien no quiere el hook. Ojo: la acción envuelta es una función de
 * cliente, así que el `<form>` ya no se envía sin JS ni antes de hidratar. Es un
 * costo aceptado (AGENTS.md, «Form Operation Pattern», decisión 2026-12-08): en
 * faena falla más la señal que el JS.
 *   const [state, formAction, pending] =
 *     useActionState(runFormActionFor(adjustStockAction), INITIAL_STATE)
 */
export async function runFormAction<State extends FormActionState>(
  action: FormServerAction<State>,
  prev: State,
  formData: FormData,
  options?: Pick<FormActionOptions<State>, "keep">,
): Promise<State> {
  let result: State
  try {
    result = await action(prev, formData)
  } catch (error) {
    unstable_rethrow(error)
    const offline = isOfflineFailure(error)
    // Un fallo de red tiene su propio aviso; cualquier otra excepción es un
    // defecto o un error del servidor y no puede perderse en silencio: antes
    // llegaba al error boundary, que la registraba en consola y en Sentry.
    if (!offline) {
      console.error(error)
      reportBoundaryError(error instanceof Error ? error : new Error(String(error)))
    }
    result = { ok: false, offline, message: offline ? OFFLINE_MESSAGE : GENERIC_FAILURE_MESSAGE } as State
  }
  // Sólo texto: los valores que ya devolvió el servidor tienen prioridad.
  if (!result.ok && options?.keep?.length && !result.data?.values) {
    return withKeptValues(result, formData, options.keep)
  }
  return result
}

/** `runFormAction` con la firma exacta de `useActionState`, para no repetir el `prev`. */
export function runFormActionFor<State extends FormActionState>(
  action: FormServerAction<State>,
  options?: Pick<FormActionOptions<State>, "keep">,
): FormServerAction<State> {
  return (prev, formData) => runFormAction(action, prev, formData, options)
}

/**
 * `onSubmit` para un formulario que no puede perder lo elegido si el servidor
 * rechaza. React 19 reinicia un `<form action>` al terminar la acción, también
 * con `ok: false`: `keep` devuelve los textos, pero un número vuelve a su valor
 * inicial, un archivo se suelta y una casilla o un radio controlados quedan
 * mostrando otra cosa que el estado. Enviado así, React no lo reinicia.
 *
 *   const [state, formAction, pending] = useFormAction(action)
 *   <form onSubmit={submitWithoutReset(formAction)}>…</form>
 *
 * Tampoco se limpia al guardar bien: sirve para un diálogo que se cierra (y
 * desmonta sus campos) o para un formulario que se limpia por su cuenta.
 */
export function submitWithoutReset(dispatch: (formData: FormData) => void) {
  return (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    React.startTransition(() => dispatch(formData))
  }
}

/**
 * `useActionState` de un `<form action>` con el rechazo de la acción atrapado.
 *
 *   const [state, action, pending, fieldError] = useFormAction(adjustStockAction, {
 *     initialState: INITIAL_STATE,
 *     keep: ["reason", "notes"],
 *   })
 *   <form action={action}>…</form>
 *
 * `fieldError` es el primer error del campo, listo para `<Field error={fieldError("motivo")}>`.
 *
 * `justSucceeded` (quinto elemento) es `true` durante `SUCCESS_HOLD_MS` tras un resultado `ok`, para
 * el «✓ Guardado» (`<SubmitButton done={justSucceeded} />`) cuando el formulario deja a la persona en
 * la misma vista. Se deriva del estado nuevo: se apaga al pasar el plazo o cuando otro envío empieza.
 *
 * El estado es `State`, no `State | null`: un formulario que arranca en `null`
 * (los de PDTP) declara su propio estado inicial con `useActionState` y no gana
 * nada migrando, así que el hook no ensucia a los demás con esa posibilidad.
 */
export function useFormAction<State extends FormActionState = FormActionState>(
  action: FormServerAction<State>,
  options?: FormActionOptions<State>,
) {
  const initialState = options?.initialState ?? ({ ok: false } as State)
  // `keep` suele ir literal (`keep: ["reason", "notes"]`): un arreglo nuevo en
  // cada render, y por identidad `wrapped` se recreaba en cada render. Se
  // depende del contenido, que es lo único que importa.
  const keepKey = JSON.stringify(options?.keep ?? [])
  const wrapped = React.useCallback(
    (prev: State, formData: FormData) =>
      runFormAction(action, prev, formData, { keep: JSON.parse(keepKey) as string[] }),
    [action, keepKey],
  )
  // `useActionState` tipa el estado inicial como `Awaited<State>`, que TypeScript
  // difiere sobre un genérico: el estado de un formulario nunca es una promesa.
  const [state, dispatch, pending] = React.useActionState<State, FormData>(wrapped, initialState as Awaited<State>)
  const fieldError = React.useCallback(
    (name: string) => state.fieldErrors?.[name]?.[0],
    [state.fieldErrors],
  )
  // El éxito se deriva del estado en lugar de guardarlo: el estado inicial no cuenta aunque traiga
  // `ok: true`, y el aviso se apaga al vencer el plazo (guardando el estado ya vencido) o en cuanto
  // un envío nuevo está en curso. Cada estado nuevo con `ok` reinicia el plazo.
  const [firstState] = React.useState(initialState)
  const [expiredState, setExpiredState] = React.useState<State | null>(null)
  React.useEffect(() => {
    if (!state.ok || state === firstState) return
    const timer = setTimeout(() => setExpiredState(state), SUCCESS_HOLD_MS)
    return () => clearTimeout(timer)
  }, [state, firstState])
  // Un `ok` sin cambios (`unchanged`) no enciende el check: no se guardó nada.
  const justSucceeded = !pending && state.ok && !state.unchanged && state !== firstState && state !== expiredState
  return [state, dispatch, pending, fieldError, justSucceeded] as const
}
