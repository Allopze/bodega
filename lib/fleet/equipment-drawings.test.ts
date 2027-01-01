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

  it.each([
    // Toda la maquinaria, con el código, la marca, el modelo y el año con que está en la flota (2027-01).
    ["CR-41", "Caterpillar", "950 H", 2012, "cat-950h"],
    ["DLFZ-34", "Caterpillar", "950H", 2012, "cat-950h"],
    ["CR-43", "Caterpillar", "950 GC", 2015, "cat-950gc"],
    ["CR-46", "Caterpillar", "950GC", 2017, "cat-950gc"],
    ["CR-23", "Caterpillar", "950G", 2003, "cat-950g"],
    ["CR-30", "Caterpillar", "950 G", 2006, "cat-950g"],
    ["CR-47", "Caterpillar", "930K", 2017, "cat-938k"],
    ["CR-53", "Caterpillar", "938 K", 2018, "cat-938k"],
    ["CR-32", "Caterpillar", "938 G", 2006, "cat-938g"],
    ["CR-28", "Caterpillar", "930 G", 2006, "cat-930g"],
    ["CR-35", "Case", "821 E", 2009, "case-821e"],
    ["CR-50", "Volvo", "L110", 2019, "volvo-l110h"],
    ["GR-10", "Caterpillar", "320 CG", 2022, "cat-320gc-garra"],
    ["GR-04", "Caterpillar", "320 CL", null, "cat-320c-garra"],
    ["GR-07", "Caterpillar", "320 D", 2011, "cat-320d-garra"],
    ["GR-05", "Caterpillar", "320 DL", 2011, "cat-320d-garra"],
    ["GR-06", "Caterpillar", "320 FM", 2011, "cat-320d-garra"],
    ["GR-09", "Caterpillar", "M322D", 2015, "cat-m322d-garra"],
    ["EO-07", "Caterpillar", "312", 2017, "cat-312d-balde"],
    ["XX-7493", "Caterpillar", "312C", 2005, "cat-312c-balde"],
    ["TO-38", "Caterpillar", "D6T", 2011, "cat-d6t"],
    ["TO-33", "Caterpillar", "D6H", 1988, "cat-d6h-ripper"],
    ["TO-34", "Caterpillar", "D6 H", 2004, "cat-d6h-ripper"],
    ["TO-26", "Caterpillar", "D4-H E 214", 1993, "cat-d4h"],
    ["TO-29", "Caterpillar", "D4HXL", null, "cat-d4h"],
    ["TO-16", "Caterpillar", "D4 E PS", 1986, "cat-d4e"],
    ["RR-06", "Caterpillar", "416F-2", 2017, "cat-416f2"],
    ["RR-03", "Caterpillar", "416 D", 2007, "cat-416e"],
    ["RR-04", "Caterpillar", "416 E", 2009, "cat-416e"],
    ["CR-48", "Caterpillar", "236 D", 2017, "cat-236d"],
    ["CR-18", "Caterpillar", "236", 2002, "cat-246b"],
    ["CR-31", "Caterpillar", "246B", 2007, "cat-246b"],
    ["TR-32", "John Deere", "165 JMFW", 2012, "jd-6165j"],
    ["TR-33", "Massey Ferguson", "MF 7618", 2015, "mf-7618"],
    ["TR-34", "Case", "PUMA 155", 2022, "case-puma-155"],
  ])("%s, %s %s → %s", (code, brand, model, year, key) => {
    expect(equipmentDrawingKey({ code, brand, model, year, features: [], typeSlug: "cargador" }, ALL)).toBe(key)
  })

  it("una excavadora lleva garra si es una «GR»; las demás, balde, y sin dibujo de esa herramienta no se muestra la otra", () => {
    const subject = { brand: "Caterpillar", model: "320 D", year: 2011, features: [], typeSlug: "excavadora" }
    expect(equipmentDrawingKey({ ...subject, code: "EO-09" }, ALL)).toBe("cat-320d-balde")
    expect(equipmentDrawingKey(subject, ALL)).toBe("cat-320d-balde")
    expect(equipmentDrawingKey({ ...subject, code: "EO-09" }, ["cat-320d-garra"])).toBeNull()
  })

  it("no pone el dibujo de un modelo parecido", () => {
    for (const [brand, model, year] of [
      ["Toyota", "Hilux", 2012], ["Mercedes", "1617", 2012], ["Caterpillar", "140K", 2019], ["Caterpillar", "D5B", 1986], ["Caterpillar", "320E", 2014],
      ["Caterpillar", "312", null], ["Volvo", "L110", 2009], ["Case", "821F", 2014], ["Caterpillar", "", null],
    ] as const) {
      expect([model, equipmentDrawingKey({ brand, model, year, features: [], typeSlug: "camion" }, ALL)]).toEqual([model, null])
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
    expect(isTrackedEquipment({ typeSlug: "excavadora", model: "320 D", features: [] })).toBe(true)
    expect(isTrackedEquipment({ typeSlug: "bulldozer", model: null, features: [] })).toBe(true)
    expect(isTrackedEquipment({ typeSlug: "excavadora", model: null, features: ["ruedas"] })).toBe(false)
    expect(isTrackedEquipment({ typeSlug: "cargador", model: null, features: ["orugas"] })).toBe(true)
    expect(isTrackedEquipment({ typeSlug: "camion", model: null, features: ["ampliroll"] })).toBe(false)
  })

  it("la M322D es una excavadora de ruedas, aunque su tipo sea el mismo de las de oruga", () => {
    expect(isTrackedEquipment({ typeSlug: "excavadora", model: "M322D", features: [] })).toBe(false)
  })
})

