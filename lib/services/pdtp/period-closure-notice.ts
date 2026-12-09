/**
 * Estado del aviso de un informe mensual (cierre del mes), dicho en palabras.
 *
 * Puro: sin BD. La columna «Aviso» mostraba «Sin enviar» sin explicar qué
 * significaba (PRG-06). Los tres estados:
 *
 * - **Enviado**: se notificó a al menos una persona.
 * - **Pendiente**: nunca se intentó enviar; nadie sabe que el mes se cerró.
 * - **Falló el envío**: se intentó y no llegó a nadie (error del correo o
 *   ninguna persona de la faena reúne las condiciones de destinatario).
 */

export type PdtpClosureNoticeSource = {
  distributedAt: string | null
  distributionJson: unknown
}

export type PdtpClosureNoticeState =
  | { kind: "sent"; label: "Enviado"; detail: string; recipients: number }
  | { kind: "pending"; label: "Pendiente"; detail: string; recipients: 0 }
  | { kind: "failed"; label: "Falló el envío"; detail: string; recipients: 0 }

export function pdtpClosureNoticeState(closure: PdtpClosureNoticeSource): PdtpClosureNoticeState {
  const entries = Array.isArray(closure.distributionJson) ? closure.distributionJson as Array<Record<string, unknown>> : []
  const delivered = entries.filter((entry) => typeof entry?.userId === "string")
  const failedEntry = entries.some((entry) => entry?.failed === true)

  if (delivered.length > 0 && closure.distributedAt) {
    return {
      kind: "sent",
      label: "Enviado",
      detail: delivered.length === 1 ? "Se avisó a 1 persona." : `Se avisó a ${delivered.length} personas.`,
      recipients: delivered.length,
    }
  }
  if (failedEntry || closure.distributedAt) {
    return {
      kind: "failed",
      label: "Falló el envío",
      detail: failedEntry
        ? "No se notificó a nadie: el aviso no se pudo enviar. Usa «Reenviar»."
        : "No se notificó a nadie: ninguna persona de la faena reúne las condiciones para recibirlo.",
      recipients: 0,
    }
  }
  return { kind: "pending", label: "Pendiente", detail: "No se notificó a nadie todavía.", recipients: 0 }
}

export type PdtpClosureSignatureSource = {
  expertId: string | null
  expertSignedAt: string | null
}

/** Firma del experto en prevención sobre el informe (art. 52 N°15 DS 44). */
export function pdtpClosureSignatureState(closure: PdtpClosureSignatureSource): {
  kind: "signed" | "pending" | "no_expert"
  label: string
} {
  if (closure.expertSignedAt) return { kind: "signed", label: "Firmado por el experto" }
  if (closure.expertId) return { kind: "pending", label: "Pendiente de firma del experto" }
  return { kind: "no_expert", label: "Sin experto registrado" }
}

/** Nombre del informe, cita legal incluida. */
export const PDTP_MONTHLY_REPORT_NAME = "Informe mensual de avance del programa"
export const PDTP_MONTHLY_REPORT_LEGAL = "art. 52 N°15 DS 44"
export const PDTP_NO_EXPERT_NOTICE = "Sin experto registrado: regístralo en Departamento de Prevención"
export const PDTP_EXPERT_REGISTRY_HREF = "/prevencion/departamento"
