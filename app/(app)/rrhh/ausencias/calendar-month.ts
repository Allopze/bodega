/** Ausencias de un mes puestas en celdas persona × día. Puro. */
import { absencePeriod } from "@/lib/hr/format"
import type { AbsenceView } from "@/lib/hr/types"
import type { AbsenceCalendarRow } from "@/lib/services/hr/absences"
import { addDaysToPlainDate, formatDate, MONTH_NAMES } from "@/lib/utils"

export type AbsenceDayStatus = "vacaciones" | "permiso" | "licencia" | "ausente" | "por_resolver" | "varias" | "libre"

export interface AbsenceDayCell {
  status: AbsenceDayStatus
  detail?: string
  href?: string
  mark?: string
  half?: "top" | "bottom"
}

export interface MonthColumn {
  key: string
  label: string
  title: string
  shaded: boolean
  current: boolean
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"]

export function monthBounds(month: string): { from: string; to: string } {
  const [year = 0, number = 1] = month.split("-").map(Number)
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` }
}

export function shiftMonth(month: string, direction: -1 | 1): string {
  const { from, to } = monthBounds(month)
  return (direction < 0 ? addDaysToPlainDate(from, -1) : addDaysToPlainDate(to, 1)).slice(0, 7)
}

export function monthTitle(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? ""
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`
}

/**
 * Cómo se dibuja una ausencia. Lo pedido y sin resolver manda sobre el tipo. Sin tipo es de salud y quien mira no
 * puede saber cuál: «Ausente» y nada más.
 */
export function absenceDayStatus(absence: Pick<AbsenceView, "status" | "type">): AbsenceDayStatus {
  if (absence.status === "solicitada") return "por_resolver"
  if (!absence.type) return "ausente"
  if (absence.type === "vacaciones") return "vacaciones"
  if (absence.type === "licencia_medica" || absence.type === "licencia_maternal") return "licencia"
  return "permiso"
}

function describe(absence: AbsenceView): string {
  const pending = absence.status === "solicitada" ? ", sin resolver" : ""
  return `${absence.label}, ${absencePeriod(absence)}${pending}`
}

function dayCell(workerId: string, absences: AbsenceView[], day: string): AbsenceDayCell {
  const [first, ...rest] = absences
  if (!first) return { status: "libre" }
  if (rest.length > 0) {
    // Dos cosas el mismo día (mañana y tarde): la celda las cuenta y lleva a la lista de ese día.
    return {
      status: "varias",
      mark: String(absences.length),
      detail: absences.map(describe).join("; "),
      href: `/rrhh/ausencias?vista=todas&persona=${encodeURIComponent(workerId)}&desde=${day}&hasta=${day}`,
    }
  }
  return {
    status: absenceDayStatus(first),
    detail: describe(first),
    href: `/rrhh/ausencias/${first.id}`,
    ...(first.unit === "medio_dia"
      ? { mark: "½", ...(first.halfDayPart ? { half: first.halfDayPart === "manana" ? "top" as const : "bottom" as const } : {}) }
      : {}),
    ...(first.unit === "horas" ? { mark: "h" } : {}),
  }
}

export function buildAbsenceMonth(month: string, rows: AbsenceCalendarRow[], holidays: string[], today: string) {
  const { from, to } = monthBounds(month)
  const holidaySet = new Set(holidays)
  const days: string[] = []
  for (let day = from; day <= to; day = addDaysToPlainDate(day, 1)) days.push(day)

  const columns: MonthColumn[] = days.map((day) => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    const holiday = holidaySet.has(day)
    return {
      key: day,
      label: String(Number(day.slice(8))),
      title: `${WEEKDAYS[weekday]} ${formatDate(day)}${holiday ? ", feriado" : ""}${day === today ? ", hoy" : ""}`,
      shaded: holiday || weekday === 0 || weekday === 6,
      current: day === today,
    }
  })

  const present = new Set<AbsenceDayStatus>()
  const gridRows = rows.map((row) => {
    const live = row.absences.filter((absence) => absence.status === "aprobada" || absence.status === "solicitada")
    const cells = days.map((day) => {
      const cell = dayCell(row.workerId, live.filter((absence) => absence.startsOn <= day && absence.endsOn >= day), day)
      if (cell.status !== "libre") present.add(cell.status)
      return cell
    })
    return { id: row.workerId, name: row.workerName, hint: [row.positionName, row.worksiteName].filter(Boolean).join(", "), cells, absences: live }
  })

  return { columns, rows: gridRows, present }
}
