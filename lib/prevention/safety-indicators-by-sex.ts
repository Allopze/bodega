/**
 * GOB-06: dotación, horas y tasas por sexo. Puro, sin I/O: lo usan el servicio
 * de indicadores, el tablero y el Excel.
 */
import type { PersonSex } from "@/lib/person-sex"

/**
 * Umbral de grupo pequeño: con menos de 5 personas no se publica la tasa de ese
 * sexo, porque identificaría a las personas. Es el mismo umbral que ya usa el
 * desglose de lesionados (`smallGroupThreshold`). El número exacto NO está
 * respaldado por una cita normativa: se rotula «Verificar» en pantalla y Excel.
 */
export const SMALL_GROUP_THRESHOLD = 5
export const SMALL_GROUP_NOTE = "Grupo pequeño (menos de 5 personas): tasa no publicada. Verificar el umbral con Prevención."

export interface ContractSpan {
  /** `startsOn ?? hiredOn` del contrato de Talana; nulo = desde siempre. */
  startsOn: string | null
  endsOn: string | null
  listedActive: boolean
  finiquitado: boolean
  /** Sexo del contrato de Talana: M, F o N. */
  sex?: string | null
}

export interface SexedWorker {
  workerId: string
  /** Sexo del padrón. Si falta, se usa el del contrato de Talana. */
  sex: PersonSex | null
  contracts: ContractSpan[]
}

export interface SexGroupDenominator {
  workerCount: number
  /** Días-persona del mes (suma de días con contrato vigente). */
  personDays: number
  /** Horas prorrateadas; nulas si no se entregó el total de horas del mes. */
  workedHours: number | null
}

export interface DenominatorsBySex {
  female: SexGroupDenominator
  male: SexGroupDenominator
  /** Personas con contrato vigente cuyo sexo no se pudo determinar. */
  unspecifiedCount: number
  totalCount: number
}

function parseDay(value: string): number {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number)
  return Date.UTC(year!, month! - 1, day!) / 86_400_000
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Días del mes con al menos un contrato vigente (unión: dos contratos el mismo día cuentan una vez). */
export function activeDaysInMonth(contracts: ContractSpan[], year: number, month: number): number {
  const monthStart = Date.UTC(year, month - 1, 1) / 86_400_000
  const monthEnd = monthStart + daysInMonth(year, month) - 1
  const spans: Array<[number, number]> = []
  for (const contract of contracts) {
    // Finiquitado sin fecha de término y fuera del listado de activos: no se sabe hasta cuándo rigió.
    if (!contract.endsOn && contract.finiquitado && !contract.listedActive) continue
    const start = contract.startsOn ? Math.max(parseDay(contract.startsOn), monthStart) : monthStart
    const end = contract.endsOn ? Math.min(parseDay(contract.endsOn), monthEnd) : monthEnd
    if (end >= start) spans.push([start, end])
  }
  spans.sort((a, b) => a[0] - b[0])
  let total = 0
  let cursor = -Infinity
  for (const [start, end] of spans) {
    const from = Math.max(start, cursor + 1)
    if (end >= from) total += end - from + 1
    cursor = Math.max(cursor, end)
  }
  return total
}

function sexOf(worker: SexedWorker): PersonSex | null {
  if (worker.sex) return worker.sex
  for (const contract of worker.contracts) {
    if (contract.sex === "F") return "female"
    if (contract.sex === "M") return "male"
  }
  return null
}

/**
 * Dotación (personas con contrato vigente algún día del mes) y horas prorrateadas
 * por sexo. Las horas del mes se reparten según los días-persona de cada sexo
 * sobre el total de días-persona (incluidas las personas sin sexo y «otro»), de
 * modo que hombres + mujeres + resto = horas del mes.
 */
export function computeDenominatorsBySex(
  people: SexedWorker[],
  year: number,
  month: number,
  totalWorkedHours?: number | null,
): DenominatorsBySex {
  const result: DenominatorsBySex = {
    female: { workerCount: 0, personDays: 0, workedHours: null },
    male: { workerCount: 0, personDays: 0, workedHours: null },
    unspecifiedCount: 0,
    totalCount: 0,
  }
  let totalDays = 0
  for (const person of people) {
    const days = activeDaysInMonth(person.contracts, year, month)
    if (days === 0) continue
    totalDays += days
    result.totalCount += 1
    const sex = sexOf(person)
    if (sex === "female") { result.female.workerCount += 1; result.female.personDays += days }
    else if (sex === "male") { result.male.workerCount += 1; result.male.personDays += days }
    else result.unspecifiedCount += 1
  }
  if (totalWorkedHours != null && totalDays > 0) {
    result.female.workedHours = round2((totalWorkedHours * result.female.personDays) / totalDays)
    result.male.workedHours = round2((totalWorkedHours * result.male.personDays) / totalDays)
  }
  return result
}

function round2(value: number) {
  return Math.round(value * 100) / 100
}

// ── Tasas por sexo ────────────────────────────────────────────────────────

export interface SexDenominatorMonth {
  workerCountFemale: number | null
  workerCountMale: number | null
  workedHoursFemale: number | null
  workedHoursMale: number | null
}

export interface SexCaseRow {
  /** `male` | `female` | otro | null. */
  sex: string | null
  eventType: string
  inclusionStatus: string | null
  sexApplies: boolean
}

export interface SexRateRow {
  sex: "female" | "male"
  /** Accidentes del trabajo incluidos en tasas (personas lesionadas). */
  cases: number
  /** Dotación promedio de los meses con dato por sexo. */
  workerAverage: number | null
  workedHours: number
  monthsWithData: number
  accidentabilityRate: number | null
  frequencyRate: number | null
  /** Menos de `SMALL_GROUP_THRESHOLD` personas de promedio: la tasa no se publica. */
  smallGroup: boolean
}

/**
 * Tasas por sexo del año. Mismas fórmulas del tablero: accidentabilidad =
 * casos / dotación promedio × 100; frecuencia = casos / horas × 1.000.000.
 * Sólo cuentan los accidentes del trabajo incluidos en tasas.
 */
export function buildSexRates(denominators: SexDenominatorMonth[], cases: SexCaseRow[]): SexRateRow[] {
  return (["female", "male"] as const).map((sex) => {
    const key = sex === "female" ? "Female" : "Male"
    const withData = denominators.filter((item) => item[`workerCount${key}`] != null)
    const workerSum = withData.reduce((total, item) => total + (item[`workerCount${key}`] ?? 0), 0)
    const workedHours = denominators.reduce((total, item) => total + (item[`workedHours${key}`] ?? 0), 0)
    const workerAverage = withData.length > 0 ? workerSum / withData.length : null
    const count = cases.filter((row) => row.sexApplies && row.sex === sex && row.eventType === "work_accident" && row.inclusionStatus === "included").length
    const smallGroup = workerAverage !== null && workerAverage < SMALL_GROUP_THRESHOLD
    const calculable = !smallGroup
    return {
      sex,
      cases: count,
      workerAverage,
      workedHours,
      monthsWithData: withData.length,
      accidentabilityRate: calculable && workerAverage && workerAverage > 0 ? (count / workerAverage) * 100 : null,
      frequencyRate: calculable && workedHours > 0 ? (count / workedHours) * 1_000_000 : null,
      smallGroup,
    }
  })
}
