/**
 * lib/services/pdtp/scheduled-outcome-options.ts
 *
 * Lo que la planilla necesita para pedir «No aplica» o la cancelación de una
 * fecha programada (F131): sobre qué fechas se puede pedir y qué se pidió ya.
 *
 * Son lecturas de apoyo. Las reglas las impone `scheduled-outcome-review.ts`
 * dentro de su transacción; acá se aplican las mismas para no ofrecer una fecha
 * que el servicio va a rechazar.
 */
import { and, asc, eq, inArray, isNull, notInArray } from "drizzle-orm"
import { db } from "@/db"
import {
  pdtpPeriodClosures,
  pdtpPrograms,
  pdtpScheduledInstanceOutcomeRequests,
  pdtpScheduledInstances,
} from "@/db/schema"
import type { PdtpOccurrenceOutcomeValue } from "@/lib/prevention/pdtp"
import { todayInChile } from "@/lib/utils"
import { assertWorksiteAccess, type WorksiteScope } from "./helpers"
import { pdtpPeriodFromChileDate } from "./period"
import { comparePdtpPeriods, loadPdtpVersionWindow } from "./version-window"

/**
 * La faena de una ocurrencia, para comprobar el alcance antes de pedir. No pasa
 * por el conector: una actividad que se cumple con una constancia no tiene
 * formulario propio y sus fechas también pueden no aplicar.
 */
export async function getPdtpScheduledInstanceWorksiteId(instanceId: string): Promise<string | null> {
  const [row] = await db.select({ worksiteId: pdtpScheduledInstances.worksiteId }).from(pdtpScheduledInstances)
    .where(eq(pdtpScheduledInstances.id, instanceId)).limit(1)
  return row?.worksiteId ?? null
}

export type PdtpOutcomeDate = {
  instanceId: string
  scheduledFor: string
  /** Todavía no llega (día de Chile): se puede cancelar, pero no declarar «No aplica». */
  isFuture: boolean
}

/**
 * Las fechas de una actividad en una faena que admiten una solicitud: sin
 * resultado, sin otra solicitud en revisión, con el mes abierto y dentro de la
 * ventana de la versión. Un año cerrado formalmente no ofrece ninguna.
 */
export async function listPdtpScheduledOutcomeDates(
  input: { activityId: string; worksiteId: string },
  scope: WorksiteScope,
): Promise<PdtpOutcomeDate[]> {
  assertWorksiteAccess(input.worksiteId, scope)
  const rows = await db.select({
    instanceId: pdtpScheduledInstances.id,
    scheduledFor: pdtpScheduledInstances.scheduledFor,
    programId: pdtpScheduledInstances.programId,
    programStatus: pdtpPrograms.status,
  }).from(pdtpScheduledInstances)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpScheduledInstances.programId))
    .leftJoin(pdtpScheduledInstanceOutcomeRequests, and(
      eq(pdtpScheduledInstanceOutcomeRequests.instanceId, pdtpScheduledInstances.id),
      eq(pdtpScheduledInstanceOutcomeRequests.status, "pending_review"),
    ))
    .where(and(
      eq(pdtpScheduledInstances.activityId, input.activityId),
      eq(pdtpScheduledInstances.worksiteId, input.worksiteId),
      notInArray(pdtpScheduledInstances.status, ["completed", "not_applicable", "cancelled"]),
      isNull(pdtpScheduledInstanceOutcomeRequests.id),
      isNull(pdtpPrograms.yearClosedAt),
    ))
    .orderBy(asc(pdtpScheduledInstances.scheduledFor))
  const [first] = rows
  if (!first) return []

  // Una actividad es de un solo programa: basta mirar el de la primera fila.
  const [closures, window] = await Promise.all([
    db.select({ year: pdtpPeriodClosures.year, month: pdtpPeriodClosures.month }).from(pdtpPeriodClosures)
      .where(and(
        eq(pdtpPeriodClosures.programId, first.programId),
        eq(pdtpPeriodClosures.worksiteId, input.worksiteId),
        eq(pdtpPeriodClosures.status, "closed"),
      )),
    first.programStatus === "closed" ? loadPdtpVersionWindow(first.programId) : Promise.resolve(null),
  ])
  const closedMonths = new Set(closures.map((row) => `${row.year}-${row.month}`))
  const today = todayInChile()
  return rows.flatMap(({ instanceId, scheduledFor }) => {
    const period = pdtpPeriodFromChileDate(scheduledFor)
    if (!period || closedMonths.has(`${period.year}-${period.month}`)) return []
    if (window?.until && comparePdtpPeriods(period, window.until) >= 0) return []
    return [{ instanceId, scheduledFor, isFuture: scheduledFor > today }]
  })
}

export type PdtpOccurrenceOutcome = {
  requestId: string
  scheduledFor: string
  outcome: PdtpOccurrenceOutcomeValue
  status: "pending_review" | "approved"
  reason: string
  /** La pidió quien mira: puede retirarla mientras siga en revisión. */
  isOwn: boolean
}

/**
 * Lo pedido sobre las fechas de una faena, por actividad: en revisión y
 * aprobado. Lo rechazado o retirado no se muestra, igual que en los desvíos de
 * semana. Las que canceló el sistema al retirar una actividad no son una
 * solicitud y no aparecen.
 */
export async function listPdtpOccurrenceOutcomes(input: {
  programId: string
  worksiteId: string
  userId: string
}): Promise<Record<string, PdtpOccurrenceOutcome[]>> {
  const rows = await db.select({
    activityId: pdtpScheduledInstances.activityId,
    requestId: pdtpScheduledInstanceOutcomeRequests.id,
    scheduledFor: pdtpScheduledInstances.scheduledFor,
    outcome: pdtpScheduledInstanceOutcomeRequests.outcome,
    status: pdtpScheduledInstanceOutcomeRequests.status,
    reason: pdtpScheduledInstanceOutcomeRequests.reason,
    requestedByUserId: pdtpScheduledInstanceOutcomeRequests.requestedByUserId,
  }).from(pdtpScheduledInstanceOutcomeRequests)
    .innerJoin(pdtpScheduledInstances, eq(pdtpScheduledInstances.id, pdtpScheduledInstanceOutcomeRequests.instanceId))
    .where(and(
      eq(pdtpScheduledInstances.programId, input.programId),
      eq(pdtpScheduledInstances.worksiteId, input.worksiteId),
      inArray(pdtpScheduledInstanceOutcomeRequests.status, ["pending_review", "approved"]),
    ))
    .orderBy(asc(pdtpScheduledInstances.scheduledFor))
  const byActivity: Record<string, PdtpOccurrenceOutcome[]> = {}
  for (const { activityId, requestedByUserId, ...row } of rows) {
    (byActivity[activityId] ??= []).push({
      ...row,
      outcome: row.outcome as PdtpOccurrenceOutcome["outcome"],
      status: row.status as PdtpOccurrenceOutcome["status"],
      isOwn: requestedByUserId === input.userId,
    })
  }
  return byActivity
}
