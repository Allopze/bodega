import { isPartsNoteOpen, type CatalogPartsNote, type CatalogPartsNoteLine, type MantCatalog, type PartsNoteStatus } from "../contracts"
import { civilDaysBetween } from "@/lib/expiry"
import { formatDate, todayInChile } from "@/lib/utils"
import { NOTE_STATUS_DETAIL, NOTE_STATUS_TEXT, NOTE_STATUS_TONE, type NoteStatusTone } from "../parts-note-status"
import { equipmentLabel } from "./fleet-view"
import { SYNC_LABEL } from "./sync-labels"
import { appliesOver, qtyText, type OtPartStage } from "./ot-model"
import type { QueueItem, QueuePartsNoteItem } from "./types"

/**
 * «Mis notas»: las notas de pedido de repuestos que pidió este usuario, con y sin OT, tal como las ve el mecánico.
 * Lo que el servidor dijo en el catálogo (`ownPartsNotes`) más lo que el teléfono aún no envió («Por enviar»). Todo
 * puro, sin red ni IndexedDB, y en palabras del taller: el estado de la nota y el de cada línea van siempre escritos
 * (nunca sólo en color), con el motivo a la vista cuando está en espera, rechazada, anulada o no se pudo enviar.
 *
 * Reglas:
 *  - Una nota del teléfono cuenta mientras no esté en el catálogo: pendiente o enviándose, siempre; enviada, sólo
 *    mientras el catálogo guardado sea más viejo que el envío (`appliesOver`); rechazada por el servidor, hasta que el
 *    mecánico la lee («Entendido»). Si el catálogo ya trae la nota (mismo `clientOpId`), manda el catálogo.
 *  - «Llegó 2 de 5» sale de lo que llegó a la faena para la línea (o se apartó del stock) y lo pedido.
 *  - Una nota cerrada con una línea rechazada sigue a la vista, entre las abiertas, hasta que el mecánico la lee («Entendido»):
 *    el motivo del rechazo no se esconde detrás de «Cerradas». Lo leído lo guarda el teléfono (`note-reads.ts`) por nota y
 *    por su última modificación: si la nota cambia otra vez, vuelve a pedir lectura.
 */

/**
 * El tono de la app es el de la web (`NOTE_STATUS_TONE`): una sola fuente, con los mismos nombres. Antes la app tenía el suyo
 * («wait», «ok», «bad») y una nota se veía de un color en el teléfono y de otro en la jefatura (UI-APP-9, UI-NP-13).
 */
export type NoteTone = NoteStatusTone

/** Estado de una nota para el mecánico: los del servidor más los dos del teléfono. */
export type MyNoteState = PartsNoteStatus | "por_enviar" | "no_enviada"

export interface MyNoteLine {
  key: string
  description: string
  quantity: number
  unit: string
  stage: OtPartStage
  /** Lo ya usado de lo que llegó (sólo con OT): el ícono de la línea lo distingue de «llegó». */
  used: number
  /** «Por enviar», «Pedido», «En compra», «Llegó 2 de 5», «Rechazado: motivo». */
  label: string
  /** Aparte del estado: «Usado 1 de 2». */
  detail: string | null
  tone: NoteTone
  /** Ya llegó todo lo pedido de esta línea. */
  complete: boolean
}

