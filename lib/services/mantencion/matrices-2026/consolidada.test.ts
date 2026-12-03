import { describe, expect, it } from "vitest"
import { planillaDesdeMatrices, publicadasDesdeSpecs } from "@/lib/__tests__/mantencion-consolidada-planilla"
import { buildExpected } from "./consolidada-expected"
import { diffConsolidada, E1_DESACTIVAR, E2_CONDICION, E2_CONDICION_ANTERIOR } from "./consolidada-diff"
import { validateConsolidada, type ConsolidadaSource } from "./consolidada-source"
import { PAUTA_NAMES } from "./specs"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"

const CAMH = PAUTA_NAMES.camionesHoras
const CAMK = PAUTA_NAMES.camionesKm
const PLUMA = PAUTA_NAMES.pluma
const CON_CAMION = [CAMH, CAMK, PLUMA]
const E2_TEXTO = "Solo aljibe / recolector (ampliroll y pluma: en su propia pauta)"

const planilla = (): ConsolidadaSource => structuredClone(planillaDesdeMatrices())

describe("validación de la planilla", () => {
  it("la planilla de prueba es coherente: sin errores", () => {
    expect(validateConsolidada(planillaDesdeMatrices())).toEqual([])
  })

  it("un encabezado distinto se rechaza y nombra la hoja", () => {
    const source = planilla()
    source.encabezados.items[4] = "Punto"
    expect(validateConsolidada(source).join("\n")).toContain("Hoja «Ítems de pauta»: los encabezados no son los esperados")
  })

  it("un total de Resumen que no cuadra con las filas dice la pauta, el campo y las dos cifras", () => {
    const source = planilla()
    source.resumen[0]!.niveles.A += 1
    expect(validateConsolidada(source)).toContain("«Resumen», pauta «Camión / tracto»: «Nivel A» dice 60 y las filas suman 59.")
  })

  it("el total de equipos de Resumen se compara con la flota contada", () => {
    const source = planilla()
    source.resumen[1]!.equipos = 2
    expect(validateConsolidada(source).join("\n")).toContain("«Equipos» dice 2 y las filas suman 1")
  })

  it("un nivel que no existe para su tarea se rechaza con la fila", () => {
    const source = planilla()
    const row = source.items.find((item) => item.tarea === "Mantención")!
    row.nivel = "L2"
    expect(validateConsolidada(source).join("\n")).toContain(`«Ítems de pauta», fila ${row.fila}`)
    expect(validateConsolidada(source).join("\n")).toContain("nivel «L2» no válido para mantención")
  })

  it("un N.º en matriz guardado como número (1.10 sería 1.1) queda como error de lectura", () => {
    const source = planilla()
    source.lectura.push("«Ítems de pauta», fila 9 («Camión / tracto»): el N.º en matriz está guardado como número; debe ser texto (1.10 no es 1.1).")
    expect(validateConsolidada(source).join("\n")).toContain("guardado como número")
  })

  it("un N.º repetido dentro de la pauta y la tarea se rechaza", () => {
    const source = planilla()
    const first = source.items.find((item) => item.pauta === "Camión / tracto")!
    source.items.push({ ...first, fila: 999 })
    expect(validateConsolidada(source).join("\n")).toContain(`el N.º ${first.n} se repite`)
  })

  it("una unidad de flota distinta de HORAS o KM se rechaza", () => {
    const source = planilla()
    source.flota[0]!.unidad = "Horas"
    expect(validateConsolidada(source).join("\n")).toContain("la unidad «Horas»")
  })

  it("una matriz de origen distinta de la de Resumen se rechaza", () => {
    const source = planilla()
    source.items[0]!.matriz = "Otra matriz"
    expect(validateConsolidada(source).join("\n")).toContain("matriz de origen «Otra matriz»")
  })
})

