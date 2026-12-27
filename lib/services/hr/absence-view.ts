/**
 * Qué puede ver y hacer una sesión con una ausencia, y cómo se arma `AbsenceView` (`docs/rrhh/contrato.md`, § 2 y 3).
 * Las escrituras y la vista usan `absenceRights`: no pueden contradecirse. Lo reservado se oculta sólo aquí.
 */
import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { hrAbsences, hrPeople, users, workers, worksites } from "@/db/schema"
import { countAbsenceDays, spanOf } from "@/lib/hr/days"
import {
  absenceLabel, HIDDEN_ABSENCE_LABEL, isHealthAbsence, isReservedAbsence, isStatutoryKind, LEGAL_KIND_RULES,
} from "@/lib/hr/catalog"
import type {
  AbsenceStatus, AbsenceType, AbsenceView, ApproverLevel, HrActor, LegalKind, VacationBucket,
} from "@/lib/hr/types"
import { todayInChile } from "@/lib/utils"
import { hrCan, mayBeSelf, scopeAllows, type HrClient } from "./actor"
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

/** Cambiar las fechas anula una ausencia y crea otra: aquí está quién la aprobó y si venía de Talana. */
export async function firstVersionOf(client: HrClient, absence: AbsenceRecord["absence"]): Promise<AbsenceRecord["absence"]> {
  if (!absence.replacesAbsenceId) return absence
  const [replaced] = await client.select().from(hrAbsences).where(eq(hrAbsences.id, absence.replacesAbsenceId))
  return firstVersionOf(client, replaced!)
}

function relation(actor: HrActor, record: AbsenceRecord) {
  const { absence } = record
  const own = actor.workerId !== null && absence.workerId === actor.workerId
  return {
    own,
    /** No la resuelve: es suya, puede serlo, o la pidió desde esta misma cuenta. */
    barred: mayBeSelf(actor, absence.workerId) || (absence.status === "solicitada" && absence.requestedByUserId === actor.userId),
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

const kindOf = ({ absence }: AbsenceRecord) => ({ type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null })

export const isHealthRecord = (record: AbsenceRecord) => isHealthAbsence(kindOf(record))
export const isReservedRecord = (record: AbsenceRecord) => isReservedAbsence(kindOf(record))

/** La ausencia es reservada y quien mira no puede saber de qué es. */
export function hidesKind(actor: HrActor, record: AbsenceRecord): boolean {
  return !relation(actor, record).own && !hrCan(actor, "rrhh:health:view") && isReservedRecord(record)
}

/** El motivo pide certificado y la ausencia sigue viva. Lo que se registró en Talana lo presentó allá (`missingCertificates`). */
function asksCertificate({ absence }: AbsenceRecord): boolean {
  const kind = absence.legalKind as LegalKind | null
  return !!kind && LEGAL_KIND_RULES[kind].certificate !== null && absence.source !== "talana"
    && (absence.status === "solicitada" || absence.status === "aprobada")
}

export function absenceRights(
  actor: HrActor, record: AbsenceRecord, options: { certificateId?: string | null; today?: string } = {},
): AbsenceView["can"] {
  const none = { approve: false, reject: false, cancel: false, changeDates: false, attachCertificate: false }
  if (record.personSource !== "chome") return none
  const { absence } = record
  const { own, barred, manage, manager, faena } = relation(actor, record)
  const pending = absence.status === "solicitada"
  const approved = absence.status === "aprobada"
  // Lo pendiente de quien ya no trabaja lo anula la tarea de cada mañana.
  const approve = pending && record.isActive && !barred && (manage || (absence.approverLevel !== "rrhh" && (manager || faena)))
  const local = (manager || faena) && absence.startsOn > (options.today ?? todayInChile()) && !isReservedRecord(record)
  return {
    approve,
    reject: approve && !isStatutoryKind(absence.legalKind as LegalKind | null),
    cancel: (pending && (own || manage)) || (approved && !barred && (manage || local)),
    changeDates: approved && !barred && manage && absence.unit === "dias" && !hidesKind(actor, record),
    // Cambiarlo, la persona sólo mientras nadie resuelve (`storeHrDocument`); Recursos Humanos, siempre.
    attachCertificate: (own || (manage && hrCan(actor, "rrhh:documents:view"))) && !hidesKind(actor, record) && asksCertificate(record)
      && (!options.certificateId || pending || !mayBeSelf(actor, absence.workerId)),
  }
}

/**
 * A cuáles les falta el certificado. A una que venía de Talana no se le pide tampoco después de cambiarle las fechas. Se la
 * reconoce por no tener quién la ingresó: su `source` cambia cuando la nueva recibe su número de allá (`takeTalanaId`).
 */
async function missingCertificates(client: HrClient, records: AbsenceRecord[], certificates: ReadonlyMap<string, string>): Promise<ReadonlySet<string>> {
  const missing = new Set<string>()
  for (const record of records) {
    const { absence } = record
    if (!asksCertificate(record) || certificates.has(absence.id)) continue
    if (!absence.replacesAbsenceId || (await firstVersionOf(client, absence)).requestedByUserId !== null) missing.add(absence.id)
  }
  return missing
}

/** Arma las vistas en lote: una consulta de cuentas y una de certificados, sean cuantas sean las filas. */
export async function toAbsenceViews(actor: HrActor, records: AbsenceRecord[], client: HrClient = db): Promise<AbsenceView[]> {
  if (records.length === 0) return []
  const userIds = [...new Set(records.flatMap(({ absence }) =>
    [absence.approverUserId, absence.requestedByUserId, absence.decidedByUserId].filter((id): id is string => !!id)))]
  const accounts = userIds.length === 0 ? [] : await client
    .select({ id: users.id, name: users.name, workerId: users.workerId }).from(users).where(inArray(users.id, userIds))
  const accountById = new Map(accounts.map((account) => [account.id, account]))
  const certificates = await certificatesByAbsence(records.map(({ absence }) => absence.id), client)
  const missing = await missingCertificates(client, records, certificates)
  const today = todayInChile()

  return records.map((record) => {
    const { absence } = record
    const hidden = hidesKind(actor, record)
    const own = relation(actor, record).own
    const certificateId = certificates.get(absence.id) ?? null
    const pending = absence.status === "solicitada"
    const level = pending && !hidden ? absence.approverLevel as ApproverLevel | null : null
    const requester = accountById.get(absence.requestedByUserId ?? "")
    const span = spanOf(absence)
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
      // Pedida o registrada por RR. HH. es la diferencia entre un permiso y una licencia.
      requestedAt: hidden && !pending ? null : absence.requestedAt,
      registeredByName: !hidden && requester && requester.workerId !== absence.workerId ? requester.name : null,
      decidedAt: absence.decidedAt,
      decidedByName: accountById.get(absence.decidedByUserId ?? "")?.name ?? null,
      decisionReason: hidden ? null : absence.decisionReason,
      cancelledAt: absence.cancelledAt,
      cancelReason: hidden ? null : absence.cancelReason,
      comment: hidden ? null : absence.comment,
      needsCertificate: !hidden && missing.has(absence.id),
      certificateDocumentId: !hidden && (own || hrCan(actor, "rrhh:documents:view")) ? certificateId : null,
      source: record.personSource === "chome" ? "chome" : "talana",
      version: absence.version,
      can: absenceRights(actor, record, { certificateId, today }),
    } satisfies AbsenceView
  })
}