/** Camiones por su carrocería; lo demás es maquinaria. */
const TRUCK_KEYS = EQUIPMENT_DRAWING_KEYS.filter((key) => /-(ampliroll|pluma|aljibe|tracto|chasis)$/.test(key))
const MACHINE_KEYS = EQUIPMENT_DRAWING_KEYS.filter((key) => !TRUCK_KEYS.includes(key))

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

  it.each(TRUCK_KEYS)("%s: los rótulos señalan la pieza principal, no un foco ni una manguera", async (key) => {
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

  it.each(MACHINE_KEYS)("%s: la pintura se apaga con una falla, el letrero lleva el código y los rótulos no se amontonan", async (key) => {
    const { anchors, code, paint } = await loadEquipmentDrawing(key)
    expect(paint).toBeGreaterThan(0)
    expect(paint).toBeLessThan(1)
    expect(code).not.toBeNull()
    for (const side of ["top", "bottom"] as const) {
      const row = EQUIPMENT_SYSTEMS.map((system) => anchors[system]).filter((anchor) => anchor.side === side).map((anchor) => anchor.x).sort((a, b) => a - b)
      expect(row.length).toBeGreaterThanOrEqual(2)
      expect(Math.min(...row.slice(1).map((x, index) => x - row[index]!))).toBeGreaterThan(1)
    }
  })

  it.each(EQUIPMENT_DRAWING_KEYS)("%s: están todas sus imágenes", (key) => {
    const files = [drawingImage(key), drawingThumbnail(key), ...EQUIPMENT_SYSTEMS.flatMap((system) => (["window", "stopped", "working", "plain"] as const).map((layer) => drawingImage(key, system, layer)))]
    expect(files.filter((file) => !existsSync(path.join(process.cwd(), "public", file)))).toEqual([])
  })

  it("dice lo que lleva montado el dibujo; el chasis solo no dice nada", () => {
    expect(drawingBody("scania-p-ampliroll")).toBe("Ampliroll")
    expect(drawingBody("man-tgs-2018-tracto")).toBe("Tractocamión")
    expect(drawingBody("mercedes-k-4x2-chasis")).toBeNull()
    expect(drawingBody("cat-320d-garra")).toBe("Garra forestal")
    expect(drawingBody("cat-312d-balde")).toBeNull()
    expect(drawingBody("cat-950h")).toBeNull()
  })

  it("no quedan imágenes ni medidas sin registrar", () => {
    const registered = [...EQUIPMENT_DRAWING_KEYS].sort()
    expect(readdirSync(path.join(process.cwd(), "public/equipos")).filter((name) => !name.startsWith(".")).sort()).toEqual(registered)
    expect(readdirSync(path.join(process.cwd(), "lib/fleet/drawings")).map((name) => name.replace(/\.json$/, "")).sort()).toEqual(registered)
  })
})
