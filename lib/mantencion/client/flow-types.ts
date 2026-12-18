import type { MantEquipmentFeature } from "../features"
import type { MantChecklistItem, MantExecutorKind, MantItemValue, MantScheduleSnapshot } from "../types"
import { todayInChile } from "@/lib/utils"

/**
 * El borrador de un registro en curso. Se guarda solo (por cuenta y tipo) para
 * que una llamada, el cierre de la app o la batería no cuesten el trabajo hecho.
 */

export type FlowStep = "equipo" | "lectura" | "pauta" | "fotos" | "trabajo" | "revisar"

export const STEPS_PREVENTIVE: readonly FlowStep[] = ["equipo", "lectura", "pauta", "fotos", "revisar"]
export const STEPS_CORRECTIVE: readonly FlowStep[] = ["equipo", "lectura", "trabajo", "fotos", "revisar"]

/**
 * Versión del orden de pasos con el que se guardó el borrador. `step` y `ret` son
 * ÍNDICES en `stepsFor(kind)`: si el orden cambia, un borrador viejo apunta a otro paso.
 *  - 1: correctiva de 4 pasos (equipo, lectura, trabajo, revisar). Los borradores guardados antes de
 *       existir este campo se leen como 1.
 *  - 2: la correctiva suma «Fotos» antes de «Revisar». La preventiva no cambió.
 * `normalizeDraft` lleva cualquier versión anterior a la vigente.
 */
export const STEPS_VERSION = 2

export function stepsFor(kind: "P" | "C"): readonly FlowStep[] {
  return kind === "P" ? STEPS_PREVENTIVE : STEPS_CORRECTIVE
}

export type FlowErrors = Record<string, string>

export interface FlowPart {
  quantity: string
  description: string
  /**
   * `stock`: salió de la bodega de la faena (reserva de la OT: exige `productId`); `externo`: lo trajo otro.
   * Sin `source` es el texto libre de siempre. Lo agrega el chip «Disponibles para esta OT» (ADR mantención 0001).
   */
  source?: "stock" | "externo"
  productId?: string | null
  allocationId?: string | null
}

/** Lo que una línea de repuesto aporta al contrato más allá de cantidad y texto: nada si es texto libre. */
export function partStockFields(part: Pick<FlowPart, "source" | "productId" | "allocationId">): Pick<FlowPart, "source" | "productId" | "allocationId"> {
  return part.source ? { source: part.source, productId: part.productId ?? null, allocationId: part.allocationId ?? null } : {}
}

/** Un trabajo de la correctiva (único por tipo): sus horas y sus repuestos. */
export interface FlowJob {
  workTypeId: string
  hours: number
  noParts: boolean
  parts: FlowPart[]
}

export interface FlowDraft {
  /** Id del registro: la llave de idempotencia con la que se envía. */
  id: string
  userId: string
  kind: "P" | "C"
  createdAt: string
  updatedAt: string

  step: number
  /** Versión del orden de pasos con el que se guardó (ver `STEPS_VERSION`). */
  stepsVersion: number
  /** Índice del paso al que volver (Revisar) tras un «Cambiar»; `null` si no se viene de ahí. */
  ret: number | null

  // Paso 1 · Equipo
  vehicleId: string | null
  scope: "mine" | "all"
  query: string
  /** Pauta con la versión que tenía al elegir el equipo: el borrador conserva su versión aunque el catálogo cambie. */
  schedule: MantScheduleSnapshot | null

  // Paso 2 · Lectura
  /** Sólo dígitos. */
  readingText: string
  workDate: string
  /**
   * Intervalo elegido a mano (índice en `schedule.intervals`); `null` = la sugerida. Sólo se usa en el ANCLA (primera
   * preventiva del equipo, sin anterior): con la cadena de hitos resuelta la pendiente se hace siempre (UI-PAN-6).
   */
  intervalIndex: number | null
  intervalOpen: boolean
  /** Motivo del intervalo elegido en el ancla (3+ caracteres) o del salto (10+). */
  intervalReason: string
  /** Salto de jefatura: hacer el hito siguiente al pendiente en su lugar (cubre los dos). Exige permiso y motivo. */
  skipNext: boolean
  ackJump: { reading: number; workDate: string } | null
  /** Id de la preventiva anterior que el mecánico vio y aceptó repetir. */
  ackDuplicate: string | null

