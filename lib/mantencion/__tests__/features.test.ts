import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  MANT_EQUIPMENT_FEATURES, MANT_EQUIPMENT_FEATURE_GROUPS, MANT_EQUIPMENT_FEATURE_LABELS,
  isMantEquipmentFeature, mantEquipmentFeatureLabels, mantRequiresText, parseMantEquipmentFeatures,
} from "../features"

const MIGRATIONS = path.resolve(process.cwd(), "db/migrations")

describe("catálogo de características de un equipo", () => {
  it("tiene las 16 características de las matrices, sin repetir", () => {
    expect(MANT_EQUIPMENT_FEATURES).toHaveLength(16)
    expect(new Set(MANT_EQUIPMENT_FEATURES).size).toBe(MANT_EQUIPMENT_FEATURES.length)
  })

  it("cada característica tiene su etiqueta en español y aparece en exactamente un grupo", () => {
    for (const feature of MANT_EQUIPMENT_FEATURES) expect(MANT_EQUIPMENT_FEATURE_LABELS[feature]).toBeTruthy()
    const grouped = MANT_EQUIPMENT_FEATURE_GROUPS.flatMap((group) => group.features)
    expect([...grouped].sort()).toEqual([...MANT_EQUIPMENT_FEATURES].sort())
    expect(MANT_EQUIPMENT_FEATURE_GROUPS.map((group) => group.name)).toEqual([
      "Equipo montado", "Camión", "Combustible", "Tren de rodado", "Remolque arrastrado",
    ])
  })

  it("isMantEquipmentFeature sólo acepta valores del catálogo", () => {
    expect(isMantEquipmentFeature("ampliroll")).toBe(true)
    expect(isMantEquipmentFeature("Ampliroll")).toBe(false)
    expect(isMantEquipmentFeature("grua")).toBe(false)
    expect(isMantEquipmentFeature(null)).toBe(false)
  })

  it("parseMantEquipmentFeatures acepta una lista vacía y colapsa repetidas en el orden del catálogo", () => {
    expect(parseMantEquipmentFeatures([])).toEqual({ ok: true, features: [] })
    expect(parseMantEquipmentFeatures(["gas", "ampliroll", "gas"])).toEqual({ ok: true, features: ["ampliroll", "gas"] })
  })

  it("parseMantEquipmentFeatures rechaza una característica fuera del catálogo y la nombra", () => {
    const result = parseMantEquipmentFeatures(["pluma", "grua_horquilla"])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain("grua_horquilla")
    expect(parseMantEquipmentFeatures([42])).toMatchObject({ ok: false })
  })

  it("las etiquetas de una lista van en el orden del catálogo, y una lista vacía no tiene texto", () => {
    expect(mantEquipmentFeatureLabels(["gas", "ampliroll"])).toBe("Ampliroll, Gas")
    expect(mantEquipmentFeatureLabels([])).toBe("")
  })

  it("el texto de la condición dice «aplica siempre» o «aplica si tiene … o …»", () => {
    expect(mantRequiresText([])).toBe("aplica siempre")
    expect(mantRequiresText(["ampliroll", "pluma"])).toBe("aplica si tiene Ampliroll o Pluma")
  })

  it("el CHECK de la migración de features y de requires tiene exactamente la lista de este catálogo", () => {
    // Quien cambie la lista del código debe generar una migración nueva: esta prueba lo obliga a no olvidarlo.
    const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql"))
    const withCheck = files.filter((file) => {
      const sql = readFileSync(path.join(MIGRATIONS, file), "utf8")
      return sql.includes("mant_equipment_profiles_features_valid") || sql.includes("mant_schedule_items_requires_valid")
    })
    expect(withCheck).toHaveLength(1)
    const sql = readFileSync(path.join(MIGRATIONS, withCheck[0]!), "utf8")
    const lists = [...sql.matchAll(/ARRAY\[([^\]]+)\]::text\[\]/g)].map((match) => match[1]!.split(", ").map((value) => value.replace(/^'|'$/g, "")))
    expect(lists).toHaveLength(2)
    for (const list of lists) expect(list).toEqual([...MANT_EQUIPMENT_FEATURES])
  })
})
