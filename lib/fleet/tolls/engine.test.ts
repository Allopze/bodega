import { describe, it, expect } from "vitest"
import { initialCatalog as catalog, operators } from "./catalog"
import { detect, price } from "./engine"
const gate = catalog.points.find((p) => p.id === "INT_280")!
const profile = { category: "Liviano", payment: "TAG" }
function point(seconds: number, offset: number, device = "d") {
  return {
    lat: gate.lat!,
    lon: gate.lon! + offset,
    time: Date.parse("2026-12-21T10:00:00Z") + seconds * 1000,
    provider: "onway",
    vehicleId: "v",
    device,
  }
}
const hit = detect([point(0, -0.0005), point(10, 0.0005)], [gate])[0]!
describe("Cruces GPS", () => {
  it("interpola y distingue los dos sentidos", () => {
    const hits = detect([point(0, -0.0005), point(10, 0.0005), point(130, 0.0005), point(140, -0.0005)], [gate])
    expect(hits.map((h) => h.direction)).toEqual(["+", "-"])
    expect(hits[0]?.instant).toBe("2026-12-21T10:00:05.000Z")
  })
  it("ignora vías paralelas, saltos imposibles y cambios de dispositivo", () => {
    for (const pair of [
      [point(0, -0.001), point(1, 0.001)],
      [point(0, -0.0005), point(9, 0.0005, "other")],
      [point(0, -0.0005), point(9, 0.0005)].map((p) => ({ ...p, lat: p.lat + 0.001 })),
    ])
      expect(detect(pair, [gate])).toHaveLength(0)
  })
  it("incluye una pista lateral de Huinanco a 24 metros, sin incluir el camino paralelo", () => {
    const lateral = (meters: number) =>
      [point(0, -0.0005), point(10, 0.0005)].map((s) => ({ ...s, lat: s.lat + meters / 111320 }))
    expect(detect(lateral(24), [gate])).toHaveLength(1)
    expect(detect(lateral(26), [gate])).toHaveLength(0)
  })
  it("suprime rebotes y observaciones duplicadas", () => {
    expect(
      detect([point(0, -0.0005), point(10, 0.0005), point(20, -0.0005), point(30, 0.0005)], [gate]),
    ).toHaveLength(1)
  })
  it("excluye intervalos largos del costo", () => {
    const [slow] = detect([point(0, -0.001), point(306, 0.001)], [gate])
    expect(price(catalog, gate, slow!, profile).amount).toBeNull()
  })
})
describe("Tarifas", () => {
  it("requiere perfil y vigencia", () => {
    expect(price(catalog, gate, hit, profile).amount).toBe(3900)
    expect(price(catalog, gate, hit, { ...profile, category: "Camión más de 2 ejes" }).amount).toBe(19400)
    expect(price(catalog, gate, hit).amount).toBeNull()
    expect(price(catalog, gate, { ...hit, day: "2027-01-01" }, profile).amount).toBeNull()
  })
  it("cubre las cuentas con pórticos ubicados y no habilita geometrías históricas sin revisión", () => {
    // Survías sólo concilia por cobros: su plaza todavía no tiene ubicación en el catálogo.
    expect(new Set(catalog.points.map((p) => p.account))).toEqual(
      new Set(Object.keys(operators).filter((account) => account !== "survias_chome")),
    )
    expect(
      catalog.points
        .filter((p) => p.reviewed)
        .map((p) => p.id)
        .sort(),
    ).toEqual(["COIHUE", "INT_280", "INT_281", "RENAICO"])
  })
  const urban = { ...catalog.points.find((p) => p.id === "DGC17_187")!, reviewed: "2026-12-21" }
  function priceAt(day: string, t: string, end = t) {
    return price(
      catalog,
      urban,
      { ...hit, day, start: day + "T" + t + ":00-03:00", end: day + "T" + end + ":00-03:00" },
      profile,
    ).amount
  }
  it("P1 aplica punta, saturación y festivos en hora de Chile", () => {
    expect(priceAt("2026-12-21", "06:59")).toBe(449.4)
    expect(priceAt("2026-12-21", "07:00")).toBe(865.2)
    expect(priceAt("2026-12-21", "07:30")).toBe(1310.4)
    expect(priceAt("2026-12-25", "07:30")).toBe(449.4)
    expect(priceAt("2026-12-20", "07:30")).toBe(449.4)
    expect(priceAt("2026-12-21", "07:29", "07:30")).toBeNull()
  })
})
