import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpActivities,
  pdtpActivityExecutionConfigs,
  pdtpFulfillmentEvents,
  pdtpObligations,
  pdtpPrograms,
  pdtpTriggerEvents,
} from "@/db/schema"
import { createPdtpObligation, reportPdtpObligation } from "./obligations"
import { getPdtpExecutionConnector } from "./connectors"
import { accreditPdtpFromEvent, PdtpNoActiveProgramError, PdtpWorksiteNotInProgramError, type AccreditationInput } from "./accreditation"
import { linkPdtpScheduledInstancesToFulfillment, recordPdtpFulfillmentEvent } from "./fulfillment"
import { pdtpCompletionEventKey } from "./instrument-links-contract"
import type { PdtpScheduleDefinition } from "./schedule-definition"
import { logger } from "@/lib/logger"
import { chileDateParts } from "@/lib/utils"

type QueryClient = Tx | DB

export function pdtpTriggerEventIdempotencyKey(input: {
  connectorKey: string
  eventKey: string
  sourceType: string
  sourceId: string
  worksiteId: string
}): string {
  return `pdtp-trigger:${input.connectorKey}:${input.eventKey}:${input.sourceType}:${input.sourceId}:${input.worksiteId}`
}

export function assertPdtpTriggerEventSupported(connectorKey: string, eventKey: string): void {
  const connector = getPdtpExecutionConnector(connectorKey)
  if (!connector) throw new Error(`El conector de evento ${connectorKey} no está registrado.`)
  if (!connector.supportedEvents.some((event) => event.key === eventKey)) {
    throw new Error(`El evento ${eventKey} no está soportado por el conector ${connector.label}.`)
  }
}

function assertPdtpTriggerSourceType(connectorKey: string, eventKey: string, sourceType: string): void {
  const connector = getPdtpExecutionConnector(connectorKey)
  const event = connector?.supportedEvents.find((candidate) => candidate.key === eventKey)
  if (!event || event.sourceType !== sourceType) {
    throw new Error(`El tipo de fuente ${sourceType} no corresponde al evento ${eventKey}.`)
  }
}

export type PdtpTriggerEventInput = {
  connectorKey: string
  eventKey: string
  sourceType: string
  sourceId: string
  worksiteId: string
  occurredAt: string
  payload?: Record<string, unknown>
  client?: QueryClient
}

export async function recordPdtpTriggerEvent(input: PdtpTriggerEventInput): Promise<{ event: typeof pdtpTriggerEvents.$inferSelect; created: boolean }> {
  assertPdtpTriggerEventSupported(input.connectorKey, input.eventKey)
  assertPdtpTriggerSourceType(input.connectorKey, input.eventKey, input.sourceType)
  const client = input.client ?? db
  const idempotencyKey = pdtpTriggerEventIdempotencyKey(input)
  const [existing] = await client.select().from(pdtpTriggerEvents).where(eq(pdtpTriggerEvents.idempotencyKey, idempotencyKey)).limit(1)
  if (existing) return { event: existing, created: false }
  const now = new Date().toISOString()
  const [created] = await client.insert(pdtpTriggerEvents).values({
    id: `pdtp-trigger-${idempotencyKey.slice("pdtp-trigger:".length).replace(/[^a-zA-Z0-9_-]/g, "-")}`,
    connectorKey: input.connectorKey,
    eventKey: input.eventKey,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    worksiteId: input.worksiteId,
    occurredAt: input.occurredAt,
    idempotencyKey,
    payloadJson: input.payload ?? {},
    status: "pending",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing({ target: pdtpTriggerEvents.idempotencyKey }).returning()
  if (created) return { event: created, created: true }
  const [concurrent] = await client.select().from(pdtpTriggerEvents).where(eq(pdtpTriggerEvents.idempotencyKey, idempotencyKey)).limit(1)
  if (!concurrent) throw new Error("No se pudo registrar ni recuperar el evento disparador.")
  return { event: concurrent, created: false }
}

/**
 * Productores de dominio se ejecutan después de confirmar su propio registro.
 * Un fallo del libro de disparadores debe quedar observable y reintentable sin
 * deshacer ese registro fuente; por eso los adaptadores usan esta envoltura.
 */
export async function recordPdtpTriggerEventSafe(input: PdtpTriggerEventInput): Promise<void> {
  try {
    await recordPdtpTriggerEvent(input)
  } catch (error) {
    logger.warn({ err: error, connectorKey: input.connectorKey, eventKey: input.eventKey, sourceId: input.sourceId }, "[pdtp-trigger-events] No se pudo registrar el evento fuente.")
  }
}

function isScheduleEvent(value: unknown): value is Extract<PdtpScheduleDefinition, { kind: "event" }> {
  return Boolean(value && typeof value === "object" && (value as { kind?: unknown }).kind === "event")
}

/** Quién originó el hecho, si el productor lo dejó en el payload. */
function actorUserIdFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null
  const record = payload as Record<string, unknown>
  for (const key of ["closedByUserId", "completedByUserId", "reportedByUserId", "actorUserId", "userId"]) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return value
  }
  return null
}

