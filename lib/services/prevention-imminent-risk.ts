/**
 * lib/services/prevention-imminent-risk.ts
 *
 * Riesgo grave e inminente (Tanda 3, RIE-15; art. 184 bis CT, arts. 18, 19 y 39
 * DS 44). Declararlo es un solo acto atómico que deja, en una transacción:
 *
 *   1. el evento (qué se interrumpió, quién y cuándo);
 *   2. el disparador de revisión de la MIPER (`grave_imminent`);
 *   3. una acción correctiva (CAPA) de prioridad alta;
 *   4. la sugerencia de reunión extraordinaria del CPHS (si la faena tiene comité);
 *   5. el paro «No operar» del equipo, si la declaración nombra uno.
 *
 * Los avisos a Prevención y a la jefatura salen después de confirmar: un fallo
 * de notificación nunca deshace una interrupción ya registrada.
 *
 * Idempotente ante un reintento si el cliente manda `clientKey` (la red de
 * faena falla y el teléfono reenvía).
 */

import { createHash } from "node:crypto"
import { and, desc, eq, isNull, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { db, type DB, type Tx } from "@/db"
import {
  fuelVehicles,
  preventionImminentRiskEvents,
  preventionRiskEntries,
  preventionRiskMatrices,
  users,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { recordModuleHistory } from "@/lib/audit"
import { logger } from "@/lib/logger"
import { nanoid } from "@/lib/id"
import {
  IMMINENT_RISK_HAZARD_MIN,
  assessInterruptionTime,
  assessNoticeTime,
  assessResumeAuthorization,
  buildEquipmentHoldReason,
  buildImminentRiskCapaFinding,
  buildImminentRiskTriggerDescription,
  type ImminentRiskNoticeAudience,
} from "@/lib/prevention/imminent-risk"
import { createCapaActionWithClient } from "@/lib/services/prevention-capa"
import { notifyMeetingSuggestion, suggestExtraordinaryMeeting } from "@/lib/services/prevention-cphs-deliveries"
import { openEquipmentHold } from "@/lib/services/prevention-equipment-holds"
import { createRiskReviewTriggerWithClient } from "@/lib/services/prevention-risk-legal"
import { createNotifications } from "@/lib/services/notifications"
import { getUserIdsWithPermissionForWorksite } from "@/lib/services/notification-targeting"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

type Client = DB | Tx

export interface ImminentRiskAccess {
  userId: string
  userName: string
  scope: WorksiteScope
  permissions: readonly string[]
}

/** Error con mensaje para la persona: la acción lo devuelve tal cual. */
export class ImminentRiskDomainError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ImminentRiskDomainError"
  }
}

const NOT_FOUND = "Registro de riesgo grave e inminente no encontrado o fuera de alcance."

/** Quien resuelve la reanudación: decide y justifica (no cualquiera que declara). */
export const IMMINENT_RISK_RESUME_PERMISSIONS = ["prevention:emergency:manage", "prevention:incidents:authorize_restart"] as const
const NOTICE_PERMISSIONS = ["prevention:emergency:manage", "prevention:imminent_risk:declare"] as const
const VIEW_PERMISSIONS = ["prevention:emergency:view", "prevention:imminent_risk:declare"] as const

/** Plazos operacionales internos (no son plazos legales). */
const TRIGGER_DUE_DAYS = 10
const CAPA_DUE_DAYS = 7

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function hasAny(access: ImminentRiskAccess, permissions: readonly string[]) {
  return permissions.some((permission) => access.permissions.includes(permission))
}

function scopeCondition(scope: WorksiteScope, column: AnyPgColumn) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

export const declareImminentRiskSchema = z.object({
  worksiteId: z.string().min(1, "Elige la faena."),
  hazard: z.string().trim().min(IMMINENT_RISK_HAZARD_MIN, `Describe el peligro (mínimo ${IMMINENT_RISK_HAZARD_MIN} caracteres).`).max(2000),
  task: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(500).nullable().optional(),
  /** Nombre de quien interrumpió, si no es quien declara. */
  interruptedByName: z.string().trim().max(200).nullable().optional(),
  interruptedAt: z.string().datetime({ offset: true }).nullable().optional(),
  riskEntryId: z.string().min(1).nullable().optional(),
  vehicleId: z.string().min(1).nullable().optional(),
  /** Clave del cliente para que un reintento no duplique la declaración. */
  clientKey: z.string().trim().min(8).max(100).nullable().optional(),
})

