/**
 * Lo manuscrito del encabezado del «Reporte de Equipos» en papel: fecha, código
 * de equipo, turno y horómetros de inicio y término.
 *
 * Lo lee un modelo de visión en segundo plano, después de la subida
 * (`paper-header-reads.ts`): por omisión el LOCAL (Qwen3-VL-2B en llama.cpp,
 * nada sale del servidor); desde el 2026-12-10 también la API de Anthropic o
 * Command Code, a elección del administrador (`paper-reader-settings.ts`). Acá vive lo puro: los tipos de lo guardado,
 * la normalización y la propuesta para el formulario. Sin `sharp` ni servidor,
 * porque la pantalla de revisión también lo importa.
 *
 * Medido el 2026-12-09/10 sobre 56 páginas reales transcritas a mano (280
 * campos): el modelo solo acierta ~80 % y se equivoca en ~20 %. Las reglas de
 * abajo (vacío por tinta, flota de la faena, ventana de fechas, horómetros
 * conocidos, coherencia inicio/término y turno por inicial) bajan los errores
 * de 55 a 15 casi sin perder aciertos: lo dudoso queda en blanco para que la
 * persona lo teclee mirando la foto. Si se cambia una regla o el modelo, se
 * vuelve a medir contra esas transcripciones antes de proponer más.
 */

export const HEADER_FIELDS = ["fecha", "equipo", "turno", "inicio", "termino"] as const
export type HeaderField = (typeof HEADER_FIELDS)[number]
export type HeaderValues = Record<HeaderField, string | null>

/** Versión del lector del encabezado. Viaja con lo guardado para auditar con qué se leyó. */
export const HEADER_READER_VERSION = "encabezado/mosaico-2026-12-10"

/**
 * `queued`: espera turno · `reading`: tomada por una corrida · `done`: leída ·
 * `failed`: falló (se reintenta hasta `HEADER_READ_MAX_ATTEMPTS`).
 */
export type HeaderReadStatus = "queued" | "reading" | "done" | "failed"

/** Intentos por página antes de darla por ilegible para la máquina. */
export const HEADER_READ_MAX_ATTEMPTS = 3

/** Minutos tras los cuales una lectura «leyendo» se da por muerta (el proceso cayó a mitad). */
export const HEADER_READ_STALE_MINUTES = 10

/** Lo que se guarda en `extraction.header` de la página. */
export interface PaperHeaderRead {
  status: HeaderReadStatus
  attempts: number
  /** Instante ISO del último cambio de estado. */
  updatedAt: string
  readerVersion: string
  /** Quién leyó: `local`, `anthropic` o `commandcode` (ausente = local, antes del 2026-12-10). */
  provider?: string | null
  /** El modelo que respondió (lo informa el proveedor). */
  model?: string | null
  /** Milisegundos de la lectura. */
  ms?: number | null
  /** Lo que transcribió el modelo, tal cual; `null` = en blanco o ilegible. */
  raw?: HeaderValues | null
  /** Campos con trazo según el detector de tinta. Uno sin tinta no se le cree al modelo. */
  ink?: Record<HeaderField, boolean> | null
  /** Veces que el proveedor externo no atendió y la página volvió a la cola sin gastar intento. */
  deferred?: number
  /** Por qué falló (texto para el registro, no para la pantalla). */
  error?: string | null
}

/**
 * Lo que la pantalla muestra de la lectura de una página: `off` = lector apagado
 * o sin responder, y nada leído · `pending` = en cola, leyendo o por reintentar ·
 * `done` · `failed` = sin intentos ni lectura viva.
 */
export type HeaderReadView = "off" | "pending" | "done" | "failed"

/**
 * `true` si la página todavía puede leerse: espera turno, o el lector no
 * respondía y quizá ya volvió. Disparar la lectura es barato (si no hay lector,
 * no hace nada), así que la cola y la revisión la disparan en esos dos casos.
 */
export function headerReadWanted(view: HeaderReadView): boolean {
  return view === "pending" || view === "off"
}

/** Lo mínimo de una lectura en segundo plano para saber en qué va (encabezado o detalle). */
export type BackgroundRead = Pick<PaperHeaderRead, "status" | "attempts" | "updatedAt">

export function headerReadView(header: BackgroundRead | null | undefined, enabled: boolean, now = Date.now()): HeaderReadView {
  if (header?.status === "done") return "done"
  if (!enabled) return "off"
  if (!header || header.status === "queued") return "pending"
  if (header.attempts < HEADER_READ_MAX_ATTEMPTS) return "pending"
  // Sin intentos: una lectura «leyendo» reciente sigue viva; si no, falló.
  const age = now - Date.parse(header.updatedAt)
  return header.status === "reading" && age < HEADER_READ_STALE_MINUTES * 60_000 ? "pending" : "failed"
}