type ActivityRow = typeof pdtpActivities.$inferSelect

/**
 * Acredita sin obligación las actividades que se cumplen con este evento del
 * sistema (`accreditation_mode = 'native_event'`) y que no nacen por evento: el
 * evento mismo es el hecho. Va con el sourceType y el sourceId del evento, así
 * que la clave idempotente de la ejecución repite exactamente un reintento.
 *
 * Camino por el libro de cumplimiento (`recordPdtpFulfillmentEvent`: durable,
 * visible como acreditado o rechazado y reprocesable), salvo cuando la fuente
 * ya tiene su propia fila `completed` en el libro —un productor como
 * documentos, CPHS o emergencias deja el hecho en el libro y además dispara
 * este evento—: la clave del libro es una por (tipo, id) y reescribirla
 * reemplazaría los objetivos del productor. Ahí se acredita directo con el
 * motor, que es idempotente por actividad y fuente, y el reintento lo da la
 * propia fila del disparador (`pending`/`error`).
 */
async function accreditNativeEventActivities(
  event: typeof pdtpTriggerEvents.$inferSelect,
  activities: readonly ActivityRow[],
  label: string,
): Promise<void> {
  const catalogActivityIds = [...new Set(activities.flatMap((activity) => activity.catalogActivityId ? [activity.catalogActivityId] : []))]
  const legacyNumbers = [...new Set(activities.filter((activity) => !activity.catalogActivityId).map((activity) => activity.n))]
  const base = {
    sourceType: event.sourceType as AccreditationInput["sourceType"],
    sourceId: event.sourceId,
    worksiteId: event.worksiteId,
    occurredAt: event.occurredAt,
    executedQuantity: 1,
    evidenceRef: `Evento del sistema: ${label}`,
    metadata: { triggerEventId: event.id, connectorKey: event.connectorKey, eventKey: event.eventKey, eventKind: "native_event" },
  } satisfies AccreditationInput
  const inputs: AccreditationInput[] = [
    ...(catalogActivityIds.length > 0 ? [{ ...base, catalogActivityIds }] : []),
    ...(legacyNumbers.length > 0 ? [{ ...base, activityNumbers: legacyNumbers }] : []),
  ]
  const [ownLedgerRow] = await db.select({ id: pdtpFulfillmentEvents.id }).from(pdtpFulfillmentEvents)
    .where(and(
      eq(pdtpFulfillmentEvents.sourceType, event.sourceType),
      eq(pdtpFulfillmentEvents.sourceId, event.sourceId),
      eq(pdtpFulfillmentEvents.eventType, "completed"),
    ))
    .limit(1)
  for (const input of inputs) {
    if (!ownLedgerRow) {
      await recordPdtpFulfillmentEvent(input)
      continue
    }
    const result = await accreditPdtpFromEvent(input)
    await linkPdtpScheduledInstancesToFulfillment(input, result)
  }
}

