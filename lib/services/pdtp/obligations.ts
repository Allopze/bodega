import { pdtpObligationRequiresFile } from "./obligation-evidence-policy"
import { existsSync } from "node:fs"
import { and, asc, eq, inArray, isNotNull, lte, ne, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  pdtpActivities,
  pdtpActivityWorksiteExclusions,
  pdtpExecutions,
  pdtpObligationReminders,
  pdtpObligations,
  pdtpPrograms,
  pdtpReviewRequests,
  worksites,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordOperationalActivity } from "@/lib/services/operational-activity"
import { resolvePdtpEvidenceFile } from "@/lib/storage/config"
import { addPdtpChangeLogEntry, assertWorksiteAccess, isActivePdtpWorksite, type WorksiteScope } from "./helpers"
import { assertPdtpWorksiteCanOperateProgram } from "./worksites"
import { mergePdtpEvidence } from "./executions"
import { assertPdtpEvidenceLinkable } from "./evidence-references"
import { hashPdtpEvidenceFiles } from "./evidence-files"
import { pdtpExecutionHistorySnapshot, pdtpNextSubmissionMetadata, recordPdtpExecutionHistory } from "./execution-history"
import { isPdtpActivityEffectiveAt } from "./retirement"
import { assertPdtpActorMayRegister, type PdtpRegistrationActor } from "./registration-authority"
import { textSearchSql } from "@/lib/adquisiciones/list-query"

export type PdtpObligationOrigin = "manual" | "integration"
export type PdtpObligationStatus = "pending" | "overdue" | "reported" | "completed" | "cancelled"
export type PdtpReminderWindow = "due_7d" | "due_1d" | "overdue"

function validIso(value: string | undefined, fallback: Date) {
  if (!value) return fallback
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new Error("La fecha de origen no es válida.")
  return parsed
}

/**
 * `dueHours` manda sobre `dueDays` cuando ambos vinieran presentes, pero el
 * CHECK `pdtp_activities_due_days_hours_exclusive` ya impide que eso ocurra —
 * el orden acá es sólo defensivo.
 */
function dueDate(occurredAt: Date, days: number | null, hours: number | null) {
  if (hours !== null) return new Date(occurredAt.getTime() + hours * 60 * 60 * 1000).toISOString()
  if (days === null) return null
  const result = new Date(occurredAt)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString()
}

/**
 * La clave idempotente de una obligación integrada. Vivía en línea acá y
 * copiada a mano en el conector del RE-20, acopladas por convención: cambiar
 * el formato en un lado rompía el otro en silencio. Los conectores la
 * construyen desde acá.
 *
 * La rama manual conserva su literal propio (`manual:${requestId}`): es otro
 * espacio de nombres y no lo comparte nadie.
 */
export function pdtpObligationIdempotencyKey(input: {
  activityId: string
  worksiteId: string
  sourceType: string
  sourceId: string
}): string {
  return `pdtp-obligation:${input.activityId}:${input.worksiteId}:${input.sourceType}:${input.sourceId}`
}

const CHILE_MONTH_DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago", month: "numeric", day: "numeric",
})

function periodSlot(at: Date) {
  const parts = Object.fromEntries(CHILE_MONTH_DAY_FORMAT.formatToParts(at).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]))
  return { month: parts.month!, week: Math.min(4, Math.ceil(parts.day! / 7)) }
}

function effectiveStatus(status: string, dueAt: string | null, now: Date): PdtpObligationStatus {
  if (status === "pending" && dueAt && new Date(dueAt).getTime() < now.getTime()) return "overdue"
  return status as PdtpObligationStatus
}

