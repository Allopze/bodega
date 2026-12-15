import { useSyncExternalStore } from "react"

/**
 * M15: el panel de estado del caso (fuera del expediente) advierte, antes de cerrar, qué etapas 1 a 5 del RE-20 van a
 * quedar sin registrar. Esas etapas se calculan en el expediente (cliente, con lo escrito sin guardar), así que el
 * expediente publica aquí la lista que ya calcula `re20StagesUnrecordedAtClose` y el panel la lee. Misma razón que
 * `open-stage.ts` para no pasar por props: son dos componentes de la página y remontar uno tiraría lo no guardado.
 *
 * `null` = el expediente no está en la pantalla (o es un caso anterior al RE-20): el panel no dice nada.
 */
export interface Re20UnrecordedStage {
  id: string
  number: number
  title: string
}

const NOT_PUBLISHED = "\0"
let snapshot: readonly Re20UnrecordedStage[] | null = null
let snapshotKey = NOT_PUBLISHED
const listeners = new Set<() => void>()

/** Publica la lista; sólo avisa si cambió, así el snapshot es estable entre renders. */
export function publishRe20UnrecordedStages(stages: readonly Re20UnrecordedStage[] | null) {
  const key = stages ? stages.map((stage) => stage.id).join(",") : NOT_PUBLISHED
  if (key === snapshotKey) return
  snapshotKey = key
  snapshot = stages ? stages.map(({ id, number, title }) => ({ id, number, title })) : null
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Las etapas 1 a 5 sin registrar según el expediente de esta pantalla, o `null` si no hay expediente. */
export function useRe20UnrecordedStages(): readonly Re20UnrecordedStage[] | null {
  return useSyncExternalStore(subscribe, () => snapshot, () => null)
}
