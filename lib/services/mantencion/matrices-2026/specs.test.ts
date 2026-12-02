import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { GENERATED_PATH, MATRICES_DIR, SOURCE_FILES, renderMatricesModule } from "@/scripts/generate-matrices-pautas"
import * as G from "./data.generated"
import {
  HOUR_INTERVALS,
  KM_INTERVALS,
  MATRIX_PAUTA_FEATURES,
  MATRIX_PAUTAS,
  PAUTA_NAMES,
  S_LEVEL_DETAIL,
  readCell,
  sentenceCase,
  type MatrixPautaSpec,
} from "./specs"

/** Totales aprobados el 2026-12-02 (PLAN.md §3). Si cambian, hay que revisar la planilla. */
const APPROVED = {
  camiones: { total: 83, A: 61, B: 12, C: 8, S: 2 },
  maquinaria: { total: 71, A: 51, B: 7, C: 6, S: 7 },
  gruas: { total: 78, A: 60, B: 9, C: 4, S: 5 },
  remolques: { total: 53 },
} as const

const BRAND_NAMES = ["Ford Cargo", "Freightliner", "Mercedes", "Volkswagen", "Volvo", "Scania", "MAN", "Sinotruk"]
const KEY_PATTERN = /^(cam|amp|rem|alub|rlub|grp|grh|crg|exc|bul|rtx|mic|tra|lub)-\d+(?:\.\d+)*[bc]?$/

function levelCounts(rows: ReadonlyArray<{ level: string }>) {
  const counts = { A: 0, B: 0, C: 0, S: 0 }
  for (const row of rows) {
    if (row.level === "A" || row.level === "B" || row.level === "C" || row.level === "S") counts[row.level] += 1
  }
  return counts
}

function pauta(name: string): MatrixPautaSpec {
  const found = MATRIX_PAUTAS.find((spec) => spec.name === name)
  if (!found) throw new Error(`Falta la pauta «${name}»`)
  return found
}

function itemsOf(spec: MatrixPautaSpec) {
  return spec.groups.flatMap((group) => group.items)
}

function itemIn(spec: MatrixPautaSpec, key: string) {
  const found = itemsOf(spec).find((item) => item.key === key)
  if (!found) throw new Error(`Falta el ítem «${key}» en «${spec.name}»`)
  return found
}

describe("totales de las planillas contra data.generated.ts", () => {
  it("camiones: 83 puntos (61 A, 12 B, 8 C, 2 S)", () => {
    expect(G.CAMIONES.rows).toHaveLength(APPROVED.camiones.total)
    expect(levelCounts(G.CAMIONES.rows)).toEqual({ A: 61, B: 12, C: 8, S: 2 })
  })

  it("maquinaria: 71 puntos (51 A, 7 B, 6 C, 7 S)", () => {
    expect(G.MAQUINARIA.rows).toHaveLength(APPROVED.maquinaria.total)
    expect(levelCounts(G.MAQUINARIA.rows)).toEqual({ A: 51, B: 7, C: 6, S: 7 })
  })

  it("grúas: 78 puntos (60 A, 9 B, 4 C, 5 S)", () => {
    expect(G.GRUAS.rows).toHaveLength(APPROVED.gruas.total)
    expect(levelCounts(G.GRUAS.rows)).toEqual({ A: 60, B: 9, C: 4, S: 5 })
  })

  it("remolques: 53 puntos", () => {
    expect(G.REMOLQUES.rows).toHaveLength(APPROVED.remolques.total)
  })

  it("lubricación: solo L0-L3, y las de nivel L2/L3 son las que se cargan", () => {
    const sheets = [G.LUBRICACION_MAQUINARIA, G.LUBRICACION_GRUAS, G.LUBRICACION_REMOLQUES]
    expect(sheets.map((sheet) => sheet.rows.length)).toEqual([30, 20, 25])
    for (const sheet of sheets) {
      for (const row of sheet.rows) expect(row.level).toMatch(/^L[0-3]$/)
    }
    const loaded = sheets.flatMap((sheet) => sheet.rows.filter((row) => row.level === "L2" || row.level === "L3"))
    expect(loaded.length).toBeGreaterThan(0)
  })

  it("cada punto tiene un valor por columna de su hoja", () => {
    for (const sheet of [G.CAMIONES, G.MAQUINARIA, G.GRUAS, G.REMOLQUES]) {
      for (const row of sheet.rows) expect(row.values).toHaveLength(sheet.columns.length)
    }
  })
})