export type DeclareImminentRiskInput = z.input<typeof declareImminentRiskSchema>

function eventIdFor(userId: string, clientKey: string | null | undefined) {
  if (!clientKey) return `imrisk-${nanoid()}`
  return `imrisk-${createHash("sha256").update(`${userId}:${clientKey}`).digest("hex").slice(0, 24)}`
}

async function history(client: Client, args: {
  entityId: string
  worksiteId: string
  changeType: string
  reason: string
  beforeState?: unknown
  afterState?: unknown
  actorUserId: string
}) {
  await recordModuleHistory(client, { module: "emergency", entityType: "imminent_risk", ...args })
}

export async function declareImminentRisk(input: unknown, access: ImminentRiskAccess) {
  const data = declareImminentRiskSchema.parse(input)
  if (!access.permissions.includes("prevention:imminent_risk:declare") || !scopeAllows(access.scope, data.worksiteId)) {
    throw new ImminentRiskDomainError(NOT_FOUND)
  }
  const interruptedAt = data.interruptedAt ?? new Date().toISOString()
  const timeError = assessInterruptionTime(interruptedAt)
  if (timeError) throw new ImminentRiskDomainError(timeError)

  const eventId = eventIdFor(access.userId, data.clientKey)
  const declaredByOther = Boolean(data.interruptedByName && data.interruptedByName.trim() && data.interruptedByName.trim() !== access.userName)
  const interruptedByName = declaredByOther ? data.interruptedByName!.trim() : access.userName
  const task = data.task?.trim() || null
  const location = data.location?.trim() || null

  const outcome = await db.transaction(async (tx) => {
    // Reintento con la misma clave: devuelve lo ya registrado, sin duplicar nada.
    const [already] = await tx.select().from(preventionImminentRiskEvents).where(eq(preventionImminentRiskEvents.id, eventId)).limit(1)
    if (already) return { event: already, created: false as const, equipment: null }

    const [worksite] = await tx.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.id, data.worksiteId)).limit(1)
    if (!worksite) throw new ImminentRiskDomainError("La faena no existe.")

    if (data.riskEntryId) {
      const [risk] = await tx.select({ id: preventionRiskEntries.id })
        .from(preventionRiskEntries)
        .innerJoin(preventionRiskMatrices, eq(preventionRiskEntries.matrixId, preventionRiskMatrices.id))
        .where(and(eq(preventionRiskEntries.id, data.riskEntryId), eq(preventionRiskMatrices.worksiteId, data.worksiteId)))
        .limit(1)
      if (!risk) throw new ImminentRiskDomainError("El riesgo de la MIPER no pertenece a esta faena.")
    }

    let vehicle: { id: string; plate: string; code: string | null; worksiteId: string } | null = null
    if (data.vehicleId) {
      const [row] = await tx.select({ id: fuelVehicles.id, plate: fuelVehicles.plate, code: fuelVehicles.code, worksiteId: fuelVehicles.worksiteId })
        .from(fuelVehicles).where(eq(fuelVehicles.id, data.vehicleId)).limit(1)
      if (!row || !scopeAllows(access.scope, row.worksiteId)) throw new ImminentRiskDomainError("El equipo no existe o está fuera de tu alcance.")
      if (row.worksiteId !== data.worksiteId) throw new ImminentRiskDomainError("El equipo pertenece a otra faena: declara el riesgo en la faena del equipo.")
      vehicle = row
    }

    const [created] = await tx.insert(preventionImminentRiskEvents).values({
      id: eventId,
      worksiteId: data.worksiteId,
      hazard: data.hazard,
      task,
      location,
      interruptedByUserId: declaredByOther ? null : access.userId,
      interruptedByName,
      interruptedAt,
      riskEntryId: data.riskEntryId ?? null,
      createdByUserId: access.userId,
    }).onConflictDoNothing().returning()
    if (!created) {
      const [existing] = await tx.select().from(preventionImminentRiskEvents).where(eq(preventionImminentRiskEvents.id, eventId)).limit(1)
      return { event: existing!, created: false as const, equipment: null }
    }

    const trigger = await createRiskReviewTriggerWithClient(tx, {
      worksiteId: data.worksiteId,
      triggerType: "grave_imminent",
      sourceType: "imminent_risk",
      sourceId: eventId,
      description: buildImminentRiskTriggerDescription({ hazard: data.hazard, location }),
      assignedToUserId: null,
      dueAt: addDaysToPlainDate(todayInChile(), TRIGGER_DUE_DAYS),
      idempotencyKey: `imminent:${eventId}`,
    }, access.userId)

    const capa = await createCapaActionWithClient(tx, {
      sourceType: "emergency",
      sourceId: eventId,
      worksiteId: data.worksiteId,
      finding: buildImminentRiskCapaFinding({ hazard: data.hazard, task, location }),
      immediateMeasure: "Labor interrumpida hasta controlar el riesgo.",
      actionDescription: "Controlar la causa del riesgo, verificar el control y autorizar por escrito la reanudación de la labor.",
      priority: "high",
      requiresImmediateStop: true,
      targetDate: addDaysToPlainDate(todayInChile(), CAPA_DUE_DAYS),
      evidenceRequired: true,
      sourceRef: { kind: "imminent_risk", eventId },
    }, access.userId)

    const suggestion = await suggestExtraordinaryMeeting(tx, {
      worksiteId: data.worksiteId,
      reason: "riesgo_grave_inminente",
      sourceRef: `imminent:${eventId}`,
    })

    let holdId: string | null = null
    if (vehicle) {
      const { hold } = await openEquipmentHold(tx, {
        vehicleId: vehicle.id,
        worksiteId: data.worksiteId,
        source: "imminent_risk",
        sourceRef: eventId,
        reason: buildEquipmentHoldReason(data.hazard),
        heldByUserId: access.userId,
        heldAt: interruptedAt,
      })
      holdId = hold.id
    }

    const [updated] = await tx.update(preventionImminentRiskEvents).set({
      riskTriggerId: trigger.id,
      capaActionId: capa.id,
      committeeSuggestionId: suggestion?.suggestionId ?? null,
      equipmentHoldId: holdId,
    }).where(eq(preventionImminentRiskEvents.id, eventId)).returning()
    if (!updated) throw new Error("No se pudo registrar el riesgo grave e inminente.")

    await history(tx, {
      entityId: eventId,
      worksiteId: data.worksiteId,
      changeType: "created",
      reason: `Riesgo grave e inminente: ${data.hazard}`,
      afterState: updated,
      actorUserId: access.userId,
    })
    return { event: updated, created: true as const, equipment: vehicle, worksiteName: worksite.name, suggestion }
  })

  if (outcome.created) {
    if ("suggestion" in outcome) notifyMeetingSuggestion(outcome.suggestion, { worksiteId: outcome.event.worksiteId, reason: "riesgo_grave_inminente" }, access.userId)
    await notifyDeclaration(outcome.event, "worksiteName" in outcome ? outcome.worksiteName : null, outcome.equipment?.code ?? outcome.equipment?.plate ?? null)
  }
  return { event: outcome.event, created: outcome.created }
}

