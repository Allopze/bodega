import type { Session } from "next-auth"
import { describe, expect, it } from "vitest"
import { canViewDteDocuments } from "@/lib/purchasing/dte-access"
import { canExportReportType } from "@/lib/reports/export-permissions"

const sessionWith = (isGlobal: boolean, ...permissions: string[]) =>
  ({ expires: "2099-01-01", user: { id: "u-1", isGlobal, worksiteIds: ["ws-a"], permissions } }) as unknown as Session

/** Un DTE no tiene faena: con `purchasing:view` no basta, tiene que ser un rol global. */
describe("canViewDteDocuments", () => {
  it("pide el permiso de Compras y un rol global", () => {
    expect(canViewDteDocuments(sessionWith(true, "purchasing:view"))).toBe(true)
    expect(canViewDteDocuments(sessionWith(false, "purchasing:view"))).toBe(false)
    expect(canViewDteDocuments(sessionWith(true, "receiving:view"))).toBe(false)
    expect(canViewDteDocuments(null)).toBe(false)
  })

  it("los tres reportes DTE siguen la regla; las OC de sus faenas sí se exportan", () => {
    const contractAdmin = sessionWith(false, "purchasing:view")
    for (const tipo of ["dte_libro_compras", "dte_conciliacion", "dte_facturas_sin_oc"]) {
      expect(canExportReportType(contractAdmin, tipo)).toBe(false)
      expect(canExportReportType(sessionWith(true, "purchasing:view"), tipo)).toBe(true)
    }
    expect(canExportReportType(contractAdmin, "compras")).toBe(true)
  })
})
