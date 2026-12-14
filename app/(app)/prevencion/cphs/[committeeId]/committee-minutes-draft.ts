import { NEGLIGENCE_DECISIONS, type NegligenceDecision } from "@/lib/prevention/cphs"
import { nanoid } from "@/lib/id"

/**
 * Borrador local del acta del comité (CPHS-4, D51). Lo tecleado en «Cerrar acta» sobrevive a un Esc, a un clic fuera, a una
 * recarga o a una señal caída; NO se envía solo y NO guarda el acta firmada (es un archivo subido: se vuelve a adjuntar).
 *
 * Módulo puro. Los textos y las listas viajan como valores guardables de `local-form-draft` (texto y listas de texto): los
 * acuerdos, los pronunciamientos y los motivos de inasistencia van serializados.
 */

export interface AgreementDraft {
  id: string
  description: string
  actionDescription: string
  responsibleUserId: string
  priority: "low" | "medium" | "high" | "critical"
  targetDate: string
}

export interface RulingDraft {
  id: string
  subject: string
  decision: NegligenceDecision
  note: string
}

export interface MinutesDraftState {
  /** Fecha y hora local `YYYY-MM-DDTHH:mm`. */
  heldAt: string
  attendedMemberIds: string[]
  /** Motivo de inasistencia por integrante. */
  excuses: Record<string, string>
  minutes: string
  agreements: AgreementDraft[]
  rulings: RulingDraft[]
  /**
   * Campos propios de quien registra una sesión ya realizada (CPHS-5): tipo, motivo, hecho que la origina y tabla. Sólo
   * texto; el cuadro de «Cerrar acta» no los usa. Un valor que es el de por defecto no se guarda aquí.
   */
  extras: Record<string, string>
}

const PRIORITIES = ["low", "medium", "high", "critical"] as const
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Una clave por sesión: cada acta tiene su propio borrador. */
export const minutesDraftKey = (meetingId: string) => `cphs-acta:${meetingId}`
/** Una sola clave para «Registrar sesión realizada» de un comité (la sesión aún no existe). */
export const heldMeetingDraftKey = (committeeId: string) => `cphs-sesion-realizada:${committeeId}`

/**
 * ¿Hay algo tecleado? La fecha y hora no cuentan: se rellenan solas al abrir el cuadro, y un borrador idéntico a un
 * formulario recién abierto no es un borrador (lección 6 de la ola: abrir no es «tener cambios»).
 */
export function minutesDraftIsEdited(state: MinutesDraftState): boolean {
  return state.minutes.trim() !== ""
    || state.attendedMemberIds.length > 0
    || Object.values(state.excuses).some((reason) => reason.trim() !== "")
    || state.agreements.length > 0
    || state.rulings.length > 0
    || Object.values(state.extras).some((value) => value.trim() !== "")
}

/** Los valores guardables. Sin el acta firmada: es un archivo. */
export function buildMinutesDraftValues(state: MinutesDraftState): Record<string, string | string[]> {
  return {
    heldAt: state.heldAt,
    minutes: state.minutes,
    attendedMemberIds: state.attendedMemberIds,
    excuses: JSON.stringify(state.excuses),
    agreements: JSON.stringify(state.agreements),
    rulings: JSON.stringify(state.rulings),
    extras: JSON.stringify(state.extras),
  }
}

export interface MinutesDraftContext {
  /** Integrantes vigentes del comité: un integrante que ya no está se suelta. */
  memberIds: string[]
  /** Personas a quienes se puede asignar un acuerdo: un responsable que ya no está se suelta. */
  assigneeIds: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const stringOr = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback)

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return null
  try { return JSON.parse(value) } catch { return null }
}

export interface RestoredMinutesDraft {
  state: MinutesDraftState
  /** Integrantes del borrador que ya no integran el comité, y responsables que ya no existen. */
  droppedMembers: number
  droppedResponsibles: number
}

/** Lo restaurable del borrador, o `null` si no queda nada que valga. */
export function readMinutesDraft(values: Record<string, unknown>, ctx: MinutesDraftContext): RestoredMinutesDraft | null {
  const members = new Set(ctx.memberIds)
  const assignees = new Set(ctx.assigneeIds)

  const savedAttended = Array.isArray(values.attendedMemberIds) ? values.attendedMemberIds.filter((id): id is string => typeof id === "string") : []
  const attendedMemberIds = savedAttended.filter((id) => members.has(id))
  let droppedMembers = savedAttended.length - attendedMemberIds.length

  const excuses: Record<string, string> = {}
  const rawExcuses = parseJson(values.excuses)
  if (isRecord(rawExcuses)) {
    for (const [memberId, reason] of Object.entries(rawExcuses)) {
      if (typeof reason !== "string" || !reason.trim()) continue
      if (members.has(memberId)) excuses[memberId] = reason
      else droppedMembers += 1
    }
  }

  let droppedResponsibles = 0
  const agreements: AgreementDraft[] = []
  const rawAgreements = parseJson(values.agreements)
  for (const raw of Array.isArray(rawAgreements) ? rawAgreements : []) {
    if (!isRecord(raw)) continue
    const responsibleUserId = stringOr(raw.responsibleUserId)
    const keepsResponsible = responsibleUserId === "" || assignees.has(responsibleUserId)
    if (!keepsResponsible) droppedResponsibles += 1
    agreements.push({
      id: stringOr(raw.id) || nanoid(),
      description: stringOr(raw.description),
      actionDescription: stringOr(raw.actionDescription),
      responsibleUserId: keepsResponsible ? responsibleUserId : "",
      priority: (PRIORITIES as readonly string[]).includes(stringOr(raw.priority)) ? (raw.priority as AgreementDraft["priority"]) : "medium",
      targetDate: PLAIN_DATE.test(stringOr(raw.targetDate)) ? stringOr(raw.targetDate) : "",
    })
  }

  const rulings: RulingDraft[] = []
  const rawRulings = parseJson(values.rulings)
  for (const raw of Array.isArray(rawRulings) ? rawRulings : []) {
    if (!isRecord(raw)) continue
    rulings.push({
      id: stringOr(raw.id) || nanoid(),
      subject: stringOr(raw.subject),
      decision: (NEGLIGENCE_DECISIONS as readonly string[]).includes(stringOr(raw.decision)) ? (raw.decision as NegligenceDecision) : "pendiente",
      note: stringOr(raw.note),
    })
  }

  const extras: Record<string, string> = {}
  const rawExtras = parseJson(values.extras)
  if (isRecord(rawExtras)) {
    for (const [key, value] of Object.entries(rawExtras)) if (typeof value === "string") extras[key] = value
  }

  const heldAt = stringOr(values.heldAt)
  const state: MinutesDraftState = {
    heldAt: LOCAL_DATE_TIME.test(heldAt) ? heldAt : "",
    attendedMemberIds,
    excuses,
    minutes: stringOr(values.minutes),
    agreements,
    rulings,
    extras,
  }
  if (!minutesDraftIsEdited(state)) return null
  return { state, droppedMembers, droppedResponsibles }
}
