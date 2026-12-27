/**
 * Ausencias que tienen que quedar también en Talana mientras siga en uso (`docs/rrhh/contrato.md`, § 7). Las anota
 * RR. HH. a mano y la revisión diaria las confirma cuando las ve allá (`hr-compare.ts`).
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, hrTalanaOutbox, workers, worksites } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isReservedAbsence, visibleAbsenceLabel } from "@/lib/hr/catalog"
import { absenceLength, absencePeriod } from "@/lib/hr/format"
import type { AbsenceType, AbsenceUnit, HalfDayPart, HrActor, LegalKind } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { OPEN_SEND_STATUSES } from "@/lib/integrations/talana/hr/hr-compare"
import { HR_NOT_FOUND, HrError, hrCan, type HrClient } from "./actor"

export type OutboxOperation = "crear" | "anular"
export type OutboxStatus = "pendiente" | "enviado" | "manual" | "confirmado" | "fallido" | "descartado"

export interface OutboxItemView {
  id: string
  absenceId: string
  operation: OutboxOperation
  status: OutboxStatus
  workerId: string
  workerName: string
  rut: string | null
  worksiteName: string
  /** Nombre completo, salvo que sea reservada y quien mira no pueda saberlo. */
  label: string
  startsOn: string
  endsOn: string
  businessDays: number
  /** Cuándo y cuánto, en palabras: lo que hay que escribir allá. */
  period: string
  length: string
  lastError: string | null
  createdAt: string
}

/** Todavía no sale de Chome: si la ausencia se anula, no hay nada que deshacer allá. */
const NOT_SENT: string[] = ["pendiente", "fallido"]

/**
 * Se llama dentro de la transacción que aprueba, registra o anula, sólo para personas cuyas ausencias mandan en
 * Chome. Anular algo que nunca llegó a Talana descarta el «crear» pendiente en vez de pedir un «anular».
 */
export async function enqueueTalanaOutbox(tx: HrClient, input: { absenceId: string; operation: OutboxOperation }): Promise<void> {
  const { absenceId, operation } = input
  const [absence] = await tx.select({ externalId: hrAbsences.externalId, source: hrPeople.absencesSource }).from(hrAbsences)
    .innerJoin(hrPeople, eq(hrPeople.workerId, hrAbsences.workerId)).where(eq(hrAbsences.id, absenceId))
  if (absence?.source !== "chome") return
  if (operation === "anular" && !absence.externalId) {
    const [created] = await tx.select({ id: hrTalanaOutbox.id, status: hrTalanaOutbox.status }).from(hrTalanaOutbox)
      .where(and(eq(hrTalanaOutbox.absenceId, absenceId), eq(hrTalanaOutbox.operation, "crear")))
    if (!created || created.status === "descartado") return
    if (NOT_SENT.includes(created.status)) {
      await tx.update(hrTalanaOutbox).set({ status: "descartado", updatedAt: new Date().toISOString() }).where(eq(hrTalanaOutbox.id, created.id))
      return
    }
  }
  const now = new Date().toISOString()
  await tx.insert(hrTalanaOutbox).values({ id: `hrout-${nanoid()}`, absenceId, operation, externalId: absence.externalId }).onConflictDoUpdate({
    target: [hrTalanaOutbox.absenceId, hrTalanaOutbox.operation],
    // Ya se había hecho y Talana la volvió a traer: hay que hacerlo otra vez.
    set: {
      status: "pendiente", externalId: absence.externalId, attempts: 0, lastError: null, handledByUserId: null, handledAt: null, confirmedAt: null,
      createdAt: now, updatedAt: now,
    },
    setWhere: inArray(hrTalanaOutbox.status, ["confirmado", "descartado"]),
  })
}

export function requireTransferManager(actor: HrActor) {
  if (!hrCan(actor, "rrhh:transfer:manage")) throw new HrError("No tienes permiso para el traslado desde Talana.", "forbidden")
}

