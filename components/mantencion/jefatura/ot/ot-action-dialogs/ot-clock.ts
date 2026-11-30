import { chileWallClockDate } from "@/lib/utils"

/** Hora de pared de Chile como `YYYY-MM-DDTHH:mm`, el valor del `DateTimePicker`. */
export function chileNowLocal(): string {
  return chileWallClockDate(new Date()).toISOString().slice(0, 16)
}

function isoToChileLocal(iso: string): string {
  return chileWallClockDate(new Date(iso)).toISOString().slice(0, 16)
}

export { isoToChileLocal }
