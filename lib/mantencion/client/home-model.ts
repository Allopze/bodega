import type { CatalogObservation, CorrectionSeed, MantCatalog, WorkOrderOpRequest } from "../contracts"
import { recordKindText } from "../format"
import type { MantUnit } from "../types"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import type { RefreshOutcome } from "./catalog-sync"
import type { QueueItem, QueueRecordItem, QueueStatus } from "./types"
import { SYNC_LABEL } from "./sync-labels"
import { displayableEquipment } from "./fleet-view"

/** Lo que muestra «Mis últimos registros»: lo que el servidor ya conoce más lo que el teléfono aún no envió. */

/** «retrying»: pendiente que ya falló al enviarse (5xx, límite, sin respuesta) y se reintenta sola (UI-APP-6). */
export type RecentState = "sent" | "sending" | "pending" | "retrying" | "needs_login" | "rejected"

export interface RecentRow {
  id: string
  kind: "P" | "C"
  equipmentCode: string
  equipmentPlate: string
  title: string
  /** ISO del momento de recepción (servidor) o de la firma (teléfono). */
  when: string
  folio: string | null
  state: RecentState
  voided: boolean
  rejection: string | null
}

const STATE_OF: Record<QueueStatus, RecentState> = { pending: "pending", sending: "sending", sent: "sent", rejected: "rejected", needs_login: "needs_login" }

export const RECENT_STATE_LABEL: Record<RecentState, string> = {
  sent: SYNC_LABEL.sent,
  sending: SYNC_LABEL.sending,
  pending: SYNC_LABEL.pending,
  retrying: SYNC_LABEL.retrying,
  needs_login: SYNC_LABEL.needsLogin,
  rejected: SYNC_LABEL.rejected,
}

/** Un elemento pendiente que ya falló al enviarse: tiene intentos y un motivo guardado. Sigue pendiente, así que se reintenta. */
export function isRetrying(item: Pick<QueueItem, "status" | "attempts" | "lastError">): boolean {
  return item.status === "pending" && item.attempts > 0 && item.lastError !== null
}

/** Cuántos elementos de la cola de este usuario están reintentando (la línea de señal del inicio lo dice). */
export function retryingCount(queue: readonly QueueItem[], userId: string): number {
  return queue.filter((item) => item.authorUserId === userId && isRetrying(item)).length
}

/** «hoy 14:05» si es de hoy, y la fecha dd-mm-aaaa si no. */
export function shortWhen(iso: string, now: number = Date.now()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return todayInChile(date) === todayInChile(new Date(now)) ? `hoy ${formatDateTime(date).slice(-5)}` : formatDate(date)
}

export function recentTitle(kind: "P" | "C", intervalValue: number | null, unit: MantUnit): string {
  return recordKindText(kind, intervalValue, unit)
}

export function buildRecent(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[], userId: string, limit = 5): RecentRow[] {
  const rows = new Map<string, RecentRow>()
  // El equipo de un registro viene de la foto que el registro guardó; si trae el id en vez del código, se resuelve con el catálogo.
  const equipmentById = new Map((catalog?.equipment ?? []).map((eq) => [eq.id, eq] as const))
  for (const record of catalog?.myRecords ?? []) {
    const eq = displayableEquipment(record.equipmentCode, record.equipmentPlate, equipmentById)
    rows.set(record.id, {
      id: record.id, kind: record.kind, equipmentCode: eq.code, equipmentPlate: eq.plate,
      title: recentTitle(record.kind, record.intervalValue, record.unit), when: record.receivedAt, folio: record.folio,
      state: "sent", voided: record.status === "anulado", rejection: null,
    })
  }
  for (const item of queue) {
    if (item.type !== "record" || item.authorUserId !== userId) continue
    const known = rows.get(item.id)
    // Si el servidor ya lo conoce y el teléfono también lo da por enviado, manda el dato del servidor.
    if (known && item.status === "sent") continue
    const eq = displayableEquipment(item.summary.equipmentCode, item.summary.equipmentPlate, equipmentById)
    rows.set(item.id, {
      id: item.id, kind: item.summary.kind, equipmentCode: eq.code, equipmentPlate: eq.plate,
      title: recentTitle(item.summary.kind, item.summary.intervalValue, item.summary.unit), when: item.sentAt ?? item.createdAt,
      folio: item.folio, state: isRetrying(item) ? "retrying" : STATE_OF[item.status], voided: false, rejection: item.rejection?.message ?? null,
    })
  }
  return [...rows.values()].sort((a, b) => b.when.localeCompare(a.when)).slice(0, limit)
}

/**
 * Mis registros anulados que todavía no tienen su corrección (MEC-COR-3): los del catálogo (`correctionSeeds`: anulados en los últimos
 * 14 días, sin corrección en el servidor) menos los que este teléfono ya corrigió y aún no envió o el servidor aún no refleja. Un
 * rechazado no cuenta como corrección: ese está en «Por corregir» y puede no llegar nunca.
 */
export function pendingCorrectionSeeds(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[]): CorrectionSeed[] {
  const seeds = catalog?.correctionSeeds ?? []
  if (seeds.length === 0) return []
  const corrected = new Set<string>()
  for (const item of queue) {
    if (item.type === "record" && item.status !== "rejected" && item.payload.correctsRecordId) corrected.add(item.payload.correctsRecordId)
  }
  return seeds.filter((seed) => !corrected.has(seed.recordId))
}

