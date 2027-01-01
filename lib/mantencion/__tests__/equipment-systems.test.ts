import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  EQUIPMENT_SYSTEMS, EQUIPMENT_SYSTEM_LABELS, equipmentSystemLabel, equipmentSystemsOf, equipmentSystemsText, isEquipmentSystem,
} from "../equipment-systems"

describe("partes del equipo que afecta una orden", () => {
  it("cada parte tiene su etiqueta y ninguna se repite", () => {
    expect(new Set(EQUIPMENT_SYSTEMS).size).toBe(EQUIPMENT_SYSTEMS.length)
    for (const system of EQUIPMENT_SYSTEMS) expect(EQUIPMENT_SYSTEM_LABELS[system]).toBeTruthy()
  })

  it("lo guardado se lee sólo con lo conocido, sin repetir y en el orden del catálogo", () => {
    expect(equipmentSystemsOf(["frenos", "motor", "frenos", "turbo"])).toEqual(["motor", "frenos"])
    expect(equipmentSystemsOf(null)).toEqual([])
    expect(isEquipmentSystem("Motor")).toBe(false)
  })

  it("se nombran como se dicen, y un equipo con orugas no tiene neumáticos", () => {
    expect(equipmentSystemsText(["motor"])).toBe("Motor")
    expect(equipmentSystemsText(["motor", "frenos", "neumaticos"])).toBe("Motor, Frenos y Neumáticos")
    expect(equipmentSystemsText([])).toBe("")
    expect(equipmentSystemLabel("neumaticos", { tracked: true })).toBe("Orugas")
    expect(equipmentSystemLabel("motor", { tracked: true })).toBe("Motor")
  })

  it("el CHECK de la última migración que lo define acepta exactamente este catálogo", () => {
    const dir = path.resolve(process.cwd(), "db/migrations")
    const definitions = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()
      .flatMap((file) => [...readFileSync(path.join(dir, file), "utf8").matchAll(/"mant_work_orders_affected_systems_valid" CHECK \((.+)\)/g)])
    const list = definitions.at(-1)?.[1]?.match(/ARRAY\[([^\]]+)\]/)?.[1]
    expect(list?.split(",").map((value) => value.trim().replaceAll("'", ""))).toEqual([...EQUIPMENT_SYSTEMS])
  })
})
