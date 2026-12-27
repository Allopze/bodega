/**
 * De una fila de Talana a los valores que guarda Chome (`docs/rrhh/contrato.md`, § 5). Puro.
 *
 * Los días se cuentan en Chome. Si no calzan con los de Talana manda Talana, porque así los descontó del saldo, y
 * queda dicho para que RR. HH. lo mire.
 */
import { createHash } from "node:crypto"
import { z } from "zod"
import { countAbsenceDays } from "@/lib/hr/days"
import type {
  AbsenceStatus, AbsenceType, AbsenceUnit, HalfDayPart, HrContractStatus, HrContractType, LegalKind, VacationBucket,
} from "@/lib/hr/types"
import { textKey } from "../mapping"
import type { TalanaHrAbsence, TalanaHrContract, TalanaHrPerson, TalanaHrVacation } from "./hr-client"

export type ContactMode = "masked" | "real"

/** Huella de un valor o de una fila: dice si cambió sin guardar el dato otra vez. */
export function fingerprintOf(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32)
}

/* ── Contacto ─────────────────────────────────────────────────────────────── */

const DOTS = "•••"

export interface PersonValues {
  personalEmail: string | null
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
  birthDate: string | null
  nationality: string | null
  seniorityOn: string | null
  priorYears: number | null
}

export type PersonField = keyof PersonValues
export const PERSON_FIELDS = [
  "personalEmail", "mobile", "phone", "address", "commune", "birthDate", "nationality", "seniorityOn", "priorYears",
] as const satisfies readonly PersonField[]

function maskPhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "")
  const prefix = digits.startsWith("+569") ? "+569" : digits.startsWith("+56") ? "+56" : ""
  return digits.length - prefix.length > 4 ? `${prefix}••••${digits.slice(-4)}` : "••••"
}

/** Conserva la forma para poder revisar la pantalla, no para reconocer a la persona. Lo que no es contacto queda igual. */
export function maskContact<F extends PersonField>(field: F, value: PersonValues[F]): PersonValues[F] {
  if (typeof value !== "string") return value
  const masked = field === "personalEmail" ? `${value.slice(0, 1)}${DOTS}${value.slice(value.lastIndexOf("@"))}`
    : field === "mobile" || field === "phone" ? maskPhone(value)
    : field === "address" ? `${value.slice(0, 1)}${DOTS}`
    : field === "birthDate" ? `${value.slice(0, 4)}-01-01`
    : value
  return masked as PersonValues[F]
}

/** Años completos con otros empleadores. Cero meses no dice nada: Talana lo trae hasta en quien tiene días progresivos. */
function priorYears(months: number | null): number | null {
  return months && months > 0 ? Math.min(10, Math.floor(months / 12)) : null
}

/** Siempre los valores reales: enmascararlos es de quien los guarda. `contract` es el contrato activo. */
export function mapPerson(person: TalanaHrPerson, contract: TalanaHrContract): PersonValues {
  const email = person.personalEmail?.toLowerCase() ?? null
  return {
    // Un «no tiene» escrito donde va el correo impediría guardar la ficha.
    personalEmail: email && z.email().safeParse(email).success ? email : null,
    mobile: person.mobile,
    phone: person.phone,
    address: person.address,
    commune: person.commune,
    birthDate: person.birthDate,
    nationality: person.nationality,
    seniorityOn: contract.seniorityOn ?? contract.hiredOn ?? contract.startsOn,
    priorYears: priorYears(contract.priorMonths),
  }
}

/* ── Contratos ────────────────────────────────────────────────────────────── */

export interface ContractValues {
  kind: "contrato" | "anexo"
  contractType: HrContractType
  status: HrContractStatus
  positionLabel: string | null
  worksiteId: string | null
  costCenterLabel: string | null
  employerName: string | null
  scheduleLabel: string | null
  hiredOn: string | null
  startsOn: string | null
  endsOn: string | null
}

export function mapContract(contract: TalanaHrContract, worksiteIdFor: (costCenter: string | null) => string | null): ContractValues {
  const type = textKey(contract.typeName)
  return {
    kind: contract.kind,
    contractType: type === "INDEFINIDO" ? "indefinido" : type === "PLAZO FIJO" ? "plazo_fijo" : "otro",
    status: contract.active ? "vigente" : contract.finiquitado ? "finiquitado" : "terminado",
    positionLabel: contract.position,
    worksiteId: worksiteIdFor(contract.costCenterName),
    costCenterLabel: contract.costCenterName,
    employerName: contract.employerName,
    scheduleLabel: contract.scheduleName,
    hiredOn: contract.hiredOn,
    startsOn: contract.startsOn,
    endsOn: contract.endsOn,
  }
}

/* ── Vacaciones y ausencias ───────────────────────────────────────────────── */

/** Lo que identifica a una ausencia y cuenta para comparar. */
export interface AbsenceValues {
  type: AbsenceType
  legalKind: LegalKind | null
  vacationBucket: VacationBucket | null
  startsOn: string
  endsOn: string
  unit: AbsenceUnit
  halfDayPart: HalfDayPart | null
  businessDays: number
  calendarDays: number
  status: Extract<AbsenceStatus, "aprobada" | "rechazada">
  sourceReason: string | null
}

export interface MappedAbsence {
  /** `vac:<n>` o `aus:<n>`: son dos numeraciones. */
  externalId: string
  values: AbsenceValues
  fingerprint: string
  /** Cuándo se pidió y se resolvió, si Talana lo dice. No cuenta como cambio. */
  requestedAt: string | null
  decidedAt: string | null
  /** Los días de Chome y los de Talana, cuando no calzan. */
  mismatch: { chome: number; talana: number } | null
}