describe("lo que la planilla dice que debe tener cada pauta (buildExpected)", () => {
  it("lubricación L0 y L1 sale como no cargada, 74 filas, sin errores de lectura", () => {
    const expected = buildExpected(planillaDesdeMatrices())
    expect(expected.errores).toEqual([])
    expect(expected.noCargadas).toHaveLength(74)
    expect(expected.noCargadas.every((fila) => fila.nivel === "L0" || fila.nivel === "L1")).toBe(true)
  })

  it("los puntos de camión E2 llevan la condición «aljibe o recolector» y el texto de la planilla como detalle", () => {
    const expected = buildExpected(planillaDesdeMatrices())
    for (const nombre of [CAMH, CAMK]) {
      const punto = expected.pautas.get(nombre)!.items.get("cam-6.5")!
      expect(punto.requires).toEqual(["aljibe", "recolector"])
      expect(punto.detail).toBe(E2_TEXTO)
    }
  })

  it("el punto 15.3 y el 15.6 no existen en la planilla, ni en ninguna de las pautas de camión", () => {
    const expected = buildExpected(planillaDesdeMatrices())
    for (const nombre of CON_CAMION) {
      expect(expected.pautas.get(nombre)!.items.has("cam-15.3")).toBe(false)
      expect(expected.pautas.get(nombre)!.items.has("cam-15.6")).toBe(false)
    }
  })

  it("pluma no lleva el 15.1 de camión: repite un punto de la grúa pluma (como la carga original)", () => {
    const expected = buildExpected(planillaDesdeMatrices())
    expect(expected.pautas.get(PLUMA)!.items.has("cam-15.1")).toBe(false)
    expect(expected.pautas.get(CAMH)!.items.has("cam-15.1")).toBe(true)
    expect(expected.pautas.get(PLUMA)!.items.has("grp-6.1")).toBe(true)
  })

  it("las notas de marca de camión son las 104 de la hoja de especificación, en camiones h y km", () => {
    const expected = buildExpected(planillaDesdeMatrices())
    expect(expected.pautas.get(CAMH)!.marcas).toHaveLength(104)
    expect(expected.pautas.get(CAMK)!.marcas).toHaveLength(104)
  })

  it("los remolques que difieren entre batea y carro salen como dos puntos (sufijos b y c)", () => {
    const keys = [...buildExpected(planillaDesdeMatrices()).pautas.get(CAMH)!.items.keys()]
    expect(keys.some((key) => /^rem-\d+(\.\d+)*b$/.test(key))).toBe(true)
    expect(keys.some((key) => /^rem-\d+(\.\d+)*c$/.test(key))).toBe(true)
  })

  it("un «Aplica» de camión que no se sabe leer se reporta con su fila, no se descarta", () => {
    const source = planilla()
    const row = source.items.find((item) => item.pauta === "Camión / tracto")!
    row.aplica = "Solo algo raro"
    const { errores } = buildExpected(source)
    expect(errores.join("\n")).toContain(`fila ${row.fila}`)
    expect(errores.join("\n")).toContain("«Aplica» desconocido")
  })
})