export async function createPdtpObligation(input: {
  activityId: string
  worksiteId: string
  origin: PdtpObligationOrigin
  sourceType?: string
  sourceId?: string
  sourceOccurredAt?: string
  plannedQuantity?: number
  manualReason?: string
  clientRequestId?: string
  sourceMetadata?: Record<string, unknown>
  /**
   * Vencimiento explícito, cuando el plazo lo fija el hecho de origen y no la
   * actividad. La N°18 tiene plazo 0 para el trabajador nuevo ("al momento de
   * la incorporación"), pero la entrega de una versión nueva del RIOHS a toda
   * la dotación tiene el suyo (el tipo documental declara 30 días). Sólo lo
   * admiten las obligaciones integradas y nunca antes del evento.
   */
  dueAt?: string
  /**
   * Puede ser null: los barridos de cron no tienen actor humano y la columna
   * `created_by_user_id` es nullable. No se inventa un usuario de sistema —
   * es FK real a `users` y un id falso rompería la constraint.
   */
  userId: string | null
  scope: WorksiteScope
}) {
  assertWorksiteAccess(input.worksiteId, input.scope)
  if (!await isActivePdtpWorksite(input.worksiteId)) throw new Error("La faena no existe o está inactiva.")
  const [activity] = await db.select().from(pdtpActivities).where(eq(pdtpActivities.id, input.activityId)).limit(1)
  if (!activity) throw new Error("Actividad PDTP no encontrada.")
  const occurredAt = validIso(input.sourceOccurredAt, new Date())
  if (!isPdtpActivityEffectiveAt(activity, occurredAt.toISOString())) {
    throw new Error("La actividad está retirada para la fecha del evento y no admite nuevas obligaciones.")
  }
  if (activity.scheduleClassificationStatus !== "confirmed") throw new Error("Confirma la modalidad de la actividad antes de crear obligaciones.")
  if (activity.scheduleMode !== "on_demand" && activity.scheduleMode !== "triggered") {
    throw new Error("Las obligaciones sólo corresponden a actividades a demanda o disparadas.")
  }
  if (activity.dueDays === null && activity.dueHours === null) throw new Error("La actividad debe tener un plazo objetivo configurado.")
  if (!activity.evidenceRequirement?.trim()) throw new Error("La actividad debe definir su evidencia mínima antes de crear obligaciones.")
  const [program] = await db.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, activity.programId)).limit(1)
  if (!program || program.status !== "active") throw new Error("Las obligaciones sólo se crean en programas activos.")
  // Si el programa declara membresía de faenas, una faena fuera de ella no
  // puede generar obligaciones — el alcance del programa nunca se amplía
  // por omisión (ver lib/services/pdtp/worksites.ts).
  await assertPdtpWorksiteCanOperateProgram(activity.programId, input.worksiteId)
  const [exclusion] = await db.select({ id: pdtpActivityWorksiteExclusions.id })
    .from(pdtpActivityWorksiteExclusions)
    .where(and(
      eq(pdtpActivityWorksiteExclusions.activityId, activity.id),
      eq(pdtpActivityWorksiteExclusions.worksiteId, input.worksiteId),
    ))
    .limit(1)
  if (exclusion) throw new Error("La actividad está excluida para esta faena.")
  const plannedQuantity = input.plannedQuantity ?? 1
  if (!Number.isFinite(plannedQuantity) || plannedQuantity <= 0) throw new Error("La cantidad planificada debe ser mayor que cero.")

  const sourceType = input.sourceType?.trim() || null
  const sourceId = input.sourceId?.trim() || null
  const manualReason = input.manualReason?.trim() || null
  let idempotencyKey: string
  if (activity.scheduleMode === "triggered" && (!sourceType || !sourceId)) {
    throw new Error("Una actividad disparada exige tipo e identificador de la fuente operacional.")
  }
  if (input.origin === "integration") {
    if (!sourceType || !sourceId) throw new Error("Una obligación integrada exige tipo e identificador de fuente.")
    if (!input.sourceOccurredAt) throw new Error("Una obligación integrada exige la fecha y hora del evento de origen.")
    idempotencyKey = pdtpObligationIdempotencyKey({ activityId: activity.id, worksiteId: input.worksiteId, sourceType, sourceId })
  } else {
    if (input.dueAt) throw new Error("Una obligación manual toma el plazo de su actividad.")
    if ((manualReason?.length ?? 0) < 10) throw new Error("La creación manual exige un motivo de al menos 10 caracteres.")
    const requestId = input.clientRequestId?.trim()
    if (!requestId || requestId.length < 8) throw new Error("La creación manual exige un identificador de solicitud estable.")
    idempotencyKey = `pdtp-obligation:${activity.id}:${input.worksiteId}:manual:${requestId}`
  }

  let explicitDueAt: string | null = null
  if (input.dueAt) {
    const due = new Date(input.dueAt)
    if (Number.isNaN(due.getTime())) throw new Error("El vencimiento de la obligación no es una fecha válida.")
    if (due.getTime() < occurredAt.getTime()) throw new Error("El vencimiento de la obligación no puede ser anterior al evento.")
    explicitDueAt = due.toISOString()
  }

  const [existing] = await db.select().from(pdtpObligations).where(eq(pdtpObligations.idempotencyKey, idempotencyKey)).limit(1)
  if (existing) {
    if (existing.activityId !== activity.id || existing.worksiteId !== input.worksiteId) throw new Error("La clave idempotente ya pertenece a otra obligación.")
    return { obligation: existing, created: false }
  }

  const now = new Date().toISOString()
  // Obligación y changelog en la misma transacción.
  const created = await db.transaction(async (tx) => {
    const [row] = await tx.insert(pdtpObligations).values({
      id: `pdtp-obligation-${nanoid()}`,
      programId: program.id,
      activityId: activity.id,
      worksiteId: input.worksiteId,
      mode: activity.scheduleMode,
      status: "pending",
      triggerType: activity.triggerType,
      sourceType,
      sourceId,
      sourceOccurredAt: occurredAt.toISOString(),
      dueAt: explicitDueAt ?? dueDate(occurredAt, activity.dueDays, activity.dueHours),
      plannedQuantity,
      completedQuantity: 0,
      idempotencyKey,
      origin: input.origin,
      manualReason,
      sourceMetadataJson: input.sourceMetadata ?? {},
      createdByUserId: input.userId,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoNothing({ target: pdtpObligations.idempotencyKey }).returning()
    if (row) {
      await addPdtpChangeLogEntry(
        program.id, program.version, input.userId, `obligation:${row.id}`, null,
        { obligationId: row.id, mode: row.mode, worksiteId: row.worksiteId, sourceType: row.sourceType, sourceId: row.sourceId, dueAt: row.dueAt },
        "Obligación preventiva generada desde una necesidad o evento real.",
        tx,
      )
    }
    return row
  })
  if (created) {
    return { obligation: created, created: true }
  }
  const [concurrent] = await db.select().from(pdtpObligations).where(eq(pdtpObligations.idempotencyKey, idempotencyKey)).limit(1)
  if (!concurrent) throw new Error("No se pudo crear ni recuperar la obligación.")
  return { obligation: concurrent, created: false }
}

export async function refreshPdtpObligationStatuses(now = new Date()) {
  const updated = await db.update(pdtpObligations).set({ status: "overdue", updatedAt: now.toISOString() }).where(and(
    eq(pdtpObligations.status, "pending"),
    lte(pdtpObligations.dueAt, now.toISOString()),
  )).returning({ id: pdtpObligations.id })
  return { markedOverdue: updated.length }
}

export async function reportPdtpObligation(input: {
  obligationId: string
  executedQuantity: number
  evidenceText?: string
  evidenceUrl?: string
  evidencePhotos?: string[]
  reportedAt?: string
  /**
   * `null` cuando reporta el sistema (un evento propio que cumple la actividad,
   * sin persona detrás): la ejecución queda sin `executed_by_user_id`, igual que
   * cualquier acreditación por integración sin actor.
   */
  userId: string | null
  scope: WorksiteScope
  /**
   * PREV-I03 (resto): quién reporta, resuelto de la sesión. La acción de
   * servidor siempre lo pasa; los conectores (sin actor humano) no.
   */
  actor?: PdtpRegistrationActor
}) {
  if (!Number.isFinite(input.executedQuantity) || input.executedQuantity <= 0) throw new Error("La cantidad ejecutada debe ser mayor que cero.")
  const reportedAt = validIso(input.reportedAt, new Date())
  const photos = (input.evidencePhotos ?? []).filter(Boolean)
  const evidenceUrl = input.evidenceUrl?.trim() || null
  if (evidenceUrl) {
    const absolutePath = resolvePdtpEvidenceFile(evidenceUrl)
    if (!absolutePath || !existsSync(absolutePath)) throw new Error("La evidencia adjunta no existe en el almacenamiento autorizado.")
  }
  // W5-SHA: checksum calculado en el servidor, fuera de la transacción.
  const incomingSha256 = await hashPdtpEvidenceFiles([evidenceUrl, ...photos])

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM ${pdtpObligations} WHERE id = ${input.obligationId} FOR UPDATE`)
    const [obligation] = await tx.select().from(pdtpObligations).where(eq(pdtpObligations.id, input.obligationId)).limit(1)
    if (!obligation) throw new Error("Obligación PDTP no encontrada.")
    assertWorksiteAccess(obligation.worksiteId, input.scope)
    if (obligation.status === "cancelled") throw new Error("La obligación está cancelada.")
    const [existing] = await tx.select().from(pdtpExecutions).where(eq(pdtpExecutions.obligationId, obligation.id)).limit(1)
    if (obligation.status === "completed" || (obligation.status === "reported" && existing?.status !== "rejected")) {
      if (!existing) throw new Error("La obligación figura reportada sin ejecución asociada.")
      return { obligation, execution: existing, created: false }
    }
    const [[program], [activity]] = await Promise.all([
      tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, obligation.programId)).limit(1),
      tx.select().from(pdtpActivities).where(eq(pdtpActivities.id, obligation.activityId)).limit(1),
    ])
    if (!program || program.status !== "active") throw new Error("El programa ya no está activo.")
    if (!activity) throw new Error("La actividad de la obligación ya no existe.")
    if (input.actor) {
      await assertPdtpActorMayRegister({ activityId: obligation.activityId, worksiteId: obligation.worksiteId, actor: input.actor }, tx)
    }
    const hasEvidence = Boolean(input.evidenceText?.trim()) || Boolean(evidenceUrl) || photos.length > 0
    if (activity.evidenceRequirement?.trim() && !hasEvidence) {
      throw new Error(`Adjunta o describe la evidencia requerida: ${activity.evidenceRequirement}`)
    }
    // PREV-B02: el mismo criterio que la planilla (ver `pdtpObligationRequiresFile`).
    if (obligation.origin !== "integration") {
      const hasFile = Boolean(evidenceUrl) || photos.some((url) => {
        const absolutePath = resolvePdtpEvidenceFile(url)
        return Boolean(absolutePath && existsSync(absolutePath))
      })
      if (!hasFile && pdtpObligationRequiresFile(obligation.origin, activity.manualEvidencePolicy)) {
        throw new Error("Para declarar la actividad como realizada adjunta un archivo (foto o PDF) como evidencia verificable.")
      }
      if (!hasFile && !input.evidenceText?.trim()) {
        throw new Error("Esta actividad admite una observación en lugar de un archivo, pero no puede quedar vacía: describe dónde está la evidencia o adjunta un archivo.")
      }
    }
    const slot = periodSlot(reportedAt)
    const now = new Date().toISOString()
    // PREV-B03: el reporte rechazado es evidencia del intento anterior. Antes
    // se reemplazaba y su archivo quedaba sin referencia (inaccesible y
    // candidato al GC). Se aplica la misma fusión append-only de la planilla.
    await assertPdtpEvidenceLinkable(tx, { paths: [evidenceUrl, ...photos], worksiteId: obligation.worksiteId, scope: input.scope, userId: input.userId })
    const merged = mergePdtpEvidence(existing, {
      activityId: obligation.activityId,
      worksiteId: obligation.worksiteId,
      evidenceUrl: evidenceUrl ?? undefined,
      evidencePhotos: photos,
    })
    const submissionMetadata = pdtpNextSubmissionMetadata(
      existing?.sourceMetadataJson ?? { obligationId: obligation.id, ...((obligation.sourceMetadataJson ?? {}) as Record<string, unknown>) },
      { isResubmission: Boolean(existing), linkedPaths: [merged.evidenceUrl, ...merged.evidencePhotos], incomingSha256 },
    )
    const [execution] = await tx.insert(pdtpExecutions).values({
      id: existing?.id ?? `pdtp-obligation-execution-${nanoid()}`,
      activityId: obligation.activityId,
      worksiteId: obligation.worksiteId,
      year: program.year,
      month: slot.month,
      week: slot.week,
      executedQuantity: input.executedQuantity,
      status: "submitted",
      evidenceText: input.evidenceText?.trim() || null,
      evidenceUrl: merged.evidenceUrl,
      evidencePhotos: merged.evidencePhotos,
      executedByUserId: input.userId,
      executedAt: reportedAt.toISOString(),
      origin: obligation.origin,
      sourceType: obligation.sourceType,
      sourceId: obligation.sourceId,
      idempotencyKey: `pdtp-obligation-execution:${obligation.id}`,
      sourceMetadataJson: submissionMetadata,
      evidenceStatus: hasEvidence ? "provided" : "not_required",
      obligationId: obligation.id,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: pdtpExecutions.obligationId,
      set: {
        executedQuantity: input.executedQuantity,
        status: "submitted",
        evidenceText: input.evidenceText?.trim() || null,
        evidenceUrl: merged.evidenceUrl,
        evidencePhotos: merged.evidencePhotos,
        executedByUserId: input.userId,
        executedAt: reportedAt.toISOString(),
        sourceMetadataJson: submissionMetadata,
        evidenceStatus: hasEvidence ? "provided" : "not_required",
        rejectedByUserId: null,
        rejectedAt: null,
        rejectionReason: null,
        updatedAt: now,
      },
      setWhere: ne(pdtpExecutions.status, "approved"),
    }).returning()
    if (!execution) {
      const [concurrent] = await tx.select().from(pdtpExecutions).where(eq(pdtpExecutions.obligationId, obligation.id)).limit(1)
      if (!concurrent) throw new Error("No se pudo crear ni recuperar la ejecución de la obligación.")
      return { obligation, execution: concurrent, created: false }
    }
    const [updated] = await tx.update(pdtpObligations).set({
      status: "reported",
      completedQuantity: input.executedQuantity,
      reportedAt: reportedAt.toISOString(),
      updatedAt: now,
    }).where(and(
      eq(pdtpObligations.id, obligation.id),
      inArray(pdtpObligations.status, ["pending", "overdue", "reported"]),
    )).returning()
    if (!updated) throw new Error("La obligación cambió de estado antes de poder reportarse.")
    await addPdtpChangeLogEntry(
      program.id, program.version, input.userId, `obligation:${obligation.id}`,
      { status: obligation.status }, { status: "reported", executionId: execution.id, completedQuantity: input.executedQuantity },
      "Trabajo reportado; queda pendiente la aprobación formal de su ejecución.", tx,
    )
    await recordOperationalActivity({
      eventType: "pdtp.obligation_reported",
      module: "pdtp",
      entityType: "pdtp_obligation",
      entityId: updated.id,
      worksiteId: updated.worksiteId,
      actorUserId: input.userId,
      payload: { status: updated.status, completedQuantity: updated.completedQuantity },
    }, tx)
    // PREV-I04 (D10): el reporte es un envío más de la ejecución.
    await recordPdtpExecutionHistory(tx, {
      executionId: execution.id,
      worksiteId: obligation.worksiteId,
      changeType: existing ? "resubmitted" : "submitted",
      actorUserId: input.userId,
      before: existing ? pdtpExecutionHistorySnapshot(existing) : null,
      after: pdtpExecutionHistorySnapshot(execution),
    })
    return { obligation: updated, execution, created: !existing }
  })
}

/**
 * Cancelación directa: la usan los conectores del sistema (RIOHS, triage de
 * incidentes), que retiran obligaciones que dejaron de aplicar por un hecho del
 * propio módulo. Una persona no cancela por aquí: pide la cancelación y otra la
 * revisa (`requestPdtpObligationCancellation`, PRV-05).
 */
export async function cancelPdtpObligation(input: {
  obligationId: string
  userId: string
  reason: string
  scope: WorksiteScope
}) {
  return db.transaction((tx) => applyPdtpObligationCancellation(tx, input))
}

export async function applyPdtpObligationCancellation(tx: Tx, input: {
  obligationId: string
  userId: string
  reason: string
  scope: WorksiteScope
}) {
  const reason = input.reason.trim()
  if (reason.length < 10) throw new Error("Indica un motivo de cancelación de al menos 10 caracteres.")
  await tx.execute(sql`SELECT id FROM ${pdtpObligations} WHERE ${pdtpObligations.id} = ${input.obligationId} FOR UPDATE`)
  const [obligation] = await tx.select().from(pdtpObligations).where(eq(pdtpObligations.id, input.obligationId)).limit(1)
  if (!obligation) throw new Error("Obligación PDTP no encontrada.")
  assertWorksiteAccess(obligation.worksiteId, input.scope)
  if (obligation.status === "cancelled") return obligation
  if (obligation.status === "reported" || obligation.status === "completed") {
    throw new Error("Una obligación reportada debe corregirse mediante su ejecución, no cancelarse.")
  }
  const now = new Date().toISOString()
  const [updated] = await tx.update(pdtpObligations).set({
    status: "cancelled",
    cancelledByUserId: input.userId,
    cancelledAt: now,
    cancellationReason: reason,
    updatedAt: now,
  }).where(and(
    eq(pdtpObligations.id, obligation.id),
    inArray(pdtpObligations.status, ["pending", "overdue"]),
  )).returning()
  if (!updated) throw new Error("La obligación cambió de estado antes de cancelarse.")
  const [program] = await tx.select({ version: pdtpPrograms.version }).from(pdtpPrograms)
    .where(eq(pdtpPrograms.id, obligation.programId)).limit(1)
  if (!program) throw new Error("Programa PDTP no encontrado.")
  await addPdtpChangeLogEntry(
    obligation.programId,
    program.version,
    input.userId,
    `obligation:${obligation.id}:cancellation`,
    { status: obligation.status, cancellationReason: obligation.cancellationReason },
    { status: updated.status, cancellationReason: updated.cancellationReason },
    "Obligación preventiva cancelada con motivo trazable.",
    tx,
  )
  await recordOperationalActivity({
    eventType: "pdtp.obligation_cancelled",
    module: "pdtp",
    entityType: "pdtp_obligation",
    entityId: updated.id,
    worksiteId: updated.worksiteId,
    actorUserId: input.userId,
    payload: { status: updated.status },
  }, tx)
  return updated

}

/**
 * Busca una obligación por su clave idempotente, sin exigir scope — usada por
 * los conectores de integración (RE-20) para encontrar la obligación que
 * `createPdtpObligation` ya creó, antes de reportarla en un hito posterior.
 */
export async function findPdtpObligationByIdempotencyKey(idempotencyKey: string) {
  const [obligation] = await db.select().from(pdtpObligations).where(eq(pdtpObligations.idempotencyKey, idempotencyKey)).limit(1)
  return obligation ?? null
}

/**
 * La obligación abierta más antigua de un sujeto recurrente: una faena sin
 * comité, una persona sin inducción, una persona sin cierta competencia.
 *
 * El sujeto viaja en `source_metadata_json->>'subjectKey'` y **no** se deduce
 * del `source_id` con un LIKE por prefijo: los ids de `nanoid()` incluyen `_`
 * y `-`, que en LIKE son comodines, así que un prefijo podría casar con el
 * sujeto equivocado.
 *
 * Devuelve la más antigua a propósito: con dos casos abiertos de la misma
 * persona, el hecho que llega cierra el que lleva más tiempo esperando, y el
 * más nuevo sigue su propio plazo.
 */
export async function findOpenPdtpObligationBySubject(input: {
  activityId: string
  worksiteId: string
  subjectKey: string
}) {
  const [obligation] = await db.select().from(pdtpObligations)
    .where(and(
      eq(pdtpObligations.activityId, input.activityId),
      eq(pdtpObligations.worksiteId, input.worksiteId),
      inArray(pdtpObligations.status, ["pending", "overdue"]),
      sql`${pdtpObligations.sourceMetadataJson}->>'subjectKey' = ${input.subjectKey}`,
    ))
    .orderBy(asc(pdtpObligations.sourceOccurredAt))
    .limit(1)
  return obligation ?? null
}

export async function listPdtpObligations(input: {
  scope: WorksiteScope
  programId?: string
  worksiteId?: string
  statuses?: PdtpObligationStatus[]
  now?: Date
}) {
  if (input.worksiteId) assertWorksiteAccess(input.worksiteId, input.scope)
  if (input.scope !== "all" && input.scope.length === 0) return []
  const rows = await db.select({
    obligation: pdtpObligations,
    activityNumber: pdtpActivities.n,
    activityName: pdtpActivities.activity,
    worksiteName: worksites.name,
  }).from(pdtpObligations)
    .innerJoin(pdtpActivities, eq(pdtpObligations.activityId, pdtpActivities.id))
    .innerJoin(worksites, eq(pdtpObligations.worksiteId, worksites.id))
    .where(and(
      input.programId ? eq(pdtpObligations.programId, input.programId) : undefined,
      input.worksiteId ? eq(pdtpObligations.worksiteId, input.worksiteId) : undefined,
      input.scope === "all" ? undefined : inArray(pdtpObligations.worksiteId, input.scope),
      input.statuses?.length ? inArray(pdtpObligations.status, input.statuses) : undefined,
    )).orderBy(asc(pdtpObligations.dueAt), asc(pdtpActivities.n))
  const now = input.now ?? new Date()
  return rows.map((row) => ({ ...row, effectiveStatus: effectiveStatus(row.obligation.status, row.obligation.dueAt, now) }))
}

export type PdtpObligationListFilter = "open" | "pending" | "overdue" | "reported"

export type PdtpObligationStatusCounts = { pending: number; overdue: number; reported: number }

/**
 * Estado efectivo en SQL, espejo exacto de `effectiveStatus`: una `pending`
 * cuyo plazo ya pasó cuenta como `overdue` aunque el cron todavía no la haya
 * marcado. Filtrar por el estado guardado dejaría esas filas en "Pendientes".
 */
function effectiveStatusSql(now: Date) {
  const nowIso = now.toISOString()
  return sql<string>`CASE
    WHEN ${pdtpObligations.status} = 'pending' AND ${pdtpObligations.dueAt} IS NOT NULL AND ${pdtpObligations.dueAt} < ${nowIso}::timestamptz THEN 'overdue'
    ELSE ${pdtpObligations.status}
  END`
}

/**
 * PREV-M09: la bandeja de `/prevencion/pdtp/obligaciones`, paginada y filtrada
 * en la base. `listPdtpObligations` traía todo el trabajo abierto sin límite y
 * la pantalla filtraba en memoria; sigue existiendo, sin paginar, para quien
 * necesita el conjunto completo (indicador de demanda, expediente).
 *
 * `counts` alimenta los tiles: se calcula con los mismos filtros de faena y
 * texto, pero sin el de estado, porque cada tile *es* un filtro de estado.
 */
export async function listPdtpObligationsPage(input: {
  scope: WorksiteScope
  filter?: PdtpObligationListFilter
  worksiteId?: string
  search?: string
  limit: number
  offset: number
  now?: Date
}) {
  if (input.worksiteId) assertWorksiteAccess(input.worksiteId, input.scope)
  const emptyCounts: PdtpObligationStatusCounts = { pending: 0, overdue: 0, reported: 0 }
  if (input.scope !== "all" && input.scope.length === 0) return { rows: [], total: 0, counts: emptyCounts }
  const now = input.now ?? new Date()
  const effective = effectiveStatusSql(now)
  const filter = input.filter ?? "open"
  const baseWhere = and(
    inArray(pdtpObligations.status, ["pending", "overdue", "reported"]),
    input.worksiteId ? eq(pdtpObligations.worksiteId, input.worksiteId) : undefined,
    input.scope === "all" ? undefined : inArray(pdtpObligations.worksiteId, input.scope),
    textSearchSql(input.search ?? "", [pdtpActivities.activity, worksites.name, pdtpObligations.sourceType, pdtpObligations.sourceId]),
  )
  const where = and(baseWhere, filter === "open" ? undefined : sql`${effective} = ${filter}`)

  const [rows, countRows] = await Promise.all([
    db.select({
      obligation: pdtpObligations,
      activityNumber: pdtpActivities.n,
      activityName: pdtpActivities.activity,
      worksiteName: worksites.name,
      // PRV-05: una cancelación pedida y todavía sin revisar.
      pendingCancellation: sql<boolean>`EXISTS (SELECT 1 FROM ${pdtpReviewRequests} WHERE ${pdtpReviewRequests.kind} = 'obligation_cancellation' AND ${pdtpReviewRequests.targetId} = ${pdtpObligations.id} AND ${pdtpReviewRequests.status} = 'pending_review')`,
      // Un reporte rechazado devuelve el caso a «Pendiente»: sin el motivo no se sabía qué corregir.
      rejectionReason: sql<string | null>`(SELECT ${pdtpExecutions.rejectionReason} FROM ${pdtpExecutions} WHERE ${pdtpExecutions.obligationId} = ${pdtpObligations.id} AND ${pdtpExecutions.status} = 'rejected' ORDER BY ${pdtpExecutions.rejectedAt} DESC LIMIT 1)`,
    }).from(pdtpObligations)
      .innerJoin(pdtpActivities, eq(pdtpObligations.activityId, pdtpActivities.id))
      .innerJoin(worksites, eq(pdtpObligations.worksiteId, worksites.id))
      .where(where)
      // `id` desempata: sin un orden total, dos páginas podían repetir o saltarse filas.
      .orderBy(asc(pdtpObligations.dueAt), asc(pdtpActivities.n), asc(pdtpObligations.id))
      .limit(input.limit)
      .offset(input.offset),
    db.select({ status: effective, count: sql<number>`count(*)::int` })
      .from(pdtpObligations)
      .innerJoin(pdtpActivities, eq(pdtpObligations.activityId, pdtpActivities.id))
      .innerJoin(worksites, eq(pdtpObligations.worksiteId, worksites.id))
      .where(baseWhere)
      // Por posición: el CASE lleva `now` como parámetro y repetirlo en el
      // GROUP BY genera otro placeholder que Postgres no reconoce como igual.
      .groupBy(sql`1`),
  ])
  const counts = { ...emptyCounts }
  for (const row of countRows) {
    if (row.status === "pending" || row.status === "overdue" || row.status === "reported") counts[row.status] = Number(row.count)
  }
  const total = filter === "open" ? counts.pending + counts.overdue + counts.reported : counts[filter]
  return {
    rows: rows.map((row) => ({ ...row, effectiveStatus: effectiveStatus(row.obligation.status, row.obligation.dueAt, now) })),
    total,
    counts,
  }
}

export async function listPdtpDemandActivities() {
  return db.select({
    id: pdtpActivities.id,
    n: pdtpActivities.n,
    activity: pdtpActivities.activity,
    mode: pdtpActivities.scheduleMode,
    triggerDescription: pdtpActivities.triggerDescription,
    dueDays: pdtpActivities.dueDays,
    dueHours: pdtpActivities.dueHours,
    evidenceRequirement: pdtpActivities.evidenceRequirement,
    programId: pdtpPrograms.id,
    programTitle: pdtpPrograms.title,
    programYear: pdtpPrograms.year,
  }).from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpActivities.programId, pdtpPrograms.id))
    .where(and(
      eq(pdtpPrograms.status, "active"),
      eq(pdtpActivities.status, "active"),
      eq(pdtpActivities.scheduleClassificationStatus, "confirmed"),
      inArray(pdtpActivities.scheduleMode, ["on_demand", "triggered"]),
    ))
    .orderBy(asc(pdtpPrograms.year), asc(pdtpActivities.n))
}

export async function getPdtpDemandIndicator(input: { programId: string; worksiteId: string; scope: WorksiteScope; now?: Date }) {
  const obligations = await listPdtpObligations({
    programId: input.programId,
    worksiteId: input.worksiteId,
    scope: input.scope,
    now: input.now,
  })
  const relevant = obligations.filter((row) => row.effectiveStatus !== "cancelled")
  const completed = relevant.filter((row) => row.effectiveStatus === "completed").length
  const onTime = relevant.filter((row) => row.effectiveStatus === "completed"
    && (!row.obligation.dueAt || (!!row.obligation.reportedAt && row.obligation.reportedAt <= row.obligation.dueAt))).length
  const overdue = relevant.filter((row) => row.effectiveStatus === "overdue").length
  const reported = relevant.filter((row) => row.effectiveStatus === "reported").length
  const pending = relevant.filter((row) => row.effectiveStatus === "pending").length
  return {
    caseCount: relevant.length,
    completed,
    onTime,
    reported,
    pending,
    overdue,
    rate: relevant.length === 0 ? null : onTime / relevant.length,
    state: relevant.length === 0 ? "no_cases" as const : "with_cases" as const,
  }
}

export async function listPdtpObligationReminderCandidates(input: { scope: WorksiteScope; asOf?: Date }) {
  const asOf = input.asOf ?? new Date()
  await refreshPdtpObligationStatuses(asOf)
  const maxDueAt = new Date(asOf.getTime() + 7 * 86_400_000).toISOString()
  const rows = await db.select({
    obligation: pdtpObligations,
    activityNumber: pdtpActivities.n,
    activityName: pdtpActivities.activity,
    responsibleSlugs: pdtpActivities.responsibleSlugs,
    worksiteName: worksites.name,
  }).from(pdtpObligations)
    .innerJoin(pdtpActivities, eq(pdtpObligations.activityId, pdtpActivities.id))
    .innerJoin(worksites, eq(pdtpObligations.worksiteId, worksites.id))
    .where(and(
      input.scope === "all" ? undefined : inArray(pdtpObligations.worksiteId, input.scope),
      inArray(pdtpObligations.status, ["pending", "overdue"]),
      isNotNull(pdtpObligations.dueAt),
      lte(pdtpObligations.dueAt, maxDueAt),
    )).orderBy(asc(pdtpObligations.dueAt))
  return rows.map((row) => {
    const days = Math.ceil((new Date(row.obligation.dueAt!).getTime() - asOf.getTime()) / 86_400_000)
    return { ...row, window: days < 0 ? "overdue" as const : days <= 1 ? "due_1d" as const : "due_7d" as const }
  })
}

export async function recordPdtpObligationReminder(input: {
  obligationId: string
  recipientUserId: string
  window: PdtpReminderWindow
  status?: "sent" | "failed"
  errorMessage?: string
}) {
  const now = new Date().toISOString()
  const [created] = await db.insert(pdtpObligationReminders).values({
    id: `pdtp-obligation-reminder-${nanoid()}`,
    obligationId: input.obligationId,
    recipientUserId: input.recipientUserId,
    reminderWindow: input.window,
    status: input.status ?? "sent",
    sentAt: input.status === "failed" ? null : now,
    errorMessage: input.errorMessage?.trim() || null,
    createdAt: now,
  }).onConflictDoNothing({
    target: [pdtpObligationReminders.obligationId, pdtpObligationReminders.recipientUserId, pdtpObligationReminders.reminderWindow],
  }).returning()
  return { reminder: created ?? null, created: Boolean(created) }
}