export interface MyNote {
  /** Estable entre renders: el id de la nota del servidor o el de la cola. */
  key: string
  /** `NP-2026-0001`; `null` mientras está sólo en el teléfono. */
  code: string | null
  state: MyNoteState
  label: string
  detail: string
  tone: NoteTone
  /** Motivo a la vista: «En espera», «Rechazada», «Anulada» o el rechazo del envío. */
  reason: string | null
  /** Sigue en curso (no cerrada, rechazada ni anulada), o necesita que el mecánico la lea. */
  open: boolean
  /** Cerrada con una línea rechazada que el mecánico aún no leyó: pide «Entendido» y por eso cuenta como abierta. */
  needsReading: boolean
  /** Clave con que se guarda que la leyó (`noteReadKey`); `null` si la nota no la necesita. */
  readKey: string | null
  /** Desde cuándo está en su estado actual; `null` mientras está sólo en el teléfono o si el catálogo guardado no lo trae. */
  statusSince: string | null
  /** Fecha `YYYY-MM-DD` en que llega lo que falta, si hay una compra emitida con fecha; `null` si no se sabe. */
  estimatedDelivery: string | null
  urgent: boolean
  worksiteName: string | null
  workOrderFolio: string | null
  /** «KA-140 · SGCP-84» de la OT de la nota; `null` sin OT. */
  equipment: string | null
  observation: string | null
  createdAt: string
  lines: MyNoteLine[]
  /** Líneas que ya llegaron completas y líneas que se esperan (las rechazadas no cuentan). */
  arrivedLines: number
  expectedLines: number
  /** Id del elemento de la cola cuando la nota está (o estuvo) en el teléfono: con él se descarta un envío rechazado. */
  queueId: string | null
}

/** Los dos estados que sólo existen en el teléfono: no son estados de la nota en el servidor. */
const PHONE_STATE_TEXT: Record<"por_enviar" | "no_enviada", { label: string; detail: string; tone: NoteTone }> = {
  por_enviar: { label: SYNC_LABEL.pending, detail: "Guardada en el teléfono. Se envía cuando haya señal.", tone: "signal" },
  no_enviada: { label: SYNC_LABEL.rejected, detail: "La plataforma no aceptó el pedido.", tone: "danger" },
}

/** El rótulo, la frase y el tono de un estado de la nota: los de la web (`parts-note-status`), no una copia. */
function stateText(state: MyNoteState): { label: string; detail: string; tone: NoteTone } {
  if (state === "por_enviar" || state === "no_enviada") return PHONE_STATE_TEXT[state]
  return { label: NOTE_STATUS_TEXT[state], detail: NOTE_STATUS_DETAIL[state], tone: NOTE_STATUS_TONE[state] }
}

/** La frase de una línea: lleva el estado en palabras y, si aporta, un detalle aparte («Usado 1 de 2»). */
export function noteLineText(line: Pick<CatalogPartsNoteLine, "quantity" | "arrived" | "used" | "rejectionReason"> & { stage: OtPartStage }): Pick<MyNoteLine, "label" | "detail" | "tone" | "complete"> {
  switch (line.stage) {
    case "por_enviar": return { label: SYNC_LABEL.pending, detail: null, tone: "signal", complete: false }
    case "pedido": return { label: "Pedido", detail: null, tone: "signal", complete: false }
    case "en_compra": return { label: "En compra", detail: null, tone: "info", complete: false }
    case "rechazado": return { label: line.rejectionReason ? `Rechazado: ${line.rejectionReason}` : "Rechazado", detail: null, tone: "danger", complete: false }
    case "en_bodega": {
      const complete = line.arrived >= line.quantity
      return {
        label: `Llegó ${qtyText(line.arrived)} de ${qtyText(line.quantity)}`,
        detail: line.used > 0 ? `Usado ${qtyText(line.used)} de ${qtyText(line.arrived)}` : null,
        tone: complete ? "success" : "info",
        complete,
      }
    }
  }
}

function lineOf(line: CatalogPartsNoteLine): MyNoteLine {
  return { key: line.id, description: line.description, quantity: line.quantity, unit: line.unit, stage: line.stage, used: line.used, ...noteLineText(line) }
}

/** El motivo de una nota rechazada está en sus líneas (rechazar la nota rechaza las pendientes con el mismo motivo): uno solo si todas coinciden. */
function rejectionOf(lines: readonly CatalogPartsNoteLine[]): string | null {
  const reasons = [...new Set(lines.flatMap((line) => (line.stage === "rechazado" && line.rejectionReason ? [line.rejectionReason] : [])))]
  return reasons.length === 1 ? reasons[0]! : null
}

