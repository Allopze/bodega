import { levenshtein } from "@/lib/services/inspection-forms/header-read"
import { textKey } from "@/lib/services/inspection-forms/detail-read"
import type { IntakePerson } from "./paper-intake-types"

/**
 * El operador entrante, el saliente y el supervisor de turno del «Reporte de Equipos» se eligen de la
 * lista de personas de la plataforma (2026-12-16), nunca se escriben. Acá vive lo puro: qué tanto se
 * parece un nombre escrito a mano a cada persona, a quién se propone y en qué orden sale la lista.
 * Lo usan la revisión (en el navegador) y el registro automático (en el servidor).
 *
 * El papel trae el nombre de pila y el primer apellido, a veces con la inicial del segundo
 * («Luis Montanares S.»); el registro de trabajadores trae nombres y apellidos completos. Por eso se
 * compara palabra por palabra y en orden: una palabra de la persona que el papel no trae (el segundo
 * nombre, el segundo apellido) casi no cuenta, y una inicial vale por la palabra que empieza con ella.
 *
 * En las 56 páginas medidas con Claude (2026-12-16) la inicial del segundo apellido llega cambiada a
 * menudo («S.» leído «A.» o «J.») y a veces un apellido entero («Montanares» leído «Montalvarez»). De
 * ahí los dos niveles: uno tolerante para proponer (la persona lo confirma con la foto al lado) y uno
 * casi exacto para registrar sin nadie.
 */

/** Partículas de un nombre que no cuentan al comparar («Juan de la Fuente» = «Juan Fuente»). */
const PARTICLES = new Set(["de", "del", "la", "las", "los", "y"])

/** Las palabras de un nombre, sin tildes, puntuación ni partículas. */
export function nameTokens(name: string): string[] {
  return textKey(name).split(" ").filter((token) => token !== "" && !PARTICLES.has(token))
}

/* Los costos se llevan en décimas de letra para no arrastrar errores de punto flotante. */
const TENTHS = 10
/** Una palabra de la persona que lo escrito no trae (segundo nombre o segundo apellido). */
const SKIP_OWN = 1
/** Una inicial escrita que la persona no tiene («Luis Montanares S.» contra la cuenta «Luis Montanares»). */
const SKIP_WRITTEN_INITIAL = 5

/** Una palabra contra otra. Una inicial calza con la palabra que empieza con ella; si no, cuesta una letra. */
function pairCost(written: string, own: string): number {
  if (written.length === 1 || own.length === 1) return written[0] === own[0] ? 0 : TENTHS
  return levenshtein(written, own) * TENTHS
}

/** Lo escrito contra el nombre de la persona, palabra por palabra y en orden (programación dinámica). */
function alignedCost(written: readonly string[], own: readonly string[]): number {
  // previous[j]: costo de alinear las palabras escritas ya vistas con las primeras j de la persona.
  let previous = Array.from({ length: own.length + 1 }, (_, j) => j * SKIP_OWN)
  for (const [index, token] of written.entries()) {
    // Una palabra escrita que la persona no tiene cuenta entera. Una inicial suelta al final (la del
    // segundo apellido, que la cuenta puede no traer) cuesta media letra; una antes del apellido es
    // un nombre de pila y cuenta una letra: «J.R. Molina» no es «Gonzalo Andrés Vera Molina».
    const skipWritten = token.length > 1 ? token.length * TENTHS
      : index === written.length - 1 ? SKIP_WRITTEN_INITIAL : TENTHS
    const current = [previous[0]! + skipWritten]
    for (let j = 1; j <= own.length; j++) {
      current[j] = Math.min(
        previous[j - 1]! + pairCost(token, own[j - 1]!),
        current[j - 1]! + SKIP_OWN,
        previous[j]! + skipWritten,
      )
    }
    previous = current
  }
  return previous[own.length]!
}

/**
 * Cuánto se aleja lo escrito del nombre de la persona, en letras: «Raúl Fuensalda T.» está a 2,1 de
 * «Raúl Ignacio Fuenzalida Toro». En el orden del papel, nombre primero: en las 56 páginas medidas
 * nunca vino al revés, y probar el orden «Apellido Nombre» emparejaba el nombre de pila con el segundo
 * apellido de otra persona. `Infinity` si alguno no trae palabras.
 */
export function nameDistance(written: string, name: string): number {
  const tokens = nameTokens(written)
  const own = nameTokens(name)
  if (tokens.length === 0 || own.length === 0) return Infinity
  return alignedCost(tokens, own) / TENTHS
}

/** Letras de lo escrito, sin espacios: la vara contra la que se mide la distancia. */
function letterCount(written: string): number {
  return nameTokens(written).join("").length
}

export interface PersonScore {
  person: IntakePerson
  distance: number
}

const collator = new Intl.Collator("es", { sensitivity: "base" })

/** Las personas de la más a la menos parecida a lo escrito; a igual distancia, las de la faena primero. */
export function scorePeople(written: string, people: readonly IntakePerson[]): PersonScore[] {
  return people
    .map((person) => ({ person, distance: nameDistance(written, person.name) }))
    .filter((entry) => Number.isFinite(entry.distance))
    .sort((a, b) => a.distance - b.distance
      || Number(b.person.inWorksite) - Number(a.person.inWorksite)
      || collator.compare(a.person.name, b.person.name))
}

