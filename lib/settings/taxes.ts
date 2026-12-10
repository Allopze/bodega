/**
 * Impuestos con vigencia: IVA e IEC (fijo y variable).
 *
 * La pregunta que hay que contestar no es «cuánto vale el IVA hoy» sino «cuánto
 * valía el día del documento»: una OC de marzo se liquida con el IVA de marzo y
 * una carga de combustible con el IEC de su `load_date`. Por eso este módulo no
 * guarda números sueltos sino que consulta `setting_rate_versions` a través de
 * `lib/settings/versioned-rates.ts`, que es la pieza que ya sabe leer la
 * vigencia aplicable y protege el histórico (una vigencia pasada no se edita).
 *
 * Dos reglas:
 *  - las funciones que resuelven una tasa aceptan el cliente de base
 *    (`SettingsClient`). Dentro de una transacción se pasa `tx`: PGlite tiene
 *    una sola conexión y leer con `db` desde dentro cuelga.
 *  - este módulo es **de servidor**. Un componente cliente no puede importarlo
 *    (arrastra `@/db`); las pantallas reciben los valores y los rótulos por
 *    props desde el server component.
 */
import { db } from "@/db"
import { todayInChile } from "@/lib/utils"
import type { SettingsActor, SettingsClient } from "./core"
import { SETTING_KEYS, type VersionedRateKey } from "./keys"
import {
  addRateVersion,
  getRateAt,
  listRateVersions,
  type RateVersionRow,
} from "./versioned-rates"

/* ── Defaults ────────────────────────────────────────────────────────────── */

/** IVA vigente en Chile desde 2020: 19 %. Se guarda como factor, no como 19. */
export const DEFAULT_IVA_RATE = 0.19
/** IEC fijo del diésel, CLP por litro (valor histórico de la plataforma). */
export const DEFAULT_IEC_FIXED_RATE = 104.67
/** IEC variable del diésel, CLP por litro (valor histórico de la plataforma). */
export const DEFAULT_IEC_VARIABLE_RATE = 82.07

/**
 * Unidad de la tasa. `factor` se guarda como 0,19 (19 %) y se muestra en %;
 * `clp_per_liter` se guarda y se muestra en pesos por litro.
 */
export type TaxRateUnit = "factor" | "clp_per_liter"

export interface TaxRateSpec {
  /** Clave en `setting_rate_versions`. */
  key: VersionedRateKey
  label: string
  unit: TaxRateUnit
  /**
   * Valor para documentos anteriores a la primera vigencia registrada (la
   * migración siembra 2020-01-01, así que en la práctica sólo aplica a fechas
   * previas o a una base sin semilla).
   */
  fallback: number
  min: number
  /** Tope de cordura. `null` = sin tope (cualquier valor ≥ `min`). */
  max: number | null
  description: string
}

const TAX_RATE_LIST = {
  iva: {
    key: SETTING_KEYS.taxIva,
    label: "IVA",
    unit: "factor",
    fallback: DEFAULT_IVA_RATE,
    min: 0,
    // 100 % es el techo legal imaginable: un IVA de 1,19 no es una tasa.
    max: 1,
    description:
      "Impuesto al valor agregado sobre el neto de la orden de compra, de la propuesta de facturación y de la carga de combustible.",
  },
  iecFixed: {
    key: SETTING_KEYS.fuelIecFixed,
    label: "IEC fijo",
    unit: "clp_per_liter",
    fallback: DEFAULT_IEC_FIXED_RATE,
    min: 0,
    max: null,
    description:
      "Impuesto específico a los combustibles, componente fijo en pesos por litro que se aplica a cada carga.",
  },
  iecVariable: {
    key: SETTING_KEYS.fuelIecVariable,
    label: "IEC variable",
    unit: "clp_per_liter",
    fallback: DEFAULT_IEC_VARIABLE_RATE,
    min: 0,
    max: null,
    description:
      "Componente variable del impuesto específico a los combustibles, en pesos por litro.",
  },
} as const satisfies Record<string, TaxRateSpec>

export type TaxKind = keyof typeof TAX_RATE_LIST

/** Mismo mapa con los tipos ensanchados, para pasarlo como dato a la UI. */
export const TAX_RATES: Readonly<Record<TaxKind, TaxRateSpec>> = TAX_RATE_LIST

export const TAX_KINDS = Object.keys(TAX_RATE_LIST) as TaxKind[]

