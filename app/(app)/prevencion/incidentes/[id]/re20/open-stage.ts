/**
 * IR-5: el panel de estado del caso (fuera del expediente) lista lo que falta y cada faltante lleva a su etapa.
 * El expediente es un componente de cliente con su propio estado (la etapa abierta y lo escrito sin guardar), así
 * que un enlace `?etapa=` a la misma página no lo cambiaría de etapa, y remontarlo tiraría lo no guardado. El
 * panel le pide la etapa con este evento; si el expediente no está en la pantalla, nadie responde y el enlace
 * navega normalmente.
 */
export const RE20_OPEN_STAGE_EVENT = "re20:open-stage"

export interface Re20OpenStageDetail {
  stage: string
  /** Lo marca el expediente al abrir la etapa. */
  handled: boolean
}

/** Pide abrir la etapa en el expediente de esta pantalla. `true` si lo hizo (el enlace no debe navegar). */
export function requestRe20Stage(stage: string): boolean {
  const detail: Re20OpenStageDetail = { stage, handled: false }
  window.dispatchEvent(new CustomEvent<Re20OpenStageDetail>(RE20_OPEN_STAGE_EVENT, { detail }))
  return detail.handled
}
