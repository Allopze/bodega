import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { EQUIPMENT_SYSTEMS } from "@/lib/mantencion/equipment-systems"
import { drawingBody, drawingImage, drawingThumbnail, expandZones, systemAt, type EquipmentDrawing } from "./equipment-drawing"
import { EQUIPMENT_DRAWING_KEYS, equipmentDrawingKey, isTrackedEquipment, loadEquipmentDrawing } from "./equipment-drawings"

/** Todas las combinaciones que la regla puede pedir: aquí se prueba la regla, no qué dibujos hay. */
const ALL = {
  includes: () => true,
} as unknown as readonly string[]

function keyOf(brand: string, model: string, year: number, features: string[] = [], typeSlug = "camion") {
  return equipmentDrawingKey({ brand, model, year, features, typeSlug }, ALL)
}

describe("qué dibujo le toca a cada equipo", () => {
  it.each([
    // Como están escritos en la flota (2026-12): marca, modelo, año, características.
    ["Scania", "P 410 B", 2023, ["ampliroll"], "scania-p-ampliroll"],
    ["MAN", "TGS 33.400 BL 6X4", 2023, ["ampliroll"], "man-tgs-ampliroll"],
    ["MAN", "TGS", 2018, ["tracto"], "man-tgs-2018-tracto"],
    ["Sinotruk", "HOWO TX", 2025, ["pluma"], "howo-tx-pluma"],
    ["Sinotruk", "T5G-340 MEC", 2022, ["ampliroll"], "sinotruk-t5g-ampliroll"],
    ["Sinotruk", "T5G 6X4 MEC EV", 2022, ["ampliroll"], "sinotruk-t5g-ampliroll"],
    ["Freightliner", "M2 106", 2021, [], "freightliner-m2-null"],
    ["Mercedes", "2726K", 2011, ["ampliroll"], "mercedes-k-ampliroll"],
    ["Mercedes", "2423 K 36", 2006, ["ampliroll"], "mercedes-k-ampliroll"],
    ["Mercedes", "2428 K", 2006, ["aljibe"], "mercedes-k-aljibe"],
    ["Mercedes", "1720 48", 2001, ["ampliroll"], "mercedes-k-4x2-ampliroll"],
    ["Mercedes", "1714-48", 1995, ["ampliroll"], "mercedes-k-4x2-ampliroll"],
    ["Mercedes", "Actros 2641", 2018, ["tracto"], "mercedes-actros-tracto"],
    ["Mercedes", "ATEGO", 2012, ["pluma"], "mercedes-atego-pluma"],
    ["Ford Cargo", "2628e", 2008, ["aljibe"], "ford-cargo-aljibe"],
    ["Ford Cargo", "Cargo 2628, Año 2008", 2008, ["ampliroll"], "ford-cargo-ampliroll"],
    ["Ford Cargo", "Ford Cargo 5032 E", 2011, ["ampliroll"], "ford-cargo-4x2-ampliroll"],
    ["Ford Cargo", "Cargo 2628", 2012, ["ampliroll"], "ford-cargo-2012-ampliroll"],
    ["Volkswagen", "Constellation 31280", 2017, ["ampliroll"], "vw-constellation-ampliroll"],
    ["Volvo", "VM", 2018, ["ampliroll"], "volvo-vm-ampliroll"],
    ["Chevrolet", "NPR 816 AMT", 2021, [], "chevrolet-npr-null"],
    ["Freightliner", "MB-80", 1995, ["recolector"], "freightliner-fl80-recolector"],
    ["Freightliner", "FL-80", 1995, [], "freightliner-fl80-null"],
    ["Freightliner", "CL-120", 2014, ["tracto"], "freightliner-columbia-tracto"],
    ["Iveco", "MLC-160 E 23 RSU", 2005, ["ampliroll"], "iveco-eurocargo-ampliroll"],
  ])("%s %s %i %j → %s", (brand, model, year, features, key) => {
    expect(keyOf(brand, model, year, features)).toBe(key)
  })

  it("no confunde otros equipos con un camión de la misma marca", () => {
    for (const [brand, model] of [["Volvo", "L110"], ["Caterpillar", "320 D"], ["Toyota", "Hilux"], ["Mercedes", "1617"], ["John Deere", "165 JMFW"]] as const) {
      expect(keyOf(brand, model, 2012)).toBeNull()
    }
    expect(equipmentDrawingKey({ brand: null, model: null, year: null, features: [], typeSlug: "camion" }, ALL)).toBeNull()
  })

  it("el nombre de la familia manda sobre el número", () => {
    expect(keyOf("Mercedes-Benz", "Atego 1720", 2014, ["pluma"])).toBe("mercedes-atego-pluma")
    expect(keyOf("Mercedes-Benz", "Actros 2729", 2014, ["tracto"])).toBe("mercedes-actros-tracto")
    expect(keyOf("Ford", "F-4000", 2008)).toBeNull()
  })

  it("un tractocamión sin características informadas se reconoce por su tipo", () => {
    expect(keyOf("Mercedes", "Actros new", 2020, [], "tracto")).toBe("mercedes-actros-tracto")
  })

  it("sin dibujo de su carrocería se muestra sin ella, y sin ninguno de los dos no se muestra otro parecido", () => {
    const subject = { brand: "Mercedes", model: "2726", year: 2012, features: ["ampliroll"], typeSlug: "camion" }
    expect(equipmentDrawingKey(subject, ["mercedes-k-chasis"])).toBe("mercedes-k-chasis")
    expect(equipmentDrawingKey(subject, ["mercedes-k-4x2-ampliroll", "scania-p-ampliroll"])).toBeNull()
  })

  it("sin año no elige entre dos generaciones con el mismo nombre", () => {
    expect(equipmentDrawingKey({ brand: "MAN", model: "TGS", year: null, features: ["ampliroll"], typeSlug: "camion" }, ALL)).toBeNull()
  })
})