/* ── Normalización ────────────────────────────────────────────────────────── */

const strip = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "")

/** Letras que la mano (o el modelo) confunde con dígitos dentro de un número. */
const DIGIT_FIX: Record<string, string> = {
  O: "0", D: "0", Q: "0", I: "1", L: "1", "|": "1", l: "1", S: "5", s: "5", Z: "2", z: "2",
  B: "8", G: "6", b: "6", g: "9", q: "9", T: "7", A: "4",
}
export const toDigits = (value: string) => [...value].map((char) => DIGIT_FIX[char] ?? char).join("")

/** «null», «N/A», «-», «vacío»… son un campo en blanco, no un valor. */
const NULLISH = /^\s*(null|none|n\/?a|vac[ií]o|-+|\.+)?\s*$/i

export function present(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const text = String(raw)
  return NULLISH.test(text) ? null : text
}

/** Día y mes escritos («2-12», «02/12/26», «0212»). El año lo pone la fecha de referencia. */
export function normFecha(raw: string | null | undefined): { day: number; month: number } | null {
  const text = present(raw)
  if (text == null) return null
  // Una «M» o «N» suelta entre separadores es un 11 mal leído («M-12» por «11-12»).
  const groups = toDigits(text.replace(/(^|[^A-Za-z])[MmNn](?=[^A-Za-z]|$)/g, "$111")).match(/\d+/g)
  if (!groups) return null
  let day: number, month: number
  if (groups.length === 2 && groups[0]!.length === 4) {
    // «3011-26»: día y mes pegados antes del año (medido 2026-12-16 con Claude Opus 5.5).
    day = Number(groups[0]!.slice(0, 2)); month = Number(groups[0]!.slice(2, 4))
  } else if (groups.length >= 2) {
    day = Number(groups[0]); month = Number(groups[1])
  } else if (groups[0]!.length >= 4) {
    day = Number(groups[0]!.slice(0, 2)); month = Number(groups[0]!.slice(2, 4))
  } else return null
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null
  return { day, month }
}

