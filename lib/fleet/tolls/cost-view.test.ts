import { describe, expect, it } from "vitest"
import { buildCosts, groupBy, NO_SITE, pick, plateParts, plazaName, plazasFinding, share, sitesFinding, total, vehiclesFinding, type CostInput } from "./cost-view"

const row = (over: Partial<CostInput>): CostInput => ({
  site: { id: "bio", name: "Biodiversa" },
  vehicleId: "v1",
  plate: "PFVP-52",
  code: "KCH-131",
  detail: "Tractocamión",
  operator: "Ruta Sur",
  point: "Santa Clara TRONCAL",
  day: "2026-11-02",
  amount: 1000,
  ...over,
})

describe("costo de los peajes", () => {
  it("lee la misma plaza aunque el portal la escriba por sentido", () => {
    expect(plazaName("PLAZA DE PEAJE PUENTES NEGROS")).toBe("Puentes Negros")
    expect(plazaName("P2 Puente Industrial Sentido SN")).toBe("Puente Industrial")
    expect(plazaName("P116 Chillán Sur")).toBe("Chillán Sur")
    expect(plazaName("Retiro NS")).toBe("Retiro")
    expect(plazaName("Los Ángeles LATERAL_PONIENTE")).toBe("Los Ángeles (lateral)")
    expect(plazaName("Santa Clara TRONCAL")).toBe("Santa Clara")
  })

  it("ordena por gasto, deja al final lo que no tiene faena y suma lo mismo que recibió", () => {
    const data = buildCosts("2026-11", 30, [
      row({ amount: 9000, site: null, vehicleId: null, plate: "GFPW59" }),
      row({}),
      row({ point: "Rarinco LATERAL_ORIENTE", amount: 500 }),
      row({ point: "Rarinco LATERAL_PONIENTE", amount: 700 }),
      row({ site: { id: "ara", name: "Arauco" }, vehicleId: "v2", operator: "Costa Arauco", point: "Chivilingo", amount: 5000 }),
    ])
    expect(data.sites.map((s) => s.id)).toEqual(["ara", "bio", NO_SITE.id])
    expect(data.plazas.map((p) => p.name)).toEqual(["Santa Clara", "Rarinco (lateral)", "Chivilingo"])
    expect(total(groupBy(data.rows, (r) => r[0]))).toBe(16200)
    const biodiversa = pick(data, 1)
    expect(groupBy(biodiversa, (r) => r[2])).toEqual([
      { key: 1, passes: 2, amount: 1200 },
      { key: 0, passes: 1, amount: 1000 },
    ])
  })

  it("dice el hallazgo sin nombrar lo que no tiene faena", () => {
    const data = buildCosts("2026-11", 30, [
      row({ amount: 62 }),
      row({ site: { id: "ara", name: "Arauco" }, amount: 29 }),
      row({ site: { id: "mas", name: "Masisa" }, amount: 5 }),
      row({ site: null, amount: 4 }),
    ])
    expect(sitesFinding(data)).toBe("Biodiversa y Arauco representan el 91%.")
    expect(sitesFinding(buildCosts("2026-11", 30, [row({})]))).toBe("Todo corresponde a Biodiversa.")
    expect(sitesFinding(buildCosts("2026-11", 30, []))).toBe("")
    const slices = [60, 25, 10, 5].map((amount, key) => ({ key, passes: 1, amount }))
    expect(plazasFinding(slices, String)).toBe("Dos plazas cobran el 85%")
    expect(vehiclesFinding(slices, (k) => "KA-" + k)).toBe("KA-0 concentra el 60% del gasto")
    expect(vehiclesFinding([{ key: 0, passes: 3, amount: 0 }, { key: 1, passes: 1, amount: 0 }], String)).toBe("Pasadas sin costo")
  })

  it("escribe porcentajes chicos con un decimal y reconoce las dos formas de la patente", () => {
    expect(share(28, 1000)).toBe("2,8%")
    expect(share(617, 1000)).toBe("62%")
    expect(share(1, 0)).toBe("0%")
    expect(share(0, 1000)).toBe("0%")
    expect(share(1, 14000)).toBe("<0,1%")
    expect(plateParts("PFVP-52")).toEqual(["PFVP", "52"])
    expect(plateParts("YJ1939")).toEqual(["YJ", "1939"])
    expect(plateParts("SIN PATENTE")).toBeNull()
  })
})
