/**
 * lib/services/prevention-cphs-deliveries.ts
 *
 * Contrato compartido de la Tanda 2 del plan normativo (Paso 0). Dos hechos
 * del CPHS que nacen fuera del comité:
 *
 * - `recordCommitteeDeliveries`: lo que el comité recibe (MIPER, programa, PTS,
 *   RIOHS, informe mensual del experto, acta). Lo llaman el cierre mensual del
 *   PDTP (2-D), la difusión de la MIPER y de los PTS (2-E) y la ficha del comité
 *   (2-B). Idempotente por (comité, tipo, referencia).
 * - `suggestExtraordinaryMeeting`: la reunión extraordinaria del art. 39 DS 44
 *   ante accidente grave o fatal, riesgo grave e inminente o petición conjunta.
 *   La deja el incidente o la declaración de riesgo; el comité la convierte en
 *   reunión o la descarta con motivo (2-B). Idempotente por `sourceRef`.
 *   `notifyMeetingSuggestion` (PV-9a) avisa a quien convoca el comité cuando la
 *   sugerencia se creó; lo llama quien la dejó, después del commit.
 *
 * Ninguna de las dos falla si la faena no tiene comité activo (faena con
 * Delegado o sin órgano exigible): devuelven `null` y quien llama decide.
 */

import { and, asc, desc, eq, isNull } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionCommitteeDocumentDeliveries,
  preventionCommitteeMeetingSuggestions,
  preventionCommittees,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { createNotifications, notifyAfterCommit } from "@/lib/services/notifications"
import { resolveWorksiteOwners } from "@/lib/services/notification-owners"

type Client = DB | Tx

import {
  COMMITTEE_DELIVERY_KINDS,
  COMMITTEE_DELIVERY_KIND_LABEL,
  EXTRAORDINARY_MEETING_REASONS,
  EXTRAORDINARY_MEETING_REASON_LABEL,
  type CommitteeDeliveryKind,
  type ExtraordinaryMeetingReason,
} from "@/lib/prevention/cphs-deliveries"

// Constantes puras (las usa también la ficha del comité en el cliente): viven en
// `lib/prevention/cphs-deliveries.ts` y se reexportan aquí, que es su contrato.
export {
  COMMITTEE_DELIVERY_KINDS,
  COMMITTEE_DELIVERY_KIND_LABEL,
  EXTRAORDINARY_MEETING_REASONS,
  EXTRAORDINARY_MEETING_REASON_LABEL,
  type CommitteeDeliveryKind,
  type ExtraordinaryMeetingReason,
}

/** El comité activo de la faena (hay a lo más uno: índice único parcial). */
export async function activeCommitteeForWorksite(
  client: Client,
  worksiteId: string,
): Promise<{ id: string; name: string } | null> {
  const [row] = await client
    .select({ id: preventionCommittees.id, name: preventionCommittees.name })
    .from(preventionCommittees)
    .where(and(eq(preventionCommittees.worksiteId, worksiteId), eq(preventionCommittees.status, "active")))
    .limit(1)
  return row ?? null
}

export interface CommitteeDeliveryItem {
  kind: CommitteeDeliveryKind
  /** Qué se entregó, para la idempotencia: p. ej. `miper_version` + id, `pdtp_period_closure` + id. */
  refType?: string | null
  refId?: string | null
  title: string
  /** Fecha plana YYYY-MM-DD. */
  deliveredOn: string
  receivedByName?: string | null
  notes?: string | null
}

export type CommitteeDeliveryTarget =
  | { committeeId: string }
  | { worksiteId: string }
  /** Todos los comités activos: el programa y el informe mensual son de la empresa. */
  | { allActive: true }

/**
 * Registra lo entregado a uno o más comités. Una entrega con `refId` se
 * registra una sola vez por comité (reintentos y reenvíos no duplican); sin
 * `refId` cada llamada deja su fila.
 */
export async function recordCommitteeDeliveries(
  client: Client,
  input: { target: CommitteeDeliveryTarget; items: CommitteeDeliveryItem[]; actorUserId: string },
): Promise<{ committeeIds: string[]; inserted: number }> {
  const committeeIds = await resolveTargetCommittees(client, input.target)
  if (committeeIds.length === 0 || input.items.length === 0) return { committeeIds, inserted: 0 }

  const rows = committeeIds.flatMap((committeeId) => input.items.map((item) => ({
    id:              nanoid(),
    committeeId,
    kind:            item.kind,
    refType:         item.refType ?? null,
    refId:           item.refId ?? null,
    title:           item.title.trim(),
    deliveredOn:     item.deliveredOn,
    receivedByName:  item.receivedByName?.trim() || null,
    notes:           item.notes?.trim() || null,
    createdByUserId: input.actorUserId,
  })))
  const inserted = await client
    .insert(preventionCommitteeDocumentDeliveries)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: preventionCommitteeDocumentDeliveries.id })
  return { committeeIds, inserted: inserted.length }
}