  // Paso 3 · Pauta (preventiva), congelada al salir de «Lectura»
  checklist: MantChecklistItem[]
  /**
   * Características con que se armó el checklist (2026-12), congeladas junto con él. El registro las manda para que el servidor
   * arme el mismo checklist aunque jefatura las cambie después. `null` = borrador anterior o aún sin pauta congelada.
   */
  features: MantEquipmentFeature[] | null
  intervalValue: number | null
  suggestedIntervalValue: number | null
  /** Hito que cubre la preventiva y el que tocaba (UI-PAN-6), congelados al salir de «Lectura». */
  milestone: number | null
  dueMilestone: number | null
  marks: Record<string, MantItemValue>
  reasons: Record<string, string>
  openGroup: number

  // Fotos y observaciones (preventiva)
  photos: { filtros: string | null; sticker: string | null; correctiva: string[] }
  notes: string

  // Paso 3 · Trabajo (correctiva)
  jobs: FlowJob[]
  oilIds: string[]
  noOilChange: boolean
  /** Litros escritos por componente cambiado (id del aceite → texto, admite coma). Opcional: un borrador viejo no lo trae. */
  oilLiters?: Record<string, string>
  executorKind: MantExecutorKind
  executorUserId: string
  executorWorkshopId: string
  description: string
  workOrder: string
  inWorkshop: boolean | null
  workshopEntryDate: string
  workshopReason: string
  driverIds: string[]
  driverQuery: string
  /**
   * Nombre con el que se eligió cada conductor, aceite, mecánico, taller o tipo de trabajo (por id). Sólo sirve para
   * decir «Quita “X”» si jefatura lo desactiva después de elegirlo; un borrador viejo o un registro devuelto no lo trae.
   */
  idNames?: Record<string, string>

  correctsRecordId: string | null
  /**
   * OT desde la que se registra el trabajo (2026-11). Con ella el equipo queda fijo, la correctiva no
   * pregunta «¿queda en taller?» (la OT manda) ni pide el Nº de OT en papel, y el registro viaja enlazado.
   */
  workOrderId: string | null
  /** Registro rechazado que este borrador corrige: al firmar, el rechazado sale de la cola. */
  replacesQueueId: string | null

  errors: FlowErrors
}

export function draftKey(userId: string, kind: "P" | "C"): string {
  return `${userId}:${kind}`
}

export function newDraft(input: { userId: string; kind: "P" | "C"; vehicleId?: string | null; schedule?: MantScheduleSnapshot | null; id?: string; now?: Date; workOrderId?: string | null }): FlowDraft {
  const now = input.now ?? new Date()
  const today = todayInChile(now)
  return {
    id: input.id ?? crypto.randomUUID(),
    userId: input.userId,
    kind: input.kind,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    step: input.vehicleId ? 1 : 0,
    stepsVersion: STEPS_VERSION,
    ret: null,
    vehicleId: input.vehicleId ?? null,
    scope: "mine",
    query: "",
    schedule: input.schedule ?? null,
    readingText: "",
    workDate: today,
    intervalIndex: null,
    intervalOpen: false,
    intervalReason: "",
    skipNext: false,
    ackJump: null,
    ackDuplicate: null,
    checklist: [],
    features: null,
    intervalValue: null,
    suggestedIntervalValue: null,
    milestone: null,
    dueMilestone: null,
    marks: {},
    reasons: {},
    openGroup: 0,
    photos: { filtros: null, sticker: null, correctiva: [] },
    notes: "",
    jobs: [],
    oilIds: [],
    noOilChange: false,
    executorKind: "yo",
    executorUserId: "",
    executorWorkshopId: "",
    description: "",
    workOrder: "",
    inWorkshop: null,
    workshopEntryDate: today,
    workshopReason: "",
    driverIds: [],
    driverQuery: "",
    correctsRecordId: null,
    workOrderId: input.workOrderId ?? null,
    replacesQueueId: null,
    errors: {},
  }
}

/** Primer paso al que se puede volver: con una OT el equipo queda fijo y el paso «Equipo» no existe para el mecánico. */
export function firstStepIndex(draft: Pick<FlowDraft, "workOrderId">): number {
  return draft.workOrderId ? 1 : 0
}

