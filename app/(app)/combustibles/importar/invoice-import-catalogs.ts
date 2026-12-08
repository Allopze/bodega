import { inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelSuppliers, fuelVehicles } from "@/db/schema"

/**
 * Los catálogos que el Excel de facturas puede llegar a crear.
 *
 * La vista previa de «Importar cargas desde Excel» decide con una casilla si se
 * crean vehículos y proveedores faltantes, pero no decía cuántos: quien
 * confirmaba no sabía cuántas fichas nuevas dejaba en el catálogo, y esos
 * registros no se revierten desde «Archivos importados». La regla es la del
 * endpoint (`app/api/combustibles/import/route.ts`): un vehículo se crea sólo si
 * su patente no existe en NINGUNA faena (la patente es única global; si existe
 * fuera del alcance, la fila falla con «no encontrado»), y un proveedor si su
 * nombre no está en el catálogo.
 *
 * Antes la página mandaba al navegador las patentes de todas las faenas
 * (`anyVehiclePlates`) para hacer esa cuenta allá, aunque la sesión sólo viera
 * algunas (revisión 2026-12-06). Ahora el navegador manda las patentes y
 * proveedores de SU archivo y el servidor responde cuáles de ésos faltan: no
 * sale del servidor ninguna patente que la persona no haya escrito.
 */
export interface MissingInvoiceCatalogs {
  /** Patentes del archivo que no existen en ninguna faena: ésas se crearían. */
  missingPlates: string[]
  /** Proveedores del archivo que no están en el catálogo. */
  missingSuppliers: string[]
}

const normalize = (values: readonly string[]) => [...new Set(values.map((value) => value.trim().toUpperCase()).filter(Boolean))]

export async function missingInvoiceImportCatalogs(input: { plates: readonly string[]; suppliers: readonly string[] }): Promise<MissingInvoiceCatalogs> {
  const plates = normalize(input.plates)
  const suppliers = normalize(input.suppliers)
  const [existingPlates, existingSuppliers] = await Promise.all([
    plates.length > 0
      ? db.select({ value: sql<string>`upper(${fuelVehicles.plate})` }).from(fuelVehicles).where(inArray(sql`upper(${fuelVehicles.plate})`, plates))
      : Promise.resolve([]),
    suppliers.length > 0
      ? db.select({ value: sql<string>`upper(${fuelSuppliers.name})` }).from(fuelSuppliers).where(inArray(sql`upper(${fuelSuppliers.name})`, suppliers))
      : Promise.resolve([]),
  ])
  const knownPlates = new Set(existingPlates.map((row) => row.value))
  const knownSuppliers = new Set(existingSuppliers.map((row) => row.value))
  return {
    missingPlates: plates.filter((plate) => !knownPlates.has(plate)),
    missingSuppliers: suppliers.filter((supplier) => !knownSuppliers.has(supplier)),
  }
}