export function rejectedRecords(queue: readonly QueueItem[], userId: string): QueueRecordItem[] {
  return queue.filter((item): item is QueueRecordItem => item.type === "record" && item.authorUserId === userId && item.status === "rejected")
}

/** Un envío rechazado que no es un registro (taller, respuesta a una observación, operación de OT). */
export interface RejectedNote {
  /** Id del elemento en la cola. */
  id: string
  type: "workshop" | "reply" | "ot" | "parts_note" | "request"
  /** «KA-140 · Salida de taller». */
  title: string
  /** El motivo del servidor, en lenguaje de usuario. */
  message: string
}

const OT_ACTION_LABEL: Record<WorkOrderOpRequest["action"], string> = {
  take: "Tomar la OT",
  start: "Ingreso a taller",
  estimate: "Entrega estimada",
  items: "Marcas de ítems",
  finish: "Registrar salida de taller",
}

/**
 * Rechazos que no son registros: hoy sólo se veían los registros, así que una
 * salida de taller, una respuesta a una observación o una operación de OT
 * rechazadas no se enteraba nadie. Cada uno se descarta con «Entendido».
 */
export function rejectedNotes(queue: readonly QueueItem[], userId: string): RejectedNote[] {
  const notes: RejectedNote[] = []
  for (const item of queue) {
    if (item.authorUserId !== userId || item.status !== "rejected" || item.type === "record") continue
    const message = item.lastError ?? "La plataforma no aceptó el envío."
    if (item.type === "workshop") {
      notes.push({ id: item.id, type: "workshop", title: `${item.summary.equipmentCode} · ${item.payload.kind === "salio" ? "Salida de taller" : "Novedad de taller"}`, message })
    } else if (item.type === "reply") {
      notes.push({ id: item.id, type: "reply", title: `${item.summary.equipmentCode} · Respuesta a la observación${item.summary.folio ? ` de ${item.summary.folio}` : ""}`, message })
    } else if (item.type === "parts_note") {
      // Con OT: su equipo y su folio; sin OT: la faena a la que se pidió.
      const where = item.summary.workOrderId ? `${item.summary.equipmentCode} · ${item.summary.folio}` : item.summary.worksiteName ?? "Sin OT"
      notes.push({ id: item.id, type: "parts_note", title: `${where} · Pedido de repuestos`, message })
    } else if (item.type === "request") {
      // Una corrección se nombra por lo que se quería corregir; un pedido de OT, por su equipo.
      const title = item.payload.kind === "correction"
        ? `${item.summary.label ?? item.summary.equipmentCode ?? "Pedido"} · Pedido de corrección`
        : `${item.summary.equipmentCode ?? "Equipo"} · Pedido de orden de trabajo`
      notes.push({ id: item.id, type: "request", title, message })
    } else {
      notes.push({ id: item.id, type: "ot", title: `${item.summary.equipmentCode} · ${item.summary.folio} · ${OT_ACTION_LABEL[item.payload.action]}`, message })
    }
  }
  return notes
}

/** Lo que dice el aviso de «Actualizar»: cada resultado del refresco tiene su frase. */
export function refreshOutcomeMessage(outcome: RefreshOutcome): string {
  switch (outcome) {
    case "updated": return "Equipos al día."
    case "unchanged": return "No hubo cambios: los equipos ya estaban al día."
    case "needs_login": return "Tu sesión venció: entra de nuevo para actualizar los equipos."
    case "skipped": return "Necesitas entrar de nuevo para actualizar los equipos."
    case "offline": return "Sin señal: no pudimos actualizar los equipos."
    case "error": return "No pudimos actualizar los equipos. Intenta de nuevo."
  }
}

/** Observaciones que esperan respuesta: sin respuesta del servidor y sin respuesta guardada en el teléfono. */
export function openObservations(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[]): CatalogObservation[] {
  const answered = new Set(queue.filter((item) => item.type === "reply" && item.status !== "rejected").map((item) => (item.type === "reply" ? item.payload.observationId : "")))
  return (catalog?.observations ?? []).filter((observation) => observation.response === null && !answered.has(observation.id))
}

export function observedRecordCount(observations: readonly CatalogObservation[]): number {
  return new Set(observations.map((observation) => observation.recordId)).size
}

/** «Toca la de 40.000 km · faltan 141 km» ya viene de `dueText`; aquí sólo la unidad en el resumen del taller. */
export function daysInWorkshopText(days: number | null): string {
  if (days === null) return "En taller"
  return days === 0 ? "Entró hoy a taller" : `En taller hace ${days} ${days === 1 ? "día" : "días"}`
}

export interface WorksiteSummary {
  /** «Faena Biodiversa» si es una; «6 faenas» si son varias. */
  text: string
  /** Con varias, el resumen no dice cuáles: la pantalla ofrece verlas. */
  many: boolean
}

/** Las faenas del mecánico en una línea corta. Una lista de seis nombres no cabe en el encabezado (ocupaba tres líneas en mayúscula). */
export function worksiteSummary(names: readonly string[]): WorksiteSummary | null {
  const [first, second] = names
  if (first === undefined) return null
  if (second === undefined) return { text: `Faena ${first}`, many: false }
  return { text: `${names.length} faenas`, many: true }
}
