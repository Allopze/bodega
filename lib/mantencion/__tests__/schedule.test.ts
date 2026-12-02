import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import { baseInterval, checkItemResults, checklistFor, groupChecklist, inheritedIntervalFor, legacyPointForReading } from "../schedule"
import type { MantEquipmentFeature } from "../features"
import type { MantChecklistItem, MantScheduleSnapshot } from "../types"

const KM = [10_000, 20_000, 40_000, 80_000, 160_000]
const HORAS = [300, 600, 900, 1_200]

describe("regla 4 · pauta sugerida", () => {
  it("5.400 h en maquinaria sugiere la de 900 h", () => {
    expect(legacyPointForReading(HORAS, 5_400)).toEqual({ index: 2, intervalValue: 900, point: 5_400 })
  })

  it("redondea la lectura al intervalo base y elige el MAYOR intervalo que divide el punto", () => {
    expect(legacyPointForReading(KM, 40_312)).toEqual({ index: 2, intervalValue: 40_000, point: 40_000 })
    expect(legacyPointForReading(KM, 160_000)).toMatchObject({ intervalValue: 160_000, point: 160_000 })
    expect(legacyPointForReading(KM, 100_000)).toMatchObject({ intervalValue: 20_000, point: 100_000 })
    expect(legacyPointForReading(KM, 90_000)).toMatchObject({ intervalValue: 10_000, point: 90_000 })
    expect(legacyPointForReading(KM, 80_000)).toMatchObject({ intervalValue: 80_000 })
  })

  it("el punto nunca baja de la base", () => {
    expect(legacyPointForReading(KM, 0)).toMatchObject({ intervalValue: 10_000, point: 10_000 })
    expect(legacyPointForReading(KM, 3_000)).toMatchObject({ intervalValue: 10_000, point: 10_000 })
    expect(legacyPointForReading(KM, 4_999)).toMatchObject({ point: 10_000 })
  })

  it("la mitad exacta sube (Math.round) y justo debajo baja", () => {
    expect(legacyPointForReading(KM, 15_000)).toMatchObject({ point: 20_000, intervalValue: 20_000 })
    expect(legacyPointForReading(KM, 14_999)).toMatchObject({ point: 10_000, intervalValue: 10_000 })
  })

  it("no depende del orden en que vengan los intervalos; el índice es sobre la lista ordenada", () => {
    expect(legacyPointForReading([40_000, 10_000, 20_000], 40_000)).toEqual({ index: 2, intervalValue: 40_000, point: 40_000 })
  })

  it("si ningún intervalo mayor divide el punto, queda la base", () => {
    expect(legacyPointForReading([300, 700], 900)).toMatchObject({ intervalValue: 300, point: 900 })
    expect(legacyPointForReading([300, 700], 2_100)).toMatchObject({ intervalValue: 700 })
  })

  it("una pauta sin intervalos es un error de programación, no un resultado", () => {
    expect(() => legacyPointForReading([], 100)).toThrow("La pauta no tiene intervalos")
  })

  it("baseInterval es el menor", () => {
    expect(baseInterval([20_000, 10_000, 40_000])).toBe(10_000)
  })
})

function snapshot(): MantScheduleSnapshot {
  return {
    id: "s1",
    name: "Camiones",
    unit: "km",
    version: 1,
    intervals: [10_000, 20_000],
    groups: [
      { name: "Motor", items: [
        { key: "a", name: "Inspección general", applies: [true, true] },
        { key: "b", name: "Cambio de aceite", applies: [false, true] },
      ] },
      { name: "Frenos", items: [{ key: "c", name: "Revisión de pastillas", applies: [true, true] }] },
    ],
    brandRules: [
      { itemKey: "a", brandId: "scania", value: "X" },
      { itemKey: "b", brandId: "scania", value: "W" },
      { itemKey: "c", brandId: "man", value: "W" },
    ],
  }
}

