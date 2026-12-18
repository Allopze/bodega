import { vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { nameKey } from "./normalize"
import type { MantEquipmentStatus, MantUnit } from "./types"

/**
 * Formatos del módulo (§14): miles con punto, decimales con coma, unidades
 * siempre visibles. Las fechas usan `formatDate` / `formatDateTime` de
 * `@/lib/utils` (dd-mm-aaaa); aquí sólo lo propio de lecturas y horas.
 */

const INTEGER = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 })
const ONE_DECIMAL = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: 1 })
/** Horas hombre: la columna es `numeric(8,2)`, así que hasta dos decimales (UI-TRV-1). */
const TWO_DECIMALS = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? INTEGER.format(value) : ONE_DECIMAL.format(value)
}

/** `40.312 km`, `5.400 h`. */
export function formatReading(value: number, unit: MantUnit): string {
  return `${formatNumber(value)} ${unit}`
}

export function unitName(unit: MantUnit): string {
  return unit === "km" ? "kilómetros" : "horas"
}

export function meterName(unit: MantUnit): string {
  return unit === "km" ? "odómetro" : "horómetro"
}

/**
 * «KA-115 · DZTH-66»: el código primero y la patente después, sin repetirla si es igual al código. Sin código, la patente
 * sola. Una sola función para el Panel, sus libros y los chips, sobre `vehicleIdentityParts` (SIM-TRV-7).
 */
export function equipmentText(code: string | null | undefined, plate: string | null | undefined): string {
  const { primary, secondary } = vehicleIdentityParts({ code, plate })
  return secondary ? `${primary} · ${secondary}` : primary
}

/** «Odómetro» / «Horómetro»: `meterName` con mayúscula, para el encabezado de una columna. */
export function meterLabel(unit: MantUnit): string {
  const name = meterName(unit)
  return `${name.charAt(0).toLocaleUpperCase("es-CL")}${name.slice(1)}`
}

/** `1,5 h`, `1,25 h`, `1 h`. Hasta dos decimales, como la base (UI-TRV-1). */
export function formatHours(hours: number): string {
  return `${TWO_DECIMALS.format(hours)} h`
}

/** Miles de tres en tres: «8.100», «1.234.567». Un punto que no cumple esto no es separador de miles. */
const THOUSANDS_GROUPS = /^\d{1,3}(\.\d{3})+$/
/** Dígitos de la parte entera que se aceptan al teclear. Más es un error de tecleo; el servidor además rechaza lecturas sobre 99.999.999. */
const MAX_READING_DIGITS = 9

/**
 * Lectura escrita con separador de miles mientras se tipea. «40312» →
 * `{ value: 40312, text: "40.312", stored: "40312" }`.
 *
 * La coma es el separador decimal (la columna admite un decimal: 5400,5 h). El punto es de
 * miles, de tres en tres, como sale el texto formateado que el campo vuelve a recibir al
 * escribir («8.100», «1.234.567»). Un punto seguido de uno o dos dígitos es decimal
 * («1234.5», y «1234.50» = 1234,5). Se descartan las letras y lo que sobre; el decimal se
 * corta en un dígito.
 *
 * Lo que no se puede leer sin adivinar —un punto de miles mal agrupado («5.4005»), más de
 * nueve dígitos, o coma y punto mezclados («1,234.5»)— devuelve `value: null` con
 * `invalid: true`, y `text`/`stored` con lo tecleado. Antes se truncaba en silencio (EQ-5).
 *
 * `stored` es lo que se guarda en el borrador: sin miles y con la coma pendiente
 * («5400,») para poder seguir escribiendo el decimal.
 */
