import {
  currentKarinSemester,
  karinCaseStage,
  karinCountdown,
  karinListCountdown,
  previousKarinSemester,
  type KarinSemester,
} from "@/lib/prevention/karin"
import type { ReservedCaseListRow } from "@/lib/services/prevention-reserved-cases"
import type { DashboardMetric } from "./dashboard-control-center"

/**
 * Tile de Legal y RRHH en Inicio (GR-2, D49 del 2026-12-14, M12): los casos reservados (Ley Karin) abiertos, el
 * plazo más cercano y la difusión semestral de los canales de denuncia.
 *
 * Privacidad: del caso sólo salen su código, su etapa y sus fechas de plazo, que es lo que ya muestra la lista de
 * `/prevencion/casos-reservados`. Ni el relato, ni nombres, ni la categoría, ni el tipo de denuncia llegan a esta
 * pieza: no están en el tipo de entrada, así que tampoco pueden llegar a la página.
 */

export const RESERVED_CASES_PATH = "/prevencion/casos-reservados"

/**
 * Quién ve el tile: quien ve o investiga casos reservados, el mismo criterio con que `/prevencion/casos-reservados`
 * muestra su lista. Es un permiso y no un slug: los grants se editan en `/admin/roles`. De fábrica lo tienen
 * `gerente_legal_rrhh` y el administrador (que tiene todos).
 */
export function canSeeReservedCasesTile(permissions: readonly string[]): boolean {
  return permissions.includes("prevention:reserved_case:view") || permissions.includes("prevention:reserved_case:investigate")
}

/** Lo único que se lee de cada caso: metadatos de etapa y plazo. */
export type ReservedCaseFacts = Pick<
  ReservedCaseListRow,
  "code" | "category" | "status" | "derivedToDtAt" | "reportSentToDtAt" | "closedAt" | "derivationDueAt" | "investigationDueAt"
>

export interface ReservedCaseDeadline {
  code: string
  /** Qué vence, con verbo en infinitivo (TB3). */
  what: string
  /** Días que quedan (0 = hoy; negativo = vencido). */
  days: number
  overdue: boolean
  /** «Quedan 2 días», «Vence hoy», «Vencido hace 1 día». */
  countdown: string
}

export interface ReservedCasesTile {
  /** Casos que la persona tiene asignados y siguen abiertos. */
  open: number
  /** El plazo que vence primero entre los abiertos; el vencido más antiguo gana. `null` si no corre ninguno. */
  nearest: ReservedCaseDeadline | null
  notice: {
    /** «2.º semestre 2026». */
    semesterLabel: string
    /** La difusión del semestre en curso ya está registrada. */
    currentDone: boolean
    /** El semestre anterior quedó sin difundir. */
    previousMissing: boolean
    previousLabel: string
  }
}

/** «1.er semestre 2026» / «2.º semestre 2026»: la etiqueta corta de `KarinSemester.label`, sin los meses. */
function shortSemesterLabel(semester: KarinSemester): string {
  return `${semester.half === 1 ? "1.er" : "2.º"} semestre ${semester.year}`
}

/** Los plazos que corren hoy para un caso abierto: la derivación a la IT (3 días) y la investigación (30). */
function deadlinesOf(row: ReservedCaseFacts, today: string): ReservedCaseDeadline[] {
  if (karinCaseStage(row) === "cerrada") return []
  const found: ReservedCaseDeadline[] = []
  const add = (what: string, countdown: ReturnType<typeof karinCountdown>) =>
    found.push({ code: row.code, what, days: countdown.days, overdue: countdown.overdue, countdown: countdown.label })
  // El reloj de 3 días sólo corre mientras nadie decidió: derivada o en investigación ya no hay qué derivar.
  if (karinCaseStage(row) === "recibida" && row.derivationDueAt) add("derivar a la IT", karinCountdown(row.derivationDueAt, today))
  // `karinListCountdown` ya sabe que los 30 días son del caso Ley Karin que se investiga o espera decisión.
  const investigation = karinListCountdown(row, today)
  if (investigation) add("terminar la investigación", investigation)
  return found
}

/**
 * Resume los casos abiertos, el plazo más cercano y la difusión del semestre. `noticePeriods` son los semestres con
 * difusión registrada («2026-S2»); `today` es el día civil de Chile.
 */
export function summarizeReservedCases(input: {
  cases: readonly ReservedCaseFacts[]
  noticePeriods: readonly string[]
  today: string
}): ReservedCasesTile {
  const open = input.cases.filter((row) => karinCaseStage(row) !== "cerrada")
  // Orden estable: ante un empate gana el primero que se encontró (la derivación, que es la más corta).
  const nearest = open
    .flatMap((row) => deadlinesOf(row, input.today))
    .reduce<ReservedCaseDeadline | null>((best, candidate) => (best === null || candidate.days < best.days ? candidate : best), null)

  const semester = currentKarinSemester(input.today)
  const previous = previousKarinSemester(semester)
  const registered = new Set(input.noticePeriods)
  return {
    open: open.length,
    nearest,
    notice: {
      semesterLabel: shortSemesterLabel(semester),
      currentDone: registered.has(semester.period),
      previousMissing: !registered.has(previous.period),
      previousLabel: shortSemesterLabel(previous),
    },
  }
}

/** La línea de la difusión semestral, con la misma lectura que la tarjeta de `/prevencion/casos-reservados`. */
export function reservedNoticeLine(notice: ReservedCasesTile["notice"]): string {
  if (!notice.currentDone && notice.previousMissing) return `Falta la difusión de canales del ${notice.previousLabel} y del ${notice.semesterLabel}`
  if (!notice.currentDone) return `Difusión de canales del ${notice.semesterLabel}: falta registrar`
  if (notice.previousMissing) return `Difusión del ${notice.semesterLabel} registrada; falta la del ${notice.previousLabel}`
  return `Difusión de canales del ${notice.semesterLabel}: registrada`
}

/**
 * El tile como una métrica más del panorama (una ranura propia, tras dinero, cumplimiento y riesgo). Danger si algún
 * plazo ya venció; signal si vence hoy o mañana, o si falta una difusión. El detalle de cada caso queda en su página.
 */
export function reservedCasesMetric(tile: ReservedCasesTile): DashboardMetric {
  const { nearest, notice } = tile
  const noticeMissing = !notice.currentDone || notice.previousMissing
  return {
    key: "reserved-cases",
    label: "Casos reservados abiertos",
    value: tile.open,
    description: nearest
      ? `Plazo más cercano: ${nearest.code}, ${nearest.what} (${nearest.countdown.toLocaleLowerCase("es-CL")})`
      : tile.open > 0 ? "Ningún plazo corriendo" : "Ninguno asignado a ti",
    icon: "critical",
    href: RESERVED_CASES_PATH,
    tone: nearest?.overdue ? "danger" : (nearest !== null && nearest.days <= 1) || noticeMissing ? "signal" : "neutral",
    secondaryAction: { label: reservedNoticeLine(notice), href: RESERVED_CASES_PATH },
  }
}
