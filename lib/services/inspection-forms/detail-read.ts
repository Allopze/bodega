import { headerReadView, levenshtein, present, toDigits, type HeaderReadStatus, type HeaderReadView } from "./header-read"

/**
 * Lo manuscrito del «Reporte de Equipos» fuera del encabezado (2026-12-16): el
 * operador, el área de trabajo, el control de mantención, las observaciones y lo
 * solucionado durante el turno. Lo lee el mismo lector que el encabezado (el
 * local o el proveedor que elija la administración, `paper-reader-settings.ts`),
 * en segundo plano y en una segunda consulta con su propio mosaico
 * (`detail-fields.ts`), para no tocar lo medido del encabezado.
 *
 * Acá vive lo puro: los tipos de lo guardado, la normalización, la propuesta
 * para el formulario y el cruce de las observaciones con las filas del papel
 * («las fallas»). Sin `sharp` ni servidor: la pantalla de revisión lo importa.
 *
 * Todo es propuesta: la persona la confirma con la foto al lado. Un campo sin
 * tinta según el detector queda en blanco aunque el modelo transcriba algo.
 */

/** Los ítems de «Control de mantención» que transcribe el lector, con los ids de la plantilla. */
export const DETAIL_CONTROL_FIELDS = [
  "faltante_ac_motor",
  "faltante_ac_transmision",
  "faltante_ac_corona",
  "faltante_otro",
  "lavado_hora_1",
  "lavado_hora_2",
  "sopleteo_hora_1",
  "sopleteo_hora_2",
  "sopleteo_hora_3",
  "engrase_hora_1",
  "carga_combustible",
] as const
export type DetailControlField = (typeof DETAIL_CONTROL_FIELDS)[number]

export const DETAIL_FIELDS = ["operador", "area", ...DETAIL_CONTROL_FIELDS, "observaciones", "solucionado"] as const
export type DetailField = (typeof DETAIL_FIELDS)[number]
export type DetailValues = Record<DetailField, string | null>

/** Versión del lector del detalle. Viaja con lo guardado para auditar con qué se leyó. */
export const DETAIL_READER_VERSION = "detalle/mosaico-2026-12-16"

/** Casillas del control que son una hora del día (HH:MM); el resto son números (HR/KM faltantes y litros). */
const HOUR_FIELDS: ReadonlySet<DetailControlField> = new Set([
  "lavado_hora_1", "lavado_hora_2", "sopleteo_hora_1", "sopleteo_hora_2", "sopleteo_hora_3", "engrase_hora_1",
])

export const EMPTY_DETAIL_VALUES: DetailValues = Object.freeze(
  Object.fromEntries(DETAIL_FIELDS.map((field) => [field, null])),
) as DetailValues

/**
 * Zonas con trazo según el detector de tinta. `false` = sin trazo: lo que diga el
 * modelo se descarta. `null` o ausente = no se pudo medir (no se filtra).
 */
export interface DetailInk {
  operador?: boolean | null
  area?: boolean | null
  control?: boolean | null
  observaciones?: boolean | null
  solucionado?: boolean | null
}

/** Lo que se guarda en `extraction.detail` de la página. Mismo ciclo que `PaperHeaderRead`. */
export interface PaperDetailRead {
  status: HeaderReadStatus
  attempts: number
  /** Instante ISO del último cambio de estado. */
  updatedAt: string
  readerVersion: string
  /** Quién leyó: `local`, `anthropic` o `commandcode`. */
  provider?: string | null
  model?: string | null
  ms?: number | null
  /** Lo que transcribió el modelo, tal cual; `null` = en blanco o ilegible. */
  raw?: DetailValues | null
  ink?: DetailInk | null
  /** Veces que el proveedor externo no atendió y la página volvió a la cola sin gastar intento. */
  deferred?: number
  /** Por qué falló (texto para el registro, no para la pantalla). */
  error?: string | null
}

/** Mismo criterio que el encabezado: `off`, `pending`, `done` o `failed`. */
export function detailReadView(detail: PaperDetailRead | null | undefined, enabled: boolean, now = Date.now()): HeaderReadView {
  return headerReadView(detail, enabled, now)
}