/** «kpl 133», «KPL_133», «H-l4» → «KPL-133», «H-14». */
export function normEquipo(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const value = strip(text).toUpperCase().replace(/[\s._/]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")
  const match = value.match(/^([A-Z]{1,3})-?([0-9OISZBGDLQT|]{1,4})$/)
  if (!match) return value || null
  return `${match[1]}-${toDigits(match[2]!)}`
}

export function normTurno(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const value = strip(text).toUpperCase().replace(/[^A-Z0-9]/g, "")
  return value || null
}

/** Sólo dígitos y a lo más un punto decimal («6.7O6» → «6.706»; la coma cuenta como punto). */
export function normHoro(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  let value = toDigits(text.replace(",", ".")).replace(/[^0-9.]/g, "").replace(/^\.+|\.+$/g, "")
  if (!/\d/.test(value)) return null
  const parts = value.split(".")
  if (parts.length > 2) value = `${parts[0]}.${parts.slice(1).join("")}`
  return value
}

/* ── Ajuste a candidatos ──────────────────────────────────────────────────── */

export function levenshtein(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0]!
    previous[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = previous[j]!
      previous[j] = Math.min(above + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return previous[b.length]!
}

/** Clave de comparación de un código: sin guiones ni ceros a la izquierda («H-01» = «H1»). */
export function codeKey(code: string): string {
  return strip(code).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(^|[A-Z])0+(?=\d)/g, "$1")
}

/**
 * El candidato más cercano a `value` (a lo más `maxDistance` ediciones), o `null`
 * si no hay ninguno o si dos empatan sin ser idénticos: ante la duda, en blanco.
 */
export function snapTo<T>(value: string | null, candidates: readonly T[], keyOf: (candidate: T) => string, maxDistance = 1): T | null {
  if (value == null || candidates.length === 0) return null
  const key = codeKey(value)
  const scored = candidates
    .map((candidate) => ({ candidate, distance: levenshtein(key, codeKey(keyOf(candidate))) }))
    .sort((a, b) => a.distance - b.distance)
  const [best, second] = scored
  if (!best || best.distance > maxDistance) return null
  if (second && second.distance === best.distance) return best.distance === 0 ? best.candidate : null
  return best.candidate
}

/* ── Propuesta para el formulario ─────────────────────────────────────────── */

const DAY_MS = 86_400_000
const isoDay = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS

function isRealDate(iso: string): boolean {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number]
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

/**
 * Ventana de la fecha del papel respecto de la de referencia (la del archivo o la
 * subida): se escanean papeles de hasta dos semanas atrás, nunca de pasado mañana.
 */
export const PAPER_DATE_WINDOW = { before: 14, after: 1 } as const

/** La fecha escrita como `yyyy-mm-dd`, con el año que la deja dentro de la ventana; `null` si ninguno. */
export function resolvePaperDate(raw: string | null | undefined, referenceDate: string): string | null {
  const written = normFecha(raw)
  if (!written) return null
  const referenceYear = Number(referenceDate.slice(0, 4))
  const reference = dayNumber(referenceDate)
  for (const year of [referenceYear, referenceYear - 1, referenceYear + 1]) {
    const iso = isoDay(year, written.month, written.day)
    if (!isRealDate(iso)) continue
    const offset = dayNumber(iso) - reference
    if (offset <= PAPER_DATE_WINDOW.after && offset >= -PAPER_DATE_WINDOW.before) return iso
  }
  return null
}

/**
 * La regla del turno (medida 2026-12-10, suma de 1 a 3 aciertos en todos los
 * modelos probados): lo escrito que empieza con D sólo puede ser Día y con N,
 * Noche («D19», «DA», «Nch»). Si no, se ajusta a las opciones con una edición
 * de distancia. Un número o una letra de turno rotativo (A, B, C) no calza con
 * ninguna opción de la plantilla: queda en blanco.
 */
export function suggestTurno(raw: string | null | undefined, options: readonly { value: string; label: string }[]): string | null {
  const text = normTurno(raw)
  if (text == null || options.length === 0 || /^\d+$/.test(text)) return null
  const initialOf = (option: { value: string; label: string }) => normTurno(option.label)?.[0] ?? normTurno(option.value)?.[0]
  for (const letter of ["D", "N"]) {
    if (!text.startsWith(letter)) continue
    const matches = options.filter((option) => initialOf(option) === letter)
    if (matches.length === 1) return matches[0]!.value
  }
  return snapTo(text, options, (option) => normTurno(option.label) ?? option.value)?.value ?? null
}

/** Una lectura de horómetro ya registrada del equipo (reporte, mantención o telemetría). */
export interface KnownMeterReading { value: number; date: string }

/**
 * Margen fijo y avance máximo por día con que un horómetro escrito «calza» con
 * una lectura conocida. El experimento usó ±60 h sin fechas. Con la fecha de la
 * lectura, el horómetro sólo avanza: después de una lectura puede estar hasta
 * 24 h por día más arriba (un equipo no anda más), nunca más abajo; antes de
 * ella, al revés. Una ventana simétrica con lecturas de un mes atrás dejaba
 * calzar a un equipo vecino (H-16 por H-13 con «10» escrito en el inicio).
 */
const METER_SLACK = 60
const METER_PER_DAY = 24

/**
 * Días posibles del papel: el leído, o —si no se leyó— toda la ventana alrededor
 * de la fecha de referencia (el papel puede ser de hasta dos semanas antes).
 */
export interface PaperDayRange { from: string; to: string }

export function paperDayRange(date: string | null, referenceDate: string): PaperDayRange {
  if (date) return { from: date, to: date }
  const reference = dayNumber(referenceDate)
  const iso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10)
  return { from: iso(reference - PAPER_DATE_WINDOW.before), to: iso(reference + PAPER_DATE_WINDOW.after) }
}

export function meterFits(readings: readonly KnownMeterReading[] | undefined, value: number, range: PaperDayRange): boolean {
  if (!readings || readings.length === 0) return false
  const from = dayNumber(range.from), to = dayNumber(range.to)
  const dated = readings.map((reading) => ({ value: reading.value, day: dayNumber(reading.date) })).filter((reading) => Number.isFinite(reading.day))
  if (dated.length === 0) return readings.some((reading) => Math.abs(value - reading.value) <= METER_SLACK)
  // El papel antes de una lectura puede estar más abajo; después, más arriba. Nunca al revés.
  const fits = (reading: { value: number; day: number }) =>
    value >= reading.value - METER_SLACK - METER_PER_DAY * Math.max(0, reading.day - from)
    && value <= reading.value + METER_SLACK + METER_PER_DAY * Math.max(0, to - reading.day)
  // Se contrasta con el día de lectura más cercano antes y después del papel: una lectura lejana
  // (o mal fechada) abre tanto la ventana que lo deja pasar todo.
  const before = dated.filter((reading) => reading.day <= to)
  const after = dated.filter((reading) => reading.day >= from)
  const nearestBefore = before.length ? Math.max(...before.map((reading) => reading.day)) : null
  const nearestAfter = after.length ? Math.min(...after.map((reading) => reading.day)) : null
  const okBefore = nearestBefore === null || before.some((reading) => reading.day === nearestBefore && fits(reading))
  const okAfter = nearestAfter === null || after.some((reading) => reading.day === nearestAfter && fits(reading))
  return okBefore && okAfter
}

