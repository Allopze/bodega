/**
 * Lectura de Talana para Recursos Humanos: personas, contratos, vacaciones, ausencias, saldos y comprobantes.
 *
 * Talana entrega en las mismas respuestas sueldo, banco, AFP, isapre, grupo sanguíneo, alergias y enfermedades. Aquí
 * se copia campo por campo sólo lo que el módulo usa: lo demás no sale de esta función, ni siquiera en un error.
 * El motivo de una licencia puede ser un diagnóstico, así que no se lee nunca.
 */
import { isCivilDate } from "@/lib/validation/dates"
import { textKey } from "../mapping"
import {
  TALANA_API_BASE_URL, bool, canonicalRut, createTalanaTransport, int, isObject, str, timestamp,
  type Json, type TalanaClientOptions, type TalanaListResult,
} from "../talana-client"

/** Todo lo que hay en la cuenta: la empresa la usa desde después de esta fecha. */
const SINCE = "2010-01-01"
/** Los contratos vienen paginados sin que se pueda elegir el tamaño de página. */
const MAX_CONTRACT_PAGES = 60

export interface TalanaPersonRef { personId: number | null; rut: string | null }

export interface TalanaHrPerson {
  id: number
  /** Canónico; nulo si no es válido. */
  rut: string | null
  birthDate: string | null
  nationality: string | null
  personalEmail: string | null
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
}

export interface TalanaHrContract extends TalanaPersonRef {
  id: number
  kind: "contrato" | "anexo"
  typeName: string | null
  active: boolean
  finiquitado: boolean
  position: string | null
  employerName: string | null
  costCenterName: string | null
  scheduleName: string | null
  managerRut: string | null
  hiredOn: string | null
  startsOn: string | null
  endsOn: string | null
  seniorityOn: string | null
  priorMonths: number | null
}

interface TalanaHrSpan extends TalanaPersonRef {
  id: number
  startsOn: string
  endsOn: string
  /** `numeroDias` tal como viene: en un medio día cuenta 1. */
  days: number
  halfDay: boolean
  requestedAt: string | null
  decidedAt: string | null
}

export interface TalanaHrVacation extends TalanaHrSpan { bucketName: string | null }

export interface TalanaHrAbsence extends TalanaHrSpan {
  typeName: string | null
  /** Sólo de los permisos. */
  reasonCode: string | null
  reasonName: string | null
  /** M o T; sin medio día no significa nada. */
  dayPart: string | null
  /** Nulo si no viene ni aprobada ni rechazada. */
  approved: boolean | null
}

export interface TalanaHrBalance extends TalanaPersonRef {
  asOf: string
  normal: number
  progressive: number
}

/** Fila que no trae lo mínimo, o que no dice de quién es. Se sabe cuál es para no darla por desaparecida. */
export interface UnreadableRow extends TalanaPersonRef { id: number | null }

export interface TalanaHrList<T> extends TalanaListResult<T> { unreadable: UnreadableRow[] }

/* ── Lectura defensiva ────────────────────────────────────────────────────── */

/** Fecha civil que existe. También acepta día primero. */
function day(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  const dayFirst = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(text)
  const date = dayFirst ? `${dayFirst[3]}-${dayFirst[2]}-${dayFirst[1]}` : text.slice(0, 10)
  return isCivilDate(date) ? date : null
}

/** Un día sin hora se ancla a mediodía: a medianoche UTC en Chile todavía es el día anterior. */
function instant(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
    ? timestamp(`${value.trim()}T12:00:00Z`)
    : timestamp(value)
}