describe("regla 5 · ítems de una preventiva", () => {
  it("muestra sólo los ítems que aplican en el intervalo elegido", () => {
    expect(checklistFor(snapshot(), 10_000, null, []).map((item) => item.key)).toEqual(["a", "c"])
    expect(checklistFor(snapshot(), 20_000, null, []).map((item) => item.key)).toEqual(["a", "b", "c"])
  })

  it("un intervalo que la pauta no tiene no produce ítems", () => {
    expect(checklistFor(snapshot(), 30_000, null, [])).toEqual([])
  })

  it("la regla X oculta el ítem para esa marca", () => {
    expect(checklistFor(snapshot(), 20_000, "scania", []).map((item) => item.key)).toEqual(["b", "c"])
  })

  it("la regla W lo muestra con el aviso «Confirmar con pauta del fabricante»", () => {
    const items = checklistFor(snapshot(), 20_000, "scania", [])
    expect(items.find((item) => item.key === "b")?.manufacturerWarning).toBe(true)
    expect(items.find((item) => item.key === "c")?.manufacturerWarning).toBe(false)
  })

  it("una marca fuera de la tabla, o sin marca, aplica todo sin avisos", () => {
    for (const brand of ["volvo", null]) {
      const items = checklistFor(snapshot(), 20_000, brand, [])
      expect(items.map((item) => item.key)).toEqual(["a", "b", "c"])
      expect(items.every((item) => !item.manufacturerWarning)).toBe(true)
    }
  })

  it("una regla sobre un ítem que no aplica en el intervalo no lo hace aparecer", () => {
    expect(checklistFor(snapshot(), 10_000, "scania", []).map((item) => item.key)).toEqual(["c"])
  })

  it("cada ítem lleva su sistema, en el orden de la pauta", () => {
    expect(checklistFor(snapshot(), 20_000, null, []).map((item) => item.group)).toEqual(["Motor", "Motor", "Frenos"])
  })

  it("groupChecklist agrupa por sistema conservando el orden de aparición", () => {
    const grouped = groupChecklist(checklistFor(snapshot(), 20_000, null, []))
    expect(grouped.map((entry) => [entry.group, entry.items.length])).toEqual([["Motor", 2], ["Frenos", 1]])
  })
})

describe("regla 15 · intervalo nuevo hereda la columna", () => {
  it("hereda la del MAYOR intervalo existente que lo divide", () => {
    expect(inheritedIntervalFor(KM, 30_000)).toBe(10_000)
    expect(inheritedIntervalFor(KM, 60_000)).toBe(20_000)
    expect(inheritedIntervalFor(KM, 120_000)).toBe(40_000)
    expect(inheritedIntervalFor(HORAS, 1_800)).toBe(900)
  })

  it("si ninguno lo divide, hereda la del intervalo base", () => {
    expect(inheritedIntervalFor(KM, 25_000)).toBe(10_000)
    expect(inheritedIntervalFor(KM, 5_000)).toBe(10_000)
    expect(inheritedIntervalFor(HORAS, 1_500)).toBe(300)
  })

  it("un valor que ya existe no se hereda a sí mismo", () => {
    expect(inheritedIntervalFor(KM, 40_000)).toBe(20_000)
    expect(inheritedIntervalFor([10_000], 10_000)).toBe(10_000)
  })

  it("no depende del orden de entrada", () => {
    expect(inheritedIntervalFor([160_000, 10_000, 40_000, 20_000, 80_000], 60_000)).toBe(20_000)
  })

  it("sin intervalos de los que heredar es un error de programación", () => {
    expect(() => inheritedIntervalFor([], 10_000)).toThrow()
  })
})

describe("checkItemResults", () => {
  const checklist: MantChecklistItem[] = [
    { key: "a", name: "Inspección general", group: "Motor", manufacturerWarning: false, detail: null, brandNote: null },
    { key: "b", name: "Cambio de aceite", group: "Motor", manufacturerWarning: true, detail: null, brandNote: null },
  ]

  it("acepta un valor por ítem; Realizado y No aplica no piden motivo", () => {
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "NA" }])).toEqual({ ok: true })
  })

  it("No realizado exige un motivo de 3 o más caracteres (sin contar espacios de los bordes)", () => {
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "NR", reason: "  " }]))
      .toEqual({ ok: false, message: "Falta el motivo de «Cambio de aceite» (no realizado)." })
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "NR", reason: "ab" }]).ok).toBe(false)
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "NR", reason: "Sin herramienta" }]).ok).toBe(true)
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "NR", reason: null }]).ok).toBe(false)
  })

  it("avisa qué ítem falta, con su sistema", () => {
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }]))
      .toEqual({ ok: false, message: "Falta marcar «Cambio de aceite» (Motor)." })
  })

  it("rechaza ítems repetidos, valores inválidos e ítems de otra versión de la pauta", () => {
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "a", value: "R" }]))
      .toEqual({ ok: false, message: "Hay ítems repetidos en la pauta." })
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "SI" }, { itemKey: "b", value: "R" }]))
      .toEqual({ ok: false, message: "Valor inválido en «Inspección general»." })
    expect(checkItemResults(checklist, [{ itemKey: "a", value: "R" }, { itemKey: "b", value: "R" }, { itemKey: "zzz", value: "R" }]))
      .toEqual({ ok: false, message: "La pauta enviada no corresponde a la versión usada." })
  })
})

