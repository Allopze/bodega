import { describe, expect, it } from "vitest"
import documents from "./__fixtures__/mop-tariffs.json"
import { initialCatalog, type Catalog } from "./catalog"
import { price } from "./engine"
import { applyTariff, LAYOUTS, readTariff, TariffError, type Tariff, type TextItem } from "./tariffs"

// Textos y posiciones de los PDF que publicó el MOP en 2025 y 2026.
const items = (key: string) => (documents as unknown as Record<string, TextItem[]>)[key]!
const read = (account: string, year = 2026) => readTariff(account, items(`${year}/${account}`))
const swap = (account: string, from: string, to: string) => items(`2026/${account}`).map(([x, y, text]) => [x, y, text === from ? to : text] as const)
const VALLES = "valles_biobio_chome"
const options = { source: "https://concesiones.mop.gob.cl/nuevo.pdf", today: "2027-01-08", replace: false }
const rates = (catalog: Catalog, id: string) => catalog.points.find((point) => point.id === id)!.rates

describe("lectura del tarifario", () => {
  it.each(Object.keys(LAYOUTS))("%s: el PDF de 2026 da los mismos precios que se transcribieron a mano", (account) => {
    const tariff = read(account)
    expect(tariff.year).toBe(2026)
    const points = initialCatalog.points.filter((point) => point.account === account && point.rates.length)
    expect(points.length).toBeGreaterThan(0)
    for (const point of points) {
      const column = LAYOUTS[account]!.columns.findIndex(({ holds }) => holds(point))
      expect(tariff.columns[column], point.name).toEqual(point.rates[0]!.amounts)
    }
  })

  it("lee también los de 2025 que tienen las mismas plazas", () => {
    expect(read(VALLES, 2025)).toEqual({
      year: 2025,
      columns: [
        [1100, 3600, 3600, 6500, 10800, 11600, 18100, 10800, 10800, null],
        [150, 500, 500, 900, 1500, 1600, 2500, 1500, 1500, null],
      ],
    })
    expect(read("costa_arauco_chome", 2025).columns[1]).toEqual([600, 0, 0, 0, 7500, 0, 12550, 7500, 7500, null])
    expect(read("ruta_sur_chome", 2025).columns[1]).toEqual([200, 800, 1200, 1500, 1500, 2600, 2600, null, null, null])
  })

  it("no adivina si cambiaron las plazas, las filas o el documento", () => {
    // En 2025 estas dos rutas publicaban otras columnas.
    expect(() => read("ruta_nahuelbuta_chome", 2025)).toThrow("columna «COIHUE»")
    expect(() => read("ruta_maipo_chome", 2025)).toThrow("columna «GABRIELA»")
    expect(() => readTariff(VALLES, items("2026/costa_arauco_chome"))).toThrow("no es el tarifario")
    expect(() => readTariff(VALLES, swap(VALLES, "Buses de 2 Ejes", "Buses eléctricos"))).toThrow("buses electricos")
    expect(() => readTariff(VALLES, swap(VALLES, "$7.000", "consultar"))).toThrow(TariffError)
    expect(() => readTariff(VALLES, items(`2026/${VALLES}`).filter(([, , text]) => text !== "Motos y Motonetas"))).toThrow(TariffError)
  })
})

describe("paso al catálogo", () => {
  const next: Tariff = { year: 2027, columns: read(VALLES).columns.map((column) => column.map((amount) => amount && Math.round((amount * 1.08) / 50) * 50)) }

  it("suma el año nuevo desde el 1 de enero y conserva 2026", () => {
    const { catalog, changed } = applyTariff(initialCatalog, VALLES, next, options)
    expect(changed).toBe(true)
    expect(rates(catalog, "INT_280")).toEqual([
      rates(initialCatalog, "INT_280")[0],
      expect.objectContaining({ from: "2027-01-01", to: "2027-12-31", source: options.source, amounts: next.columns[0] }),
    ])
    expect(rates(catalog, "COIHUE")).toBe(rates(initialCatalog, "COIHUE"))
    const crossing = { vehicleId: "v", provider: "onway", point: "INT_280", start: "2027-01-04T15:00:00Z", end: "2027-01-04T15:00:30Z", instant: "2027-01-04T15:00:10Z", direction: "+", confidence: "Alta", day: "2027-01-04" }
    const gate = catalog.points.find((point) => point.id === "INT_280")!
    expect(price(catalog, gate, crossing, { category: "Liviano", payment: "TAG" }).amount).toBe(4200)
    // Volver a leer lo mismo no publica otra vez.
    expect(applyTariff(catalog, VALLES, next, { ...options, replace: true }).changed).toBe(false)
  })

  it("si el año ya tiene tarifas, sólo un documento reemplazado las cambia, y desde hoy", () => {
    const today = "2026-07-15"
    const raised = { ...next, year: 2026 }
    expect(applyTariff(initialCatalog, VALLES, raised, { ...options, today }).changed).toBe(false)
    const { catalog } = applyTariff(initialCatalog, VALLES, raised, { ...options, today, replace: true })
    expect(rates(catalog, "INT_281").map(({ from, to }) => [from, to])).toEqual([["2026-01-01", "2026-07-14"], [today, "2026-12-31"]])
  })

  it("no publica un salto de precio, una categoría que deja de cobrar ni una regla con horario", () => {
    const jump = (index: number, amount: number | null): Tariff => ({ ...next, columns: [next.columns[0]!.map((value, i) => (i === index ? amount : value)), next.columns[1]!] })
    expect(() => applyTariff(initialCatalog, VALLES, jump(3, 12000), options)).toThrow("Huinanco, bus 2 ejes: pasaría de $7.000 a $12.000")
    expect(() => applyTariff(initialCatalog, VALLES, jump(1, null), options)).toThrow("a no cobrar")
    const banded = { ...initialCatalog, points: initialCatalog.points.map((point) => (point.id === "INT_280" ? { ...point, rates: [{ ...point.rates[0]!, end: 720 }] } : point)) }
    expect(() => applyTariff(banded, VALLES, next, options)).toThrow("horario")
  })

  it("el reajuste real de 2025 a 2026 pasa sin intervención", () => {
    for (const account of [VALLES, "costa_arauco_chome", "ruta_sur_chome"]) {
      const old = read(account, 2025)
      const start: Catalog = {
        ...initialCatalog,
        points: initialCatalog.points.map((point) => {
          const column = LAYOUTS[account]!.columns.findIndex(({ holds }) => point.account === account && holds(point))
          return column < 0 ? point : { ...point, rates: [{ ...point.rates[0]!, from: "2025-01-01", to: "2025-12-31", amounts: old.columns[column]! }] }
        }),
      }
      expect(applyTariff(start, account, read(account), { ...options, today: "2026-01-09" }).changed, account).toBe(true)
    }
  })
})