export async function listOpenOutbox(actor: HrActor): Promise<OutboxItemView[]> {
  requireTransferManager(actor)
  const canSeeReserved = hrCan(actor, "rrhh:health:view")
  const rows = await db.select({
    send: hrTalanaOutbox, absence: hrAbsences, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut, worksiteName: worksites.name,
  }).from(hrTalanaOutbox)
    .innerJoin(hrAbsences, eq(hrAbsences.id, hrTalanaOutbox.absenceId))
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .innerJoin(worksites, eq(worksites.id, workers.worksiteId))
    .where(inArray(hrTalanaOutbox.status, [...OPEN_SEND_STATUSES]))
    .orderBy(asc(hrTalanaOutbox.createdAt), asc(hrTalanaOutbox.id))
  return rows.map(({ send, absence, firstName, lastName, rut, worksiteName }) => {
    const kind = { type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null, vacationBucket: absence.vacationBucket }
    const span = {
      startsOn: absence.startsOn, endsOn: absence.endsOn, unit: absence.unit as AbsenceUnit, halfDayPart: absence.halfDayPart as HalfDayPart | null,
      startTime: absence.startTime, endTime: absence.endTime,
    }
    const hidden = !canSeeReserved && isReservedAbsence(kind)
    return {
      id: send.id,
      absenceId: absence.id,
      operation: send.operation as OutboxOperation,
      status: send.status as OutboxStatus,
      workerId: absence.workerId,
      workerName: `${firstName} ${lastName}`,
      rut,
      worksiteName,
      label: visibleAbsenceLabel(kind, canSeeReserved),
      startsOn: absence.startsOn,
      endsOn: absence.endsOn,
      businessDays: absence.businessDays,
      period: absencePeriod(span),
      // «Días corridos» delata una licencia.
      length: absenceLength({ ...absence, unit: span.unit, type: hidden ? null : absence.type }),
      lastError: send.lastError,
      createdAt: send.createdAt,
    }
  })
}

/** «Ya la anoté»: queda `manual` hasta que la revisión diaria la encuentra en Talana. */
export async function markOutboxHandled(actor: HrActor, outboxId: string): Promise<void> {
  requireTransferManager(actor)
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ workerId: hrAbsences.workerId, worksiteId: workers.worksiteId }).from(hrTalanaOutbox)
      .innerJoin(hrAbsences, eq(hrAbsences.id, hrTalanaOutbox.absenceId))
      .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
      .where(eq(hrTalanaOutbox.id, outboxId))
    if (!target) throw new HrError(HR_NOT_FOUND, "not_found")
    // El mismo candado de quien anula y de la revisión diaria.
    await tx.select({ workerId: hrPeople.workerId }).from(hrPeople).where(eq(hrPeople.workerId, target.workerId)).for("update")
    const now = new Date().toISOString()
    const marked = await tx.update(hrTalanaOutbox)
      .set({ status: "manual", handledByUserId: actor.userId, handledAt: now, lastError: null, updatedAt: now })
      .where(and(eq(hrTalanaOutbox.id, outboxId), inArray(hrTalanaOutbox.status, NOT_SENT)))
      .returning({ operation: hrTalanaOutbox.operation })
    if (!marked[0]) throw new HrError("Ya no está pendiente: alguien la marcó o dejó de hacer falta. Actualiza la página.", "conflict")
    await recordAudit({
      userId: actor.userId, action: "status_change", entityType: "hr_talana_outbox", entityId: outboxId, worksiteId: target.worksiteId,
      newState: { operation: marked[0].operation, status: "manual" },
    }, tx)
  })
}

/** Mientras queden envíos sin confirmar, una faena no puede volver a Talana. No cuenta a quien ya no trabaja: su saldo no vuelve a leerse. */
export async function countUnconfirmedOutbox(worksiteId: string, client: HrClient = db): Promise<number> {
  const [row] = await client.select({ count: sql<number>`count(*)::int` }).from(hrTalanaOutbox)
    .innerJoin(hrAbsences, eq(hrAbsences.id, hrTalanaOutbox.absenceId))
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .where(and(eq(workers.worksiteId, worksiteId), eq(workers.isActive, true), inArray(hrTalanaOutbox.status, [...OPEN_SEND_STATUSES])))
  return row!.count
}