/** Hasta dónde una persona «se parece» a lo escrito: la mitad de sus letras. Sirve para proponer y para ordenar. */
function similarEnough(distance: number, letters: number): boolean {
  return distance <= letters * 0.5
}

/**
 * - `probable`: para proponerla en la revisión, que la persona confirma con la foto. Se parece (hasta
 *   la mitad de las letras cambiadas) y le gana por letra y media a la segunda.
 * - `strict`: para registrar sin nadie. Casi exacta (hasta un 20 % de las letras, mínimo una), de la
 *   faena de la página y al menos dos letras mejor que cualquier otra. Toda `strict` es `probable`.
 */
export type MatchLevel = "probable" | "strict"

/**
 * Letras que se le suman a alguien de otra faena al decidir a quién proponer. En las 56 páginas de
 * Santa Fe (2026-12-18), un apellido mal leído quedaba sin propuesta porque alguien de otra faena con
 * el mismo nombre de pila estaba a 0,6 letras; los operadores de un papel son de su faena.
 */
const OUTSIDE_WORKSITE = 2

/**
 * La persona que corresponde a lo escrito, o `null` si no hay una clara. Dos personas con el mismo
 * nombre empatan y no se propone ninguna: la lista muestra a las dos con su cargo y elige la persona.
 */
export function matchPerson(
  written: string | null | undefined,
  people: readonly IntakePerson[],
  level: MatchLevel,
): IntakePerson | null {
  if (!written) return null
  const letters = letterCount(written)
  if (letters < 2) return null
  // El papel es de una faena: alguien de otra se propone sólo si se parece bastante más que los de acá.
  const [best, second] = scorePeople(written, people)
    .map((entry) => ({ ...entry, distance: entry.distance + (entry.person.inWorksite ? 0 : OUTSIDE_WORKSITE) }))
    .sort((a, b) => a.distance - b.distance)
  if (!best) return null
  const gap = second ? second.distance - best.distance : Infinity
  if (level === "strict") {
    const fits = best.distance <= Math.max(1, Math.floor(letters * 0.2))
    return fits && gap >= 2 && best.person.inWorksite ? best.person : null
  }
  return similarEnough(best.distance, letters) && gap >= 1.5 ? best.person : null
}

/** Las claves de las personas que corresponden a esos nombres (ya registrados en reportes), sin repetir. */
export function keysForNames(names: readonly string[], people: readonly IntakePerson[]): string[] {
  const keys: string[] = []
  for (const name of names) {
    const key = matchPerson(name, people, "probable")?.key
    if (key && !keys.includes(key)) keys.push(key)
  }
  return keys
}

/** Cuántas parecidas a lo escrito encabezan la lista. */
const SIMILAR_FIRST = 5

/** Dentro de la faena, a quién se sube: a los operadores (cargo de operador o conductor; las cuentas al final) o a las cuentas. */
export type PeoplePreference = "operators" | "accounts"

function preferenceRank(person: IntakePerson, prefer: PeoplePreference | undefined): number {
  if (prefer === "operators") return person.operatesEquipment ? 0 : person.key.startsWith("w:") ? 1 : 2
  if (prefer === "accounts") return person.hasAccount ? 0 : 1
  return 0
}

/**
 * El orden de la lista desplegable:
 * 1. con algo escrito, las más parecidas a lo escrito (la mejor primero);
 * 2. las preferidas, en su orden (quienes operaron el equipo antes, quienes firmaron como supervisor);
 * 3. las de la faena de la página, según `prefer` (operadores primero, o cuentas primero);
 * 4. las demás. Dentro de 3 y 4, en orden alfabético.
 * `exclude` saca a alguien de los grupos 1 y 2 (el saliente no es el entrante), pero sigue en la lista.
 */
export function orderPeople(
  people: readonly IntakePerson[],
  options: { written?: string | null; preferredKeys?: readonly string[]; exclude?: readonly string[]; prefer?: PeoplePreference } = {},
): IntakePerson[] {
  const excluded = new Set(options.exclude ?? [])
  const ordered: IntakePerson[] = []
  const placed = new Set<string>()
  const place = (person: IntakePerson | undefined) => {
    if (!person || placed.has(person.key)) return
    placed.add(person.key)
    ordered.push(person)
  }
  if (options.written) {
    const letters = letterCount(options.written)
    scorePeople(options.written, people)
      .filter((entry) => !excluded.has(entry.person.key) && similarEnough(entry.distance, letters))
      .slice(0, SIMILAR_FIRST)
      .forEach((entry) => place(entry.person))
  }
  const byKey = new Map(people.map((person) => [person.key, person]))
  for (const key of options.preferredKeys ?? []) if (!excluded.has(key)) place(byKey.get(key))
  const rest = [...people].sort((a, b) => Number(b.inWorksite) - Number(a.inWorksite)
    || (a.inWorksite && b.inWorksite ? preferenceRank(a, options.prefer) - preferenceRank(b, options.prefer) : 0)
    || collator.compare(a.name, b.name))
  rest.forEach(place)
  return ordered
}
