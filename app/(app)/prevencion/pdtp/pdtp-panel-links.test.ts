import { describe, expect, it } from "vitest"
import { pdtpPanelKpiHrefs } from "./pdtp-panel-links"

/**
 * Cada tarjeta del panel lleva a una lista que cuadra con su número o, al menos, no lo contradice. «Ejecutadas 2.388»
 * abría «Ejecutadas 0 · Sin resultados», porque en la lista `estado=executed` significa «ejecutada este mes».
 */
const base = {
  programId: "prog", year: 2026, worksiteId: "ws-1", period: { year: 2026, month: 12, week: 4 },
  zeroActivities: 3,
}
const query = (href: string) => Object.fromEntries(new URL(href, "https://x.local").searchParams)

describe("pdtpPanelKpiHrefs", () => {
  it("«Ejecutadas» (del año) abre la vista anual sin estado, mes ni semana", () => {
    expect(query(pdtpPanelKpiHrefs(base).executed)).toEqual({ programa: "prog", anio: "2026", vista: "anual", faena: "ws-1" })
  })

  it("«Pendientes» (del mes) abre la vista anual: la semanal escondía lo planificado en otra semana", () => {
    expect(query(pdtpPanelKpiHrefs(base).pending)).toMatchObject({ vista: "anual", estado: "en_cero", mes: "12" })
  })

  it("«Pendientes» sin actividades en cero no filtra: la lista quedaba vacía con un número mayor que 0", () => {
    expect(query(pdtpPanelKpiHrefs({ ...base, zeroActivities: 0 }).pending)).not.toHaveProperty("estado")
  })

  it("«Atrasadas» usa la vista semanal con faena y la anual sin ella (la semanal pide elegir faena)", () => {
    expect(query(pdtpPanelKpiHrefs(base).overdue)).toMatchObject({ vista: "semana", estado: "overdue" })
    expect(query(pdtpPanelKpiHrefs({ ...base, worksiteId: undefined }).overdue)).toMatchObject({ vista: "anual", estado: "overdue" })
  })

  it("«Acciones pendientes» abre las que faltan completar, que son las que cuenta", () => {
    expect(query(pdtpPanelKpiHrefs(base).actions)).toEqual({ programa: "prog", anio: "2026", faena: "ws-1", estado: "abiertas" })
  })
})