export interface HeaderSuggestionContext {
  /** La fecha del archivo, la indicada al subir o la de la subida (yyyy-mm-dd). */
  referenceDate: string
  /** Equipos activos de la faena de la página. */
  vehicles: readonly { id: string; code: string }[]
  turnoOptions: readonly { value: string; label: string }[]
  /**
   * Lecturas conocidas por equipo. Sólo los que se miden en horas: con los de
   * kilómetros la ventana por día no sirve y no se descarta nada.
   */
  knownReadings: ReadonlyMap<string, readonly KnownMeterReading[]>
}

export interface HeaderSuggestion {
  /** yyyy-mm-dd dentro de la ventana, o `null`. */
  date: string | null
  vehicleId: string | null
  turno: string | null
  horometroInicio: string | null
  horometroTermino: string | null
}

export const EMPTY_SUGGESTION: HeaderSuggestion = { date: null, vehicleId: null, turno: null, horometroInicio: null, horometroTermino: null }

/** Lo leído en bruto, ya con el detector de tinta aplicado: un campo sin trazo es blanco aunque el modelo diga algo. */
export function inkGated(read: Pick<PaperHeaderRead, "raw" | "ink">): HeaderValues {
  const out = { fecha: null, equipo: null, turno: null, inicio: null, termino: null } as HeaderValues
  for (const field of HEADER_FIELDS) {
    const value = present(read.raw?.[field])
    out[field] = read.ink && read.ink[field] === false ? null : value
  }
  return out
}

/**
 * Lo que se propone en el formulario a partir de lo leído. Cada campo es una
 * propuesta que la persona confirma con la foto al lado; lo dudoso va en blanco.
 * Mismo orden que la medición: horómetros conocidos primero (desempatan el
 * equipo), luego fecha, equipo, turno y la coherencia inicio/término.
 */
export function suggestFromHeader(read: Pick<PaperHeaderRead, "raw" | "ink">, context: HeaderSuggestionContext): HeaderSuggestion {
  const gated = inkGated(read)
  const date = resolvePaperDate(gated.fecha, context.referenceDate)
  const meterDate = paperDayRange(date, context.referenceDate)
  let inicio = normHoro(gated.inicio)
  let termino = normHoro(gated.termino)
  const codeOf = (vehicle: { code: string }) => vehicle.code

  // El equipo: el código más parecido de la faena. Si su horómetro conocido no
  // calza con lo escrito, se busca otro a dos ediciones que sí calce y sea único
  // (el modelo confunde «KPL-133» con «KPL-138», no con «H-4»).
  let equipo = normEquipo(gated.equipo)
  const meter = inicio != null ? Number(inicio) : termino != null ? Number(termino) : null
  if (meter != null && equipo != null) {
    const snapped = snapTo(equipo, context.vehicles, codeOf)
    if (!(snapped && meterFits(context.knownReadings.get(snapped.id), meter, meterDate))) {
      const key = codeKey(equipo)
      const alternatives = context.vehicles.filter((vehicle) =>
        levenshtein(key, codeKey(vehicle.code)) <= 2 && meterFits(context.knownReadings.get(vehicle.id), meter, meterDate))
      if (alternatives.length === 1) equipo = alternatives[0]!.code
    }
  }
  const vehicle = snapTo(equipo, context.vehicles, codeOf)

  // Un horómetro que no calza con ninguna lectura conocida del equipo es dudoso.
  const known = vehicle ? context.knownReadings.get(vehicle.id) : undefined
  if (known && known.length > 0) {
    if (inicio != null && !meterFits(known, Number(inicio), meterDate)) inicio = null
    if (termino != null && !meterFits(known, Number(termino), meterDate)) termino = null
  }
  // Un turno no dura más de 24 h y el término no baja del inicio: si no, ninguno de los dos es fiable.
  if (inicio != null && termino != null) {
    const start = Number(inicio), end = Number(termino)
    if (end < start || end - start > 24) { inicio = null; termino = null }
  }

  return {
    date,
    vehicleId: vehicle?.id ?? null,
    turno: suggestTurno(gated.turno, context.turnoOptions),
    horometroInicio: inicio,
    horometroTermino: termino,
  }
}
