import { chileHour } from "@/lib/utils"

/**
 * La hora del respaldo diario se guarda en UTC (`backup_settings.backup_hour`,
 * la que lee el cron) pero la persona la piensa en hora de Chile. Aquí vive la
 * conversión entre las dos, para que la pantalla pida y muestre hora de Chile y
 * lo que se guarda siga siendo UTC.
 *
 * Chile cambia de horario dos veces al año (UTC−4 en invierno, UTC−3 en
 * verano) y el cron corre a una hora UTC fija, así que la hora de Chile de una
 * misma hora UTC no es siempre la misma. La conversión se mide en el instante
 * real de la próxima corrida, con `chileHour` de `lib/utils` (zona
 * `America/Santiago`), nunca con un desfase fijo.
 */

const DAY_MS = 86_400_000

/** Instante de la próxima corrida a las `utcHour`:00 UTC (hoy si aún no pasó). */
export function nextRunInstant(utcHour: number, now: number = Date.now()): number {
  const todayRun = now - (now % DAY_MS) + utcHour * 3_600_000
  return todayRun > now ? todayRun : todayRun + DAY_MS
}

/** Hora de Chile (0–23) de la próxima corrida a las `utcHour`:00 UTC. */
export function utcHourToChileHour(utcHour: number, now: number = Date.now()): number {
  return chileHour(nextRunInstant(utcHour, now))
}

/**
 * Hora UTC (0–23) que hace correr el respaldo a las `hourInChile`:00 de Chile.
 *
 * Prueba las 24 horas UTC y se queda con la primera cuya próxima corrida cae a
 * esa hora de Chile. Siempre existe una: el desfase de Chile es constante en un
 * día salvo en el salto, y ahí el desvío es de una hora a lo sumo, por lo que
 * se cae al desfase del instante actual.
 */
export function chileHourToUtcHour(hourInChile: number, now: number = Date.now()): number {
  for (let utc = 0; utc < 24; utc += 1) {
    if (utcHourToChileHour(utc, now) === hourInChile) return utc
  }
  // Respaldo teórico: el desfase vigente ahora, aplicado a la hora pedida.
  const shift = (utcHourToChileHour(0, now) + 24) % 24
  return (hourInChile - shift + 24) % 24
}

/** «23:00»: la hora de Chile de la próxima corrida, para mostrarla. */
export function chileHourLabel(utcHour: number, now: number = Date.now()): string {
  return `${String(utcHourToChileHour(utcHour, now)).padStart(2, "0")}:00`
}