describe("las 10 pautas", () => {
  it("existen con el nombre y el orden del plan", () => {
    expect(MATRIX_PAUTAS.map((spec) => spec.name)).toEqual([
      PAUTA_NAMES.camionesHoras,
      PAUTA_NAMES.camionesKm,
      PAUTA_NAMES.pluma,
      PAUTA_NAMES.cargador,
      PAUTA_NAMES.excavadora,
      PAUTA_NAMES.bulldozer,
      PAUTA_NAMES.retroexcavadora,
      PAUTA_NAMES.minicargador,
      PAUTA_NAMES.tractorAgricola,
      PAUTA_NAMES.gruaHorquilla,
    ])
    expect(new Set(MATRIX_PAUTAS.map((spec) => spec.name)).size).toBe(10)
  })

  it("son cíclicas, con los hitos de horas o de km", () => {
    for (const spec of MATRIX_PAUTAS) {
      expect(spec.cyclic).toBe(true)
      if (spec.unit === "km") {
        expect(spec.intervals).toEqual(KM_INTERVALS)
      } else {
        expect(spec.unit).toBe("h")
        expect(spec.intervals).toEqual(HOUR_INTERVALS)
      }
    }
    expect(pauta(PAUTA_NAMES.camionesKm).unit).toBe("km")
    expect(pauta(PAUTA_NAMES.camionesHoras).unit).toBe("h")
  })

  it("ninguna pauta ni grupo queda vacío", () => {
    for (const spec of MATRIX_PAUTAS) {
      expect(itemsOf(spec).length, spec.name).toBeGreaterThan(0)
      for (const group of spec.groups) expect(group.items.length, `${spec.name} / ${group.name}`).toBeGreaterThan(0)
    }
  })

  it("los nombres de grupo son únicos dentro de cada pauta", () => {
    for (const spec of MATRIX_PAUTAS) {
      const names = spec.groups.map((group) => group.name)
      expect(new Set(names).size, spec.name).toBe(names.length)
    }
  })

  it("las claves de ítem son únicas dentro de cada pauta y con el formato del esquema", () => {
    for (const spec of MATRIX_PAUTAS) {
      const keys = itemsOf(spec).map((item) => item.key)
      expect(new Set(keys).size, spec.name).toBe(keys.length)
      for (const key of keys) expect(key, spec.name).toMatch(KEY_PATTERN)
    }
  })

  it("cada ítem tiene un valor de aplicabilidad por intervalo", () => {
    for (const spec of MATRIX_PAUTAS) {
      for (const item of itemsOf(spec)) expect(item.applies, `${spec.name} ${item.key}`).toHaveLength(spec.intervals.length)
    }
  })

  it("toda condición está en el catálogo, sin repetir ni vacíos", () => {
    expect(MATRIX_PAUTA_FEATURES).toHaveLength(16)
    expect(new Set(MATRIX_PAUTA_FEATURES).size).toBe(16)
    for (const spec of MATRIX_PAUTAS) {
      for (const item of itemsOf(spec)) {
        for (const feature of item.requires) expect(MATRIX_PAUTA_FEATURES, `${spec.name} ${item.key}`).toContain(feature)
        expect(new Set(item.requires).size, `${spec.name} ${item.key}`).toBe(item.requires.length)
      }
    }
  })

  it("las notas por marca apuntan a ítems de la pauta y usan nombres del catálogo", () => {
    for (const spec of MATRIX_PAUTAS) {
      const keys = new Set(itemsOf(spec).map((item) => item.key))
      for (const note of spec.brandNotes) {
        expect(keys.has(note.itemKey), `${spec.name} ${note.itemKey}`).toBe(true)
        expect(BRAND_NAMES).toContain(note.brand)
        expect(note.note).not.toBe("Estándar")
        expect(note.note.trim()).not.toBe("")
      }
    }
  })

  it("las pautas de camiones por horas y por km tienen los mismos puntos", () => {
    const hours = pauta(PAUTA_NAMES.camionesHoras)
    const km = pauta(PAUTA_NAMES.camionesKm)
    expect(km.groups).toEqual(hours.groups)
    expect(km.brandNotes).toEqual(hours.brandNotes)
  })
})

