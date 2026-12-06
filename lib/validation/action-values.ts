import type { ActionState } from "./masters"

/**
 * Lo escrito en los campos de texto de un envío rechazado, listo para volver a
 * pintarse como `defaultValue`. Sólo texto: nunca archivos ni binarios.
 */
export type KeptFormValues = Record<string, string>

/**
 * `ActionState` de una acción que devuelve lo enviado cuando rechaza
 * (`withKeptValues`). React 19 reinicia los campos no controlados de un
 * `<form action>` al terminar la acción, incluso cuando responde `ok: false`, así
 * que sin esto el motivo o las notas tecleadas vuelven a su valor inicial.
 */
export type ActionStateKeepingValues = ActionState & {
  data?: Record<string, unknown> & { values?: KeptFormValues }
}

/**
 * Devuelve el resultado tal cual si fue aceptado; si fue rechazado, le agrega
 * `data.values` con lo que la persona escribió en los campos nombrados.
 *
 *   export async function adjustStockAction(prev: ActionState, formData: FormData) {
 *
 return withKeptValues(await adjustStockImpl(prev, formData), formData, ["reason", "notes"])
 *   }
 *
 * Los nombres son los `name=` de los controles. Un campo ausente del `FormData`
 * deja de conservarse: si el formulario lo desmontó (p. ej. un textarea que sólo
 * aparece en ciertos estados), tampoco hay nada que restaurar.
 */
export function withKeptValues<State extends ActionState>(
  state: State,
  formData: FormData,
  names: readonly string[],
): State & ActionStateKeepingValues {
  if (state.ok) return state
  const values: KeptFormValues = {}
  for (const name of names) {
    const value = formData.get(name)
    if (typeof value === "string") values[name] = value
  }
  return { ...state, data: { ...state.data, values } }
}

/**
 * Acceso a lo conservado por el servidor, para los campos no controlados:
 *
 *   const kept = keptValues(state)
 *   <Textarea name="reason" defaultValue={kept("reason")} />
 *
 * Mientras el envío no haya sido rechazado responde vacío, así que el campo
 * queda con su `defaultValue` original: el del registro que se edita. Nunca
 * devuelve `defaultValue` de un campo que el servidor no recibió.
 */
export function keptValues(
  state: Pick<ActionState, "ok" | "data">,
): (name: string) => string | undefined {
  const raw = state.ok ? undefined : state.data?.values
  const values: KeptFormValues = raw && typeof raw === "object" ? raw as KeptFormValues : {}
  return (name: string) => values[name]
}