function progressOf(lines: readonly MyNoteLine[]): Pick<MyNote, "arrivedLines" | "expectedLines"> {
  const expected = lines.filter((line) => line.stage !== "rechazado")
  return { arrivedLines: expected.filter((line) => line.complete).length, expectedLines: expected.length }
}

/** Con qué se guarda que el mecánico leyó una nota: su id y su última modificación (si cambia, vuelve a pedir lectura). */
export function noteReadKey(note: Pick<CatalogPartsNote, "id" | "updatedAt">): string {
  return `${note.id}@${note.updatedAt ?? ""}`
}

function fromServer(note: CatalogPartsNote, read: ReadonlySet<string>): MyNote {
  const text = stateText(note.status)
  const lines = note.lines.map(lineOf)
  const reason = note.status === "rechazada" ? rejectionOf(note.lines) : note.statusReason ?? null
  const rejectedCount = note.status === "cerrada" ? note.lines.filter((line) => line.stage === "rechazado").length : 0
  const readKey = rejectedCount > 0 ? noteReadKey(note) : null
  const needsReading = readKey !== null && !read.has(readKey)
  return {
    key: note.id,
    code: note.code,
    state: note.status,
    label: text.label,
    detail: rejectedCount > 0
      ? `Lo aprobado ya llegó a la faena. ${rejectedCount === 1 ? "No se aprobó 1 repuesto" : `No se aprobaron ${rejectedCount} repuestos`}: mira el motivo abajo.`
      : text.detail,
    tone: text.tone,
    reason,
    open: isPartsNoteOpen(note.status) || needsReading,
    needsReading,
    readKey,
    statusSince: note.statusSince ?? null,
    estimatedDelivery: note.estimatedDelivery ?? null,
    urgent: note.urgent ?? note.equipmentStopped,
    worksiteName: note.worksiteName ?? null,
    workOrderFolio: note.workOrderFolio ?? null,
    equipment: note.equipmentCode ? equipmentLabel({ code: note.equipmentCode, plate: note.equipmentPlate ?? note.equipmentCode }) : null,
    observation: note.notes ?? null,
    createdAt: note.createdAt,
    lines,
    ...progressOf(lines),
    queueId: null,
  }
}

function fromPhone(item: QueuePartsNoteItem, worksiteName: string | null): MyNote {
  const state: MyNoteState = item.status === "rejected" ? "no_enviada" : item.status === "sent" ? "enviada" : "por_enviar"
  const text = stateText(state)
  const lines = item.payload.lines.map((line, index): MyNoteLine => ({
    key: `${item.id}:${index}`, description: line.description, quantity: line.quantity, unit: line.unitOfMeasure,
    stage: "por_enviar", used: 0, ...noteLineText({ stage: "por_enviar", quantity: line.quantity, arrived: 0, used: 0, rejectionReason: null }),
  }))
  const { summary } = item
  return {
    key: item.id,
    code: null,
    state,
    label: text.label,
    detail: text.detail,
    tone: text.tone,
    reason: state === "no_enviada" ? item.lastError ?? "La plataforma no aceptó el pedido de repuestos." : null,
    open: true,
    needsReading: false,
    readKey: null,
    statusSince: null,
    estimatedDelivery: null,
    urgent: item.payload.urgent ?? item.payload.equipmentStopped,
    worksiteName: summary.worksiteName ?? worksiteName,
    workOrderFolio: summary.folio,
    equipment: summary.equipmentCode ? equipmentLabel({ code: summary.equipmentCode, plate: summary.equipmentPlate ?? summary.equipmentCode }) : null,
    observation: item.payload.notes,
    createdAt: item.payload.createdAt,
    lines,
    ...progressOf(lines),
    queueId: item.id,
  }
}

/**
 * Mis notas, de la más nueva a la más vieja. Primero las que están sólo en el teléfono (o no se pudieron enviar), después
 * las del servidor: así lo que el mecánico acaba de pedir queda a la vista.
 */
