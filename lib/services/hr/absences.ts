/**
 * Ausencias: pedir, registrar, resolver, anular y cambiar fechas (`docs/rrhh/contrato.md`, § 3).
 * Todo devuelve `AbsenceView`, ya filtrado por lo que la sesión puede ver. Las consultas están en
 * `absence-queries.ts` y la vista con sus permisos en `absence-view.ts`.
 */
import { and, eq, gte, inArray, lte, ne } from "drizzle-orm"
import type { z } from "zod"
import { db, type Tx } from "@/db"
import { hrAbsences, hrPeople, hrVacationEntries, workers } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { roundDays } from "@/lib/hr/balance"
import { absenceLabel, isHealthAbsence, isReservedAbsence, isStatutoryKind, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { absencesOverlap, calendarDaysBetween, countAbsenceDays, legalKindEndsOn, spanOf } from "@/lib/hr/days"
import { absencePeriod, daysText } from "@/lib/hr/format"
import {
  cancelAbsenceSchema, changeAbsenceDatesSchema, decideAbsenceSchema, previewAbsenceDatesSchema, registerAbsenceSchema, requestAbsenceSchema,
  type CancelAbsenceInput, type ChangeAbsenceDatesInput, type DecideAbsenceInput, type PreviewAbsenceDatesInput, type RegisterAbsenceInput,
  type RequestAbsenceInput,
} from "@/lib/hr/schemas"
import type {
  AbsenceDays, AbsencePreview, AbsenceSpan, AbsenceType, AbsenceView, HrActor, LegalKind, VacationBucket,
} from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { notifyManyUser } from "@/lib/services/notification-create"
import { addDaysToPlainDate, addMonths, formatDate, todayInChile } from "@/lib/utils"
import { isCivilDate } from "@/lib/validation/dates"
import {
  assertNotSelf, getWorksiteAbsenceApproverIds, HR_NOT_FOUND, HrError, hrCan, type HrClient,
} from "./actor"
import { activeAccountIds, getAbsence, OWN_ABSENCE_MESSAGE } from "./absence-queries"
import { absenceRights, canViewAbsence, isHealthRecord, selectAbsences, toAbsenceViews, type AbsenceRecord } from "./absence-view"
import { absenceNoun, absenceWhen, managerAccount, notifyAbsenceRequested, resolveApprover } from "./approvals"
import { getVacationBalance, loadPreviousContractCheck } from "./balances"
import { moveCertificate } from "./documents"
import { enqueueTalanaOutbox } from "./talana-outbox"

export * from "./absence-queries"

const TALANA_MESSAGE = "Las ausencias de esta persona todavía se registran en Talana."
const GONE_MESSAGE = "Esta persona ya no trabaja en la empresa."
const NO_WORKER_MESSAGE = "Tu cuenta no está vinculada a una ficha de trabajador. Pídele a Recursos Humanos que la vincule."
const STATUTORY_REJECT_MESSAGE = "Este permiso lo da la ley y no se rechaza. Si fue un error, anúlalo con el motivo."

/** Las que ocupan fechas. */
const LIVE = ["solicitada", "aprobada"]

/** Cómo se nombra en un aviso, sin decir de qué es una reservada (`absenceNoun`). */
const TO_PERSON = { vacaciones: "tus vacaciones", "un permiso": "tu permiso", "una ausencia": "una ausencia tuya" }
const TO_OTHERS = { vacaciones: "las vacaciones", "un permiso": "un permiso", "una ausencia": "una ausencia" }
const nameOf = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`

interface Draft extends Required<AbsenceSpan> {
  type: AbsenceType
  legalKind: LegalKind | null
  vacationBucket: VacationBucket | null
  comment: string | null
}

interface Person {
  workerId: string
  worksiteId: string
  isActive: boolean
  source: string
  managerWorkerId: string | null
  managerUserId: string | null
}

type Problem = { message: string; code: HrError["code"] }

interface Evaluation {
  days: AbsenceDays
  balanceBefore: number | null
  balanceAfter: number | null
  balanceMissing: boolean
  errors: Problem[]
  notices: string[]
}

const isLicense = (type: string) => type === "licencia_medica" || type === "licencia_maternal"
const invalid = (message: string): Problem => ({ message, code: "invalid" })
const conflict = (message: string): Problem => ({ message, code: "conflict" })
const newId = () => `hrabs-${nanoid()}`

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new HrError(parsed.error.issues[0]!.message)
  return parsed.data
}

/** Con `lock`, la fila de la persona queda bloqueada: antes de leer saldo o choques, siempre. */
async function loadPerson(client: HrClient, workerId: string, options: { lock?: boolean } = {}): Promise<Person> {
  const query = client.select().from(hrPeople).where(eq(hrPeople.workerId, workerId))
  const [person] = await (options.lock ? query.for("update") : query)
  const [worker] = await client.select({ worksiteId: workers.worksiteId, isActive: workers.isActive }).from(workers).where(eq(workers.id, workerId))
  if (!person || !worker) throw new HrError(HR_NOT_FOUND, "not_found")
  return { ...person, ...worker, source: person.absencesSource }
}

/** En los permisos de ley el servidor fija goce, unidad y último día: no se mira lo que mandó el teléfono. */
function applyLegalRules(input: RequestAbsenceInput): RequestAbsenceInput {
  const kind = input.legalKind
  if (!kind || !isStatutoryKind(kind)) return input
  const rule = LEGAL_KIND_RULES[kind]
  const base = { ...input, type: "permiso_con_goce" as const, startTime: undefined, endTime: undefined }
  if (rule.length?.counting === "medio_dia") return { ...base, unit: "medio_dia", endsOn: input.startsOn }
  const days = { ...base, unit: "dias" as const, halfDayPart: undefined }
  if (rule.splittable || typeof input.startsOn !== "string" || !isCivilDate(input.startsOn)) return days
  return { ...days, endsOn: legalKindEndsOn(kind, input.startsOn) ?? input.endsOn }
}

function toDraft(data: z.output<typeof requestAbsenceSchema> | z.output<typeof registerAbsenceSchema>): Draft {
  return {
    type: data.type,
    legalKind: data.legalKind ?? null,
    vacationBucket: data.type === "vacaciones" ? data.bucket : null,
    startsOn: data.startsOn,
    endsOn: data.endsOn,
    unit: data.unit,
    halfDayPart: data.unit === "medio_dia" ? data.halfDayPart ?? null : null,
    startTime: data.unit === "horas" ? data.startTime ?? null : null,
    endTime: data.unit === "horas" ? data.endTime ?? null : null,
    comment: data.comment ?? null,
  }
}

/** Las ausencias vivas de la persona que chocan con ésta, por fecha. */
async function findClashes(
  client: HrClient, workerId: string, span: AbsenceSpan, options: { statuses: string[]; exceptId?: string },
) {
  const rows = await client.select().from(hrAbsences).where(and(
    eq(hrAbsences.workerId, workerId),
    inArray(hrAbsences.status, options.statuses),
    options.exceptId ? ne(hrAbsences.id, options.exceptId) : undefined,
    lte(hrAbsences.startsOn, span.endsOn),
    gte(hrAbsences.endsOn, span.startsOn),
  )).orderBy(hrAbsences.startsOn)
  return rows.filter((row) => absencesOverlap(span, spanOf(row)))
}

/** La misma, ya guardada por esta cuenta: se reenvió porque la respuesta no llegó. */
async function findRepeated(client: HrClient, actor: HrActor, workerId: string, draft: Draft): Promise<string | null> {
  const rows = await client.select().from(hrAbsences).where(and(
    eq(hrAbsences.workerId, workerId), eq(hrAbsences.requestedByUserId, actor.userId), inArray(hrAbsences.status, LIVE),
    eq(hrAbsences.startsOn, draft.startsOn), eq(hrAbsences.endsOn, draft.endsOn),
  ))
  const columns = Object.keys(draft) as Array<keyof Draft>
  return rows.find((row) => columns.every((column) => row[column] === draft[column]))?.id ?? null
}

/**
 * Las comprobaciones de una ausencia nueva. La usan la vista previa y la escritura: no pueden decir cosas distintas.
 * `replacing` es la aprobada a la que se le cambian las fechas: no choca consigo misma y sus días vuelven al saldo.
 */
async function evaluate(
  client: HrClient, actor: HrActor, person: Person, draft: Draft, mode: "request" | "register", replacing?: AbsenceRecord,
): Promise<Evaluation> {
  const errors: Problem[] = []
  const notices: string[] = []
  const none = { businessDays: 0, calendarDays: 0, returnsOn: draft.startsOn }
  const result = (days: AbsenceDays, balance?: { before: number | null; after: number | null; missing: boolean }): Evaluation => ({
    days, errors, notices,
    balanceBefore: balance?.before ?? null, balanceAfter: balance?.after ?? null, balanceMissing: balance?.missing ?? false,
  })
  const own = person.workerId === actor.workerId
  const today = todayInChile()

  if (person.source !== "chome") errors.push(conflict(TALANA_MESSAGE))
  if (!person.isActive) errors.push(conflict(GONE_MESSAGE))

  if (mode === "request") {
    if (draft.legalKind && !LEGAL_KIND_RULES[draft.legalKind].selectable) errors.push(invalid("Ese motivo no se puede pedir desde aquí."))
    const statutory = isStatutoryKind(draft.legalKind)
    if (draft.startsOn < (statutory ? addDaysToPlainDate(today, -30) : today)) {
      errors.push(invalid(statutory ? "Un permiso de ley se puede pedir hasta 30 días después." : "El primer día no puede ser anterior a hoy."))
    }
  } else if (replacing?.absence.startsOn === draft.startsOn && replacing.absence.endsOn === draft.endsOn) {
    errors.push(invalid("Elige otras fechas: son las mismas que ya tiene."))
  } else if (draft.startsOn !== replacing?.absence.startsOn && draft.startsOn < addMonths(today, -12)) {
    errors.push(invalid("Se registran fechas de hasta un año atrás."))
  }
  if (draft.endsOn > addMonths(today, 18)) {
    errors.push(invalid("No se puede a más de 18 meses."))
    return result(none)
  }
  if (isLicense(draft.type) && draft.unit !== "dias") errors.push(invalid("Una licencia es por días completos."))

  const days = countAbsenceDays(draft)
  if (draft.unit === "medio_dia" && days.businessDays === 0) errors.push(invalid("Ese día no es hábil: elige otro."))
  if (draft.type === "vacaciones" && draft.unit === "dias" && days.businessDays === 0) {
    errors.push(invalid("En esas fechas no hay ningún día hábil."))
  }

  const seesKind = own || hrCan(actor, "rrhh:health:view")
  const byLaw = isLicense(draft.type) || isStatutoryKind(draft.legalKind)
  for (const clash of await findClashes(client, person.workerId, draft, { statuses: LIVE, exceptId: replacing?.absence.id })) {
    const type = clash.type as AbsenceType
    const period = absencePeriod(spanOf(clash))
    if (byLaw && type === "vacaciones" && clash.status === "solicitada" && mode === "register") {
      notices.push(`Hay vacaciones pedidas sin resolver en esas fechas (${period}).`)
      continue
    }
    if (byLaw && type === "vacaciones" && clash.status === "aprobada") {
      errors.push(conflict(isLicense(draft.type) ? `La licencia suspende las vacaciones aprobadas (${period}): primero acórtalas o anúlalas.`
        : mode === "register" ? `Ya tiene vacaciones aprobadas en esas fechas (${period}): para registrar este permiso, primero acórtalas o anúlalas.`
        : `Ya tienes vacaciones aprobadas en esas fechas (${period}). Pídele a Recursos Humanos que las acorte para tomar este permiso.`))
    } else {
      const legalKind = clash.legalKind as LegalKind | null
      // De una reservada que no puede saber, ni el nombre: «una ausencia».
      const label = !seesKind && isReservedAbsence({ type, legalKind })
        ? "" : `${absenceLabel({ type, legalKind, vacationBucket: clash.vacationBucket })}, `
      const state = clash.status === "aprobada" ? "aprobada" : "sin resolver"
      errors.push(conflict(`Ya ${own ? "tienes" : "tiene"} una ausencia ${state} en esas fechas (${label}${period}).`))
    }
    break
  }

  const rule = draft.legalKind ? LEGAL_KIND_RULES[draft.legalKind] : null
  if (mode === "request" && rule?.splittable && rule.length && rule.length.counting !== "medio_dia") {
    const reach = rule.splittable.withinDays - 1
    const pieces = await client.select({ businessDays: hrAbsences.businessDays }).from(hrAbsences).where(and(
      eq(hrAbsences.workerId, person.workerId), eq(hrAbsences.legalKind, draft.legalKind!),
      inArray(hrAbsences.status, LIVE),
      gte(hrAbsences.startsOn, addDaysToPlainDate(draft.startsOn, -reach)), lte(hrAbsences.startsOn, addDaysToPlainDate(draft.startsOn, reach)),
    ))
    const used = pieces.reduce((sum, piece) => sum + piece.businessDays, 0)
    if (used + days.businessDays > rule.length.count) {
      errors.push(invalid(`Este permiso son ${rule.length.count} días hábiles dentro de ${rule.splittable.withinDays} días` +
        `${used > 0 ? ` y ya llevas ${daysText(used)}` : ""}.`))
    }
  }
  if (mode === "request" && rule?.noticeDays && draft.startsOn >= today && calendarDaysBetween(today, draft.startsOn) - 1 < rule.noticeDays) {
    notices.push(`La ley pide avisar con ${rule.noticeDays} días de anticipación.`)
  }

  if (draft.type !== "vacaciones") return result(days)
  const balance = await getVacationBalance(person.workerId, { asOf: draft.startsOn, client })
  if (!balance.known) {
    notices.push(mode === "request"
      ? "Falta tu saldo inicial de vacaciones: la solicitud la resuelve Recursos Humanos."
      : "A esta persona le falta el saldo inicial de vacaciones.")
    return result(days, { before: null, after: null, missing: true })
  }
  const isPrevious = await loadPreviousContractCheck(client, person.workerId)
  if (isPrevious(draft)) {
    notices.push("Son de antes de su contrato actual: no se descuentan de su saldo.")
    return result(days)
  }
  const cost = (absence: { vacationBucket: string | null; startsOn: string; businessDays: number }) =>
    (absence.vacationBucket !== draft.vacationBucket || isPrevious(absence) ? 0 : absence.businessDays)
  const waiting = await client.select().from(hrAbsences).where(and(eq(hrAbsences.workerId, person.workerId), eq(hrAbsences.status, "solicitada")))
  const available = draft.vacationBucket === "progresivo" ? balance.progressive.available : balance.normal.available
  const before = roundDays(available - waiting.reduce((sum, row) => sum + cost(row), 0) + (replacing ? cost(replacing.absence) : 0))
  const after = roundDays(before - days.businessDays)
  if (after < 0) {
    notices.push(mode === "request"
      ? `El saldo quedaría en ${daysText(after)}: la solicitud la resuelve Recursos Humanos.`
      : `El saldo quedará en ${daysText(after)}.`)
  }
  return result(days, { before, after, missing: false })
}

function throwFirst({ errors }: Evaluation) {
  if (errors[0]) throw new HrError(errors[0].message, errors[0].code)
}

function toPreview(evaluation: Evaluation, approver: AbsencePreview["approver"]): AbsencePreview {
  return {
    ...evaluation.days,
    balanceBefore: evaluation.balanceBefore,
    balanceAfter: evaluation.balanceAfter,
    approver,
    errors: evaluation.errors.map((problem) => problem.message),
    notices: evaluation.notices,
  }
}

const HR_APPROVER = { level: "rrhh" as const, name: "Recursos Humanos" }

/** La vista previa nunca lanza por un dato del formulario: lo devuelve para mostrarlo mientras se elige. */
function emptyPreview(errors: string[], startsOn: unknown): AbsencePreview {
  return {
    businessDays: 0, calendarDays: 0, returnsOn: typeof startsOn === "string" ? startsOn : "",
    balanceBefore: null, balanceAfter: null, approver: HR_APPROVER, errors, notices: [],
  }
}

function requireSelf(actor: HrActor): string {
  if (!hrCan(actor, "rrhh:self:use")) throw new HrError("No tienes permiso para pedir ausencias.", "forbidden")
  if (!actor.workerId) throw new HrError(NO_WORKER_MESSAGE, "forbidden")
  return actor.workerId
}

/** Días, saldo proyectado, quién resuelve y avisos, sin guardar nada. */
export async function previewAbsence(actor: HrActor, input: RequestAbsenceInput): Promise<AbsencePreview> {
  const workerId = requireSelf(actor)
  const parsed = requestAbsenceSchema.safeParse(applyLegalRules(input))
  if (!parsed.success) return emptyPreview(parsed.error.issues.map((issue) => issue.message), input.startsOn)
  const draft = toDraft(parsed.data)
  const evaluation = await evaluate(db, actor, await loadPerson(db, workerId), draft, "request")
  const approver = await resolveApprover(db, {
    workerId, legalKind: draft.legalKind, balanceAfter: evaluation.balanceAfter,
    balanceMissing: evaluation.balanceMissing, requesterUserIds: [actor.userId],
  })
  return toPreview(evaluation, { level: approver.level, name: approver.name })
}

/** Datos que sí van a la auditoría: de una ausencia reservada, sólo fechas y estado. */
function auditState(
  absence: { type: string; legalKind: string | null; status: string; startsOn: string; endsOn: string },
): Record<string, unknown> {
  const state = { status: absence.status, startsOn: absence.startsOn, endsOn: absence.endsOn }
  const reserved = isReservedAbsence({ type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null })
  return reserved ? state : { ...state, type: absence.type, legalKind: absence.legalKind }
}

export async function requestAbsence(actor: HrActor, input: RequestAbsenceInput): Promise<AbsenceView> {
  const workerId = requireSelf(actor)
  const draft = toDraft(parse(requestAbsenceSchema, applyLegalRules(input)))
  const id = await db.transaction(async (tx) => {
    const person = await loadPerson(tx, workerId, { lock: true })
    const repeated = await findRepeated(tx, actor, workerId, draft)
    if (repeated) return repeated
    const evaluation = await evaluate(tx, actor, person, draft, "request")
    throwFirst(evaluation)
    const approver = await resolveApprover(tx, {
      workerId, legalKind: draft.legalKind, balanceAfter: evaluation.balanceAfter,
      balanceMissing: evaluation.balanceMissing, requesterUserIds: [actor.userId],
    })
    const row = {
      ...draft, id: newId(), workerId, status: "solicitada", source: "chome",
      businessDays: evaluation.days.businessDays, calendarDays: evaluation.days.calendarDays,
      approverLevel: approver.level, approverUserId: approver.userId,
      requestedByUserId: actor.userId, requestedAt: new Date().toISOString(),
    }
    await tx.insert(hrAbsences).values(row)
    await recordAudit({
      userId: actor.userId, action: "create", entityType: "hr_absence", entityId: row.id, worksiteId: person.worksiteId, newState: auditState(row),
    }, tx)
    return row.id
  })
  await notifyAbsenceRequested(id)
  return getAbsence(actor, id)
}

/** Comprueba quién puede registrar y deja el formulario como lo exige la ley. */
function registerDraft(actor: HrActor, data: z.output<typeof registerAbsenceSchema>): Draft {
  assertNotSelf(actor, data.workerId, OWN_ABSENCE_MESSAGE)
  if (isHealthAbsence(data) && !hrCan(actor, "rrhh:health:view")) {
    throw new HrError("No tienes permiso para registrar ausencias de salud.", "forbidden")
  }
  const draft = toDraft(data)
  return isStatutoryKind(draft.legalKind) ? { ...draft, type: "permiso_con_goce" } : draft
}

function requireManage(actor: HrActor) {
  if (!hrCan(actor, "rrhh:absences:manage")) throw new HrError("Sólo Recursos Humanos puede hacer esto.", "forbidden")
}

export async function previewRegisteredAbsence(actor: HrActor, input: RegisterAbsenceInput): Promise<AbsencePreview> {
  requireManage(actor)
  const parsed = registerAbsenceSchema.safeParse(input)
  if (!parsed.success) return emptyPreview(parsed.error.issues.map((issue) => issue.message), input.startsOn)
  const draft = registerDraft(actor, parsed.data)
  return toPreview(await evaluate(db, actor, await loadPerson(db, parsed.data.workerId), draft, "register"), HR_APPROVER)
}

/** Inserta una ausencia ya aprobada, con su envío a Talana y su registro. */
async function insertApproved(
  tx: Tx, actor: HrActor, person: Person, draft: Draft, days: AbsenceDays, replacesAbsenceId: string | null,
): Promise<string> {
  const now = new Date().toISOString()
  const isPrevious = await loadPreviousContractCheck(tx, person.workerId)
  const row = {
    ...draft, id: newId(), workerId: person.workerId, status: "aprobada", source: "chome",
    businessDays: days.businessDays, calendarDays: days.calendarDays, replacesAbsenceId, inOpening: isPrevious(draft),
    requestedByUserId: actor.userId, requestedAt: now, decidedByUserId: actor.userId, decidedAt: now,
  }
  await tx.insert(hrAbsences).values(row)
  await enqueueTalanaOutbox(tx, { absenceId: row.id, operation: "crear" })
  await recordAudit({
    userId: actor.userId, action: "create", entityType: "hr_absence", entityId: row.id, worksiteId: person.worksiteId, newState: auditState(row),
  }, tx)
  return row.id
}

/** RR. HH. a nombre de alguien: queda aprobada. */
export async function registerAbsence(actor: HrActor, input: RegisterAbsenceInput): Promise<AbsenceView> {
  requireManage(actor)
  const data = parse(registerAbsenceSchema, input)
  const draft = registerDraft(actor, data)
  const id = await db.transaction(async (tx) => {
    const person = await loadPerson(tx, data.workerId, { lock: true })
    const repeated = await findRepeated(tx, actor, data.workerId, draft)
    if (repeated) return repeated
    const evaluation = await evaluate(tx, actor, person, draft, "register")
    throwFirst(evaluation)
    return insertApproved(tx, actor, person, draft, evaluation.days, null)
  })
  const [record] = await selectAbsences().where(eq(hrAbsences.id, id))
  await notifyPerson(record!, { type: "hr_absence_registered", title: `Registraron ${TO_PERSON[absenceNoun(record!.absence)]}` })
  await notifyOthers(actor, record!, "hr_absence_registered", `${nameOf(record!)} estará ausente`)
  return getAbsence(actor, id)
}

type NoticeType = "hr_absence_approved" | "hr_absence_rejected" | "hr_absence_cancelled" | "hr_absence_registered" | "hr_certificate_missing"

function notice(record: AbsenceRecord, type: NoticeType, title: string, body: string, href: string) {
  return {
    type, title, body, entityType: "hr_absence", entityId: record.absence.id, entityHref: href,
    dedupeKey: `${type}:${record.absence.id}`,
  }
}

async function notifyPerson(
  record: AbsenceRecord, input: { type: NoticeType; title: string; reason?: string | null }, exceptUserId?: string,
) {
  const recipients = (await activeAccountIds(record.absence.workerId)).filter((id) => id !== exceptUserId)
  // El motivo de una ausencia de salud no sale en ningún aviso.
  const reason = input.reason && !isHealthRecord(record) ? `. ${input.reason}` : ""
  await notifyManyUser(recipients, notice(
    record, input.type, input.title, `${absenceWhen(record.absence)}${reason}`, `/mi/solicitudes/${record.absence.id}`,
  ))
}

/**
 * Quien organiza el turno se entera de lo que hizo otra persona: la jefatura directa y, si la había aprobado quien
 * administra la faena (`approvedBy`), también esa persona.
 */
async function notifyOthers(actor: HrActor, record: AbsenceRecord, type: NoticeType, title: string, approvedBy: string | null = null) {
  const { id, workerId } = record.absence
  const manager = (await managerAccount(db, record))?.userId
  const approver = approvedBy && (await getWorksiteAbsenceApproverIds(record.worksiteId)).includes(approvedBy) ? approvedBy : undefined
  const informed = [actor.userId, ...await activeAccountIds(workerId)]
  for (const userId of new Set([manager, approver])) {
    if (!userId || informed.includes(userId)) continue
    const href = userId === manager ? `/mi/equipo/${id}` : `/rrhh/ausencias/${id}`
    await notifyManyUser([userId], notice(record, type, title, absenceWhen(record.absence), href))
  }
}

/** Bloquea a la persona, relee la ausencia y aplica lo común a resolver, anular y cambiar fechas. */
async function lockAbsence(tx: Tx, actor: HrActor, absenceId: string, expectedVersion: number) {
  const [found] = await tx.select({ workerId: hrAbsences.workerId }).from(hrAbsences).where(eq(hrAbsences.id, absenceId))
  if (!found) throw new HrError(HR_NOT_FOUND, "not_found")
  const [locked] = await tx.select({ workerId: hrPeople.workerId }).from(hrPeople).where(eq(hrPeople.workerId, found.workerId)).for("update")
  if (!locked) throw new HrError(HR_NOT_FOUND, "not_found")
  const [record] = await selectAbsences(tx).where(eq(hrAbsences.id, absenceId))
  if (!record || !canViewAbsence(actor, record)) throw new HrError(HR_NOT_FOUND, "not_found")
  if (record.personSource !== "chome") throw new HrError(TALANA_MESSAGE, "conflict")
  if (record.absence.version !== expectedVersion) throw new HrError("Esta ausencia cambió mientras la mirabas. Revisa cómo quedó.", "conflict")
  return record
}

export async function decideAbsence(actor: HrActor, input: DecideAbsenceInput): Promise<AbsenceView> {
  const data = parse(decideAbsenceSchema, input)
  const approving = data.decision === "aprobar"
  const escalated = await db.transaction(async (tx) => {
    const record = await lockAbsence(tx, actor, data.absenceId, data.expectedVersion)
    const { absence } = record
    if (absence.status !== "solicitada") throw new HrError("Esta solicitud ya no está por resolver.", "conflict")
    if (!record.isActive) throw new HrError(GONE_MESSAGE, "conflict")
    assertNotSelf(actor, absence.workerId, "No puedes resolver tu propia solicitud.")
    const rights = absenceRights(actor, record)
    if (!rights.approve) throw new HrError("No te toca resolver esta solicitud.", "forbidden")
    if (!approving && !rights.reject) throw new HrError(STATUTORY_REJECT_MESSAGE, "conflict")
    const now = new Date().toISOString()
    const change = { version: absence.version + 1, updatedAt: now }
    const audit = { userId: actor.userId, entityType: "hr_absence", entityId: absence.id, worksiteId: record.worksiteId }
    const isPrevious = (await loadPreviousContractCheck(tx, absence.workerId))(absence)

    if (approving) {
      const [clash] = await findClashes(tx, absence.workerId, spanOf(absence), { statuses: ["aprobada"] })
      if (clash) throw new HrError(`Ya tiene una ausencia aprobada en esas fechas (${absencePeriod(spanOf(clash))}).`, "conflict")
      // Entre que se pidió y hoy el saldo pudo bajar: dejarlo negativo sólo lo decide RR. HH.
      if (absence.type === "vacaciones" && !isPrevious && !hrCan(actor, "rrhh:absences:manage")) {
        const balance = await getVacationBalance(absence.workerId, { asOf: absence.startsOn, client: tx })
        const available = absence.vacationBucket === "progresivo" ? balance.progressive.available : balance.normal.available
        if (!balance.known || roundDays(available - absence.businessDays) < 0) {
          await tx.update(hrAbsences).set({ ...change, approverLevel: "rrhh", approverUserId: null }).where(eq(hrAbsences.id, absence.id))
          await recordAudit({ ...audit, action: "update", oldState: { approverLevel: absence.approverLevel }, newState: { approverLevel: "rrhh" } }, tx)
          return true
        }
      }
    }

    const status = approving ? "aprobada" : "rechazada"
    await tx.update(hrAbsences).set({
      ...change, status, inOpening: approving && isPrevious, decidedByUserId: actor.userId, decidedAt: now, decisionReason: data.reason ?? null,
    }).where(eq(hrAbsences.id, absence.id))
    if (approving) await enqueueTalanaOutbox(tx, { absenceId: absence.id, operation: "crear" })
    await recordAudit({
      ...audit, action: "status_change", oldState: { status: absence.status }, newState: auditState({ ...absence, status }),
      reason: isHealthRecord(record) ? undefined : data.reason,
    }, tx)
    return false
  })

  // Fuera de la transacción: lanzar dentro desharía el paso a Recursos Humanos.
  if (escalated) {
    await notifyAbsenceRequested(data.absenceId)
    throw new HrError("Con esta aprobación el saldo quedaría negativo, así que la solicitud pasó a Recursos Humanos.", "conflict")
  }
  const [record] = await selectAbsences().where(eq(hrAbsences.id, data.absenceId))
  const noun = absenceNoun(record!.absence)
  const mine = noun === "una ausencia" ? "tu solicitud" : TO_PERSON[noun]
  await notifyPerson(record!, approving
    ? { type: "hr_absence_approved", title: `Aprobaron ${mine}` }
    : { type: "hr_absence_rejected", title: `Rechazaron ${mine}`, reason: data.reason })
  if (approving) await notifyOthers(actor, record!, "hr_absence_registered", `${nameOf(record!)} estará ausente`)
  return getAbsence(actor, data.absenceId)
}

/** Anula en la base. Los días que el saldo inicial ya traía descontados vuelven como ajuste, una sola vez. Los de un contrato anterior, no. */
async function voidAbsence(tx: Tx, actor: HrActor, record: AbsenceRecord, reason: string | null) {
  const { absence } = record
  const now = new Date().toISOString()
  await tx.update(hrAbsences).set({
    status: "anulada", cancelledByUserId: actor.userId, cancelledAt: now, cancelReason: reason,
    version: absence.version + 1, updatedAt: now,
  }).where(eq(hrAbsences.id, absence.id))
  if (absence.status === "aprobada") {
    const isPrevious = await loadPreviousContractCheck(tx, absence.workerId)
    if (absence.inOpening && absence.type === "vacaciones" && absence.businessDays > 0 && !isPrevious(absence)) {
      await tx.insert(hrVacationEntries).values({
        id: `hrvac-${nanoid()}`, workerId: absence.workerId, bucket: absence.vacationBucket!, kind: "ajuste",
        days: absence.businessDays, effectiveOn: todayInChile(), absenceId: absence.id, createdByUserId: actor.userId,
        reason: `Devolución por anular las vacaciones del ${formatDate(absence.startsOn)}`,
      })
    }
    await enqueueTalanaOutbox(tx, { absenceId: absence.id, operation: "anular" })
  }
  await recordAudit({
    userId: actor.userId, action: "cancel", entityType: "hr_absence", entityId: absence.id, worksiteId: record.worksiteId,
    oldState: { status: absence.status }, newState: auditState({ ...absence, status: "anulada" }),
    reason: isHealthRecord(record) ? undefined : reason ?? undefined,
  }, tx)
}

export async function cancelAbsence(actor: HrActor, input: CancelAbsenceInput): Promise<AbsenceView> {
  const data = parse(cancelAbsenceSchema, input)
  const before = await db.transaction(async (tx) => {
    const record = await lockAbsence(tx, actor, data.absenceId, data.expectedVersion)
    const { status, workerId } = record.absence
    if (status !== "solicitada" && status !== "aprobada") throw new HrError("Esta ausencia ya no se puede anular.", "conflict")
    if (!absenceRights(actor, record).cancel) {
      assertNotSelf(actor, workerId, "No puedes anular tu propia ausencia: pídelo a Recursos Humanos.")
      throw new HrError("Esta ausencia sólo la puede anular Recursos Humanos.", "forbidden")
    }
    const withdrawing = status === "solicitada" && workerId === actor.workerId
    if (!withdrawing && (data.reason ?? "").length < 3) throw new HrError("Escribe el motivo")
    await voidAbsence(tx, actor, record, data.reason ?? null)
    return record
  })

  const [record] = await selectAbsences().where(eq(hrAbsences.id, data.absenceId))
  const noun = absenceNoun(record!.absence)
  await notifyPerson(record!, { type: "hr_absence_cancelled", title: `Anularon ${TO_PERSON[noun]}`, reason: data.reason }, actor.userId)
  if (before.absence.status === "aprobada") {
    await notifyOthers(actor, record!, "hr_absence_cancelled", `Anularon ${TO_OTHERS[noun]} de ${nameOf(record!)}`, before.absence.decidedByUserId)
  }
  return getAbsence(actor, data.absenceId)
}

/** La misma ausencia con otras fechas, si esta sesión puede cambiarlas. */
function withDates(actor: HrActor, record: AbsenceRecord, { startsOn, endsOn }: { startsOn: string; endsOn: string }): Draft {
  const { absence } = record
  assertNotSelf(actor, absence.workerId, "Las fechas de tu propia ausencia las cambia otra persona de Recursos Humanos.")
  if (!absenceRights(actor, record).changeDates) {
    throw new HrError("Sólo se cambian las fechas de una ausencia aprobada y por días completos.", "forbidden")
  }
  return {
    type: absence.type as AbsenceType, legalKind: absence.legalKind as LegalKind | null, vacationBucket: absence.vacationBucket as VacationBucket | null,
    startsOn, endsOn, unit: "dias", halfDayPart: null, startTime: null, endTime: null, comment: absence.comment,
  }
}

/** Días y saldo con las fechas nuevas, antes de cambiarlas. */
export async function previewAbsenceDates(actor: HrActor, input: PreviewAbsenceDatesInput): Promise<AbsencePreview> {
  requireManage(actor)
  const parsed = previewAbsenceDatesSchema.safeParse(input)
  if (!parsed.success) return emptyPreview(parsed.error.issues.map((issue) => issue.message), input.startsOn)
  const [record] = await selectAbsences().where(eq(hrAbsences.id, parsed.data.absenceId))
  if (!record) throw new HrError(HR_NOT_FOUND, "not_found")
  const draft = withDates(actor, record, parsed.data)
  return toPreview(await evaluate(db, actor, await loadPerson(db, record.absence.workerId), draft, "register", record), HR_APPROVER)
}

/** Anula la aprobada y crea otra con las fechas nuevas. Devuelve la nueva. */
export async function changeAbsenceDates(actor: HrActor, input: ChangeAbsenceDatesInput): Promise<AbsenceView> {
  requireManage(actor)
  const data = parse(changeAbsenceDatesSchema, input)
  const { id, approvedBy } = await db.transaction(async (tx) => {
    const record = await lockAbsence(tx, actor, data.absenceId, data.expectedVersion)
    const { absence } = record
    const draft = withDates(actor, record, data)
    const person = await loadPerson(tx, absence.workerId)
    const evaluation = await evaluate(tx, actor, person, draft, "register", record)
    throwFirst(evaluation)
    await voidAbsence(tx, actor, record, data.reason)
    const nextId = await insertApproved(tx, actor, person, draft, evaluation.days, absence.id)
    await moveCertificate(tx, { fromAbsenceId: absence.id, toAbsenceId: nextId, actorUserId: actor.userId, worksiteId: record.worksiteId })
    return { id: nextId, approvedBy: absence.decidedByUserId }
  })

  const [record] = await selectAbsences().where(eq(hrAbsences.id, id))
  const noun = absenceNoun(record!.absence)
  await notifyPerson(record!, { type: "hr_absence_registered", title: `Cambiaron las fechas de ${TO_PERSON[noun]}` })
  await notifyOthers(actor, record!, "hr_absence_registered", `Cambiaron las fechas de ${TO_OTHERS[noun]} de ${nameOf(record!)}`, approvedBy)
  return getAbsence(actor, id)
}

/** Avisa a la persona que falta su certificado. */
export async function askForCertificate(actor: HrActor, absenceId: string): Promise<void> {
  requireManage(actor)
  const [record] = await selectAbsences().where(eq(hrAbsences.id, absenceId))
  if (!record) throw new HrError(HR_NOT_FOUND, "not_found")
  if (record.personSource !== "chome") throw new HrError(TALANA_MESSAGE, "conflict")
  const [view] = await toAbsenceViews(actor, [record])
  if (!view!.needsCertificate || record.absence.workerId === actor.workerId) {
    throw new HrError("Esta ausencia no tiene un certificado pendiente.", "conflict")
  }
  const recipients = await activeAccountIds(record.absence.workerId)
  if (recipients.length === 0) throw new HrError("Esta persona todavía no tiene cuenta: pídele el certificado directamente.", "conflict")
  await notifyManyUser(recipients, {
    ...notice(record, "hr_certificate_missing", "Falta el certificado de tu permiso",
      `Adjúntalo en tu solicitud del ${absencePeriod(view!)}.`, `/mi/solicitudes/${absenceId}`),
    // A lo más un aviso al día.
    dedupeKey: `hr_certificate_missing:${absenceId}:${todayInChile()}`,
  })
}
