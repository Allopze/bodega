/**
 * Lo que dice la pantalla al convocar una sesión (PV-9b, D9): a cuántos integrantes avisó la plataforma y a quiénes hay
 * que avisarles por fuera. Módulo puro: lee `ActionState.data` de `scheduleCommitteeMeetingAction` sin confiar en su forma.
 */

export interface MeetingConveningView {
  notified: number
  withoutAccount: string[]
  noticeFailed: boolean
}

export function readConvening(data: Record<string, unknown> | undefined): MeetingConveningView {
  const names = Array.isArray(data?.withoutAccount) ? data.withoutAccount.filter((name): name is string => typeof name === "string") : []
  return {
    notified: typeof data?.notified === "number" && Number.isFinite(data.notified) ? data.notified : 0,
    withoutAccount: names,
    noticeFailed: data?.noticeFailed === true,
  }
}

/** Una frase honesta: nunca promete un aviso que no salió. */
export function conveningSentence(view: MeetingConveningView): string {
  if (view.noticeFailed) {
    return "La sesión quedó convocada, pero no se pudo avisar a los integrantes desde la plataforma. Avísales por tu medio."
  }
  if (view.notified > 0) {
    const sent = `Se avisó a ${view.notified === 1 ? "1 integrante" : `${view.notified} integrantes`} desde la plataforma.`
    return view.withoutAccount.length > 0 ? `${sent} A los de la lista no les llegó: avísales por tu medio.` : sent
  }
  if (view.withoutAccount.length > 0) {
    return "La plataforma no pudo avisar a nadie: ningún integrante tiene cuenta con acceso al comité. Avísales por tu medio."
  }
  return "La sesión quedó convocada. No hay otros integrantes con cuenta a quienes avisar."
}