function decimal(value: unknown): number | null {
  const parsed = typeof value === "number" ? value
    : typeof value === "string" && /^-?\d+([.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN
  return Number.isFinite(parsed) ? parsed : null
}

/** Texto que Talana a veces manda como número (un teléfono, el número de una calle). */
function text(value: unknown, max: number): string | null {
  return str(typeof value === "number" ? String(value) : value, max)
}

/** Nombre de un catálogo de Talana, venga como texto o como objeto. Un número suelto es un id, no un nombre. */
function named(value: unknown, max: number): string | null {
  const name = str(isObject(value) ? value.nombre : value, max)
  return name && /^\d+$/.test(name) ? null : name
}

const validRut = (value: unknown): string | null => {
  const rut = canonicalRut(value)
  return rut?.valid ? rut.rut : null
}

const personRef = (raw: Json): TalanaPersonRef => {
  const person = isObject(raw.empleado) ? raw.empleado : isObject(raw.empleadoDetails) ? raw.empleadoDetails : null
  return { personId: int(person ? person.id : null) ?? int(raw.empleado), rut: validRut(person?.rut) }
}

const isOwned = ({ personId, rut }: TalanaPersonRef) => personId !== null || rut !== null

/** El detalle que rige hoy: el más reciente que ya partió. */
function currentDetail(details: unknown, today: string): Json {
  const rows = (Array.isArray(details) ? details : []).filter(isObject)
    .map((row) => ({ row, since: day(row.validoDesde) ?? "" }))
    .sort((a, b) => b.since.localeCompare(a.since))
  return (rows.find((item) => item.since <= today) ?? rows[0])?.row ?? {}
}

function address(detail: Json): string | null {
  const street = str(detail.direccionCalle, 200)
  if (!street) return null
  const apartment = text(detail.direccionDepartamento, 30)
  return [[street, text(detail.direccionNumero, 30)].filter(Boolean).join(" "), apartment && `depto. ${apartment}`].filter(Boolean).join(", ")
}

export function parseHrPerson(raw: unknown, today: string): TalanaHrPerson | null {
  if (!isObject(raw)) return null
  const id = int(raw.id)
  if (id === null) return null
  const detail = currentDetail(raw.detalles, today)
  return {
    id,
    rut: validRut(raw.rut),
    birthDate: day(raw.fechaNacimiento),
    nationality: named(raw.nacionalidad, 80),
    personalEmail: str(detail.emailPersonal, 200),
    mobile: text(detail.celular, 40),
    phone: text(detail.telefono, 40),
    address: address(detail),
    commune: named(detail.direccionComuna, 120),
  }
}

export function parseHrContract(raw: unknown): TalanaHrContract | null {
  if (!isObject(raw)) return null
  const id = int(raw.id)
  const person = personRef(raw)
  const active = bool(raw.activo)
  const finiquitado = bool(raw.finiquitado)
  if (id === null || !isOwned(person) || active === null || finiquitado === null) return null
  return {
    id,
    ...person,
    kind: textKey(str(raw.documentoEsContratoOAnexo)) === "ANEXO" ? "anexo" : "contrato",
    typeName: named(raw.tipoContratoDetails, 120),
    active,
    finiquitado,
    position: named(raw.cargo, 300),
    employerName: str(isObject(raw.empleadorRazonSocial) ? raw.empleadorRazonSocial.razonSocial : null, 200),
    costCenterName: named(raw.centroCosto, 200),
    scheduleName: named(raw.jornada, 120),
    managerRut: validRut(isObject(raw.jefe) ? raw.jefe.rut : null),
    hiredOn: day(raw.fechaContratacion),
    startsOn: day(raw.desde),
    endsOn: day(raw.hasta),
    seniorityOn: day(raw.vacacionesReconocidoDesde),
    priorMonths: decimal(raw.mesesImponiblesreconocidos),
  }
}

/** Lo común a vacaciones y ausencias. Sin id, persona, fechas o días no hay nada que guardar. */
function parseSpan(raw: Json, from: string, to: string): TalanaHrSpan | null {
  const id = int(raw.id)
  const person = personRef(raw)
  const startsOn = day(raw[from])
  const endsOn = day(raw[to])
  const days = decimal(raw.numeroDias)
  if (id === null || !isOwned(person) || !startsOn || !endsOn || endsOn < startsOn || days === null || days < 0) return null
  return {
    id, ...person, startsOn, endsOn, days, halfDay: bool(raw.mediosDias) === true,
    requestedAt: instant(raw.fechaCreacion), decidedAt: instant(raw.fechaAprobacion),
  }
}

export function parseHrVacation(raw: unknown): TalanaHrVacation | null {
  const span = isObject(raw) ? parseSpan(raw, "vacacionesDesde", "vacacionesHasta") : null
  return span && { ...span, bucketName: str((raw as Json).tipoVacaciones, 60) }
}

export function parseHrAbsence(raw: unknown): TalanaHrAbsence | null {
  if (!isObject(raw)) return null
  const span = parseSpan(raw, "fechaDesde", "fechaHasta")
  if (!span) return null
  const typeName = str(raw.tipoAusencia, 120)
  // En una licencia el motivo es el diagnóstico: ni se mira.
  const isPermit = textKey(typeName).startsWith("PERMISO")
  const state = textKey(str(raw.estado, 60))
  return {
    ...span,
    typeName,
    reasonCode: isPermit ? str(raw.motivo__codigo, 160) : null,
    reasonName: isPermit ? named(raw.motivo, 160) : null,
    dayPart: str(raw.jornada, 1),
    approved: state === "APROBADA" ? true : state === "RECHAZADA" ? false : state ? null : bool(raw.aprobada),
  }
}

export function parseHrBalance(raw: unknown): TalanaHrBalance | null {
  if (!isObject(raw)) return null
  const person = { personId: int(raw.empleado_id), rut: validRut(raw.rut) }
  const balance = isObject(raw.saldo) ? raw.saldo : null
  const asOf = day(raw.fecha_corte)
  const normal = decimal(balance?.diasNormales)
  const progressive = decimal(balance?.diasProgresivos)
  // La empresa no tiene días por zona extrema: si aparecen, copiar sólo los otros dos dejaría un saldo menor que el real.
  const extremeZone = decimal(balance?.diasZonaExtrema) ?? 0
  if (!isOwned(person) || raw.error || !asOf || normal === null || progressive === null || extremeZone !== 0) return null
  return { ...person, asOf, normal, progressive }
}

/* ── Cliente ──────────────────────────────────────────────────────────────── */

export function createTalanaHrClient(options: TalanaClientOptions) {
  const transport = createTalanaTransport(options)

  async function read<T>(path: string, parse: (raw: unknown) => T | null, maxPages?: number): Promise<TalanaHrList<T>> {
    const unreadable: UnreadableRow[] = []
    const result = await transport.list(`${TALANA_API_BASE_URL}${path}`, (raw) => {
      const row = parse(raw)
      if (!row) {
        const source = isObject(raw) ? raw : {}
        const person = personRef(source)
        unreadable.push({ id: int(source.id), personId: person.personId ?? int(source.empleado_id), rut: person.rut ?? validRut(source.rut) })
      }
      return row
    }, maxPages)
    return { ...result, unreadable }
  }

  return {
    listPeople: (today: string) => read("/persona/", (raw) => parseHrPerson(raw, today)),
    listContracts: () => read("/contrato-paginado/?show=all", parseHrContract, MAX_CONTRACT_PAGES),
    listVacations: () => read(`/vacations-resumed/?absent_since=${SINCE}`, parseHrVacation),
    listAbsences: () => read(`/absentism-resumed/?show_all=True&absent_since=${SINCE}`, parseHrAbsence),
    listBalances: () => read("/saldo-vacaciones-empresa/", parseHrBalance),
    /** Comprobante firmado de unas vacaciones, en PDF. */
    vacationReceipt: (vacationId: number) =>
      transport.getFile(`${TALANA_API_BASE_URL}/vacacionesSolicitud/${vacationId}/documento/`, "application/pdf"),
    requestCount: transport.requestCount,
  }
}

export type TalanaHrClient = ReturnType<typeof createTalanaHrClient>