export function isTaxKind(value: unknown): value is TaxKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TAX_RATE_LIST, value)
}

/** Spec de un impuesto. Falla con un mensaje legible si la clave no existe. */
export function taxRateSpec(kind: TaxKind): TaxRateSpec {
  const spec = TAX_RATE_LIST[kind]
  if (!spec) throw new Error(`Impuesto desconocido: ${String(kind)}`)
  return spec
}

/**
 * Fallback cuando el documento es anterior a la primera vigencia registrada.
 *
 * Es el único `process.env` de este módulo y existe por compatibilidad: antes de
 * la tabla de vigencias el IVA salía de `TAX_RATE` (ver `billing/money.ts`, que
 * conserva la misma variable como último recurso). Se valida igual que allí —
 * un `TAX_RATE` corrupto no puede producir una tasa absurda.
 */
function fallbackRate(kind: TaxKind): number {
  if (kind !== "iva") return TAX_RATE_LIST[kind].fallback
  const parsed = Number(process.env.TAX_RATE)
  return Number.isFinite(parsed) && parsed >= 0 && parsed < 1 ? parsed : DEFAULT_IVA_RATE
}

/* ── Fechas de documento ─────────────────────────────────────────────────── */

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

/** `YYYY-MM-DD` que además existe en el calendario (2026-02-31 no). */
export function isPlainDate(value: string): boolean {
  if (!PLAIN_DATE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/**
 * Día civil del documento a partir de sus fechas candidatas, en orden de
 * preferencia (emisión, luego creación).
 *
 * Acepta dos formas porque el repositorio guarda las dos: columnas de fecha sin
 * hora (`YYYY-MM-DD`) y timestamps ISO. Un `YYYY-MM-DD` se respeta tal cual
 * —pasarlo por `todayInChile` lo correría al día anterior, porque `new Date()`
 * lo interpreta como medianoche UTC—; un instante sí se lleva a hora de Chile,
 * que es el día con el que se declaró el documento. Sin candidatos válidos cae
 * a hoy: nunca inventa una fecha del pasado.
 */
export function documentDay(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    const value = candidate?.trim()
    if (!value) continue
    if (isPlainDate(value)) return value
    const instant = Date.parse(value)
    if (Number.isFinite(instant)) return todayInChile(instant)
  }
  return todayInChile()
}

/* ── Lectura ─────────────────────────────────────────────────────────────── */

/**
 * IVA vigente en `isoDate` (la fecha del documento).
 *
 * Si el documento es anterior a la primera vigencia registrada devuelve el
 * fallback: no se extrapola una tasa hacia atrás.
 */
export async function getIvaAt(isoDate: string, client: SettingsClient = db): Promise<number> {
  return getRateAt(SETTING_KEYS.taxIva, isoDate, fallbackRate("iva"), client)
}

export interface IecRates {
  fixed: number
  variable: number
  /** Fijo + variable, en CLP por litro. */
  total: number
}

/**
 * IEC (fijo y variable) vigente en `isoDate`. Se resuelven juntos porque
 * `calculateFuelAmounts` los necesita juntos y separarlos invitaría a que una
 * carga usara la fecha para uno y el default para el otro.
 */
export async function getIecAt(isoDate: string, client: SettingsClient = db): Promise<IecRates> {
  const [fixed, variable] = await Promise.all([
    getRateAt(SETTING_KEYS.fuelIecFixed, isoDate, fallbackRate("iecFixed"), client),
    getRateAt(SETTING_KEYS.fuelIecVariable, isoDate, fallbackRate("iecVariable"), client),
  ])
  return { fixed, variable, total: fixed + variable }
}

/** Lo que rige para un impuesto en una fecha, con su historial y su próxima vigencia. */
export interface TaxSnapshot {
  /** Valor aplicable en la fecha consultada. */
  value: number
  /** Vigencia de la que sale `value`; `null` cuando viene del fallback. */
  effectiveFrom: string | null
  /** `true` si el documento es anterior a la primera vigencia registrada. */
  fromFallback: boolean
  /** Primera vigencia estrictamente futura ya cargada, si hay. */
  upcoming: RateVersionRow | null
  /** Todas las vigencias, de la más nueva a la más antigua. */
  versions: RateVersionRow[]
}

export interface TaxContext {
  /** Fecha con la que se resolvió «lo vigente» (hoy, hora de Chile). */
  asOf: string
  iva: TaxSnapshot
  iecFixed: TaxSnapshot
  iecVariable: TaxSnapshot
  /** IEC total por litro vigente hoy. */
  iecTotal: number
}

async function snapshot(kind: TaxKind, asOf: string, client: SettingsClient): Promise<TaxSnapshot> {
  const spec = taxRateSpec(kind)
  const versions = await listRateVersions(spec.key, client)
  // `listRateVersions` entrega de la más nueva a la más antigua: la primera que
  // no supere la fecha es la aplicable, y la primera que la supere es la próxima.
  const applicable = versions.find((row) => row.effectiveFrom <= asOf)
  const upcoming = versions.find((row) => row.effectiveFrom > asOf) ?? null
  if (!applicable) {
    return { value: fallbackRate(kind), effectiveFrom: null, fromFallback: true, upcoming, versions }
  }
  return {
    value: applicable.value,
    effectiveFrom: applicable.effectiveFrom,
    fromFallback: false,
    upcoming,
    versions,
  }
}

/**
 * Contexto completo: qué rige hoy para IVA e IEC, qué viene y el historial.
 *
 * Es la lectura que usan la pantalla de Impuestos y la vista previa de una carga
 * de combustible, que se calcula con la tasa de hoy porque la fecha todavía no
 * se eligió.
 */
export async function getCurrentTaxContext(client: SettingsClient = db): Promise<TaxContext> {
  const asOf = todayInChile()
  const [iva, iecFixed, iecVariable] = await Promise.all([
    snapshot("iva", asOf, client),
    snapshot("iecFixed", asOf, client),
    snapshot("iecVariable", asOf, client),
  ])
  return {
    asOf,
    iva,
    iecFixed,
    iecVariable,
    iecTotal: iecFixed.value + iecVariable.value,
  }
}

/**
 * Historial de vigencias de un impuesto, de la más nueva a la más antigua.
 * Acepta el nombre corto (`"iva"`, `"iecFixed"`, `"iecVariable"`) o la clave
 * real (`"tax.iva"`).
 */
export async function listTaxVersions(
  kindOrKey: TaxKind | VersionedRateKey,
  client: SettingsClient = db,
): Promise<RateVersionRow[]> {
  return listRateVersions(taxKeyFor(kindOrKey), client)
}

function taxKeyFor(kindOrKey: TaxKind | VersionedRateKey): VersionedRateKey {
  if (isTaxKind(kindOrKey)) return taxRateSpec(kindOrKey).key
  const known = TAX_KINDS.some((kind) => taxRateSpec(kind).key === kindOrKey)
  if (!known) throw new Error(`La clave ${kindOrKey} no es un impuesto con vigencia`)
  return kindOrKey
}

/* ── Escritura ───────────────────────────────────────────────────────────── */

export interface SaveTaxVersionInput {
  kind: TaxKind
  /** Primer día desde el que rige (`YYYY-MM-DD`). Las pasadas se rechazan. */
  effectiveFrom: string
  /** En la unidad del impuesto: factor 0,19 para IVA, CLP/litro para IEC. */
  value: number
  note?: string | null
}

/**
 * Alta de una vigencia. Sólo hacia adelante: `addRateVersion` rechaza fechas
 * pasadas y duplicados, y deja la fila de auditoría (`setting_rate_version`).
 *
 * La validación de rango vive aquí y no en `versioned-rates` porque el rango es
 * del impuesto, no de la tabla: un IVA de 1,2 es válido para cualquier otra
 * tasa y absurdo para ésta.
 */
export async function saveTaxVersion(
  input: SaveTaxVersionInput,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<RateVersionRow> {
  const spec = taxRateSpec(input.kind)
  const value = Number(input.value)
  if (!Number.isFinite(value) || value < spec.min) {
    throw new Error(`El valor de ${spec.label} debe ser un número mayor o igual a ${spec.min}`)
  }
  if (spec.max !== null && value > spec.max) {
    throw new Error(
      spec.unit === "factor"
        ? `El IVA debe ser un factor entre 0 y 1 (0,19 = 19 %)`
        : `El valor de ${spec.label} no puede superar ${spec.max}`,
    )
  }
  return addRateVersion(
    { key: spec.key, effectiveFrom: input.effectiveFrom, value, note: input.note ?? null },
    actor,
    client,
  )
}
