// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { EquipmentHistoryReport } from "@/lib/services/mantencion/equipment-history-report"
import type { MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"

afterEach(cleanup)

const work = (over: Partial<MaintenanceHistoryRow> & { id: string; date: string }, detail: Partial<MaintenanceHistoryRow["detail"]> = {}): MaintenanceHistoryRow => ({
  source: "historial",
  reference: "",
  vehicleId: "v-1",
  equipmentLabel: "KA-1 · BCDF12",
  worksiteId: "ws-1",
  worksiteName: "Biodiversa",
  actionType: "preventiva",
  laborHours: null,
  workshopDays: null,
  inWorkshop: false,
  external: null,
  ...over,
  detail: {
    description: "Cambio de aceite y filtros",
    entryDate: null,
    exitDate: null,
    reading: "4.500 h",
    orderText: null,
    responsible: null,
    specialties: [],
    contract: null,
    href: "/x",
    unlinkedEquipment: false,
    unlinkedWorksite: false,
    qualityNotes: null,
    ...detail,
  },
})

const ROWS: MaintenanceHistoryRow[] = [
  work({ id: "r:1", date: "2026-12-10", source: "registro", reference: "MP-0101", laborHours: 2.5, external: false }, { specialties: ["mecanica"] }),
  work({ id: "ot:1", date: "2026-11-02", source: "ot", reference: "OT-0012", actionType: "correctiva", workshopDays: 3, laborHours: 6, external: true }, {
    description: "Fuga hidráulica en cilindro de levante\nSe cambió el sello y se probó en vacío",
    responsible: "MAESTRANZA MELO",
    specialties: ["hidraulica", "mecanica"],
  }),
  work({ id: "h:1", date: "2025-06-20", actionType: "sin_clasificar", worksiteName: "Cholguán", worksiteId: "ws-2", workshopDays: 0 }, { description: "" }),
]

describe("summarizeEquipmentHistory", () => {
  it("cuenta toda la vida del equipo por tipo, año, faena y especialidad, sin inventar ceros", async () => {
    const { summarizeEquipmentHistory } = await import("@/lib/services/mantencion/equipment-history-report")
    const stats = summarizeEquipmentHistory(ROWS)
    expect(stats.total).toBe(3)
    expect(stats.byType).toEqual({ preventiva: 1, correctiva: 1, predictiva: 0, sin_clasificar: 1 })
    // Los «sin clasificar» van aparte del porcentaje, como en el Panel.
    expect(stats.correctivePercent).toBe(50)
    expect(stats.bySource).toEqual({ historial: 1, ot: 1, registro: 1 })
    expect(stats.firstDate).toBe("2025-06-20")
    expect(stats.lastDate).toBe("2026-12-10")
    expect(stats.lastPreventiveDate).toBe("2026-12-10")
    expect(stats.lastCorrectiveDate).toBe("2026-11-02")
    expect(stats.workshopDays).toEqual({ total: 3, withData: 2 })
    expect(stats.laborHours).toEqual({ total: 8.5, withData: 2 })
    expect({ own: stats.own, external: stats.external }).toEqual({ own: 1, external: 1 })
    expect(stats.byYear.map((year) => [year.year, year.total])).toEqual([["2026", 2], ["2025", 1]])
    expect(stats.byWorksite).toEqual([{ name: "Biodiversa", count: 2 }, { name: "Cholguán", count: 1 }])
    expect(stats.bySpecialty).toEqual([{ label: "Mecánica", count: 2 }, { label: "Hidráulica", count: 1 }])
  })

  it("sin trabajos no hay porcentaje ni fechas", async () => {
    const { summarizeEquipmentHistory } = await import("@/lib/services/mantencion/equipment-history-report")
    const stats = summarizeEquipmentHistory([])
    expect(stats.correctivePercent).toBeNull()
    expect(stats.firstDate).toBeNull()
    expect(stats.byYear).toEqual([])
  })

  it("la vista sale de `?vista=` y cualquier otra cosa es el completo", async () => {
    const { parseReportView } = await import("@/lib/services/mantencion/equipment-history-report")
    expect(parseReportView("resumen")).toBe("resumen")
    expect(parseReportView(["resumen"])).toBe("resumen")
    expect(parseReportView("otra")).toBe("completo")
    expect(parseReportView(null)).toBe("completo")
  })
})

async function report(over: Partial<EquipmentHistoryReport> = {}): Promise<EquipmentHistoryReport> {
  const { summarizeEquipmentHistory } = await import("@/lib/services/mantencion/equipment-history-report")
  return {
    view: "completo",
    equipment: {
      vehicleId: "v-1", label: "KA-1 · BCDF12", code: "KA-1", plate: "BCDF12", typeName: "Grúa horquilla", worksiteId: "ws-1",
      makeModel: "Komatsu FD30 · 2019", worksiteName: "Biodiversa", unit: "h", scheduleName: "Pauta horquillas", retired: false,
      retiredReason: null, stateKey: "proxima", stateLabel: "Próxima", reading: { value: 4620.5, date: "2026-12-15" },
      nextPreventive: "A los 4.750 h · servicio de 250 h · faltan 130 h", lastPreventive: "10-12-2026 a los 4.500 h", workshop: null,
    },
    issuedOn: "18-12-2026",
    issuedBy: "Jefa de Mantención",
    stats: summarizeEquipmentHistory(ROWS),
    rows: ROWS,
    totalRows: ROWS.length,
    truncated: false,
    includesOrders: true,
    consumptions: { total: 1, rows: [{ id: "p1", recordId: "r1", recordFolio: "MP-0101", recordKind: "P", workDate: "2026-12-10", description: "Filtro de aceite", sku: "RPT-012", quantity: 1, unitOfMeasure: "un", source: "catalog", stockStatus: "ok", stockNote: null } as never] },
    filenameBase: "historial-mantenciones-KA-1-2026-12-18",
    ...over,
  }
}

describe("historial de mantenciones del equipo (PDF)", () => {
  it("la portada trae el equipo, su estado y quién lo emitió; marca el documento como listo", async () => {
    const { HistorialDocument } = await import("./historial-document")
    render(<HistorialDocument report={await report()} logoSrc="/chome_logo.svg" />)
    const main = screen.getByRole("main")
    expect(main.hasAttribute("data-print-ready")).toBe(true)
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("KA-1")
    expect(main.textContent).toContain("Historial de mantenciones")
    expect(main.textContent).toContain("Emitido el 18-12-2026 por Jefa de Mantención")
    expect(main.textContent).toContain("Komatsu FD30 · 2019")
    expect(screen.getByText("Próxima")).toBeTruthy()
    expect(main.textContent).toContain("A los 4.750 h · servicio de 250 h · faltan 130 h")
    // La lectura actual va como contador: un dígito por casilla, los miles aparte y la décima clara.
    const meter = main.querySelector(".meter")!
    expect([...meter.querySelectorAll(".group")].map((group) => group.textContent)).toEqual(["4", "620"])
    expect(meter.querySelector(".tenth")?.textContent).toBe(",5")
    expect(meter.textContent).toContain("al 15-12-2026")
  })

  it("el completo lista todos los trabajos con su descripción entera y los repuestos", async () => {
    const { HistorialDocument } = await import("./historial-document")
    render(<HistorialDocument report={await report()} logoSrc="/chome_logo.svg" />)
    expect(screen.getByRole("heading", { name: "Todos los trabajos" })).toBeTruthy()
    const works = screen.getAllByRole("table").find((table) => table.classList.contains("works"))!
    expect(within(works).getAllByRole("row")).toHaveLength(1 + ROWS.length)
    expect(works.textContent).toContain("Se cambió el sello y se probó en vacío")
    expect(works.textContent).toContain("Externo · MAESTRANZA MELO")
    expect(works.textContent).toContain("OT-0012")
    expect(works.textContent).toContain("Registro firmado MP-0101")
    expect(works.textContent).toContain("Sin descripción")
    // Días en taller como en la ficha: «Mismo día», nunca «0 días».
    expect(works.textContent).toContain("3 días")
    expect(works.textContent).toContain("Mismo día")
    expect(works.textContent).not.toContain("0 días")
    expect(screen.getByRole("heading", { name: "Repuestos usados" })).toBeTruthy()
    expect(screen.getByText("Filtro de aceite")).toBeTruthy()
  })

  it("el resumen lista los últimos trabajos en una línea y sin repuestos", async () => {
    const { HistorialDocument } = await import("./historial-document")
    render(<HistorialDocument report={await report({ view: "resumen", rows: ROWS.slice(0, 2), totalRows: 3, consumptions: null })} logoSrc="/chome_logo.svg" />)
    expect(screen.getByRole("main").textContent).toContain("Resumen de mantenciones")
    expect(screen.getByRole("heading", { name: "Últimos trabajos" })).toBeTruthy()
    expect(screen.getByText(/Los 2 más recientes de 3/)).toBeTruthy()
    const works = screen.getAllByRole("table").find((table) => table.classList.contains("works"))!
    expect(works.textContent).toContain("Fuga hidráulica en cilindro de levante")
    expect(works.textContent).not.toContain("Se cambió el sello")
    expect(screen.queryByRole("heading", { name: "Repuestos usados" })).toBeNull()
    // Las cifras cuentan toda la vida, no sólo las filas listadas.
    const figure = [...document.querySelectorAll(".figure")].find((node) => node.querySelector(".label")?.textContent === "Trabajos")
    expect(figure?.querySelector(".value")?.textContent).toBe("3")
  })

  it("un equipo sin trabajos lo dice en vez de imprimir ceros", async () => {
    const { HistorialDocument } = await import("./historial-document")
    const { summarizeEquipmentHistory } = await import("@/lib/services/mantencion/equipment-history-report")
    render(<HistorialDocument report={await report({ rows: [], totalRows: 0, stats: summarizeEquipmentHistory([]), consumptions: null })} logoSrc="/chome_logo.svg" />)
    expect(screen.getByText("Este equipo todavía no tiene mantenciones registradas.")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Todos los trabajos" })).toBeNull()
  })
})