export function parseReadingInput(raw: string): { value: number | null; text: string; stored: string; invalid?: true } {
  const cleaned = raw.replace(/[^\d.,]/g, "")
  if (!/\d/.test(cleaned)) return { value: null, text: "", stored: "" }
  // Lo que no se puede leer sin adivinar se marca, y no se trunca ni se corrige en silencio (EQ-5). `text` y
  // `stored` conservan lo tecleado para que quien escribe lo vea y lo corrija.
  const invalid = { value: null, text: cleaned, stored: cleaned, invalid: true as const }

  let integerPart: string
  let fraction: string | null = null
  const commas = cleaned.split(",").length - 1
  if (commas > 1) return invalid
  if (commas === 1) {
    const [before = "", after = ""] = cleaned.split(",")
    // Con coma decimal, la parte entera sólo puede llevar puntos de miles bien agrupados, y lo de después es sólo dígitos.
    if (after.includes(".") || (before.includes(".") && !THOUSANDS_GROUPS.test(before))) return invalid
    integerPart = before
    fraction = after.replace(/\D/g, "")
  } else {
    const dots = cleaned.split(".").length - 1
    const digitsAfterLastDot = cleaned.length - cleaned.lastIndexOf(".") - 1
    if (dots === 0) {
      integerPart = cleaned
    } else if (dots === 1 && digitsAfterLastDot <= 2) {
      // «1234.5», «1234.50» (= 1234,5) o «1234.» (punto recién escrito): decimal. El texto formateado nunca termina en punto.
      const [before = "", after = ""] = cleaned.split(".")
      integerPart = before
      fraction = after
    } else if (THOUSANDS_GROUPS.test(cleaned)) {
      // «8.100», «1.234.567»: miles de tres en tres.
      integerPart = cleaned
    } else {
      // «5.4005», «1234.567», «1.2.3»: el punto no agrupa de tres en tres ni es un decimal.
      return invalid
    }
  }
  const digits = integerPart.replace(/\D/g, "").replace(/^0+(?=\d)/, "")
  if (digits.length > MAX_READING_DIGITS) return invalid
  const whole = Number(digits || "0")
  const decimal = fraction === null ? null : fraction.slice(0, 1)
  const value = decimal ? Number(`${whole}.${decimal}`) : whole
  return {
    value,
    text: INTEGER.format(whole) + (decimal === null ? "" : `,${decimal}`),
    stored: (digits || "0") + (decimal === null ? "" : `,${decimal}`),
  }
}

/**
 * El nuevo `stored` del campo de lectura a partir del anterior y del texto que dejó el navegador (UI-APP-1, contrato C1).
 *
 * Al teclear, el campo recibe lo que ya mostraba más una tecla («4.031» + «2» = «4.0312»). Se parsea lo guardado más
 * el resto, así «4.0312» es 40312 y no «inválido». Al borrar desde el final, los puntos que quedan son de miles (el
 * texto mostrado es el formateado), así que se quitan y se lee el número: «4.031» sin el «1» es 403, no 4,0.
 * Pegar o editar en medio no es tecleo: se lee lo recibido tal cual, y lo que no se entiende queda marcado `invalid`.
 */
export function readingFromTyping(previousStored: string, next: string): string {
  const shown = parseReadingInput(previousStored)
  if (!shown.invalid && shown.text !== "") {
    if (next.startsWith(shown.text)) return parseReadingInput(previousStored + next.slice(shown.text.length)).stored
    if (next.length < shown.text.length && shown.text.startsWith(next)) return parseReadingInput(next.replace(/\./g, "")).stored
  }
  return parseReadingInput(next).stored
}

/** «faltan 141 km» / «pasada por 312 km». */
export function remainingText(status: Pick<MantEquipmentStatus, "remaining">, unit: MantUnit): string {
  if (status.remaining == null) return ""
  if (status.remaining === 0) return "ya corresponde"
  return status.remaining < 0
    ? `pasada por ${formatReading(-status.remaining, unit)}`
    : `faltan ${formatReading(status.remaining, unit)}`
}

/** «Toca la de 40.000 km · faltan 141 km». */
export function dueText(status: Pick<MantEquipmentStatus, "remaining" | "nextIntervalValue">, unit: MantUnit): string {
  if (status.nextIntervalValue == null) return ""
  return `Toca la de ${formatReading(status.nextIntervalValue, unit)} · ${remainingText(status, unit)}`
}

/**
 * «Scania R450»: marca y modelo en una sola línea. Muchos modelos de la planilla
 * de inventario ya traen la marca («Ford Cargo» + «Ford Cargo 5032 E»); en ese
 * caso se muestra el modelo tal cual en vez de repetirla. La marca se reconoce
 * sin importar tildes ni mayúsculas y sólo si termina en el límite de una
 * palabra: «Ford» no es prefijo de «Fordson».
 */
