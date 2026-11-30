/**
 * Auditoría del desenlace de la vista asistida de OnWay.
 *
 * La apertura ya se audita en la ruta (`outcome: "opened"`). Faltaba el final:
 * en el incidente del 2026-11-24 la cifra «6 CAPTCHAs pedidos, 1 vista abierta,
 * 0 verificaciones completadas» hubo que reconstruirla desde los logs. Con esta
 * fila la pregunta «¿cuántas se resolvieron?» se contesta en `audit_log`, con
 * el mismo `entityId` que la apertura.
 *
 * Best-effort: el desenlace ocurre también desde un timer (vencimiento), fuera
 * de cualquier petición, y un fallo de la base no puede tumbar la vista.
 */
import { recordAudit } from "@/lib/audit"
import { logger } from "@/lib/logger"
import type { OnwayChallengeStatus } from "./onway-interactive-auth-contract"

export const ONWAY_CHALLENGE_AUDIT_ENTITY = "fleet_onway_interactive_auth"

export type OnwayChallengeOutcome = Exclude<OnwayChallengeStatus, "awaiting">

export function auditOnwayChallengeOutcome(input: {
  userId: string
  challengeId: string
  outcome: OnwayChallengeOutcome
  durationMs: number
}): void {
  void recordAudit({
    userId: input.userId,
    action: input.outcome === "solved" ? "login" : "close",
    entityType: ONWAY_CHALLENGE_AUDIT_ENTITY,
    entityId: input.challengeId,
    newState: { outcome: input.outcome, durationMs: Math.max(0, Math.round(input.durationMs)) },
  }).catch((error: unknown) => {
    logger.error("[flota/onway/verificacion] no se pudo auditar el desenlace", error)
  })
}