/** Avisa a Prevención y a la jefatura de la faena. Fuera de la transacción: no debe deshacer la declaración. */
async function notifyDeclaration(
  event: typeof preventionImminentRiskEvents.$inferSelect,
  worksiteName: string | null,
  equipmentLabel: string | null,
) {
  try {
    const [prevention, leadership] = await Promise.all([
      getUserIdsWithPermissionForWorksite("prevention:emergency:manage", event.worksiteId),
      getUserIdsWithPermissionForWorksite("prevention:incidents:authorize_restart", event.worksiteId),
    ])
    const recipients = [...new Set([...prevention, ...leadership])].filter((id) => id !== event.createdByUserId)
    await createNotifications(recipients, {
      type: "system_alert",
      title: "Riesgo grave e inminente: labor interrumpida",
      body: `${worksiteName ?? "Faena"}: ${event.hazard}${equipmentLabel ? ` · Equipo ${equipmentLabel} en «No operar»` : ""}. Interrumpió ${event.interruptedByName}.`,
      entityType: "imminent_risk",
      entityId: event.id,
      entityHref: "/prevencion/riesgo-inminente",
      dedupeKey: `imminent-risk:${event.id}`,
    })
  } catch (error) {
    logger.error("[imminent-risk] no se pudo avisar la declaración", error)
  }
}

