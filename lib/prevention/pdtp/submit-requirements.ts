/**
 * Lo que una actividad debe tener resuelto para poder enviar el programa a
 * revisión. Puro y sin base: el servicio lo exige y la pestaña «Revisión» lo
 * muestra con los números que faltan, así que la pantalla no pide más ni menos
 * que el servidor.
 */

export type PdtpSubmitRequirementActivity = {
  status: string
  scheduleMode: string
  scheduleClassificationStatus: string
  dueDays: number | null
  dueHours: number | null
  evidenceRequirement: string | null
  triggerType: string | null
  triggerDescription: string | null
  indicatorMode: string
}

/** Falta decidir si es periódica, a demanda o por evento. */
export function needsPdtpScheduleDecision(activity: Pick<PdtpSubmitRequirementActivity, "scheduleClassificationStatus">): boolean {
  return activity.scheduleClassificationStatus === "needs_review"
}

/** A demanda o por evento, y le falta el plazo, la evidencia o qué la dispara. */
export function isIncompletePdtpDemandActivity(activity: PdtpSubmitRequirementActivity): boolean {
  if (activity.scheduleMode !== "on_demand" && activity.scheduleMode !== "triggered") return false
  return (activity.dueDays === null && activity.dueHours === null)
    || !activity.evidenceRequirement?.trim()
    || (activity.scheduleMode === "triggered" && (!activity.triggerType?.trim() || !activity.triggerDescription?.trim()))
    || activity.indicatorMode === "planned_vs_completed"
}

/** El motivo por el que un programa sin faenas no se envía; la pestaña Revisión lo muestra en su propia fila. */
export const PDTP_WORKSITES_BLOCKER = "Falta decir en qué faenas se aplica el programa. Elígelas en «Ajustes por faena», o indica ahí que se aplica en todas."
