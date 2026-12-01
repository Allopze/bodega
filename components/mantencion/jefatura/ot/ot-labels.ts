import { ACTION_TYPE_LABELS, SPECIALTY_LABELS, isActionType, type ActionTypeOrUnknown, type Specialty } from "@/lib/mantencion/action-type"
import { formatHours, workshopDaysText } from "@/lib/mantencion/format"
import type { OtEventType, OtStatus } from "@/lib/mantencion/work-order-states"
import { OT_STATUS_LABELS, OT_STATUS_TONES, workOrderTypeText } from "@/lib/mantencion/work-order-states"
import type { WorkOrderDetail } from "@/lib/services/mantencion/work-orders/types"
import type { StateMetaInput } from "@/components/states/state-badge"

export { workOrderTypeText }

/**
 * Rótulos de etapa de la OT: la pantalla, el impreso y la app dicen lo mismo para la misma etapa (UI-IMP-2).
 * «Conformidad en faena» es el nombre de la pantalla; el talonario de papel lo lleva con «(Recepción en faena)».
 */
export const OT_STAGE_LABELS = {
  entry: "Ingreso a taller",
  exit: "Salida de taller",
  reception: "Recepción del equipo",
  faena: "Conformidad en faena",
  conformityPaper: "Conformidad en faena (Recepción en faena)",
  estimate: "Entrega estimada",
} as const

/** `{ label, variant }` de cada estado de la OT, de la fuente única `work-order-states.ts`. */
export const OT_STATE_META: Record<OtStatus, StateMetaInput> = Object.fromEntries(
  (Object.keys(OT_STATUS_LABELS) as OtStatus[]).map((status) => [status, { label: OT_STATUS_LABELS[status], variant: OT_STATUS_TONES[status] }]),
) as Record<OtStatus, StateMetaInput>

/** Qué dice cada evento en la línea de tiempo (el historial no muestra el valor crudo del enum: regla A6). */
export const OT_EVENT_LABELS: Record<OtEventType, string> = {
  created: "Orden solicitada",
  edited: "Orden editada",
  assigned: "Mecánico asignado",
  unassigned: "Asignación retirada",
  taken: "Tomada por el mecánico",
  started: "Ingreso a taller",
  entry_updated: "Ingreso a taller corregido",
  estimate_changed: "Entrega estimada cambiada",
  item_added: "Ítem agregado en taller",
  items_marked: "Ítems marcados",
  finished: "Salida de taller",
  received: "Equipo recibido",
  rejected: "Rechazada",
  conformed: "Conformidad en faena",
  voided: "Orden anulada",
  reopened: "Orden reabierta",
  record_linked: "Registro firmado enlazado",
  parts_note_created: "Nota de pedido enviada",
  parts_note_resolved: "Nota de pedido resuelta",
  parts_allocated: "Repuestos reservados para la orden",
  parts_consumed: "Repuestos usados en el trabajo",
  parts_released: "Reserva liberada a stock libre",
}

/**
 * Rótulo de la línea de una nota de pedido en el historial de la OT (UI-NP-15). Antes todas decían «Nota de pedido
 * resuelta», aunque una fuera un rechazo. `resolution` es el de la línea (`desde_stock`, `rechazada`, `en_compra`…).
 */
const PARTS_NOTE_LINE_LABELS: Record<string, string> = {
  desde_stock: "Línea reservada",
  rechazada: "Línea rechazada",
  en_compra: "Línea enviada a compra",
}

/**
 * Rótulo del evento: lo usan la ficha («Movimientos») y la hoja «Historial» del Excel, para que una misma orden diga lo
 * mismo en las dos. Una corrección del tipo de acción se guarda como `edited` con `changeSet.scope === "clasificacion"`
 * (el CHECK de la tabla no admite tipos nuevos) y se lee distinto de «Orden editada». Un rechazo dice en qué etapa
 * ocurrió (UI-OT-30) y una línea de nota dice si quedó reservada, rechazada o enviada a compra (UI-NP-15).
 */
export function otEventLabel(event: { type: OtEventType; changeSet?: Record<string, unknown> | null }): string {
  if (event.type === "edited" && event.changeSet?.scope === "clasificacion") return "Tipo de acción corregido"
  if (event.type === "rejected") {
    if (event.changeSet?.stage === "conformidad") return "Rechazada en la conformidad"
    if (event.changeSet?.stage === "recepcion") return "Rechazada en la recepción"
  }
  if (event.type === "parts_note_resolved") {
    const resolution = typeof event.changeSet?.resolution === "string" ? event.changeSet.resolution : null
    // La línea que vuelve a pendiente deja de estar reservada (la liberación va con `releasedQuantity`).
    if (resolution === "pendiente") return "Línea vuelta a pendiente"
    // Una liberación parcial de la reserva: la línea sigue reservada por el resto.
    if (resolution === "desde_stock" && event.changeSet?.releasedQuantity != null) return "Reserva liberada en parte"
    if (resolution && PARTS_NOTE_LINE_LABELS[resolution]) return PARTS_NOTE_LINE_LABELS[resolution]!
  }
  return OT_EVENT_LABELS[event.type] ?? event.type
}

