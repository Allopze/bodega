/**
 * Ranura de la ficha preventiva: información de riesgos laborales (art. 15
 * DS 44). La implementa la línea 1-A del plan normativo (registro por persona,
 * firma, «Registrar»). Hasta entonces no pinta nada.
 */
export interface RiskInformationCardProps {
  workerId: string
  worksiteId: string
  /** Puede registrar (prevention:risk_information:record) en esta faena. */
  canRecord: boolean
}

export async function RiskInformationCard(_props: RiskInformationCardProps) {
  return null
}