const INK_ZONE: Record<DetailField, keyof DetailInk> = {
  operador: "operador",
  area: "area",
  observaciones: "observaciones",
  solucionado: "solucionado",
  ...(Object.fromEntries(DETAIL_CONTROL_FIELDS.map((field) => [field, "control"])) as Record<DetailControlField, "control">),
}

/** Lo leído con el detector de tinta aplicado: una zona sin trazo es blanco aunque el modelo diga algo. */
export function detailInkGated(read: Pick<PaperDetailRead, "raw" | "ink">): DetailValues {
  const out = { ...EMPTY_DETAIL_VALUES }
  for (const field of DETAIL_FIELDS) {
    const value = present(read.raw?.[field])
    out[field] = read.ink?.[INK_ZONE[field]] === false ? null : value
  }
  return out
}

/* ── Normalización ────────────────────────────────────────────────────────── */

const strip = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "")

/** Clave para comparar textos escritos a mano: sin tildes ni puntuación, en minúsculas. */
export function textKey(value: string): string {
  return strip(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

/** Partículas de un nombre que van en minúscula salvo al comienzo («Juan de la Fuente»). */
const NAME_PARTICLES = new Set(["de", "del", "la", "las", "los", "y"])

/** «JUAN avendaño l.» → «Juan Avendaño L.». `null` si no queda un nombre (menos de dos letras). */
export function normPersonName(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const clean = text.replace(/[^\p{L}\s.'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120)
  if ((clean.match(/\p{L}/gu) ?? []).length < 2) return null
  return clean
    .split(" ")
    .map((word, index) => {
      const lower = word.toLocaleLowerCase("es")
      if (index > 0 && NAME_PARTICLES.has(lower)) return lower
      return lower.charAt(0).toLocaleUpperCase("es") + lower.slice(1)
    })
    .join(" ")
}

/** «TRANSVERSAL planta» → «Transversal planta». */
export function normArea(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const clean = text.replace(/[^\p{L}\p{N}\s.,/#°-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120)
  if (!/\p{L}|\p{N}/u.test(clean)) return null
  const lower = clean.toLocaleLowerCase("es")
  return lower.charAt(0).toLocaleUpperCase("es") + lower.slice(1)
}

/**
 * El texto conocido más parecido (nombres de operadores, áreas ya usadas), o el
 * mismo valor si ninguno calza o dos empatan. Calza con hasta un 20 % de
 * ediciones sobre la clave (mínimo una): «Javier Garces» ↔ «Javier Garcés C.».
 */
export function snapText(value: string | null, known: readonly string[]): string | null {
  if (value == null) return null
  const key = textKey(value)
  if (!key) return null
  let best: { text: string; key: string; distance: number } | null = null
  let tie = false
  for (const candidate of known) {
    const candidateKey = textKey(candidate)
    if (!candidateKey) continue
    const distance = levenshtein(key, candidateKey)
    if (!best || distance < best.distance) {
      best = { text: candidate, key: candidateKey, distance }
      tie = false
    } else if (distance === best.distance && candidateKey !== best.key) {
      tie = true
    }
  }
  if (!best || tie) return value
  return best.distance <= Math.max(1, Math.floor(key.length * 0.2)) ? best.text : value
}

/** El candidato con menor distancia, si le gana al segundo (de otra clave) por al menos `margin` ediciones. */
function clearBest(key: string, candidates: readonly string[], margin: number): { text: string; distance: number } | null {
  const scored = candidates
    .map((text) => ({ text, key: textKey(text) }))
    .filter((entry) => entry.key)
    .map((entry) => ({ ...entry, distance: levenshtein(key, entry.key) }))
    .sort((a, b) => a.distance - b.distance)
  const [best] = scored
  if (!best) return null
  const second = scored.find((entry) => entry.key !== best.key)
  return second && second.distance - best.distance < margin ? null : best
}

/**
 * El nombre del operador ajustado a uno ya registrado en la faena. Primero como
 * cualquier texto (hasta un 20 % de ediciones). Si no calza, la letra de un
 * apellido suele llegar mal leída («Javier Garrido C.» por «Javier Garcés C.»):
 * se acepta el registrado con el mismo nombre de pila, la misma inicial del
 * apellido y la misma inicial final, o con el mismo apellido aunque falle el
 * nombre («Danilo Garcés C.»). Siempre que le gane claro al segundo. Un
 * apellido con otra inicial es otra persona: no se ajusta.
 */
export function snapName(value: string | null, known: readonly string[]): string | null {
  if (value == null) return null
  const direct = snapText(value, known)
  if (direct !== value || known.length === 0) return direct
  const tokens = textKey(value).split(" ")
  if (tokens.length < 2) return value
  const [first, second] = tokens as [string, string]
  const rest = tokens.slice(1).join(" ")
  const last = tokens[tokens.length - 1]!
  const eligible = known.filter((candidate) => {
    const parts = textKey(candidate).split(" ")
    if (parts.length < 2) return false
    const candidateRest = parts.slice(1).join(" ")
    const sameSurname = levenshtein(rest, candidateRest) <= Math.max(1, Math.floor(candidateRest.length * 0.25))
    const sameShape = levenshtein(parts[0]!, first) <= 1
      && parts[1]![0] === second[0]
      && parts[parts.length - 1]![0] === last[0]
    return sameSurname || sameShape
  })
  return clearBest(textKey(value), eligible, 2)?.text ?? value
}

/**
 * El área ajustada a una ya registrada en la faena: hasta un 40 % de ediciones
 * («Tranque sal» → «Transversal»), si le gana claro a la segunda y los números
 * coinciden («Patio 2» nunca pasa a «Patio 1»).
 */
export function snapArea(value: string | null, known: readonly string[]): string | null {
  if (value == null) return null
  const key = textKey(value)
  const digits = (text: string) => text.replace(/\D/g, "")
  const eligible = known.filter((candidate) => digits(textKey(candidate)) === digits(key))
  const direct = snapText(value, eligible)
  if (direct !== value) return direct
  const best = clearBest(key, eligible, 2)
  if (!best) return value
  return best.distance <= Math.floor(Math.max(key.length, textKey(best.text).length) * 0.4) ? best.text : value
}

/** Unidades que se escriben junto al número («34 lts», «120 hrs») y que no son dígitos confundidos. */
const UNIT_WORDS = /\b(?:litros?|lts?|hrs?|horas?|kms?|km|l|h)\b\.?/gi

/**
 * Un número del control de mantención (HR/KM faltantes, litros): dígitos y a lo
 * más un punto decimal; la coma cuenta como punto. `null` si no hay dígitos o si
 * pasa de 7 cifras (no es una lectura plausible).
 */
export function normNumber(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const token = text
    .replace(UNIT_WORDS, " ")
    .match(/[\dOoDQIl|SsZzBGgqT][\dOoDQIl|SsZzBGgqT.,]*/g)
    ?.find((candidate) => /\d/.test(candidate))
  if (!token) return null
  let value = toDigits(token.replace(",", ".")).replace(/[^0-9.]/g, "").replace(/^\.+|\.+$/g, "")
  if (!/\d/.test(value)) return null
  const parts = value.split(".")
  if (parts.length > 2) value = `${parts[0]}.${parts.slice(1).join("")}`
  return value.replace(".", "").length > 7 ? null : value
}

const pad = (value: number) => String(value).padStart(2, "0")

/** Una hora del día escrita a mano («10.30», «1030», «8 hrs», «10:30») como «HH:MM»; `null` si no es una hora. */
export function normHour(raw: string | null | undefined): string | null {
  const text = present(raw)
  if (text == null) return null
  const value = toDigits(text.trim().replace(/\s*(?:hrs?|horas?)\.?\s*$/i, ""))
  const withMinutes = value.match(/^(\d{1,2})\s*[:.,hH ]\s*(\d{2})$/) ?? value.match(/^(\d{1,2})(\d{2})$/)
  if (withMinutes) {
    const hours = Number(withMinutes[1]), minutes = Number(withMinutes[2])
    return hours <= 23 && minutes <= 59 ? `${pad(hours)}:${pad(minutes)}` : null
  }
  const onlyHours = value.match(/^(\d{1,2})$/)
  return onlyHours && Number(onlyHours[1]) <= 23 ? `${pad(Number(onlyHours[1]))}:00` : null
}

/** Texto libre: renglones sin espacios de más, sin renglones vacíos, con tope de largo. */
export function normFreeText(raw: string | null | undefined, max = 2000): string | null {
  const text = present(raw)
  if (text == null) return null
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean)
  const out = lines.join("\n").slice(0, max).trim()
  return out || null
}

/* ── Propuesta para el formulario ─────────────────────────────────────────── */

export interface DetailSuggestionContext {
  /** Operadores ya registrados en reportes de la faena: el leído se ajusta a uno de ellos si calza. */
  operators: readonly string[]
  /** Áreas ya registradas en la faena. */
  areas: readonly string[]
}

export interface DetailSuggestion {
  operador: string | null
  area: string | null
  /** Id del ítem de «Control de mantención» → valor listo para el campo. Sólo los que traen algo. */
  controlMantencion: Partial<Record<DetailControlField, string>>
  observaciones: string | null
  solucionado: string | null
}

export const EMPTY_DETAIL_SUGGESTION: DetailSuggestion = Object.freeze({
  operador: null,
  area: null,
  controlMantencion: Object.freeze({}),
  observaciones: null,
  solucionado: null,
}) as DetailSuggestion

/** Lo que se propone a partir de lo leído. Cada campo es una propuesta que la persona confirma con la foto. */
export function suggestFromDetail(read: Pick<PaperDetailRead, "raw" | "ink">, context: DetailSuggestionContext): DetailSuggestion {
  const gated = detailInkGated(read)
  const controlMantencion: Partial<Record<DetailControlField, string>> = {}
  for (const field of DETAIL_CONTROL_FIELDS) {
    const value = HOUR_FIELDS.has(field) ? normHour(gated[field]) : normNumber(gated[field])
    if (value != null) controlMantencion[field] = value
  }
  return {
    operador: snapName(normPersonName(gated.operador), context.operators),
    area: snapArea(normArea(gated.area), context.areas),
    controlMantencion,
    observaciones: normFreeText(gated.observaciones),
    solucionado: normFreeText(gated.solucionado),
  }
}

/* ── Las fallas: qué fila del papel menciona cada observación ─────────────── */

/**
 * Términos con que el operador nombra cada fila del papel, ya sin tildes y en
 * minúsculas. Un `*` final es prefijo («neumatic*» = neumático, neumáticos).
 * `weak`: términos ambiguos que cuentan sólo si el trozo no trae ninguno de
 * `unless` («freno» sin «de mano»; «rueda» sin «perno»). Lo que no es una fila
 * del papel («cadena de levante», «arranque», «horquilla») no se asigna: queda
 * en las observaciones.
 */
const ROW_TERMS: readonly { itemId: string; terms: readonly string[]; weak?: readonly string[]; unless?: readonly string[] }[] = [
  // «Luz del check prendida» es el tablero, no las luces del equipo.
  { itemId: "luces", terms: ["foco*", "ampollet*", "faro*"], weak: ["luz", "luces"], unless: ["check", "testigo*", "tablero*", "indicador*"] },
  { itemId: "baliza", terms: ["baliza*", "circulina*"] },
  { itemId: "bocina", terms: ["bocina*"] },
  { itemId: "alarma_retroceso", terms: ["alarma*", "retroceso"] },
  // «Gotea» solo no: «se gotea con lluvia» es la cabina, no una fuga de aceite.
  { itemId: "fuga_aceite_frenos", terms: ["fuga*", "filtracion*", "bota aceite", "pierde aceite", "perdida de aceite", "gotea aceite"] },
  { itemId: "espejos", terms: ["espejo*", "retrovisor*"] },
  { itemId: "cinturon_seguridad", terms: ["cinturon*"] },
  {
    itemId: "freno_servicio",
    terms: ["pedal de freno", "freno de servicio", "frenos de servicio"],
    weak: ["freno*"],
    unless: ["freno de mano", "freno mano", "estacionamiento", "luz de freno", "luces de freno", "luz freno", "luces freno"],
  },
  { itemId: "freno_estacionamiento", terms: ["freno de mano", "freno mano", "estacionamiento"] },
  // El techo y los vidrios son de la cabina. «Limpia parabrisas» no: es el limpiador, que no tiene fila.
  {
    itemId: "estado_carroceria",
    terms: ["carroceria*", "vidrio*", "techo*", "puerta*", "cabina*", "abolladura*", "ventana*"],
    weak: ["parabrisa*"],
    unless: ["limpia*", "limpiaparabrisa*"],
  },
  { itemId: "neumaticos_llantas", terms: ["neumatic*", "llanta*", "pinchaz*", "pinchad*"], weak: ["rueda*", "goma*"], unless: ["perno*", "tuerca*"] },
  { itemId: "nivel_agua", terms: ["agua", "refrigerante*", "radiador*"] },
  { itemId: "nivel_aceite_motor", terms: ["aceite motor", "aceite de motor", "aceite del motor"] },
  // «Cilindro hidráulico con juego» es el cilindro, no el nivel del aceite.
  {
    itemId: "nivel_aceite_hidraulico",
    terms: ["aceite hidraulic*", "nivel hidraulic*", "nivel de aceite hidraulic*"],
    weak: ["hidraulic*"],
    unless: ["cilindro*", "manguera*", "piston*", "bomba*", "gato*", "fuga*", "juego*"],
  },
  { itemId: "extintor", terms: ["extintor*", "extinguidor*"] },
  {
    itemId: "tableros_instrumentos",
    terms: ["tablero*", "instrumento*", "testigo*", "indicador*", "pantalla*", "codigo de falla", "codigo falla", "codigo de fallo", "codigo fallo", "cod falla", "check"],
  },
  { itemId: "direccion", terms: ["direccion*", "volante*"] },
  { itemId: "estado_asiento", terms: ["asiento*"] },
  { itemId: "pernos_tuercas_rueda", terms: ["perno*", "tuerca*"] },
  { itemId: "estado_rotor", terms: ["rotor*"] },
  { itemId: "estado_garra", terms: ["garra*"] },
  { itemId: "estado_link_pasadores", terms: ["link*", "pasador*", "bulon*"] },
  { itemId: "estado_orugas", terms: ["oruga*"] },
  { itemId: "estado_balde", terms: ["balde*"] },
  { itemId: "estado_ampliroll", terms: ["ampliroll*"] },
]

/** Lo que dice que algo está mal, no sólo que se revisó. */
const FAILURE_TERMS: readonly string[] = [
  "mal", "malo*", "mala*", "falla*", "fallo*", "fallando", "averia*", "averiad*", "defectuos*", "deficiente*",
  "no funciona*", "no enciende*", "no prende*", "no suena*", "no anda*", "no marca*", "no tiene", "sin funcionar",
  "roto*", "rota*", "quebrad*", "trizad*", "cortad*", "reventad*", "danad*", "dano*", "despegad*", "quemad*",
  "falta*", "fuga*", "gotea*", "pierde*", "bota*", "suelt*", "desgast*", "gastad*", "holgur*", "holgad*",
  "bajo", "baja", "pinchad*", "pinchaz*", "debil*", "problema*", "dificultad*", "cuesta", "ruido*", "recalienta*",
  // Una luz de «check» sólo se anota cuando está encendida: es un aviso de falla.
  "check",
]

/** Frases que niegan una falla («sin fallas», «no presenta problemas»): se quitan antes de buscar las de arriba. */
const NO_FAILURE = /\b(?:sin|no presenta|no tiene|no hay) (?:fallas?|problemas?|novedad(?:es)?|danos?)\b/g

/**
 * Raíces desde las cuales se tolera una letra de diferencia: lo escrito a mano
 * llega con faltas («parabriza», «trisado», «paribrisas no fuciona»), y el lector
 * lo transcribe tal cual. Con raíces más cortas la tolerancia confunde palabras
 * distintas («motor» con «rotor», «barra» con «garra»).
 */
const FUZZY_FROM = 6

function wordMatches(word: string, termWord: string, prefix: boolean): boolean {
  if (prefix ? word.startsWith(termWord) : word === termWord) return true
  if (termWord.length < FUZZY_FROM) return false
  if (!prefix) return levenshtein(word, termWord) <= 1
  for (const length of [termWord.length - 1, termWord.length, termWord.length + 1]) {
    if (word.length >= length && levenshtein(word.slice(0, length), termWord) <= 1) return true
  }
  return false
}

/** ¿El trozo (clave con espacios a los lados) trae el término? Varias palabras van seguidas; el `*` vale en la última. */
function hasTerm(paddedKey: string, term: string): boolean {
  const prefix = term.endsWith("*")
  const termWords = (prefix ? term.slice(0, -1) : term).split(" ")
  const words = paddedKey.trim().split(" ")
  for (let start = 0; start + termWords.length <= words.length; start++) {
    if (termWords.every((termWord, index) => wordMatches(words[start + index]!, termWord, prefix && index === termWords.length - 1))) return true
  }
  return false
}

/**
 * Trozos de una observación: por renglón, punto y coma, viñeta, guion entre
 * espacios y la coma o el punto que no están dentro de un número («6.706»,
 * «2,5» y «#522736-4» quedan enteros).
 */
export function splitObservations(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/[\n;•]|\s[-–—]\s|(?<!\d)[.,]|[.,](?!\d)/)
    .map((fragment) => fragment.replace(/^[\s\-–—•*·=:]+|[\s\-–—•*·=:]+$/g, "").trim())
    .filter((fragment) => /\p{L}/u.test(fragment))
}

export interface ObservationMatch {
  /** Id de la fila del papel en la columna del camión (`bocina`, `neumaticos_llantas`…). */
  itemId: string
  /** El trozo de la observación que la menciona, tal como quedó escrito. */
  fragment: string
  /** El trozo dice que algo está mal («mala», «no funciona», «falta», «trizado»…), no sólo que se revisó. */
  failure: boolean
}

/** Qué filas del papel menciona la observación, trozo por trozo y en el orden escrito. */
export function matchObservationRows(text: string | null | undefined): ObservationMatch[] {
  const value = present(text)
  if (value == null) return []
  const matches: ObservationMatch[] = []
  for (const fragment of splitObservations(value)) {
    const key = ` ${textKey(fragment)} `
    const failure = FAILURE_TERMS.some((term) => hasTerm(key.replace(NO_FAILURE, " "), term))
    for (const row of ROW_TERMS) {
      const strong = row.terms.some((term) => hasTerm(key, term))
      const weak = !strong && (row.weak ?? []).some((term) => hasTerm(key, term)) && !(row.unless ?? []).some((term) => hasTerm(key, term))
      if (!strong && !weak) continue
      if (matches.some((match) => match.itemId === row.itemId && match.fragment === fragment)) continue
      matches.push({ itemId: row.itemId, fragment, failure })
    }
  }
  return matches
}

export interface RowObservation {
  /** Los trozos que mencionan la fila, en orden. */
  fragments: string[]
  /** Alguno dice que está mal. */
  failure: boolean
}

/** Las menciones agrupadas por fila. */
export function observationsByRow(text: string | null | undefined): Map<string, RowObservation> {
  const byRow = new Map<string, RowObservation>()
  for (const match of matchObservationRows(text)) {
    const entry = byRow.get(match.itemId) ?? { fragments: [], failure: false }
    if (!entry.fragments.includes(match.fragment)) entry.fragments.push(match.fragment)
    entry.failure ||= match.failure
    byRow.set(match.itemId, entry)
  }
  return byRow
}

/** El comentario de la falla a partir de los trozos que la mencionan (el campo admite 500 caracteres). */
export function observationComment(fragments: readonly string[]): string {
  return fragments.join("; ").slice(0, 500)
}

/**
 * Lo que dice «nada que informar» (ya sin tildes ni signos, como `textKey`): «Sin novedad», «S/O»,
 * «Equipo operativo», «OK». Es una lista de lo NEUTRO y no de las fallas a propósito: lo que se
 * escribe en observaciones casi siempre es un problema y se escribe de mil formas («queda pegado el
 * pedal de acercamiento» no trae ninguna palabra de falla), así que una lista de fallas siempre se
 * queda corta.
 */
const NOTHING_TO_REPORT = new RegExp(
  "^(?:(?:el |la )?(?:equipo|maquina|unidad|todo) )?"
  + "(?:sin (?:novedad(?:es)?|observacion(?:es)?|obs|comentarios?|fallas?|problemas?|detalles?)"
  + "|ok|bien|normal|operativ[oa]|en buen estado|buen estado|ninguna?|nada|no hay|n a|na|s o|so)$",
)

/**
 * Los trozos de un texto libre (observaciones, lo solucionado) que informan algo: todos menos los que
 * dicen que no hay nada que informar. Vacío = el texto no dice nada que una persona tenga que leer.
 */
export function reportableFragments(text: string | null | undefined): string[] {
  const value = present(text)
  if (value == null) return []
  return splitObservations(value).filter((fragment) => !NOTHING_TO_REPORT.test(textKey(fragment)))
}
