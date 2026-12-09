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
 *
 * Ninguna de las dos falla si la faena no tiene comité activo (faena con
 * Delegado o sin órgano exigible): devuelven `null` y quien llama decide.
 */

import { and, eq } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionCommitteeDocumentDeliveries,
  preventionCommitteeMeetingSuggestions,
  preventionCommittees,
} from "@/db/schema"
import { nanoid } from "@/lib/id"

type Client = DB | Tx

export const COMMITTEE_DELIVERY_KINDS = ["miper", "programa", "pts", "riohs", "informe_mensual", "acta", "otro"] as const
export type CommitteeDeliveryKind = (typeof COMMITTEE_DELIVERY_KINDS)[number]

export const COMMITTEE_DELIVERY_KIND_LABEL: Record<CommitteeDeliveryKind, string> = {
  miper:           "Matriz de riesgos (MIPER)",
  programa:        "Programa de trabajo preventivo",
  pts:             "Procedimiento de trabajo seguro",
  riohs:           "Reglamento interno (RIOHS)",
  informe_mensual: "Informe mensual de avance del programa",
  acta:            "Acta",
  otro:            "Otro documento",
}

export const EXTRAORDINARY_MEETING_REASONS = ["accidente_grave", "accidente_fatal", "riesgo_grave_inminente", "peticion_conjunta"] as const
export type ExtraordinaryMeetingReason = (typeof EXTRAORDINARY_MEETING_REASONS)[number]

export const EXTRAORDINARY_MEETING_REASON_LABEL: Record<ExtraordinaryMeetingReason, string> = {
  accidente_grave:        "Accidente grave",
  accidente_fatal:        "Accidente fatal",
  riesgo_grave_inminente: "Riesgo grave e inminente",
  peticion_conjunta:      "Petición conjunta",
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

/** Atajo fuera de transacción para quien no tiene una abierta. */
export function suggestExtraordinaryMeetingNow(input: { worksiteId: string; reason: ExtraordinaryMeetingReason; sourceRef: string }) {
  return suggestExtraordinaryMeeting(db, input)
}
