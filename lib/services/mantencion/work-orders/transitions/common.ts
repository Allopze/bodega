import { hasAtMostDecimals, OT_LABOR_HOURS_MAX, OT_TRANSITIONS, type OtTransition } from "@/lib/mantencion/work-order-states"
import { REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { type AccessCheck } from "../access"
import { refuse, type OtRow } from "../core"

/**
 * Una función por transición de la OT. Todas siguen el mismo patrón
 * (`runLocked`): bloquear el equipo y luego la OT, comprobar la versión que la
 * web esperaba, comprobar permiso + regla de actor + alcance
 * (`canActOnWorkOrder`), aplicar el cambio con `version + 1`, dejar el evento y
 * la bitácora, y devolver los avisos para enviarlos DESPUÉS del commit.
 *
 * La web manda `expectedVersion` (si otra sesión cambió la OT, se responde «La
 * OT cambió en otra sesión»); el teléfono no la manda: guarda el estado bajo
 * bloqueo y rechaza lo que ya no corresponde. `clientOpId` es la clave de
 * idempotencia de las operaciones del teléfono (`mant_work_order_events`).
 */

export interface Base {
  workOrderId: string
  expectedVersion?: number
  /** Operación del teléfono: queda en el evento principal y hace idempotente el reenvío. */
  clientOpId?: string
}

const nowIso = () => new Date().toISOString()

function assertAct(check: AccessCheck): void {
  if (!check.ok) refuse(check.message, check.code)
}

function assertReason(transition: OtTransition, reason: string | null | undefined): string {
  const text = (reason ?? "").trim()
  if (OT_TRANSITIONS[transition].requiresReason && text.length < REASON_MIN_LENGTH) {
    refuse(`Escribe un motivo de al menos ${REASON_MIN_LENGTH} caracteres.`, "invalid", "reason")
  }
  return text
}

/** Horas hombre: entre 0 y el tope, con como máximo dos decimales (`numeric(8,2)`). Se rechaza, no se redondea (OT-9). */
function assertLaborHours(value: number | null): void {
  if (value === null) return
  if (!Number.isFinite(value) || value < 0 || value > OT_LABOR_HOURS_MAX) {
    refuse(`Las horas hombre deben estar entre 0 y ${OT_LABOR_HOURS_MAX.toLocaleString("es-CL")}.`, "invalid", "laborHours")
  }
  if (!hasAtMostDecimals(value, 2)) refuse("Usa como máximo dos decimales en las horas hombre.", "invalid", "laborHours")
}

/** Lo que el rechazo y la reapertura limpian de la OT (los valores viejos quedan en el evento). */
const CLEARED = {
  workshopExitAt: null, finishedByUserId: null, finishedAt: null,
  receivedAt: null, receiverName: null, receivedByUserId: null, receivedRecordedAt: null,
  faenaReceivedAt: null, faenaReceiverName: null, faenaReceivedByUserId: null, closedAt: null,
} as const

function previousValues(ot: OtRow) {
  return {
    workshopExitAt: ot.workshopExitAt, finishedAt: ot.finishedAt,
    receivedAt: ot.receivedAt, receiverName: ot.receiverName,
    faenaReceivedAt: ot.faenaReceivedAt, faenaReceiverName: ot.faenaReceiverName,
  }
}

export { assertAct, nowIso, assertLaborHours, assertReason, CLEARED, previousValues }