describe("traducción de niveles", () => {
  it("A aplica en los 4 hitos; B en el 2.º y 4.º; C solo en el 4.º; S en los 4", () => {
    const camionesH = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camionesH, "cam-1.1").applies).toEqual([true, true, true, true])
    expect(itemIn(camionesH, "cam-1.6").applies).toEqual([false, true, false, true])
    expect(itemIn(camionesH, "cam-1.5").applies).toEqual([false, false, false, true])
    expect(itemIn(camionesH, "cam-6.2").applies).toEqual([true, true, true, true])
  })

  it("el nivel S lleva el detalle de cambio según seguimiento", () => {
    const camionesH = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camionesH, "cam-6.2").detail).toBe(S_LEVEL_DETAIL)
    expect(itemIn(camionesH, "cam-7.2").detail).toBe(S_LEVEL_DETAIL)
    expect(itemIn(camionesH, "cam-1.1").detail).toBeNull()
  })

  it("lubricación L2 equivale a A y L3 a C", () => {
    const cargador = pauta(PAUTA_NAMES.cargador)
    expect(itemIn(cargador, "lub-1.6").applies).toEqual([true, true, true, true])
    const gruaHorquilla = pauta(PAUTA_NAMES.gruaHorquilla)
    expect(itemIn(gruaHorquilla, "lub-1.11").applies).toEqual([false, false, false, true])
  })

  it("lubricación L0 y L1 no entran en ninguna pauta", () => {
    const lubricationKeys = MATRIX_PAUTAS.flatMap((spec) => itemsOf(spec).filter((item) => item.key.startsWith("lub-") || item.key.startsWith("alub-") || item.key.startsWith("rlub-")).map((item) => item.key))
    // lub-1.1 de maquinaria es L0 (diario): no debe aparecer en ninguna pauta.
    expect(lubricationKeys).not.toContain("lub-1.1")
    expect(lubricationKeys).not.toContain("lub-1.3")
    // alub-1.8 de remolques es L1 (semanal): tampoco.
    expect(lubricationKeys).not.toContain("alub-1.8")
  })
})