const noticeSchema = z.object({
  eventId: z.string().min(1),
  audience: z.enum(["committee", "mandante"]),
  at: z.string().datetime({ offset: true }).nullable().optional(),
})

/** Deja la hora en que se avisó al CPHS o al mandante. Una sola vez por destinatario. */
export async function recordImminentRiskNotice(input: unknown, access: ImminentRiskAccess) {
  const data = noticeSchema.parse(input)
  return db.transaction(async (tx) => {
    const [event] = await tx.select().from(preventionImminentRiskEvents).where(eq(preventionImminentRiskEvents.id, data.eventId)).for("update").limit(1)
    if (!event || !hasAny(access, NOTICE_PERMISSIONS) || !scopeAllows(access.scope, event.worksiteId)) throw new ImminentRiskDomainError(NOT_FOUND)
    const alreadyNotified = data.audience === "committee" ? event.committeeNotifiedAt : event.mandanteNotifiedAt
    if (alreadyNotified) throw new ImminentRiskDomainError("El aviso ya está registrado.")
    const at = data.at ?? new Date().toISOString()
    const error = assessNoticeTime({ at, interruptedAt: event.interruptedAt })
    if (error) throw new ImminentRiskDomainError(error)
    const [updated] = await tx.update(preventionImminentRiskEvents).set(data.audience === "committee" ? { committeeNotifiedAt: at } : { mandanteNotifiedAt: at }).where(eq(preventionImminentRiskEvents.id, event.id)).returning()
    await history(tx, {
      entityId: event.id, worksiteId: event.worksiteId, changeType: "notice_recorded",
      reason: data.audience === "committee" ? "Aviso al CPHS registrado" : "Aviso al mandante registrado",
      beforeState: event, afterState: updated, actorUserId: access.userId,
    })
    return updated!
  })
}

const resumeSchema = z.object({
  eventId: z.string().min(1),
  authorization: z.string().trim().max(2000),
  resumedAt: z.string().datetime({ offset: true }).nullable().optional(),
})

/**
 * Reanuda la labor. Decide y justifica quien tiene el permiso de reinicio o de
 * gestión del plan de emergencia; no lo hace cualquiera que declare. NO libera
 * el equipo en «No operar»: eso lo hace Inspecciones con su firma.
 */
export async function resumeImminentRisk(input: unknown, access: ImminentRiskAccess) {
  const data = resumeSchema.parse(input)
  return db.transaction(async (tx) => {
    const [event] = await tx.select().from(preventionImminentRiskEvents).where(eq(preventionImminentRiskEvents.id, data.eventId)).for("update").limit(1)
    if (!event || !hasAny(access, IMMINENT_RISK_RESUME_PERMISSIONS) || !scopeAllows(access.scope, event.worksiteId)) throw new ImminentRiskDomainError(NOT_FOUND)
    if (event.resumedAt) throw new ImminentRiskDomainError("La labor ya fue reanudada.")
    const resumedAt = data.resumedAt ?? new Date().toISOString()
    const error = assessResumeAuthorization({ authorization: data.authorization, interruptedAt: event.interruptedAt, resumedAt })
    if (error) throw new ImminentRiskDomainError(error)
    const [updated] = await tx.update(preventionImminentRiskEvents).set({
      resumedAt,
      resumedByUserId: access.userId,
      resumeAuthorization: data.authorization.trim(),
    }).where(and(eq(preventionImminentRiskEvents.id, event.id), isNull(preventionImminentRiskEvents.resumedAt))).returning()
    if (!updated) throw new ImminentRiskDomainError("La labor ya fue reanudada.")
    await history(tx, {
      entityId: event.id, worksiteId: event.worksiteId, changeType: "resumed",
      reason: data.authorization.trim(), beforeState: event, afterState: updated, actorUserId: access.userId,
    })
    return updated
  })
}

