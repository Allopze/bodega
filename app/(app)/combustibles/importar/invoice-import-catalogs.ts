import type { Session } from "next-auth"
import {db} from "@/db"
import {fuelVehicles} from "@/db/schema"
import {worksiteScopeSql} from "@/lib/auth/scope"

/**
 * Los catálogos que el Excel de facturas puede llegar a crear.
 *
 * La vista previa de «Importar cargas desde Excel» decide con una casilla si se
 * crean vehículos y proveedores faltantes, pero no decía cuántos: quien
 * confirmaba no sabía cuántas fichas nuevas dejaba en el catálogo, y esos
 * registros no se revierten desde «Archivos importados». Estas listas son la
 * misma información con la que el endpoint decide crear
 * (`app/api/combustibles/import/route.ts`), así que la cuenta no puede mentir.
 */
export interface InvoiceImportCatalogs {
  /** Patentes que ya existen en el alcance de la sesión: ésas no se crean. */
  scopedVehiclePlates: string[]
  /** Patentes que existen en cualquier faena: la patente es única global y no se recrea fuera del alcance. */
  anyVehiclePlates: string[]
  /** Proveedores de combustible ya registrados. */
  supplierNames: string[]
}

export async function invoiceImportCatalogs(session: Session): Promise<InvoiceImportCatalogs> {
  const [scopedVehicles, allVehicles, suppliers] = await Promise.all([
    db.query.fuelVehicles.findMany({ where: worksiteScopeSql(session, fuelVehicles.worksiteId), columns: { plate: true } }),
    db.query.fuelVehicles.findMany({ columns: { plate: true } }),
    db.query.fuelSuppliers.findMany({ columns: { name: true } }),
  ])
  return {
    scopedVehiclePlates: scopedVehicles.map((vehicle) => vehicle.plate.toUpperCase()),
    anyVehiclePlates: allVehicles.map((vehicle) => vehicle.plate.toUpperCase()),
    supplierNames: suppliers.map((supplier) => supplier.name.toUpperCase()),
  }
}