export function brandAndModel(brand: string | null | undefined, model: string | null | undefined): string {
  const brandText = brand?.trim() ?? ""
  const modelText = model?.trim() ?? ""
  if (!modelText) return brandText
  if (!brandText) return modelText
  const brandKey = nameKey(brandText)
  const modelKey = nameKey(modelText)
  const repeated = modelKey.startsWith(brandKey) && !/[a-z0-9]/.test(modelKey.charAt(brandKey.length))
  if (repeated) return modelText
  // La marca «Ford Cargo» con el modelo «Cargo 2628» se leía «Ford Cargo Cargo 2628»: si el
  // modelo empieza con las últimas palabras de la marca, ese tramo va una sola vez.
  const brandWords = brandText.split(/\s+/)
  const modelWords = modelText.split(/\s+/)
  for (let overlap = Math.min(brandWords.length - 1, modelWords.length); overlap > 0; overlap--) {
    const tail = nameKey(brandWords.slice(-overlap).join(" "))
    const head = nameKey(modelWords.slice(0, overlap).join(" "))
    if (tail === head) return [brandText, ...modelWords.slice(overlap)].join(" ")
  }
  return `${brandText} ${modelText}`
}

export const EQUIPMENT_STATE_LABEL = {
  vencida: "Vencida",
  proxima: "Próxima",
  al_dia: "Al día",
  sin_preventiva: "Sin información de preventiva",
  sin_lecturas: "Sin lecturas",
  sin_pauta: "Sin pauta",
  baja: "Dado de baja",
} as const

export const ITEM_VALUE_LABEL = { R: "Realizado", NR: "No realizado", NA: "No aplica" } as const

/** Una sola fuente para la revisión de un registro: la pantalla, la pestaña y los Excel dicen lo mismo (UI-REG-6). */
export const REVIEW_LABEL = { pendiente: "Por revisar", observado: "Observado", revisado: "Revisado" } as const

export const RECORD_STATUS_LABEL = { vigente: "Vigente", anulado: "Anulado" } as const

export const PHOTO_KIND_LABEL = {
  filtros: "Filtros usados",
  sticker: "Sticker de mantención",
  correctiva: "Foto del trabajo",
} as const

export function plural(count: number, one: string, many: string): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`
}

/** El comienzo de un texto largo en una sola línea, con «…» si se cortó (el motivo de una anulación en una tarjeta). */
export function clipText(text: string, max: number): string {
  const clean = text.replace(/\s+/gu, " ").trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/**
 * Qué mide el equipo, con su rótulo. Lo leen el alta, la incorporación, la pauta y el Panel, para que la misma
 * decisión («¿en qué se mide?») se nombre igual en todas partes (UI-TRV-11).
 */
export const UNIT_OPTIONS: { value: MantUnit; label: string }[] = [
  { value: "km", label: "Kilómetros" },
  { value: "h", label: "Horas" },
]

export function unitLabel(unit: MantUnit): string {
  return UNIT_OPTIONS.find((option) => option.value === unit)?.label ?? unit
}

/**
 * Días en taller del detalle, la lista y la línea de tiempo: «—» sin días calculables, «Mismo día» o «Desde hoy» en
 * cero, y «N días». `exited` dice si el equipo ya salió: un tramo cerrado el mismo día no es «Desde hoy» (UI-FIC-4,
 * UI-OT-7, UI-OT-26).
 */
export function workshopDaysText(days: number | null, state: { exited: boolean }): string {
  if (days == null) return "—"
  if (days === 0) return state.exited ? "Mismo día" : "Desde hoy"
  return plural(days, "día", "días")
}

/** «Preventiva 40.000 km» / «Correctiva». */
export function recordKindText(kind: "P" | "C", intervalValue: number | null, unit: MantUnit): string {
  return kind === "P" && intervalValue != null ? `Preventiva ${formatReading(intervalValue, unit)}` : kind === "P" ? "Preventiva" : "Correctiva"
}

/** Regla 10: «Registrado por X en nombre de Y» cuando quien ejecutó no es quien registró. */
export function executorText(input: {
  executorKind: "yo" | "otro_mecanico" | "externo"
  registeredByName: string
  executorName: string
}): string {
  if (input.executorKind === "yo") return input.registeredByName
  if (input.executorKind === "externo") return `${input.executorName} (taller externo) · registrado por ${input.registeredByName}`
  return `Registrado por ${input.registeredByName} en nombre de ${input.executorName}`
}

/** «Transmisión 40 L» o, sin litros (registro de antes de 2026-12-11), sólo «Transmisión». */
export function oilChangeText(change: { component: string; liters: number | null }): string {
  return change.liters != null ? `${change.component} ${formatNumber(change.liters)} L` : change.component
}
