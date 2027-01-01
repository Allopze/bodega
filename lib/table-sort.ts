import type { SortValue } from "@/components/ui/data-table.types"

/* ── Orden por columna ────────────────────────────────────────────────────────
 * El valor de una columna puede ser texto, número, booleano, `Date` o una fecha
 * ISO. Compararlos como texto deja «10» antes de «9» y las fechas al revés; y un
 * comparador que devuelve `undefined` para dos filas deja el orden en manos del
 * motor, que entonces no es reproducible.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ].*)?$/

/**
 * Comparación natural: los dígitos dentro del texto valen como número, así que
 * «TR-9» va antes que «TR-10» (con `numeric: false` iba después). Sin
 * distinguir mayúsculas ni tildes, como el resto del orden en español.
 */
const NATURAL_ORDER = new Intl.Collator("es", { numeric: true, sensitivity: "base" })

/** Dos valores con dato: números, fechas y booleanos por valor; el resto como texto natural. */
function compareSortValues(a: Exclude<SortValue, null | undefined>, b: Exclude<SortValue, null | undefined>): number {
  const at = toComparable(a)
  const bt = toComparable(b)
  if (typeof at === "number" && typeof bt === "number") return at - bt
  return NATURAL_ORDER.compare(String(at), String(bt))
}

/**
 * Orden de dos filas en la dirección pedida. Las celdas sin dato van siempre al
 * final, en ascendente y en descendente: antes encabezaban el ascendente y quien
 * ordenaba por fecha veía primero una pantalla de «—».
 */
export function compareForSort(a: SortValue, b: SortValue, dir: "asc" | "desc"): number {
  if (a == null || b == null) {
    if (a == null && b == null) return 0
    return a == null ? 1 : -1
  }
  const cmp = compareSortValues(a, b)
  return dir === "asc" ? cmp : -cmp
}

/** Número, marca de tiempo para fechas y booleanos; el resto se compara como texto. */
function toComparable(value: Exclude<SortValue, null | undefined>): number | string {
  if (value instanceof Date) return value.getTime()
  if (typeof value === "boolean") return value ? 1 : 0
  if (typeof value === "number") return Number.isNaN(value) ? 0 : value
  if (ISO_DATE.test(value)) {
    const time = Date.parse(value)
    if (!Number.isNaN(time)) return time
  }
  return value
}
