import type { PdtpInstrumentKind } from "@/lib/services/pdtp/instrument-links-contract"

/**
 * Lo que el Centro de vinculaciones sabe de un submódulo usado por el programa: cómo se llama,
 * qué clases de instrumento admite y dónde se crea uno nuevo. Lo arma la página (servidor) desde
 * el registro de conectores; el cliente sólo lo lee.
 */
export type CenterConnector = {
  key: string
  label: string
  kinds: PdtpInstrumentKind[]
  /** Dónde crear un instrumento nuevo de este submódulo (el «Crear …» del selector vacío). */
  createHref: string | null
  createLabel: string | null
  /**
   * Quien mira puede vincular en este submódulo: administra el programa Y tiene el permiso de
   * configuración del destino. El servidor lo exige de nuevo en cada operación; esto sólo evita
   * ofrecer un botón que va a ser rechazado.
   */
  canLink: boolean
  /**
   * Quien mira puede habilitar los instrumentos de este submódulo (el permiso del módulo del
   * instrumento, el mismo que usa el remedio de «Problemas»). Si no, «Habilitar» no se ofrece.
   */
  canEnable: boolean
}

/** Las tres pestañas del Centro; el valor viaja en `?pestana=`. */
export const CENTER_TABS = ["actividades", "instrumentos", "problemas"] as const
export type CenterTab = (typeof CENTER_TABS)[number]

export const CENTER_TAB_LABELS: Record<CenterTab, string> = {
  actividades: "Por actividad",
  instrumentos: "Por instrumento",
  problemas: "Problemas",
}

export function parseCenterTab(value: string | null | undefined): CenterTab {
  return CENTER_TABS.find((tab) => tab === value) ?? "actividades"
}