describe("traducción de condiciones de columna", () => {
  it("«No aplica» deja el punto fuera de la pauta del tipo", () => {
    const minicargador = pauta(PAUTA_NAMES.minicargador)
    expect(itemsOf(minicargador).map((item) => item.key)).not.toContain("mic-5.1")
    expect(itemsOf(pauta(PAUTA_NAMES.cargador)).map((item) => item.key)).toContain("crg-5.1")
  })

  it("«Solo RUEDAS» y «Solo ORUGAS» pasan a característica; el resto de los textos, a detalle", () => {
    const excavadora = pauta(PAUTA_NAMES.excavadora)
    expect(itemIn(excavadora, "exc-8.1").requires).toEqual(["ruedas"])
    expect(itemIn(excavadora, "exc-7.1").requires).toEqual(["orugas"])
    const minicargador = pauta(PAUTA_NAMES.minicargador)
    expect(itemIn(minicargador, "mic-5.5").detail).toContain("Cajas de cadena")
    expect(itemIn(minicargador, "mic-5.5").requires).toEqual([])
  })

  it("el punto S con texto de tipo muestra ambos detalles", () => {
    const minicargador = pauta(PAUTA_NAMES.minicargador)
    expect(itemIn(minicargador, "mic-5.5").detail).toBe(`Cajas de cadena · ${S_LEVEL_DETAIL}`)
  })

  it("grúa horquilla: GAS y DIESEL son características; la pluma no entra", () => {
    const gruaHorquilla = pauta(PAUTA_NAMES.gruaHorquilla)
    expect(itemIn(gruaHorquilla, "grh-3.1").requires).toEqual(["gas"])
    expect(itemIn(gruaHorquilla, "grh-2.1").requires).toEqual(["diesel"])
    expect(itemsOf(gruaHorquilla).map((item) => item.key).some((key) => key.startsWith("grp-"))).toBe(false)
  })

  it("camión pluma: la grúa pluma va sin condición y sin los grupos de ampliroll ni de remolque", () => {
    const pluma = pauta(PAUTA_NAMES.pluma)
    const grp = itemsOf(pluma).filter((item) => item.key.startsWith("grp-"))
    expect(grp.length).toBeGreaterThan(0)
    for (const item of grp) expect(item.requires).toEqual([])
    const keys = itemsOf(pluma).map((item) => item.key)
    expect(keys.some((key) => key.startsWith("amp-") || key.startsWith("rem-") || key.startsWith("alub-") || key.startsWith("rlub-"))).toBe(false)
    expect(pluma.groups.map((group) => group.name)).toContain("Equipo montado (ampliroll / pluma / aljibe / recolector)")
  })

  it("camión pluma: el control hidráulico se repite solo cuando el nivel es distinto", () => {
    const pluma = pauta(PAUTA_NAMES.pluma)
    // Mismo texto y mismo nivel A en el camión y en la grúa: queda el de la grúa.
    const keys = itemsOf(pluma).map((item) => item.key)
    expect(keys).not.toContain("cam-15.1")
    expect(itemIn(pluma, "grp-6.1").name).toBe("Revisar nivel de aceite hidráulico y fugas")
    // Mismo texto con niveles distintos (C en el camión, S en la grúa): no se fusiona.
    expect(itemIn(pluma, "cam-15.5").applies).toEqual([false, false, false, true])
    expect(itemIn(pluma, "grp-6.7").applies).toEqual([true, true, true, true])
    // Ningún par de puntos de la pauta comparte texto y niveles.
    const signatures = itemsOf(pluma).map((item) => JSON.stringify([item.name, item.applies]))
    expect(new Set(signatures).size).toBe(signatures.length)
  })

  it("camiones: «Aplica a» da la condición del punto", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camiones, "cam-1.1").requires).toEqual([])
    expect(itemIn(camiones, "cam-15.6").requires).toEqual(["pluma"])
    expect(itemIn(camiones, "cam-15.1").requires).toEqual(["ampliroll", "pluma", "aljibe", "recolector"])
    expect(itemIn(camiones, "cam-10.5").requires).toEqual(["tracto"])
  })

  it("camiones: las marcas no «Estándar» son notas por marca (104 celdas en 13 puntos)", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    expect(camiones.brandNotes).toHaveLength(104)
    const ford = camiones.brandNotes.find((note) => note.itemKey === "cam-1.1" && note.brand === "Ford Cargo")
    expect(ford?.note).toBe("API CI-4/CK-4 · CES 20078/20081")
    expect(camiones.brandNotes.some((note) => note.itemKey === "cam-1.2")).toBe(false)
  })
})

