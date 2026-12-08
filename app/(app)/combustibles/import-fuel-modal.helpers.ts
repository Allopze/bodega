import type { ParsedFuelLoad, ImportError } from "@/lib/combustibles/import"

export type Step = "upload" | "preview" | "done"

export type Worksite = { id: string; name: string }

// Sentinels for worksite mapping dropdown (Radix Select doesn't support value="")
export const CREATE_FAENA = "__create__"
export const SKIP_FAENA = "__skip__"

/** Normalize a worksite name for auto-matching: lowercase, remove accents,
 *  remove the word "faena", alphanumeric only. */
export function normFaena(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bfaena\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Returns the best-matching worksiteId for an Excel worksite name, or ""
 *  if none matches. Uses normalized exact match or token containment. */
export function autoMatchWorksite(fileFaena: string, worksites: Worksite[]): string {
  const target = normFaena(fileFaena)
  if (!target) return ""
  let best = ""
  let bestLen = 0
  for (const w of worksites) {
    const wn = normFaena(w.name)
    if (!wn) continue
    const hit = target === wn || target.includes(wn) || wn.includes(target)
    if (hit && wn.length > bestLen) {
      best = w.id
      bestLen = wn.length
    }
  }
  return best
}

export interface ImportResult {
  imported: number
  errors: ImportError[]
  created: Array<{ type: string; name: string }>
}

/** Qué fichas de catálogo crearía la importación: lo que confirma la casilla «crear faltantes». */
export interface MissingCatalogCounts {
  vehicles: number
  suppliers: number
  worksites: number
}

/**
 * Cuenta lo que la importación va a crear, sin crear nada.
 *
 * La vista previa sólo decía «N cargas»: confirmar la casilla dejaba vehículos y
 * proveedores nuevos en el catálogo sin que nadie supiera cuántos, y eso no se
 * revierte desde «Archivos importados». Se replica la decisión del endpoint
 * (`app/api/combustibles/import/route.ts`): el vehículo se crea si su patente no
 * existe en la faena ni fuera de ella —la patente es única global—, el proveedor
 * si su nombre no está en el catálogo, la faena sólo si se eligió crearla, y una
 * fila de una faena omitida no crea nada.
 *
 * Qué patentes y proveedores faltan lo dice el servidor sobre las del archivo
 * (`missingInvoiceImportCatalogsAction`): el navegador no recibe el padrón de
 * otras faenas. Mientras no responde (o si falló) la cuenta de vehículos y
 * proveedores no se conoce y vuelve `null`; las faenas sí se cuentan aquí.
 *
 * Con `createMissing` apagado no se crea ningún vehículo ni proveedor: la cuenta
 * es 0 y la pantalla lo dice.
 */
export function countMissingCatalogs({
  loads,
  faenaMap,
  createMissing,
  missing,
}: {
  loads: ParsedFuelLoad[]
  faenaMap: Record<string, string>
  createMissing: boolean
  missing: { missingPlates: string[]; missingSuppliers: string[] } | null
}): MissingCatalogCounts | null {
  if (createMissing && !missing) return null
  const missingPlates = new Set((missing?.missingPlates ?? []).map((plate) => plate.toUpperCase()))
  const missingSuppliers = new Set((missing?.missingSuppliers ?? []).map((name) => name.toUpperCase()))
  const pendingPlates = new Set<string>()
  const pendingSuppliers = new Set<string>()
  let worksites = 0
  const countedFaenas = new Set<string>()
  for (const load of loads) {
    if (faenaMap[load.worksite] === SKIP_FAENA) continue
    if (createMissing) {
      const plate = load.vehicle.trim().toUpperCase()
      if (plate && missingPlates.has(plate)) pendingPlates.add(plate)
      const supplier = load.supplier.trim().toUpperCase()
      if (supplier && missingSuppliers.has(supplier)) pendingSuppliers.add(supplier)
    }
    if (faenaMap[load.worksite] === CREATE_FAENA && !countedFaenas.has(load.worksite)) {
      countedFaenas.add(load.worksite)
      worksites += 1
    }
  }
  return { vehicles: pendingPlates.size, suppliers: pendingSuppliers.size, worksites }
}

/** «Se crearán 3 vehículos y 1 proveedor»; `null` si no se creará nada. */
export function describeMissingCatalogs(counts: MissingCatalogCounts): string | null {
  const items: string[] = []
  if (counts.vehicles > 0) items.push(counts.vehicles === 1 ? "1 vehículo" : `${counts.vehicles} vehículos`)
  if (counts.suppliers > 0) items.push(counts.suppliers === 1 ? "1 proveedor" : `${counts.suppliers} proveedores`)
  if (counts.worksites > 0) items.push(counts.worksites === 1 ? "1 faena" : `${counts.worksites} faenas`)
  if (items.length === 0) return null
  const list = items.length === 1 ? items[0]! : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`
  return `Se crearán ${list} en el catálogo al confirmar.`
}

export function resetImportState() {
  return {
    step: "upload" as Step,
    fileName: "",
    loads: [] as ParsedFuelLoad[],
    errors: [] as ImportError[],
    duplicates: [] as number[],
    importing: false,
    result: null as ImportResult | null,
    createMissing: false,
  }
}

export const STEP_LABELS = ["Subir archivo", "Revisar datos", "Completado"]
