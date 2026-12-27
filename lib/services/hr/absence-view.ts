/**
 * Qué puede ver y hacer una sesión con una ausencia, y cómo se arma `AbsenceView` (`docs/rrhh/contrato.md`, § 2 y 3).
 * Las escrituras y la vista usan `absenceRights`: no pueden contradecirse. El ocultamiento de salud está sólo aquí.
 */
import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, users, workers, worksites } from "@/db/schema"
import { countAbsenceDays } from "@/lib/hr/days"
import { absenceLabel, HIDDEN_ABSENCE_LABEL, isHealthAbsence, isStatutoryKind, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import type {
  AbsenceStatus, AbsenceType, AbsenceUnit, AbsenceView, ApproverLevel, HalfDayPart, HrActor, LegalKind, VacationBucket,
} from "@/lib/hr/types"
import { todayInChile } from "@/lib/utils"
import { hrCan, scopeAllows, type HrClient } from "./actor"
import { managesPerson } from "./approvals"
import { certificatesByAbsence } from "./documents"

/** La fila con lo que hace falta de la persona para decidir y mostrar. Se completa con `.where()`. */
export function selectAbsences(client: HrClient = db) {
  return client.select({
    absence: hrAbsences,
    firstName: workers.firstName,
    lastName: workers.lastName,
    position: workers.position,
    isActive: workers.isActive,
    worksiteId: workers.worksiteId,
    worksiteName: worksites.name,
    personSource: hrPeople.absencesSource,
    managerWorkerId: hrPeople.managerWorkerId,
    managerUserId: hrPeople.managerUserId,
  }).from(hrAbsences)
    .innerJoin(workers, eq(workers.id, hrAbsences.workerId))
    .innerJoin(worksites, eq(worksites.id, workers.worksiteId))
    .leftJoin(hrPeople, eq(hrPeople.workerId, hrAbsences.workerId))
}

export type AbsenceRecord = Awaited<ReturnType<typeof selectAbsences>>[number]

function relation(actor: HrActor, record: AbsenceRecord) {
  const own = actor.workerId !== null && record.absence.workerId === actor.workerId
  return {
    own,
    manage: hrCan(actor, "rrhh:absences:manage"),
    manager: !own && managesPerson(actor, record),
    faena: hrCan(actor, "rrhh:absences:approve") && scopeAllows(actor.scope, record.worksiteId),
  }
}

/** Lo que está fuera de alcance responde igual que lo que no existe. */
export function canViewAbsence(actor: HrActor, record: AbsenceRecord): boolean {
  const { own, manage, manager, faena } = relation(actor, record)
  return own || manage || manager || faena
}

export function isHealthRecord({ absence }: AbsenceRecord): boolean {
  return isHealthAbsence({ type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null })
}

/** La ausencia es de salud y quien mira no puede saberlo. */
export function hidesHealth(actor: HrActor, record: AbsenceRecord): boolean {
  return !relation(actor, record).own && !hrCan(actor, "rrhh:health:view") && isHealthRecord(record)
}

/** Motivo pide certificado, la ausencia sigue viva y no hay documento vigente. */
function lacksCertificate({ absence }: AbsenceRecord, certificateId: string | null): boolean {
  const kind = absence.legalKind as LegalKind | null
  return !!kind && LEGAL_KIND_RULES[kind].certificate !== null && !certificateId
    && (absence.status === "solicitada" || absence.status === "aprobada")
}

export function absenceRights(
  actor: HrActor, record: AbsenceRecord, options: { certificateId?: string | null; today?: string } = {},
): AbsenceView["can"] {
  const none = { approve: false, reject: false, cancel: false, changeDates: false, attachCertificate: false }
  if (record.personSource !== "chome") return none
  const { absence } = record
  const { own, manage, manager, faena } = relation(actor, record)
  const statutory = isStatutoryKind(absence.legalKind as LegalKind | null)
  const pending = absence.status === "solicitada"
  const approved = absence.status === "aprobada"
  const approve = pending && !own && (manage || (absence.approverLevel !== "rrhh" && (manager || faena)))
  const local = !own && (manager || faena) && absence.startsOn > (options.today ?? todayInChile()) && !statutory && !isHealthRecord(record)
  return {
    approve,
    reject: approve && !statutory,
    cancel: (pending && (own || manage)) || (approved && !own && (manage || local)),
    changeDates: approved && !own && manage && absence.unit === "dias" && !hidesHealth(actor, record),
    attachCertificate: (own || manage) && !hidesHealth(actor, record) && lacksCertificate(record, options.certificateId ?? null),
  }
}

/** Arma las vistas en lote: una consulta de cuentas y una de certificados, sean cuantas sean las filas. */
export async function toAbsenceViews(actor: HrActor, records: AbsenceRecord[], client: HrClient = db): Promise<AbsenceView[]> {
  if (records.length === 0) return []
  const userIds = [...new Set(records.flatMap(({ absence }) =>
    [absence.approverUserId, absence.requestedByUserId, absence.decidedByUserId].filter((id): id is string => !!id)))]
  const accounts = userIds.length === 0 ? [] : await client
    .select({ id: users.id, name: users.name, workerId: users.workerId }).from(users).where(inArray(users.id, userIds))
  const accountById = new Map(accounts.map((account) => [account.id, account]))
  // Al cambiar las fechas, el certificado queda en la ausencia reemplazada: no se vuelve a pedir.
  const certificates = await certificatesByAbsence(
    records.flatMap(({ absence }) => [absence.id, ...(absence.replacesAbsenceId ? [absence.replacesAbsenceId] : [])]), client,
  )
  const today = todayInChile()

  return records.map((record) => {
    const { absence } = record
    const hidden = hidesHealth(actor, record)
    const own = relation(actor, record).own
    const certificateId = certificates.get(absence.id) ?? certificates.get(absence.replacesAbsenceId ?? "") ?? null
    const pending = absence.status === "solicitada"
    const level = pending && !hidden ? absence.approverLevel as ApproverLevel | null : null
    const requester = accountById.get(absence.requestedByUserId ?? "")
    const span = {
      startsOn: absence.startsOn,
      endsOn: absence.endsOn,
      unit: absence.unit as AbsenceUnit,
      halfDayPart: absence.halfDayPart as HalfDayPart | null,
      startTime: absence.startTime,
      endTime: absence.endTime,
    }
    return {
      id: absence.id,
      workerId: absence.workerId,
      workerName: `${record.firstName} ${record.lastName}`,
      worksiteId: record.worksiteId,
      worksiteName: record.worksiteName,
      positionName: record.position,
      type: hidden ? null : absence.type as AbsenceType,
      legalKind: hidden ? null : absence.legalKind as LegalKind | null,
      bucket: hidden ? null : absence.vacationBucket as VacationBucket | null,
      label: hidden ? HIDDEN_ABSENCE_LABEL : absenceLabel({
        type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null, vacationBucket: absence.vacationBucket,
      }),
      ...span,
      returnsOn: countAbsenceDays(span).returnsOn,
      businessDays: absence.businessDays,
      calendarDays: absence.calendarDays,
      status: absence.status as AbsenceStatus,
      approverLevel: level,
      approverName: level === null ? null
        : level === "rrhh" ? "Recursos Humanos"
          : accountById.get(absence.approverUserId ?? "")?.name ?? "Administración de contrato",
      requestedAt: absence.requestedAt,
      registeredByName: requester && requester.workerId !== absence.workerId ? requester.name : null,
      decidedAt: absence.decidedAt,
      decidedByName: accountById.get(absence.decidedByUserId ?? "")?.name ?? null,
      decisionReason: hidden ? null : absence.decisionReason,
      cancelledAt: absence.cancelledAt,
      cancelReason: hidden ? null : absence.cancelReason,
      comment: hidden ? null : absence.comment,
      needsCertificate: !hidden && lacksCertificate(record, certificateId),
      certificateDocumentId: !hidden && (own || hrCan(actor, "rrhh:documents:view")) ? certificateId : null,
      source: record.personSource === "chome" ? "chome" : "talana",
      version: absence.version,
      can: absenceRights(actor, record, { certificateId, today }),
    } satisfies AbsenceView
  })
}