describe("remolques: opción b", () => {
  it("columna AMPLIROLL de la matriz de remolques: característica ampliroll", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    const amp = itemIn(camiones, "amp-2.1")
    expect(amp.requires).toEqual(["ampliroll"])
    expect(amp.detail).toBe("Estanque en camión")
    expect(itemIn(camiones, "amp-1.1").detail).toBe("Subchasis y bastidor del equipo")
    expect(itemIn(camiones, "amp-1.6").detail).toBeNull()
  })

  it("mismo texto en BATEA y CARRO: un punto que requiere cualquiera de las dos", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camiones, "rem-1.1").requires).toEqual(["remolque_batea", "remolque_carro"])
    expect(itemIn(camiones, "rem-1.1").detail).toBe("Chasis, travesaños y largueros")
    expect(itemIn(camiones, "rem-8.1").requires).toEqual(["remolque_batea", "remolque_carro"])
  })

  it("textos distintos en BATEA y CARRO: dos puntos con su detalle y su característica", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    const batea = itemIn(camiones, "rem-1.3b")
    const carro = itemIn(camiones, "rem-1.3c")
    expect(batea.requires).toEqual(["remolque_batea"])
    expect(batea.detail).toBe("Tolva: piso y paredes")
    expect(carro.requires).toEqual(["remolque_carro"])
    expect(carro.detail).toBe("Plataforma / piso")
    expect(itemsOf(camiones).map((item) => item.key)).not.toContain("rem-1.3")
  })

  it("«Solo» en BATEA: volteo, semirremolque, acoplado o contenedor con el texto después del punto", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camiones, "rem-2.1").requires).toEqual(["volteo"])
    expect(itemIn(camiones, "rem-2.1").detail).toBe("estanque en tracto")
    expect(itemIn(camiones, "rem-4.1").requires).toEqual(["semirremolque"])
    expect(itemIn(camiones, "rem-4.4").requires).toEqual(["acoplado"])
    expect(itemIn(camiones, "rem-3.3").requires).toEqual(["contenedor"])
    expect(itemIn(camiones, "rem-3.3").detail).toBe("twist locks / trabas")
  })

  it("un «Solo» en una columna y «No aplica» en la otra no duplica el punto", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    const keys = itemsOf(camiones).map((item) => item.key)
    expect(keys.filter((key) => key === "rem-2.2")).toHaveLength(1)
    expect(itemIn(camiones, "rem-2.2").requires).toEqual(["volteo"])
  })

  it("lubricación de remolques: L2/L3 de ampliroll y de remolque, con su característica", () => {
    const camiones = pauta(PAUTA_NAMES.camionesHoras)
    expect(itemIn(camiones, "alub-1.7").requires).toEqual(["ampliroll"])
    expect(itemIn(camiones, "rlub-3.2").requires).toEqual(["semirremolque"])
    expect(itemIn(camiones, "rlub-6.2").requires).toEqual(["forestal"])
  })
})

describe("sentenceCase y lectura de celdas", () => {
  it("pasa los sistemas a formato oración y conserva las siglas", () => {
    expect(sentenceCase("POSTRATAMIENTO (SCR / EGR / DPF)")).toBe("Postratamiento (SCR / EGR / DPF)")
    expect(sentenceCase("EQUIPO MONTADO (AMPLIROLL / PLUMA / ALJIBE / RECOLECTOR)")).toBe("Equipo montado (ampliroll / pluma / aljibe / recolector)")
    expect(sentenceCase("SISTEMA DE GAS (GLP)")).toBe("Sistema de gas (GLP)")
    expect(sentenceCase("ESTRUCTURA, CABINA Y ELEMENTOS SUELTOS")).toBe("Estructura, cabina y elementos sueltos")
  })

  it("readCell: «No aplica» es fuera, «Sí» sin detalle, «Solo» a característica y lo demás a detalle", () => {
    expect(readCell("No aplica", [])).toBeNull()
    expect(readCell("Sí", ["ampliroll"])).toEqual({ requires: ["ampliroll"], detail: null })
    expect(readCell("Solo GAS", [])).toEqual({ requires: ["gas"], detail: null })
    expect(readCell("Solo VOLTEO · si equipa", [])).toEqual({ requires: ["volteo"], detail: "si equipa" })
    expect(readCell("Si equipa", ["remolque_batea"])).toEqual({ requires: ["remolque_batea"], detail: "Si equipa" })
    expect(() => readCell("Solo XYZ", [])).toThrow(/sin característica/)
    expect(() => readCell("", [])).toThrow(/vacía/)
  })
})

describe("sincronía con las planillas", () => {
  // Las planillas están fuera de git: .gitignore sólo versiona .md y .svg en docs/ (datos de la dotación
  // en el resto de esa carpeta). En un clon sin ellas la prueba se salta; con ellas, es obligatoria.
  const sourcesPresent = Object.values(SOURCE_FILES).every((file) => existsSync(path.join(MATRICES_DIR, file)))

  it.skipIf(!sourcesPresent)("regenerar desde los xlsx da exactamente data.generated.ts", async () => {
    const regenerated = await renderMatricesModule()
    const committed = await readFile(GENERATED_PATH, "utf8")
    expect(regenerated).toBe(committed)
  })
})
