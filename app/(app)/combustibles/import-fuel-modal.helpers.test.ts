import { describe, expect, it } from "vitest"
import type { ParsedFuelLoad } from "@/lib/combustibles/import"
import { CREATE_FAENA, SKIP_FAENA, countMissingCatalogs, describeMissingCatalogs } from "./import-fuel-modal.helpers"

const load = (vehicle: string, supplier: string, worksite: string): ParsedFuelLoad => ({
  rowIndex: 1, loadDate: "2026-11-01", month: "2026-11", serviceType: "TCT", vehicle, supplier, worksite,
  product: "PETROLEO DIESEL", receiptNumber: "F-1", liters: 10, iecFixed: 0, iecVariable: 0, baseAmount: 0, iecTotal: 0, ivaAmount: 0, totalAmount: 0,
})

/**
 * Cuántas fichas creará el Excel de facturas, con lo que el servidor dijo que
 * falta del propio archivo (revisión 2026-12-06): el navegador ya no recibe el
 * padrón de patentes de otras faenas.
 */
describe("countMissingCatalogs", () => {
  const loads = [load("nueva99", "Shell", "Norte"), load("NUEVA99", "Shell", "Norte"), load("EXISTE1", "Copec", "Norte"), load("OMITIDA7", "Shell", "Sur")]

  it("cuenta sólo lo que el servidor dijo que falta, una vez cada uno, y no las filas de una faena omitida", () => {
    const counts = countMissingCatalogs({
      loads, createMissing: true,
      faenaMap: { Norte: "ws-1", Sur: SKIP_FAENA },
      missing: { missingPlates: ["NUEVA99", "OMITIDA7"], missingSuppliers: ["SHELL"] },
    })
    expect(counts).toEqual({ vehicles: 1, suppliers: 1, worksites: 0 })
    expect(describeMissingCatalogs(counts!)).toBe("Se crearán 1 vehículo y 1 proveedor en el catálogo al confirmar.")
  })

  it("mientras el servidor no responde no inventa una cifra; sin la casilla sólo cuenta faenas", () => {
    expect(countMissingCatalogs({ loads, createMissing: true, faenaMap: { Norte: "ws-1" }, missing: null })).toBeNull()
    expect(countMissingCatalogs({ loads, createMissing: false, faenaMap: { Norte: CREATE_FAENA }, missing: null }))
      .toEqual({ vehicles: 0, suppliers: 0, worksites: 1 })
  })
})