/** Tipo de un registro firmado enlazado a la OT: correctiva (C) o preventiva (P). Lo usan la ficha y las acciones. */
export const RECORD_KIND_LABELS = { C: "Correctiva", P: "Preventiva" } as const

/** `KA-135 · RBYD-98` (sin repetir cuando la patente es el código). */
export function equipmentText(order: { equipmentCode: string; equipmentPlate: string }): string {
  return order.equipmentPlate && order.equipmentPlate !== order.equipmentCode
    ? `${order.equipmentCode} · ${order.equipmentPlate}`
    : order.equipmentCode
}

/**
 * Tipo de acción de la OT en pantalla, el Panel y el Historial: «Sin clasificar» cuando no se puede saber (OT
 * anteriores sin casillas claras). El Excel de OT dice «No informado» (UI-OT-11).
 */
export function actionTypeText(type: ActionTypeOrUnknown): string {
  return ACTION_TYPE_LABELS[type]
}

/**
 * El tipo de acción de la ficha y del impreso (UI-OT-11). Si la OT lo declaró, dice el tipo; si no, el que se deduce
 * de la casilla marcada se rotula como deducido («Correctiva (según la casilla Reparación)»), para que no parezca
 * declarado. Sin casillas claras, «Sin clasificar».
 */
export function actionTypeDetailText(detail: { actionType: string | null; effectiveActionType: ActionTypeOrUnknown }): string {
  if (isActionType(detail.actionType)) return actionTypeText(detail.effectiveActionType)
  if (detail.effectiveActionType === "sin_clasificar") return actionTypeText("sin_clasificar")
  const casilla = detail.effectiveActionType === "correctiva" ? "Reparación" : "Mantención"
  return `${actionTypeText(detail.effectiveActionType)} (según la casilla ${casilla})`
}

/**
 * El tipo de la OT en UNA columna de la lista (crítica 2026-12-01, P1): lo que pide la OT («Reparación», «Mantención» o
 * las dos) y, sólo si se declaró un tipo de acción que la casilla no dice ya, ese tipo («Reparación · Predictiva»).
 * Lo que se deduce de la casilla no se repite: «Correctiva (por Reparación)» decía dos veces lo mismo.
 */
export function workOrderKindText(row: { repair: boolean; maintenance: boolean; actionType?: string | null }): string {
  const kind = workOrderTypeText(row)
  if (!isActionType(row.actionType)) return kind
  const implied = row.repair && !row.maintenance ? "correctiva" : row.maintenance && !row.repair ? "preventiva" : null
  return implied === row.actionType ? kind : `${kind} · ${actionTypeText(row.actionType)}`
}

/** «Mecánica, Soldadura»; «—» sin especialidades. */
export function specialtiesText(specialties: readonly Specialty[]): string {
  return specialties.length ? specialties.map((specialty) => SPECIALTY_LABELS[specialty]).join(", ") : "—"
}

/** Horas hombre con coma decimal y hasta dos decimales (UI-TRV-1); «—» si no se informaron. */
export function laborHoursText(hours: number | null): string {
  return hours == null ? "—" : formatHours(hours)
}

/** Días en taller de una OT cerrada o sin salida: «3 días», «1 día», «Mismo día»; «—» si no hay días calculables. */
export function daysStoppedText(days: number | null): string {
  return workshopDaysText(days, { exited: true })
}

/**
 * «Días en taller» del detalle y del impreso (UI-OT-7): mientras la OT está en taller, la cuenta sigue y lo dice,
 * igual que la lista. Una OT que ya salió usa los días cerrados.
 */
export function daysInWorkshopDetailText(detail: Pick<WorkOrderDetail, "status" | "daysInWorkshop" | "daysStopped">): string {
  if (detail.status !== "en_ejecucion") return daysStoppedText(detail.daysStopped)
  const text = workshopDaysText(detail.daysInWorkshop, { exited: false })
  return detail.daysInWorkshop == null ? text : `${text} (sigue en taller)`
}

/**
 * Qué falta para que la orden avance, en una frase. Es el «siguiente paso» del bloque «Avance» de la ficha y del
 * impreso: el estado dice dónde está la orden y esto dice qué sigue (UI-IMP-3).
 */
export function nextStepText(detail: Pick<WorkOrderDetail, "status" | "assignedToName" | "needsLinkedRecord">): string {
  switch (detail.status) {
    case "solicitada": return "Falta asignar un mecánico."
    case "asignada": return detail.assignedToName ? `Falta que ${detail.assignedToName} registre el ingreso del equipo al taller.` : "Falta registrar el ingreso del equipo al taller."
    case "en_ejecucion": return detail.needsLinkedRecord ? "Falta registrar el trabajo y la salida de taller." : "Falta registrar la salida de taller."
    case "trabajo_terminado": return "Falta recibir el equipo, a cargo de quien lo retira del taller."
    case "recepcionada": return "Falta la conformidad en faena del administrador de contrato; con ella la orden se cierra."
    case "cerrada": return "La orden está cerrada."
    case "anulada": return "La orden está anulada."
  }
}
