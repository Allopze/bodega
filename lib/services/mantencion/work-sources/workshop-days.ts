/**
 * Días en taller de un trabajo, con fechas civiles (`YYYY-MM-DD`). Funciones puras: las usan el Historial, las OT y los
 * registros, y el Panel las suma (UI-PAN-8).
 */

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Días entre ingreso y salida; `null` si falta una o la salida es anterior. */
export function workshopDaysBetween(entry: string | null, exit: string | null): number | null {
  if (!entry || !exit) return null
  const days = dayDiff(entry, exit)
  return days >= 0 ? days : null
}

/**
 * Días en taller que caen dentro del período `[periodFrom, periodTo]` (UI-PAN-8). El tramo va del ingreso a la salida,
 * o a hoy si sigue en taller, recortado a ambos extremos del período: un ingreso anterior al período no suma días de
 * antes. Un tramo que no toca el período suma 0. `null` sin ingreso o con una salida (o un hoy) anterior al ingreso.
 */
export function workshopDaysWithinPeriod(
  entry: string | null,
  exit: string | null,
  today: string,
  periodFrom: string,
  periodTo: string,
): number | null {
  if (!entry) return null
  const end = exit ?? today
  if (end < entry) return null
  const start = entry > periodFrom ? entry : periodFrom
  const stop = end > periodTo ? periodTo : end
  return stop > start ? dayDiff(start, stop) : 0
}