export interface ImminentRiskListRow {
  event: typeof preventionImminentRiskEvents.$inferSelect
  worksiteName: string
  resumedByName: string | null
  capaCode: string | null
}

/** Eventos de las faenas del alcance, los abiertos primero. */
export async function listImminentRiskEvents(access: ImminentRiskAccess, opts?: { limit?: number }): Promise<ImminentRiskListRow[]> {
  if (!hasAny(access, VIEW_PERMISSIONS)) throw new ImminentRiskDomainError(NOT_FOUND)
  const limit = Math.min(opts?.limit ?? 200, 500)
  const rows = await db.select({
    event: preventionImminentRiskEvents,
    worksiteName: worksites.name,
    resumedByName: users.name,
    capaCode: sql<string | null>`(SELECT c.code FROM prevention_capa_actions c WHERE c.id = ${preventionImminentRiskEvents.capaActionId})`,
  })
    .from(preventionImminentRiskEvents)
    .innerJoin(worksites, eq(preventionImminentRiskEvents.worksiteId, worksites.id))
    .leftJoin(users, eq(preventionImminentRiskEvents.resumedByUserId, users.id))
    .where(scopeCondition(access.scope, preventionImminentRiskEvents.worksiteId))
    .orderBy(sql`(${preventionImminentRiskEvents.resumedAt} IS NOT NULL)`, desc(preventionImminentRiskEvents.interruptedAt))
    .limit(limit)
  return rows
}

/** Faenas y equipos que el formulario ofrece (sólo dentro del alcance). */
export async function listImminentRiskFormOptions(access: ImminentRiskAccess) {
  if (!hasAny(access, VIEW_PERMISSIONS)) throw new ImminentRiskDomainError(NOT_FOUND)
  if (access.scope.mode === "none") return { worksites: [], vehicles: [] }
  const scope = scopeCondition(access.scope, worksites.id)
  const [sites, vehicles] = await Promise.all([
    db.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(and(eq(worksites.isActive, true), scope)).orderBy(worksites.name),
    db.select({ id: fuelVehicles.id, plate: fuelVehicles.plate, code: fuelVehicles.code, worksiteId: fuelVehicles.worksiteId })
      .from(fuelVehicles)
      .where(and(eq(fuelVehicles.isActive, true), scopeCondition(access.scope, fuelVehicles.worksiteId)))
      .orderBy(fuelVehicles.plate).limit(2000),
  ])
  return { worksites: sites, vehicles }
}

/** Riesgos de la MIPER vigente de las faenas del alcance, para el selector opcional del formulario. */
export async function listPublishedRisksForScope(access: ImminentRiskAccess) {
  if (!hasAny(access, VIEW_PERMISSIONS)) return []
  return db.select({
    id: preventionRiskEntries.id,
    worksiteId: preventionRiskMatrices.worksiteId,
    hazardCode: preventionRiskEntries.hazardCode,
    hazard: preventionRiskEntries.hazard,
    risk: preventionRiskEntries.risk,
    rowNumber: preventionRiskEntries.rowNumber,
  })
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskEntries.matrixId, preventionRiskMatrices.id))
    .where(and(eq(preventionRiskMatrices.status, "published"), scopeCondition(access.scope, preventionRiskMatrices.worksiteId)))
    .orderBy(preventionRiskMatrices.worksiteId, preventionRiskEntries.rowNumber)
    .limit(3000)
}

export type { ImminentRiskNoticeAudience }
