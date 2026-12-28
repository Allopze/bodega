/**
 * Días hábiles chilenos (§9.1 del rediseño MIPER).
 *
 * Hasta ahora el repo sólo sabía restar `subtractBusinessDays`
 * (`lib/utils.ts`), que salta fines de semana y **cuenta un feriado como
 * hábil** — su propio docblock lo dice. Los plazos de firma del flujo MIPER se
 * miden en días hábiles de verdad (un feriado no es un día en que alguien
 * pueda firmar), así que acá vive el calendario.
 *
 * Todo se calcula sobre fechas civiles "YYYY-MM-DD" chilenas (las mismas que
 * guardan las columnas sin hora) y se ancla en UTC, igual que
 * `addDaysToPlainDate`: leer el día de la semana con `getDay()` lo mediría en
 * la zona del proceso, que en producción es UTC.
 *
 * ## Los feriados se derivan, no se transcriben
 *
 * La lista se calcula por regla para cualquier año en vez de copiarse a mano:
 * una tabla fija se queda vieja en silencio (y una fecha mal transcrita mueve
 * un aviso un día). Las reglas son las del feriado legal chileno:
 *
 * - Fecha fija: 01-01, 05-01, 05-21, 07-16, 08-15, 09-18, 09-19, 11-01, 12-08, 12-25.
 * - Día Nacional de los Pueblos Indígenas (Ley 21.357): el día del solsticio de
 *   invierno, que en Chile cae el 20 o el 21 de junio según el año. Ver
 *   `INDIGENOUS_PEOPLES_DAY`.
 * - Móviles por Pascua: Viernes Santo y Sábado Santo.
 * - Trasladables a lunes (Ley 19.668): 06-29 y 10-12 — al lunes de esa semana si
 *   caen martes, miércoles o jueves; al lunes siguiente si caen viernes. Si caen
 *   sábado o domingo no se mueven: ya son fin de semana.
 * - Iglesias Evangélicas (Ley 20.299): 10-31 — al viernes anterior si cae martes
 *   y al viernes de esa semana si cae miércoles. Los demás días no se mueve.
 * - Puentes de Fiestas Patrias: el lunes 17 si el 18 cae martes, el viernes 20 si
 *   cae miércoles (Ley 20.215) y el viernes 17 si cae sábado (Ley 20.983).
 * - Lunes 2 de enero, si el 1 cae domingo (Ley 20.983).
 *
 * Quedan fuera los feriados que una ley dicte para un año en particular y los de
 * una sola región o comuna. Además de los plazos de la MIPER, con esta lista se
 * eligen las tarifas de peaje de día festivo (`lib/fleet/tolls/engine.ts`).
 */
import { addDaysToPlainDate } from "@/lib/utils"
import { isCivilDate } from "@/lib/validation/civil-date"

/**
 * Tope defensivo del recorrido día a día: cien años de calendario.
 *
 * Con fechas válidas el bucle siempre termina, pero una sola vez costó caro lo
 * contrario: una fecha de dev `"demo-1"` (cadena que ordena DESPUÉS de
 * `"2026-…"`) hacía que `date <= to` fuera siempre verdadera y colgaba el
 * servidor. La validación estricta de las fechas evita ese caso; este tope
 * acota además lo que cuesta un par de fechas reales muy lejanas (años 0001 y
 * 9999) para que un dato torcido nunca sea una espera larga.
 */
export const MAX_BUSINESS_DAY_SPAN = 36_600

const MS_PER_DAY = 86_400_000

/** Lanza un error claro si `value` no es una fecha civil real "YYYY-MM-DD". */
function assertCivilDate(value: string, role: string): void {
  if (!isCivilDate(value)) {
    throw new Error(`Fecha inválida para contar días hábiles (${role}): «${String(value)}». Se esperaba AAAA-MM-DD.`)
  }
}

const MONTH_DAY: readonly string[] = [
  "01-01", // Año Nuevo
  "05-01", // Día Nacional del Trabajo
  "05-21", // Día de las Glorias Navales
  "07-16", // Virgen del Carmen
  "08-15", // Asunción de la Virgen
  "09-18", // Independencia Nacional
  "09-19", // Glorias del Ejército
  "11-01", // Todos los Santos
  "12-08", // Inmaculada Concepción
  "12-25", // Navidad
]

/**
 * Día Nacional de los Pueblos Indígenas (Ley 21.357): el día del solsticio de
 * invierno, medido en hora de Chile continental (UTC-4). Tabla por año a partir
 * del instante astronómico del solsticio (fuente: efemérides del solsticio de
 * junio). Verificar contra el calendario oficial de feriados de cada año; fuera
 * de la tabla se usa el 21 de junio.
 */
export const INDIGENOUS_PEOPLES_DAY: Readonly<Record<number, string>> = {
  2022: "06-21", 2023: "06-21", 2024: "06-20", 2025: "06-20", 2026: "06-21", 2027: "06-21",
  2028: "06-20", 2029: "06-20", 2030: "06-21", 2031: "06-21", 2032: "06-20",
}

