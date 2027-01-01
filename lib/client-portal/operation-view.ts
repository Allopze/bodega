/** Disponibilidad y uso del mes, como los ve un mandante. Módulo puro. */
import { addDaysToPlainDate, chileDayStartInstant } from "@/lib/utils"

/** Bajo este porcentaje de historial, la disponibilidad se muestra con aviso (el mismo umbral de Control operacional). */
export const COVERAGE_WARNING = 80
export const PORTAL_MONTHS = 6

export interface WorksiteAvailability {
  worksiteName: string
  equipment: number
  /** Parte del tiempo con estado conocido en que estuvieron operativos. Nulo = no hay historial. */
  percent: number | null
  /** Días detenidos, sumando los de todos sus equipos. */
  stoppedDays: number
  /** El historial cubre menos de lo necesario para que el porcentaje represente al mes. */
  partial: boolean
}

export interface EquipmentUsage {
  id: string
  code: string | null
  plate: string | null
  typeName: string
  worksiteName: string
  /** Nulo = sin medición en el mes. */
  km: number | null
  hours: number | null
}

/** Una asignación a un contrato del mandante; las fechas son inclusivas. */
export interface AssignedSpan { vehicleId: string; worksiteName: string; validFrom: string; validTo: string | null }
export interface StatusInterval { vehicleId: string; status: string; startedAt: string; endedAt: string | null }

export const isMonth = (value: string | undefined): value is string => !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

/** Los últimos meses, del más nuevo al más antiguo, con el que corre primero. */
export function recentMonths(today: string): string[] {
  const [year, month] = today.split("-").map(Number) as [number, number]
  return Array.from({ length: PORTAL_MONTHS }, (_, back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7))
}

/** Días del mes hasta hoy. */
export function daysOfMonth(month: string, today: string): string[] {
  const days: string[] = []
  for (let day = `${month}-01`; day.startsWith(month) && day <= today; day = addDaysToPlainDate(day, 1)) days.push(day)
  return days
}

const isAssigned = (span: AssignedSpan, day: string) => span.validFrom <= day && (span.validTo === null || span.validTo >= day)
export const spanOn = (spans: readonly AssignedSpan[], day: string) => spans.find((span) => isAssigned(span, day))

/**
 * Disponibilidad por faena: horas operativas sobre horas con estado conocido, la fórmula de Control operacional, contando
 * de cada equipo sólo los días en que trabajó para el mandante.
 */
export function availabilityByWorksite(input: {
  days: readonly string[]
  spans: readonly AssignedSpan[]
  intervals: readonly StatusInterval[]
  now: Date
  isExcludedDay: (vehicleId: string, day: string) => boolean
}): WorksiteAvailability[] {
  const totals = new Map<string, { vehicles: Set<string>; calendar: number; known: number; operative: number }>()
  const spansBy = Map.groupBy(input.spans, (span) => span.vehicleId)
  const intervalsBy = Map.groupBy(input.intervals, (interval) => interval.vehicleId)
  const bounds = input.days.map((day) => ({
    day, start: Date.parse(chileDayStartInstant(day)), end: Math.min(Date.parse(chileDayStartInstant(addDaysToPlainDate(day, 1))), input.now.getTime()),
  }))
  for (const [vehicleId, spans] of spansBy) {
    for (const { day, start, end } of bounds) {
      const span = spanOn(spans, day)
      if (!span || end <= start || input.isExcludedDay(vehicleId, day)) continue
      const total = totals.get(span.worksiteName) ?? { vehicles: new Set(), calendar: 0, known: 0, operative: 0 }
      totals.set(span.worksiteName, total)
      total.vehicles.add(vehicleId)
      total.calendar += end - start
      for (const interval of intervalsBy.get(vehicleId) ?? []) {
        const overlap = Math.min(end, interval.endedAt ? Date.parse(interval.endedAt) : end) - Math.max(start, Date.parse(interval.startedAt))
        if (overlap <= 0 || interval.status === "baja") continue
        total.known += overlap
        if (interval.status === "operativo") total.operative += overlap
      }
    }
  }
  return [...totals].map(([worksiteName, { vehicles, calendar, known, operative }]) => ({
    worksiteName,
    equipment: vehicles.size,
    percent: known > 0 ? Math.min(100, (operative / known) * 100) : null,
    stoppedDays: (known - operative) / 86_400_000,
    partial: known > 0 && (known / calendar) * 100 < COVERAGE_WARNING,
  })).sort((a, b) => a.worksiteName.localeCompare(b.worksiteName, "es"))
}