describe("orugas o neumáticos", () => {
  it("manda la ficha de Mantención; sin ese dato, lo usual del tipo", () => {
    expect(isTrackedEquipment({ typeSlug: "excavadora", features: [] })).toBe(true)
    expect(isTrackedEquipment({ typeSlug: "excavadora", features: ["ruedas"] })).toBe(false)
    expect(isTrackedEquipment({ typeSlug: "cargador", features: ["orugas"] })).toBe(true)
    expect(isTrackedEquipment({ typeSlug: "camion", features: ["ampliroll"] })).toBe(false)
  })
})

describe("las medidas de cada dibujo", () => {
  it.each(EQUIPMENT_DRAWING_KEYS)("%s: tiene las seis partes, y tocar una rueda da los neumáticos", async (key) => {
    const drawing: EquipmentDrawing = await loadEquipmentDrawing(key)
    expect(drawing.key).toBe(key)
    expect([...drawing.zones.order].sort()).toEqual([...EQUIPMENT_SYSTEMS].sort())
    expect(Object.keys(drawing.anchors).sort()).toEqual([...EQUIPMENT_SYSTEMS].sort())
    const cells = expandZones(drawing.zones)
    expect(cells).toHaveLength(drawing.zones.width * drawing.zones.height)
    // Cada rótulo apunta a su pieza: el punto donde toca su guía es de esa parte.
    for (const system of EQUIPMENT_SYSTEMS) {
      const { x, y } = drawing.anchors[system]
      expect([system, systemAt(drawing.zones, cells, x / 100, y / 100)]).toEqual([system, system])
    }
    expect(systemAt(drawing.zones, cells, 0.001, 0.001)).toBeNull()
    expect(systemAt(drawing.zones, cells, 1.2, 0.5)).toBeNull()
  })

  it.each(EQUIPMENT_DRAWING_KEYS)("%s: los rótulos señalan la pieza principal, no un foco ni una manguera", async (key) => {
    const { anchors, frontWheel } = await loadEquipmentDrawing(key)
    const betweenAxles = (system: "electrico" | "hidraulico") => {
      const { x, y } = anchors[system]
      return frontWheel !== null && x > frontWheel.x + frontWheel.rx && x < anchors.frenos.x && y > 50
    }
    expect(betweenAxles("electrico")).toBe(true) // la caja de baterías
    // Con ampliroll o pluma, el brazo; sin ellos, el estanque de aceite.
    if (/-(ampliroll|pluma)$/.test(key)) expect(anchors.hidraulico.side).toBe("top")
    else expect([anchors.hidraulico.side, betweenAxles("hidraulico")]).toEqual(["bottom", true])
  })

  it.each(EQUIPMENT_DRAWING_KEYS)("%s: están todas sus imágenes", (key) => {
    const files = [drawingImage(key), drawingThumbnail(key), ...EQUIPMENT_SYSTEMS.flatMap((system) => (["window", "stopped", "working", "plain"] as const).map((layer) => drawingImage(key, system, layer)))]
    expect(files.filter((file) => !existsSync(path.join(process.cwd(), "public", file)))).toEqual([])
  })

  it("dice lo que lleva montado el dibujo; el chasis solo no dice nada", () => {
    expect(drawingBody("scania-p-ampliroll")).toBe("Ampliroll")
    expect(drawingBody("man-tgs-2018-tracto")).toBe("Tractocamión")
    expect(drawingBody("mercedes-k-4x2-chasis")).toBeNull()
  })

  it("no quedan imágenes ni medidas sin registrar", () => {
    const registered = [...EQUIPMENT_DRAWING_KEYS].sort()
    expect(readdirSync(path.join(process.cwd(), "public/equipos")).filter((name) => !name.startsWith(".")).sort()).toEqual(registered)
    expect(readdirSync(path.join(process.cwd(), "lib/fleet/drawings")).map((name) => name.replace(/\.json$/, "")).sort()).toEqual(registered)
  })
})