/**
 * Reconciles durable source events into obligations and into accreditations.
 * It intentionally leaves a matching event pending while its program is not
 * active; activation can then replay the same event without inventing a second
 * occurrence.
 *
 * Un evento cumple dos papeles, y puede cumplir los dos a la vez:
 *
 * - **Abre**: es el disparador (`scheduleDefinition.kind = 'event'`) de una
 *   actividad y genera su obligación.
 * - **Cumple**: es el evento de cumplimiento (`accreditation_mode =
 *   'native_event'`, `completion_event_key = '<conector>:<evento>'`) de una
 *   actividad. Si la actividad nace por evento, reporta la obligación abierta
 *   del MISMO caso (mismo `sourceType` y `sourceId`: «incidente cerrado» cierra
 *   la obligación que abrió «incidente registrado» de ese incidente y de ningún
 *   otro); si no hay obligación abierta, no hace nada. Si no nace por evento,
 *   acredita directo con el evento como hecho.
 *
 * **Latencia.** Registrar un evento (`recordPdtpTriggerEvent`) sólo lo deja en
 * el libro de disparadores: nada lo procesa en el acto. Lo procesan el cron
 * diario `pdtp-daily-reconcile` (05:45, paso `triggerEvents`, que corre antes
 * del paso `fulfillment`) y la activación de un programa
 * (`lifecycle.ts`, «reconciliar los eventos disparadores»). Una obligación o
 * una acreditación por evento del sistema aparece entonces como mucho al día
 * siguiente del hecho, y un hecho previo a la activación del programa, al
 * activarlo. Un evento con algún papel nunca queda `ignored`.
 */