describe("diferencias con lo publicado (diffConsolidada)", () => {
  const entrada = () => {
    const { publicadas, brandNames } = publicadasDesdeSpecs()
    return { source: planilla(), published: publicadas, brandNames, borrador: new Set<string>() }
  }

  it("con la publicación de las matrices, la única diferencia son E1 (6 puntos) y E2 (14 condiciones)", () => {
    const diff = diffConsolidada(entrada())
    expect(diff.noEsperadas).toEqual([])
    expect(diff.desactivar.map((item) => `${item.pauta}|${item.itemKey}`).sort())
      .toEqual(CON_CAMION.flatMap((pauta) => E1_DESACTIVAR.map((key) => `${pauta}|${key}`)).sort())
    expect(diff.condicion).toHaveLength(14)
    expect(diff.condicion.every((item) => E2_CONDICION.includes(item.itemKey))).toBe(true)
    expect(diff.condicion.every((item) => item.antes.requires.join(",") === E2_CONDICION_ANTERIOR.join(","))).toBe(true)
    expect(diff.noCargadas).toHaveLength(74)
    expect(diff.sinCambio).toBeGreaterThan(300)
  })

  it("cuando E1 y E2 ya están en la publicación, no queda nada que cambiar", () => {
    const { publicadas, brandNames } = publicadasDesdeSpecs()
    for (const nombre of CON_CAMION) {
      const snapshot = publicadas.get(nombre)!
      for (const group of snapshot.groups) {
        group.items = group.items.filter((item) => !E1_DESACTIVAR.includes(item.key))
        for (const item of group.items) {
          if (!E2_CONDICION.includes(item.key)) continue
          item.requires = ["aljibe", "recolector"]
          item.detail = E2_TEXTO
        }
      }
      snapshot.brandRules = snapshot.brandRules.filter((rule) => !E1_DESACTIVAR.includes(rule.itemKey))
    }
    const diff = diffConsolidada({ source: planilla(), published: publicadas, brandNames, borrador: new Set() })
    expect(diff.desactivar).toEqual([])
    expect(diff.condicion).toEqual([])
    expect(diff.noEsperadas).toEqual([])
  })

  const cambiar = (nombre: string, transformar: (snapshot: MantScheduleSnapshot) => void) => {
    const entradaCambiada = entrada()
    transformar(entradaCambiada.published.get(nombre)!)
    return diffConsolidada(entradaCambiada)
  }
  const punto = (snapshot: MantScheduleSnapshot, key: string) => snapshot.groups.flatMap((group) => group.items).find((item) => item.key === key)!

  it("un texto distinto en producción es una diferencia no esperada, con la fila", () => {
    const diff = cambiar(CAMH, (snapshot) => { punto(snapshot, "cam-1.1").name = "Otro texto" })
    const hallazgo = diff.noEsperadas.find((item) => item.tipo === "texto")!
    expect(hallazgo.pauta).toBe(CAMH)
    expect(hallazgo.itemKey).toBe("cam-1.1")
    expect(hallazgo.caso).toContain("Otro texto")
  })

  it("un nivel distinto (un C publicado como A) es una diferencia no esperada", () => {
    const diff = cambiar(CAMH, (snapshot) => { punto(snapshot, "cam-1.5").applies = [true, true, true, true] })
    expect(diff.noEsperadas.some((item) => item.tipo === "nivel" && item.itemKey === "cam-1.5")).toBe(true)
  })

  it("un punto de la planilla que falta en producción es faltante", () => {
    const diff = cambiar(CAMK, (snapshot) => {
      for (const group of snapshot.groups) group.items = group.items.filter((item) => item.key !== "cam-2.1")
    })
    expect(diff.noEsperadas.some((item) => item.tipo === "faltante" && item.pauta === CAMK && item.itemKey === "cam-2.1")).toBe(true)
  })

  it("un punto que producción tiene y la planilla no (fuera de E1) es sobrante", () => {
    const diff = cambiar(CAMH, (snapshot) => {
      snapshot.groups[0]!.items.push({ key: "cam-99.9", name: "Punto ajeno", applies: [true, true, true, true] })
    })
    expect(diff.noEsperadas.some((item) => item.tipo === "sobrante" && item.itemKey === "cam-99.9")).toBe(true)
  })

  it("una condición que no es E2 es una diferencia no esperada", () => {
    const diff = cambiar(CAMH, (snapshot) => { punto(snapshot, "cam-1.1").requires = ["gas"] })
    expect(diff.condicion.some((item) => item.itemKey === "cam-1.1")).toBe(false)
    expect(diff.noEsperadas.some((item) => item.tipo === "condicion" && item.itemKey === "cam-1.1")).toBe(true)
  })

  it("una nota de marca distinta de la planilla es una diferencia no esperada", () => {
    const diff = cambiar(CAMH, (snapshot) => { snapshot.brandRules[0]!.note = "Nota cambiada en producción" })
    expect(diff.noEsperadas.some((item) => item.tipo === "marca" && item.pauta === CAMH)).toBe(true)
  })

  it("una unidad o unos hitos distintos de la planilla son diferencias no esperadas", () => {
    const diff = cambiar(CAMK, (snapshot) => { snapshot.unit = "h" })
    expect(diff.noEsperadas.some((item) => item.tipo === "unidad" && item.pauta === CAMK)).toBe(true)
  })

  it("una pauta con borrador sin publicar no se compara como lista para escribir", () => {
    const entradaBorrador = { ...entrada(), borrador: new Set([CAMH]) }
    const diff = diffConsolidada(entradaBorrador)
    expect(diff.noEsperadas.some((item) => item.tipo === "borrador" && item.pauta === CAMH)).toBe(true)
  })

  it("una pauta que no existe en producción es una diferencia no esperada", () => {
    const entradaSinPauta = entrada()
    entradaSinPauta.published.set(PAUTA_NAMES.gruaHorquilla, null)
    const diff = diffConsolidada(entradaSinPauta)
    expect(diff.noEsperadas.some((item) => item.tipo === "pauta" && item.pauta === PAUTA_NAMES.gruaHorquilla)).toBe(true)
  })
})