export type AbsenceProblem = "tipo_desconocido" | "estado_desconocido"

const BUCKETS: Record<string, VacationBucket> = { NORMALES: "normal", PROGRESIVOS: "progresivo" }

const TYPES: Record<string, AbsenceType> = {
  "LICENCIA MEDICA": "licencia_medica",
  "LICENCIA MATERNAL": "licencia_maternal",
  "PERMISO CON GOCE": "permiso_con_goce",
  "PERMISO SIN GOCE": "permiso_sin_goce",
}

const REASONS: Record<string, LegalKind> = {
  DIASADMINISTRATIVOS: "administrativo",
  // Así, mal escrito, está en Talana.
  EXAMANESPREVENTIVOS: "examenes_preventivos",
  EXAMENESPREVENTIVOS: "examenes_preventivos",
  MUERTEFAMILIAR: "muerte_familiar",
  MATRIMONIOUNIONCIVIL: "matrimonio",
  NACIMIENTODELHIJO: "nacimiento",
  POSTNATAL: "salud",
  PATOLOGIADELEMBARAZO: "salud",
}

/** Los motivos se agregan en Talana sin avisar: uno nuevo que huela a salud se guarda sin su nombre. */
const HEALTH_WORDS = /EMBARAZ|NATAL|PATOLOG|ENFERM|MEDIC|SALUD|HOSPITAL|CIRUG|OPERACION|ACCIDENT|LACTANCIA|PSIC|DENT[AI]|TERAPIA|TRATAMIENTO|VACUNA|COVID/

const reasonKey = (value: string | null) => textKey(value).replaceAll(" ", "")

function permitReason(absence: TalanaHrAbsence): { legalKind: LegalKind; sourceReason: string | null } {
  const legalKind = REASONS[reasonKey(absence.reasonCode)] ?? REASONS[reasonKey(absence.reasonName)]
  if (legalKind) return { legalKind, sourceReason: null }
  const name = absence.reasonName ?? absence.reasonCode?.replaceAll("_", " ") ?? null
  return HEALTH_WORDS.test(textKey(`${absence.reasonCode ?? ""} ${name ?? ""}`))
    ? { legalKind: "salud", sourceReason: null }
    : { legalKind: "otro", sourceReason: name }
}

type Span = Pick<TalanaHrVacation, "startsOn" | "endsOn" | "days" | "halfDay">

function mapUnit(span: Span, byHours: boolean): AbsenceUnit {
  // Medio día y horas son de un solo día; Talana no impide marcarlos en varios.
  if (span.startsOn !== span.endsOn) return "dias"
  return span.halfDay ? "medio_dia" : byHours && span.days === 0 ? "horas" : "dias"
}

/** En Talana un medio día es `numeroDias` 1 con la marca aparte. */
const talanaDays = (span: Span) => (span.halfDay ? span.days / 2 : span.days)

function finish(prefix: "vac" | "aus", source: TalanaHrVacation | TalanaHrAbsence, values: AbsenceValues, mismatch: MappedAbsence["mismatch"]): MappedAbsence {
  return {
    externalId: `${prefix}:${source.id}`, values, fingerprint: fingerprintOf(values),
    requestedAt: source.requestedAt, decidedAt: source.decidedAt, mismatch,
  }
}

export function mapVacation(vacation: TalanaHrVacation): MappedAbsence | AbsenceProblem {
  const vacationBucket = BUCKETS[textKey(vacation.bucketName)]
  if (!vacationBucket) return "tipo_desconocido"
  const unit = mapUnit(vacation, false)
  const span = { startsOn: vacation.startsOn, endsOn: vacation.endsOn, unit }
  const counted = countAbsenceDays(span)
  const talana = talanaDays(vacation)
  return finish("vac", vacation, {
    ...span, type: "vacaciones", legalKind: null, vacationBucket, halfDayPart: null,
    businessDays: talana, calendarDays: counted.calendarDays, status: "aprobada", sourceReason: null,
  }, counted.businessDays === talana ? null : { chome: counted.businessDays, talana })
}

export function mapAbsence(absence: TalanaHrAbsence): MappedAbsence | AbsenceProblem {
  const type = TYPES[textKey(absence.typeName)]
  if (!type) return "tipo_desconocido"
  if (absence.approved === null) return "estado_desconocido"
  const isPermit = type === "permiso_con_goce" || type === "permiso_sin_goce"
  const unit = mapUnit(absence, isPermit)
  const span = { startsOn: absence.startsOn, endsOn: absence.endsOn, unit }
  const counted = countAbsenceDays(span)
  const talana = talanaDays(absence)
  // Talana cuenta unas en días corridos y otras en hábiles: es diferencia sólo si no calza con ninguna de las dos.
  const matches = talana === counted.businessDays || talana === counted.calendarDays
  return finish("aus", absence, {
    ...span,
    type,
    ...(isPermit ? permitReason(absence) : { legalKind: null, sourceReason: null }),
    vacationBucket: null,
    halfDayPart: unit !== "medio_dia" ? null : absence.dayPart === "M" ? "manana" : absence.dayPart === "T" ? "tarde" : null,
    businessDays: matches || !isPermit ? counted.businessDays : talana,
    calendarDays: matches || isPermit ? counted.calendarDays : Math.max(1, Math.round(talana)),
    status: absence.approved ? "aprobada" : "rechazada",
  }, matches ? null : { chome: isPermit ? counted.businessDays : counted.calendarDays, talana })
}