export function buildMyNotes(catalog: MantCatalog | null | undefined, queue: readonly QueueItem[], userId: string, read: ReadonlySet<string> = new Set()): MyNote[] {
  const known = catalog?.ownPartsNotes ?? []
  const knownOps = new Set(known.flatMap((note) => (note.clientOpId ? [note.clientOpId] : [])))
  const siteName = (id: string | undefined) => (id ? catalog?.worksites.find((site) => site.id === id)?.name ?? null : null)
  const phone = queue
    .filter((item): item is QueuePartsNoteItem => item.type === "parts_note" && item.authorUserId === userId && !knownOps.has(item.id))
    .filter((item) => item.status === "rejected" || appliesOver(item, catalog?.generatedAt))
    .map((item) => fromPhone(item, siteName(item.payload.worksiteId ?? undefined)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const server = known.map((note) => fromServer(note, read)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...phone, ...server]
}

/** Abiertas (lo que sigue en curso o pide atención) y cerradas (cerrada, rechazada o anulada, ya sin nada por hacer). */
export function splitMyNotes(notes: readonly MyNote[]): { open: MyNote[]; closed: MyNote[] } {
  return { open: notes.filter((note) => note.open), closed: notes.filter((note) => !note.open) }
}

/**
 * Cuándo llega lo que falta: «Llega el 18-12-2026», «Llega hoy» o, si la fecha ya pasó, «Se esperaba el 10-12-2026». Nunca
 * promete lo que no sabe: sin fecha de compra devuelve `null` y la tarjeta no dice nada.
 */
export function deliveryText(estimatedDelivery: string | null, now: number): string | null {
  if (!estimatedDelivery) return null
  const days = civilDaysBetween(todayInChile(new Date(now)), estimatedDelivery)
  if (Number.isNaN(days)) return null
  if (days === 0) return "Llega hoy"
  return days > 0 ? `Llega el ${formatDate(estimatedDelivery)}` : `Se esperaba el ${formatDate(estimatedDelivery)}`
}

/** Lo que la tarjeta dice mientras una nota espera su compra y ninguna OC trae fecha: no es un silencio, es «todavía no se sabe». */
export const NO_DELIVERY_DATE_TEXT = "Sin fecha de llegada todavía"

/** Estados en que la nota espera que llegue algo comprado: ahí el mecánico quiere saber cuándo. */
const WAITING_FOR_ARRIVAL: ReadonlySet<MyNoteState> = new Set<MyNoteState>(["en_compra", "recibida_parcial"])

/**
 * La línea de llegada de una nota en curso (M13): la fecha de `deliveryText` si la compra emitida trae una; con la nota en compra
 * (o con una parte ya llegada) y sin fecha, «Sin fecha de llegada todavía», para que el mecánico sepa que no es que la app no
 * la muestre sino que todavía no se la han dado. En los demás estados (pedido, aceptada, en espera…) nada que decir: aún no se compra.
 */
export function noteDeliveryText(note: Pick<MyNote, "state" | "estimatedDelivery">, now: number): string | null {
  return deliveryText(note.estimatedDelivery, now) ?? (WAITING_FOR_ARRIVAL.has(note.state) ? NO_DELIVERY_DATE_TEXT : null)
}

/** «Desde hace 3 días» / «Desde ayer» / «Desde hoy» en su estado actual (días civiles de Chile); `null` sin dato. */
export function statusSinceText(statusSince: string | null, now: number): string | null {
  if (!statusSince) return null
  const since = new Date(statusSince)
  if (Number.isNaN(since.getTime())) return null
  const days = Math.max(0, civilDaysBetween(todayInChile(since), todayInChile(new Date(now))))
  if (days === 0) return "En este estado desde hoy"
  return days === 1 ? "En este estado desde ayer" : `En este estado desde hace ${days} días`
}