/** Feriados que la ley traslada al lunes más cercano (Ley 19.668). */
const MOVABLE_TO_MONDAY: readonly string[] = ["06-29", "10-12"]

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/** Domingo de Pascua (algoritmo gregoriano anónimo), como fecha civil. */
function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${pad(month)}-${pad(day)}`
}

/** 0 = domingo … 6 = sábado, medido en UTC sobre una fecha civil. */
export function weekdayOf(plainDate: string): number {
  return new Date(`${plainDate}T00:00:00Z`).getUTCDay()
}

/** Lunes de la semana en que cae `plainDate` (la semana chilena parte el lunes). */
function mondayOfWeek(plainDate: string): string {
  const weekday = weekdayOf(plainDate)
  // `weekday` es 1 para lunes; el domingo (0) pertenece a la semana que cierra.
  return addDaysToPlainDate(plainDate, weekday === 0 ? -6 : 1 - weekday)
}

/* Los feriados de un año son inmutables, y `isBusinessDay` los pide una vez por
 * día recorrido: sin esta caché, contar un trimestre reconstruye y ordena la
 * lista cien veces. */
const holidayCache = new Map<number, readonly string[]>()

/** Feriados legales de Chile del año, como fechas civiles ordenadas. */
export function chileHolidays(year: number): readonly string[] {
  const cached = holidayCache.get(year)
  if (cached) return cached

  const holidays = new Set<string>()
  for (const monthDay of MONTH_DAY) holidays.add(`${year}-${monthDay}`)

  holidays.add(`${year}-${INDIGENOUS_PEOPLES_DAY[year] ?? "06-21"}`)

  const easter = easterSunday(year)
  holidays.add(addDaysToPlainDate(easter, -2)) // Viernes Santo
  holidays.add(addDaysToPlainDate(easter, -1)) // Sábado Santo

  for (const monthDay of MOVABLE_TO_MONDAY) {
    const date = `${year}-${monthDay}`
    const weekday = weekdayOf(date)
    if (weekday === 2 || weekday === 3 || weekday === 4) holidays.add(mondayOfWeek(date))
    else if (weekday === 5) holidays.add(addDaysToPlainDate(mondayOfWeek(date), 7))
    else holidays.add(date)
  }

  const reformation = `${year}-10-31`
  holidays.add(addDaysToPlainDate(reformation, { 2: -4, 3: 2 }[weekdayOf(reformation)] ?? 0))

  const bridge = { 2: "09-17", 3: "09-20", 6: "09-17" }[weekdayOf(`${year}-09-18`)]
  if (bridge) holidays.add(`${year}-${bridge}`)
  if (weekdayOf(`${year}-01-01`) === 0) holidays.add(`${year}-01-02`)

  const list = [...holidays].sort()
  holidayCache.set(year, list)
  return list
}

/** Lo mismo que `isBusinessDay`, sin validar: los bucles ya validaron sus extremos y no pagan la regex por día. */
function isBusinessDayUnchecked(plainDate: string): boolean {
  const weekday = weekdayOf(plainDate)
  if (weekday === 0 || weekday === 6) return false
  return !chileHolidays(Number(plainDate.slice(0, 4))).includes(plainDate)
}

/** ¿Es un día hábil en Chile? Lunes a viernes, sin feriados. Lanza si la fecha no es válida. */
export function isBusinessDay(plainDate: string): boolean {
  assertCivilDate(plainDate, "fecha")
  return isBusinessDayUnchecked(plainDate)
}

/**
 * Avanza `days` días hábiles desde `plainDate`.
 *
 * El resultado siempre es un día hábil **estrictamente posterior**: un viernes
 * más un día hábil es el lunes siguiente (o el martes, si el lunes es feriado).
 */
export function addBusinessDays(plainDate: string, days: number): string {
  assertCivilDate(plainDate, "fecha de partida")
  if (!Number.isInteger(days) || days < 0) throw new Error("Los días hábiles a sumar deben ser un entero no negativo.")
  let date = plainDate
  let steps = 0
  for (let remaining = days; remaining > 0;) {
    if (++steps > MAX_BUSINESS_DAY_SPAN) {
      throw new Error(`No se pueden sumar ${days} días hábiles: supera el tope de ${MAX_BUSINESS_DAY_SPAN} días de calendario.`)
    }
    date = addDaysToPlainDate(date, 1)
    if (isBusinessDayUnchecked(date)) remaining -= 1
  }
  return date
}

/**
 * Días hábiles del intervalo **cerrado** `[from, to]`: ambos extremos cuentan
 * cuando son hábiles.
 *
 * Incluir el extremo inicial es lo que hace legible una espera («desde el
 * lunes hasta el lunes siguiente son seis días hábiles contables»), y es la
 * unidad con que se decidió el escalón de cinco días hábiles de la firma
 * pendiente (`lib/services/pdtp/reminders.ts`). Si `to` es anterior a `from`,
 * devuelve el conteo con signo negativo, para que la resta sea simétrica.
 *
 * Lanza —en vez de recorrer— si alguna fecha no es una fecha civil real o si el
 * intervalo supera `MAX_BUSINESS_DAY_SPAN`. Quien lea fechas de la base tiene
 * que capturar el error (ver `assessDtRegistration`).
 */
export function businessDaysBetween(from: string, to: string): number {
  assertCivilDate(from, "desde")
  assertCivilDate(to, "hasta")
  if (to < from) return -businessDaysBetween(to, from)
  if (to === from) return isBusinessDayUnchecked(from) ? 1 : 0

  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY)
  if (span > MAX_BUSINESS_DAY_SPAN) {
    throw new Error(`El intervalo ${from} → ${to} supera el tope de ${MAX_BUSINESS_DAY_SPAN} días de calendario.`)
  }

  let count = 0
  for (let date = from; date <= to; date = addDaysToPlainDate(date, 1)) {
    if (isBusinessDayUnchecked(date)) count += 1
  }
  return count
}
