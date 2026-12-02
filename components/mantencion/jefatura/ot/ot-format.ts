import { formatReading } from "@/lib/mantencion/format"
import { formatDateTime } from "@/lib/utils"

/** Hora `HH:mm` (en Chile) de un instante ISO, para las casillas «Hora» del talonario. */
export function formatTimeOnly(iso: string): string {
  return formatDateTime(iso).split(" ")[1] ?? "—"
}

/** Los eventos de la más reciente a la más antigua, sin suponer el orden en que llegan. */
export function sortEventsNewestFirst<T extends { createdAt: string }>(events: T[]): T[] {
  return [...events].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * «Pauta y servicio» de una preventiva: la pauta y el servicio que se hicieron. Si difieren de los sugeridos, dice
 * cuáles eran y el motivo (Trinorma 2026-12). La ficha y el talonario lo dicen igual. `null` si la OT no tiene pauta.
 */
export function scheduleText(detail: {
  unit: "km" | "h"
  schedule: {
    scheduleId?: string | null; scheduleName: string | null; interval: number
    suggestedScheduleId?: string | null; suggestedScheduleName: string | null; suggestedInterval: number
    deviationReason: string | null
  } | null
}): string | null {
  const schedule = detail.schedule
  if (!schedule) return null
  const done = `${schedule.scheduleName ?? "Pauta"} · ${formatReading(schedule.interval, detail.unit)}`
  // Desde 2026-12-02 el mecánico elige la pauta sin motivo: la diferencia con la sugerida se dice igual, haya motivo o no.
  // Se compara por id (dos pautas pueden llamarse igual); el nombre sólo si el detalle no trae ids.
  const hasSuggestion = Boolean(schedule.suggestedScheduleId) || schedule.suggestedScheduleName !== null
  const sameSchedule = schedule.scheduleId !== undefined && schedule.suggestedScheduleId !== undefined
    ? schedule.scheduleId === schedule.suggestedScheduleId
    : schedule.scheduleName === schedule.suggestedScheduleName
  const differs = hasSuggestion && (!sameSchedule || schedule.interval !== schedule.suggestedInterval)
  if (!differs && !schedule.deviationReason) return done
  const suggested = `${schedule.suggestedScheduleName ?? "sin pauta"}${schedule.suggestedInterval ? ` · ${formatReading(schedule.suggestedInterval, detail.unit)}` : ""}`
  const reason = schedule.deviationReason ? `: ${schedule.deviationReason}` : ""
  return `${done}. Distinta de la sugerida (${suggested})${reason}`
}