describe("pauta cíclica (2026-11-26)", () => {
  const A = [300, 600, 900, 1_200]
  const B = [40_000, 80_000, 120_000]
  const C = [300, 600, 900]
  /** Fórmula del encargo: hito = ((lectura / frecuencia − 1) mod cantidad) + 1. */
  const formula = (intervals: number[], reading: number) => intervals[((reading / intervals[0]! - 1) % intervals.length)]

  it("el hito vuelve al primero al cerrar el ciclo", () => {
    expect(legacyPointForReading(A, 1_500, true)).toEqual({ index: 0, intervalValue: 300, point: 1_500 })
    expect(legacyPointForReading(A, 2_400, true)).toMatchObject({ intervalValue: 1_200 })
    expect(legacyPointForReading(B, 160_000, true)).toEqual({ index: 0, intervalValue: 40_000, point: 160_000 })
    expect(legacyPointForReading(B, 240_000, true)).toMatchObject({ intervalValue: 120_000 })
    expect(legacyPointForReading(C, 1_200, true)).toEqual({ index: 0, intervalValue: 300, point: 1_200 })
    expect(legacyPointForReading(C, 1_800, true)).toMatchObject({ intervalValue: 900 })
  })

  it("coincide con la fórmula del encargo en varias vueltas", () => {
    for (const intervals of [A, B, C]) {
      for (let step = 1; step <= intervals.length * 4; step++) {
        const reading = step * intervals[0]!
        expect(legacyPointForReading(intervals, reading, true).intervalValue).toBe(formula(intervals, reading))
      }
    }
  })

  it("redondea la lectura al hito base igual que la regla 4", () => {
    expect(legacyPointForReading(B, 158_700, true)).toMatchObject({ point: 160_000, intervalValue: 40_000 })
    expect(legacyPointForReading(A, 100, true)).toMatchObject({ point: 300, intervalValue: 300 })
  })

  it("sin marcar, la pauta sigue con la regla 4 (las pautas existentes no cambian)", () => {
    expect(legacyPointForReading(A, 1_800)).toMatchObject({ intervalValue: 900 })
    expect(legacyPointForReading(B, 160_000)).toMatchObject({ intervalValue: 80_000 })
    expect(legacyPointForReading(A, 1_800, true)).toMatchObject({ intervalValue: 600 })
  })

  it("una posición que no es un hito (pauta editada con saltos irregulares) cae a la regla 4", () => {
    expect(legacyPointForReading([300, 700, 1_000], 1_600, true)).toMatchObject({ point: 1_500, intervalValue: 300 })
  })
})

describe("legacyPointForReading: sólo para quien no tiene cadena de hitos", () => {
  // Misma lista que MILESTONE_LEGACY_ALLOWED de eslint.config.mjs (la regla de ESLint y esta prueba se apoyan).
  const ALLOWED = [
    "lib/mantencion/schedule.ts",
    "lib/mantencion/status.ts",
    "lib/mantencion/client/flow-lecture.ts",
    "lib/services/mantencion/records-create-milestone.ts",
  ]

  function sources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next") continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) sources(full, out)
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !full.includes("__tests__")) out.push(full)
    }
    return out
  }

  it("ningún otro archivo de la aplicación la importa", () => {
    const root = process.cwd()
    const offenders = ["lib", "app", "components", "modules"]
      .flatMap((dir) => sources(join(root, dir)))
      .filter((file) => /\blegacyPointForReading\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file))
      .filter((file) => !ALLOWED.includes(file))
    expect(offenders).toEqual([])
  })
})

