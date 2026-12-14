import { addDaysToPlainDate, toLocalInputValue, todayInChile } from "@/lib/utils"

/** El reloj del teléfono puede ir unos minutos adelantado: una hora «de ahora» escrita a mano no es futura por eso. */
export const FUTURE_TOLERANCE_MS = 5 * 60_000

/** ¿Esa hora está más allá de ahora (con la tolerancia)? */
export function isFuture(when: Date, now: number = Date.now()): boolean {
  return when.getTime() > now + FUTURE_TOLERANCE_MS
}

/** Valor para el `max` de un `<input type="datetime-local">`: ahora más la tolerancia. */
export function nowLocalMax(now: number = Date.now()): string {
  return toLocalInputValue(new Date(now + FUTURE_TOLERANCE_MS))
}

/** Valor inicial de un `<input type="datetime-local">`: ahora, en hora local. */
export function nowLocalValue(now: number = Date.now()): string {
  return toLocalInputValue(new Date(now))
}

/**
 * Atajos de la entrega estimada del ingreso a taller (D24, 2026-12-14), en días desde hoy: «Hoy», «+3», «+7». El ingreso
 * arranca con +3 elegido, así que quien no sabe cuándo sale el equipo no tiene que adivinar; la fecha alimenta el aviso
 * «vencida» de la OT y se corrige después con «Cambiar entrega estimada».
 */
export const ESTIMATE_SHORTCUT_DAYS = [0, 3, 7] as const
export const DEFAULT_ESTIMATE_DAYS = 3

/** El día civil chileno (`YYYY-MM-DD`) que queda `days` días después de `today`. */
export function estimateDay(days: number, today: string = todayInChile()): string {
  return addDaysToPlainDate(today, days)
}