async function resolveTargetCommittees(client: Client, target: CommitteeDeliveryTarget): Promise<string[]> {
  if ("committeeId" in target) {
    const [row] = await client
      .select({ id: preventionCommittees.id })
      .from(preventionCommittees)
      .where(eq(preventionCommittees.id, target.committeeId))
      .limit(1)
    return row ? [row.id] : []
  }
  if ("worksiteId" in target) {
    const committee = await activeCommitteeForWorksite(client, target.worksiteId)
    return committee ? [committee.id] : []
  }
  const rows = await client
    .select({ id: preventionCommittees.id })
    .from(preventionCommittees)
    .where(eq(preventionCommittees.status, "active"))
  return rows.map((row) => row.id)
}

/**
 * Deja la sugerencia de reunión extraordinaria al comité activo de la faena.
 * `sourceRef` identifica el hecho (`incident:<id>`, `imminent_risk:<id>`): el
 * mismo hecho no sugiere dos veces. Sin comité activo devuelve `null`.
 */
export async function suggestExtraordinaryMeeting(
  client: Client,
  input: { worksiteId: string; reason: ExtraordinaryMeetingReason; sourceRef: string },
): Promise<{ suggestionId: string; committeeId: string; created: boolean } | null> {
  const committee = await activeCommitteeForWorksite(client, input.worksiteId)
  if (!committee) return null

  const [created] = await client
    .insert(preventionCommitteeMeetingSuggestions)
    .values({
      id:          nanoid(),
      committeeId: committee.id,
      worksiteId:  input.worksiteId,
      reason:      input.reason,
      sourceRef:   input.sourceRef,
    })
    .onConflictDoNothing()
    .returning({ id: preventionCommitteeMeetingSuggestions.id })
  if (created) return { suggestionId: created.id, committeeId: committee.id, created: true }

  const [existing] = await client
    .select({ id: preventionCommitteeMeetingSuggestions.id })
    .from(preventionCommitteeMeetingSuggestions)
    .where(and(
      eq(preventionCommitteeMeetingSuggestions.committeeId, committee.id),
      eq(preventionCommitteeMeetingSuggestions.sourceRef, input.sourceRef),
    ))
    .limit(1)
  return existing ? { suggestionId: existing.id, committeeId: committee.id, created: false } : null
}

/**
 * PV-9a: avisa a quien convoca el comité (`cphs_manage`) que hay una reunión extraordinaria por decidir.
 * Solo si la sugerencia se creó ahora (`created`): un reenvío idempotente no repite. Llamar DESPUÉS del commit.
 */
export function notifyMeetingSuggestion(
  suggestion: { suggestionId: string; committeeId: string; created: boolean } | null | undefined,
  input: { worksiteId: string; reason: ExtraordinaryMeetingReason },
  actorId?: string,
): void {
  if (!suggestion?.created) return
  notifyAfterCommit(async () => {
    const recipients = await resolveWorksiteOwners("cphs_manage", input.worksiteId, { exclude: actorId ? [actorId] : [] })
    await createNotifications(recipients, {
      type: "system_alert",
      title: `Reunión extraordinaria por decidir: ${EXTRAORDINARY_MEETING_REASON_LABEL[input.reason]}`,
      body: "El art. 39 del DS 44 exige reunir al comité. Cita la reunión o descarta la sugerencia con motivo.",
      entityType: "prevention_committee",
      entityId: suggestion.committeeId,
      entityHref: `/prevencion/cphs/${suggestion.committeeId}`,
      dedupeKey: `committee-meeting-suggestion:${suggestion.suggestionId}`,
    })
  })
}

/** Atajo fuera de transacción para quien no tiene una abierta. */
export function suggestExtraordinaryMeetingNow(input: { worksiteId: string; reason: ExtraordinaryMeetingReason; sourceRef: string }) {
  return suggestExtraordinaryMeeting(db, input)
}

/* ── Lectura y gestión desde la ficha del comité (2-B) ────────────────────── */

export interface CommitteeDeliveryRow {
  id: string
  kind: CommitteeDeliveryKind
  title: string
  deliveredOn: string
  receivedByName: string | null
  notes: string | null
  /** `true` si la entrega la dejó un proceso (informe mensual, MIPER, PTS) y no una persona a mano. */
  automatic: boolean
}