/**
 * Avance que ve quien registra, contado desde el primer paso que realmente recorre: con una OT el paso «Equipo» no existe para
 * él, así que «Lectura» es el paso 1 (como en el PC), no el 2.
 */
export function stepProgress(draft: Pick<FlowDraft, "workOrderId" | "step">, totalSteps: number): { current: number; total: number } {
  const first = firstStepIndex(draft)
  const total = Math.max(1, totalSteps - first)
  return { current: Math.min(total, Math.max(1, draft.step - first + 1)), total }
}

/** Todas las fotos que el borrador referencia. */
export function draftPhotoIds(draft: Pick<FlowDraft, "photos">): string[] {
  const { filtros, sticker, correctiva } = draft.photos
  return [filtros, sticker, ...correctiva].filter((id): id is string => Boolean(id))
}

/** ¿Hay algo que perder? Un borrador recién abierto sin equipo ni datos se descarta sin preguntar. */
export function draftHasContent(draft: FlowDraft): boolean {
  return draft.vehicleId !== null || draftPhotoIds(draft).length > 0
}

/** Un trabajo recién agregado: una hora y una línea de repuesto en blanco. */
export function newJob(workTypeId: string): FlowJob {
  return { workTypeId, hours: 1, noParts: false, parts: [{ quantity: "1", description: "" }] }
}

export const totalHours = (jobs: readonly Pick<FlowJob, "hours">[]): number => jobs.reduce((sum, job) => sum + job.hours, 0)

/**
 * Borradores guardados con un formato anterior se normalizan al abrirlos:
 *  - `workTypeIds`, `hours`, `parts` y `noParts` sueltos pasan a un trabajo por cada tipo marcado,
 *    con las horas totales y los repuestos en el primero. No se pierde nada de lo escrito.
 *  - `step` y `ret` se llevan al orden de pasos vigente (ver `STEPS_VERSION`) y se acotan al rango válido:
 *    un borrador viejo se abre siempre, aunque el orden de los pasos haya cambiado desde que se guardó.
 */
export function normalizeDraft(raw: FlowDraft): FlowDraft {
  const legacy = raw as unknown as { workTypeIds?: string[]; hours?: number; parts?: FlowPart[]; noParts?: boolean }
  if (!legacy.workTypeIds && Array.isArray(raw.jobs)) return migrateSteps({ ...raw, workshopReason: raw.workshopReason ?? "" })
  const { workTypeIds = [], hours = 1, parts, noParts = false, ...rest } = legacy as typeof legacy & Record<string, unknown>
  const jobs = workTypeIds.map((workTypeId, index): FlowJob => index === 0
    ? { workTypeId, hours, noParts, parts: parts && parts.length > 0 ? parts : [{ quantity: "1", description: "" }] }
    : newJob(workTypeId))
  return migrateSteps({ ...(rest as unknown as FlowDraft), jobs, workshopReason: raw.workshopReason ?? "" })
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function migrateSteps(draft: FlowDraft): FlowDraft {
  const from = typeof draft.stepsVersion === "number" ? draft.stepsVersion : 1
  let step = Number.isInteger(draft.step) ? draft.step : 0
  let ret = typeof draft.ret === "number" && Number.isInteger(draft.ret) ? draft.ret : null
  if (from < 2 && draft.kind === "C") {
    // Antes «Revisar» era el paso 3; ahora es el 4, y el 3 es «Fotos». Los pasos 0–2 no se movieron.
    if (step >= 3) step += 1
    if (ret !== null && ret >= 3) ret += 1
  }
  const last = stepsFor(draft.kind).length - 1
  // Un borrador de antes de las OT no trae `workOrderId`: se lee como «sin OT».
  // Un borrador de antes de los hitos (UI-PAN-6) no trae `skipNext`, `milestone` ni `dueMilestone`.
  return { ...draft, workOrderId: draft.workOrderId ?? null, skipNext: draft.skipNext ?? false, milestone: draft.milestone ?? null, dueMilestone: draft.dueMilestone ?? null, stepsVersion: STEPS_VERSION, step: clamp(step, 0, last), ret: ret === null ? null : clamp(ret, 0, last) }
}