describe("características, detalle y notas por marca (matrices de pautas, 2026-12)", () => {
  /** Pauta con un punto de ampliroll (cualquiera de sus equipos montados), uno de pluma o ampliroll, uno de gas y uno de remolque. */
  function featured(): MantScheduleSnapshot {
    return {
      id: "s2",
      name: "Camión pluma",
      unit: "h",
      version: 3,
      intervals: [300, 600],
      groups: [
        { name: "Equipo ampliroll", items: [
          { key: "amp", name: "Revisar cadena del ampliroll", applies: [true, true], requires: ["ampliroll", "pluma"], detail: "Subchasis y bastidor del equipo" },
        ] },
        { name: "Motor", items: [
          { key: "aceite", name: "Cambio de aceite", applies: [true, true], detail: "Revisar nivel; cambiar según manual o análisis de aceite" },
          { key: "gas", name: "Filtro de combustible a gas", applies: [true, true], requires: ["gas"] },
          { key: "diesel", name: "Filtro de combustible diésel", applies: [true, true], requires: ["diesel"] },
          { key: "general", name: "Inspección general", applies: [true, true] },
        ] },
      ],
      brandRules: [
        { itemKey: "aceite", brandId: "volvo", value: "A", note: "Aceite 15W-40 norma VDS-4" },
        { itemKey: "aceite", brandId: "scania", value: "W" },
        { itemKey: "general", brandId: "volvo", value: "X", note: "No aplica en esta marca" },
      ],
    }
  }
  const keysFor = (features: readonly MantEquipmentFeature[], brand: string | null = null) =>
    checklistFor(featured(), 300, brand, features).map((item) => item.key)

  it("un punto con condición entra sólo si el equipo tiene alguna de sus características", () => {
    expect(keysFor([])).toEqual(["aceite", "general"])
    expect(keysFor(["gas"])).toEqual(["aceite", "gas", "general"])
    expect(keysFor(["diesel"])).toEqual(["aceite", "diesel", "general"])
  })

  it("«cualquiera de» : basta una de las características de la lista del punto", () => {
    expect(keysFor(["pluma"])).toEqual(["amp", "aceite", "general"])
    expect(keysFor(["ampliroll"])).toEqual(["amp", "aceite", "general"])
    expect(keysFor(["pluma", "gas"])).toEqual(["amp", "aceite", "gas", "general"])
  })

  it("una característica que ningún punto pide no cambia el checklist", () => {
    expect(keysFor(["aljibe"])).toEqual(keysFor([]))
  })

  it("el orden de las características no importa", () => {
    expect(keysFor(["gas", "pluma"])).toEqual(keysFor(["pluma", "gas"]))
  })

  it("el detalle del punto llega al checklist; un punto sin detalle lo trae en null", () => {
    const items = checklistFor(featured(), 300, null, [])
    expect(items.find((item) => item.key === "aceite")?.detail).toBe("Revisar nivel; cambiar según manual o análisis de aceite")
    expect(items.find((item) => item.key === "general")?.detail).toBeNull()
  })

  it("la nota de la marca llega como brandNote solo para esa marca; otra marca o sin marca no la recibe", () => {
    expect(checklistFor(featured(), 300, "volvo", []).find((item) => item.key === "aceite")?.brandNote).toBe("Aceite 15W-40 norma VDS-4")
    expect(checklistFor(featured(), 300, "scania", []).find((item) => item.key === "aceite")?.brandNote).toBeNull()
    expect(checklistFor(featured(), 300, null, []).find((item) => item.key === "aceite")?.brandNote).toBeNull()
  })

  it("una nota no cambia si el punto aplica: la regla W sigue avisando y la X sigue ocultando aunque tenga nota", () => {
    const scania = checklistFor(featured(), 300, "scania", [])
    expect(scania.find((item) => item.key === "aceite")).toMatchObject({ manufacturerWarning: true, brandNote: null })
    expect(checklistFor(featured(), 300, "volvo", []).find((item) => item.key === "general")).toBeUndefined()
  })

  it("un punto con condición que no aplica en el intervalo no aparece aunque el equipo la tenga", () => {
    expect(checklistFor(featured(), 600, null, ["pluma"]).map((item) => item.key)).toEqual(["amp", "aceite", "general"])
    expect(checklistFor(featured(), 900, null, ["pluma", "gas"])).toEqual([])
  })

  it("un snapshot anterior a 2026-12 (sin detalle, condición ni nota) se lee igual que antes, con las características vacías", () => {
    const legacy = snapshot()
    const items = checklistFor(legacy, 20_000, "scania", [])
    expect(items.map((item) => item.key)).toEqual(["b", "c"])
    expect(items.every((item) => item.detail === null && item.brandNote === null)).toBe(true)
    // Las características no cambian nada en un snapshot sin condiciones.
    expect(checklistFor(legacy, 20_000, "scania", ["ampliroll", "gas"]).map((item) => item.key)).toEqual(["b", "c"])
  })
})
