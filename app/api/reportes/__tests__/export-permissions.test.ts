/**
 * UIUX-41 · el opt-in `warehouse:export` no se esquiva por la puerta genérica.
 *
 * Los exports de bodega (`bodega_valorizacion`, `bodega_rotacion`) son el
 * inventario valorizado: cantidad × precio de cada faena. `/api/bodega/**` ya
 * exigía `warehouse:view_stock` **y** `warehouse:export`; esta ruta los ofrecía
 * con UNO de los dos, así que revocar el opt-in de exportación no impedía
 * descargarlos desde Reportes.
 *
 * La tabla vive en `lib/reports/export-permissions.ts` (la ruta y el menú de
 * Reportes la comparten): el menú ofrecía «Valorización» y «Rotación» a quien no
 * tenía `warehouse:export`, que al bajar recibía un 403 (revisión 2026-12-08).
 */
import { describe, expect, it } from "vitest"
import type { Session } from "next-auth"
import {
  canExportReportType, exportableReportTypes, isReportType, TYPE_PERMISSIONS, TYPE_REQUIRES_ALL_PERMISSIONS,
} from "@/lib/reports/export-permissions"

function sessionWith(...permissions: string[]): Session {
  return { expires: "2099-01-01", user: { id: "u-1", permissions } } as unknown as Session
}

describe("export de reportes · permisos de bodega (UIUX-41)", () => {
  it.each(["bodega_valorizacion", "bodega_rotacion"])("%s exige ver stock Y exportar", (tipo) => {
    expect([...TYPE_PERMISSIONS[tipo]!].sort()).toEqual(["warehouse:export", "warehouse:view_stock"])
    expect(TYPE_REQUIRES_ALL_PERMISSIONS.has(tipo)).toBe(true)
    expect(canExportReportType(sessionWith("warehouse:view_stock"), tipo)).toBe(false)
    expect(canExportReportType(sessionWith("warehouse:view_stock", "warehouse:export"), tipo)).toBe(true)
  })

  it("los tipos de bodega ya no se conforman con reports:view", () => {
    for (const tipo of ["bodega_valorizacion", "bodega_rotacion"]) {
      expect(TYPE_PERMISSIONS[tipo]).not.toContain("reports:view")
      expect(canExportReportType(sessionWith("reports:view", "warehouse:view_stock"), tipo)).toBe(false)
    }
  })

  it("la cartera de cobranza sigue exigiendo todos sus permisos", () => {
    expect(TYPE_REQUIRES_ALL_PERMISSIONS.has("facturacion_cobranza")).toBe(true)
    expect(canExportReportType(sessionWith("billing:view"), "facturacion_cobranza")).toBe(false)
  })

  it("el menú recibe sólo lo que la ruta entrega: sin `warehouse:export` no hay bodega", () => {
    const reportes = exportableReportTypes(sessionWith("reports:view", "warehouse:view_stock"))
    expect(reportes).toEqual(expect.arrayContaining(["gasto_faena", "items_sin_oc", "oc_por_estado"]))
    expect(reportes).not.toContain("bodega_valorizacion")
    expect(reportes).not.toContain("bodega_rotacion")

    expect(exportableReportTypes(sessionWith("reports:view", "warehouse:view_stock", "warehouse:export")))
      .toEqual(expect.arrayContaining(["bodega_valorizacion", "bodega_rotacion"]))
  })

  it("un nombre heredado de Object no es un tipo", () => {
    expect(isReportType("constructor")).toBe(false)
    expect(canExportReportType(sessionWith("reports:view"), "constructor")).toBe(false)
  })
})