/** Lo que el comité ha recibido, de lo más reciente a lo más antiguo. */
export async function listCommitteeDeliveries(client: Client, committeeId: string): Promise<CommitteeDeliveryRow[]> {
  const rows = await client
    .select()
    .from(preventionCommitteeDocumentDeliveries)
    .where(eq(preventionCommitteeDocumentDeliveries.committeeId, committeeId))
    .orderBy(desc(preventionCommitteeDocumentDeliveries.deliveredOn), desc(preventionCommitteeDocumentDeliveries.createdAt))
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as CommitteeDeliveryKind,
    title: row.title,
    deliveredOn: row.deliveredOn,
    receivedByName: row.receivedByName,
    notes: row.notes,
    automatic: row.refId !== null,
  }))
}

/** Una entrega registrada a mano; devuelve su id para colgarle la firma de quien recibe. */
export async function insertManualDelivery(
  client: Client,
  input: { committeeId: string; item: CommitteeDeliveryItem; actorUserId: string },
): Promise<{ id: string }> {
  const [row] = await client
    .insert(preventionCommitteeDocumentDeliveries)
    .values({
      id: nanoid(),
      committeeId: input.committeeId,
      kind: input.item.kind,
      refType: null,
      refId: null,
      title: input.item.title.trim(),
      deliveredOn: input.item.deliveredOn,
      receivedByName: input.item.receivedByName?.trim() || null,
      notes: input.item.notes?.trim() || null,
      createdByUserId: input.actorUserId,
    })
    .returning({ id: preventionCommitteeDocumentDeliveries.id })
  if (!row) throw new Error("No se pudo registrar la entrega.")
  return row
}

export interface PendingMeetingSuggestion {
  id: string
  reason: ExtraordinaryMeetingReason
  sourceRef: string
  createdAt: string
}

/** Sugerencias sin resolver ni descartar: lo que el comité aún debe decidir. */
export async function listPendingMeetingSuggestions(client: Client, committeeId: string): Promise<PendingMeetingSuggestion[]> {
  const rows = await client
    .select()
    .from(preventionCommitteeMeetingSuggestions)
    .where(and(
      eq(preventionCommitteeMeetingSuggestions.committeeId, committeeId),
      isNull(preventionCommitteeMeetingSuggestions.resolvedMeetingId),
      isNull(preventionCommitteeMeetingSuggestions.dismissedAt),
    ))
    .orderBy(asc(preventionCommitteeMeetingSuggestions.createdAt))
  return rows.map((row) => ({
    id: row.id,
    reason: row.reason as ExtraordinaryMeetingReason,
    sourceRef: row.sourceRef,
    createdAt: row.createdAt,
  }))
}

/** Marca la sugerencia como resuelta por la reunión citada. No hace nada si ya estaba resuelta o descartada. */
export async function resolveMeetingSuggestion(
  client: Client,
  input: { suggestionId: string; committeeId: string; meetingId: string },
): Promise<boolean> {
  const updated = await client
    .update(preventionCommitteeMeetingSuggestions)
    .set({ resolvedMeetingId: input.meetingId })
    .where(and(
      eq(preventionCommitteeMeetingSuggestions.id, input.suggestionId),
      eq(preventionCommitteeMeetingSuggestions.committeeId, input.committeeId),
      isNull(preventionCommitteeMeetingSuggestions.resolvedMeetingId),
      isNull(preventionCommitteeMeetingSuggestions.dismissedAt),
    ))
    .returning({ id: preventionCommitteeMeetingSuggestions.id })
  return updated.length > 0
}

/** Descarta una sugerencia con motivo (mínimo 5 caracteres, igual que el CHECK de la base). */
export async function dismissMeetingSuggestion(
  client: Client,
  input: { suggestionId: string; committeeId: string; reason: string; userId: string },
): Promise<boolean> {
  const reason = input.reason.trim()
  if (reason.length < 5) throw new Error("Explica en al menos 5 caracteres por qué no se cita la reunión.")
  const updated = await client
    .update(preventionCommitteeMeetingSuggestions)
    .set({ dismissedAt: new Date().toISOString(), dismissedByUserId: input.userId, dismissReason: reason })
    .where(and(
      eq(preventionCommitteeMeetingSuggestions.id, input.suggestionId),
      eq(preventionCommitteeMeetingSuggestions.committeeId, input.committeeId),
      isNull(preventionCommitteeMeetingSuggestions.resolvedMeetingId),
      isNull(preventionCommitteeMeetingSuggestions.dismissedAt),
    ))
    .returning({ id: preventionCommitteeMeetingSuggestions.id })
  return updated.length > 0
}
