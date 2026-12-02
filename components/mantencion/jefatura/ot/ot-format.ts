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
  schedule: { scheduleName: string | null; interval: number; suggestedScheduleName: string | null; suggestedInterval: number; deviationReason: string | null } | null
}): string | null {
  const schedule = detail.schedule
  if (!schedule) return null
  const done = `${schedule.scheduleName ?? "Pauta"} · ${formatReading(schedule.interval, detail.unit)}`
  if (!schedule.deviationReason) return done
  const suggested = `${schedule.suggestedScheduleName ?? "sin pauta"}${schedule.suggestedInterval ? ` · ${formatReading(schedule.suggestedInterval, detail.unit)}` : ""}`
  return `${done}. Distinta de la sugerida (${suggested}): ${schedule.deviationReason}`
}