export async function reconcilePdtpTriggerEvents(input: { limit?: number; now?: Date } = {}) {
  const limit = Math.min(500, Math.max(1, input.limit ?? 100))
  const events = await db.select().from(pdtpTriggerEvents)
    .where(or(eq(pdtpTriggerEvents.status, "pending"), eq(pdtpTriggerEvents.status, "error")))
    .orderBy(pdtpTriggerEvents.occurredAt)
    .limit(limit)
  if (events.length === 0) return { processed: 0, pending: 0, ignored: 0, errors: 0, reported: 0, accredited: 0 }

  const activities = await db.select().from(pdtpActivities).where(eq(pdtpActivities.status, "active"))
  const completionKeyByActivity = new Map((await db
    .select({ activityId: pdtpActivityExecutionConfigs.activityId, key: pdtpActivityExecutionConfigs.completionEventKey })
    .from(pdtpActivityExecutionConfigs)
    .where(and(
      eq(pdtpActivityExecutionConfigs.accreditationMode, "native_event"),
      isNotNull(pdtpActivityExecutionConfigs.completionEventKey),
    ))).map((row) => [row.activityId, row.key] as const))
  const programs = await db.select({ id: pdtpPrograms.id, status: pdtpPrograms.status, year: pdtpPrograms.year }).from(pdtpPrograms)
  const activePrograms = new Set(programs.filter((program) => program.status === "active").map((program) => program.id))
  const programYear = new Map(programs.map((program) => [program.id, program.year]))
  let processed = 0
  let pending = 0
  let ignored = 0
  let errors = 0
  let reported = 0
  let accredited = 0

  for (const event of events) {
    /*
     * PREV-C03.6: la obligación pertenece al programa del AÑO del hecho, con la
     * misma regla que la acreditación (`resolvePdtpActiveProgramForEvent`). Sin
     * este filtro, con 2026 y 2027 activos a la vez (diciembre-enero) cada
     * disparo creaba una obligación en cada programa, y con 2027 en borrador el
     * ingreso de un trabajador en enero se imputaba al programa 2026.
     */
    const eventYear = chileDateParts(new Date(event.occurredAt)).year
    const triggerMatches = activities.filter((activity) => {
      const definition = activity.scheduleDefinition
      return isScheduleEvent(definition)
        && definition.triggerConnectorKey === event.connectorKey
        && definition.triggerEventKey === event.eventKey
    })
    const completionKey = pdtpCompletionEventKey(event.connectorKey, event.eventKey)
    const completionCandidates = activities.filter((activity) => completionKeyByActivity.get(activity.id) === completionKey)
    const inYear = (activity: ActivityRow) => activePrograms.has(activity.programId) && programYear.get(activity.programId) === eventYear
    const matches = triggerMatches.filter(inYear)
    const completionMatches = completionCandidates.filter(inYear)
    // Espera si el programa de su año existe pero no está activo, o si el hecho
    // es de un año posterior a todos los programas con esta actividad (el
    // programa del año todavía no se crea). Un hecho de un año ya superado sin
    // programa vigente no tiene dónde ir.
    const roleCandidates = [...triggerMatches, ...completionCandidates]
    const latestMatchingYear = Math.max(...roleCandidates.map((activity) => programYear.get(activity.programId) ?? 0))
    const inactiveMatches = roleCandidates.some((activity) => programYear.get(activity.programId) === eventYear)
      || (roleCandidates.length > 0 && eventYear > latestMatchingYear)
    if (matches.length === 0 && completionMatches.length === 0) {
      if (inactiveMatches) {
        pending++
        continue
      }
      await db.update(pdtpTriggerEvents).set({ status: "ignored", processedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(pdtpTriggerEvents.id, event.id))
      ignored++
      continue
    }

    try {
      const obligations: string[] = []
      for (const activity of matches) {
        const result = await createPdtpObligation({
          activityId: activity.id,
          worksiteId: event.worksiteId,
          origin: "integration",
          sourceType: event.sourceType,
          sourceId: event.sourceId,
          sourceOccurredAt: event.occurredAt,
          sourceMetadata: { triggerEventId: event.id, connectorKey: event.connectorKey, eventKey: event.eventKey, payload: event.payloadJson },
          userId: null,
          scope: "all",
        })
        obligations.push(result.obligation.id)
      }

      if (completionMatches.length > 0) {
        const label = getPdtpExecutionConnector(event.connectorKey)?.supportedEvents.find((candidate) => candidate.key === event.eventKey)?.label ?? event.eventKey
        const direct: ActivityRow[] = []
        for (const activity of completionMatches) {
          if (!isScheduleEvent(activity.scheduleDefinition)) {
            direct.push(activity)
            continue
          }
          // Mismo caso: el cierre de este incidente reporta lo que abrió el
          // registro de este incidente, nunca la obligación de otro.
          const [open] = await db.select({ id: pdtpObligations.id }).from(pdtpObligations)
            .where(and(
              eq(pdtpObligations.activityId, activity.id),
              eq(pdtpObligations.worksiteId, event.worksiteId),
              eq(pdtpObligations.sourceType, event.sourceType),
              eq(pdtpObligations.sourceId, event.sourceId),
              inArray(pdtpObligations.status, ["pending", "overdue"]),
            ))
            .orderBy(asc(pdtpObligations.sourceOccurredAt))
            .limit(1)
          if (!open) continue
          await reportPdtpObligation({
            obligationId: open.id,
            executedQuantity: 1,
            evidenceText: `Evento del sistema: ${label}`,
            reportedAt: event.occurredAt,
            userId: actorUserIdFromPayload(event.payloadJson),
            scope: "all",
          })
          reported++
        }
        if (direct.length > 0) {
          await accreditNativeEventActivities(event, direct, label)
          accredited += direct.length
        }
      }

      const now = new Date().toISOString()
      await db.update(pdtpTriggerEvents).set({ status: "processed", obligationId: obligations[0] ?? null, processedAt: now, attempts: event.attempts + 1, lastError: null, updatedAt: now }).where(eq(pdtpTriggerEvents.id, event.id))
      processed++
    } catch (error) {
      // La faena fuera del programa vigente no es reintentable: el hecho no aplica.
      if (error instanceof PdtpWorksiteNotInProgramError) {
        const now = new Date().toISOString()
        await db.update(pdtpTriggerEvents).set({ status: "processed", processedAt: now, attempts: event.attempts + 1, lastError: error.message, updatedAt: now }).where(eq(pdtpTriggerEvents.id, event.id))
        processed++
        continue
      }
      const message = error instanceof Error ? error.message : "Error desconocido al reconciliar el evento."
      const isNotReady = error instanceof PdtpNoActiveProgramError
        || /programa.*activo|programas activos|retirada|no admite nuevas obligaciones/i.test(message)
      const now = new Date().toISOString()
      await db.update(pdtpTriggerEvents).set({ status: isNotReady ? "pending" : "error", attempts: event.attempts + 1, lastError: message, updatedAt: now }).where(eq(pdtpTriggerEvents.id, event.id))
      if (isNotReady) pending++
      else errors++
    }
  }
  return { processed, pending, ignored, errors, reported, accredited }
}
