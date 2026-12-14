import { describe, expect, it } from "vitest"
import {
  brandAndModel, clipText, dueText, EQUIPMENT_STATE_LABEL, executorText, formatHours, formatNumber, formatReading, meterName, parseReadingInput,
  plural, readingFromTyping, recordKindText, REVIEW_LABEL, remainingText, UNIT_OPTIONS, unitLabel, unitName, workshopDaysText,
} from "../format"
import { MANT_EQUIPMENT_STATES } from "../types"

describe("formatos (§14): miles con punto, decimales con coma, unidades visibles", () => {
  it("formatNumber", () => {
    expect(formatNumber(900)).toBe("900")
    expect(formatNumber(4_000)).toBe("4.000")
    expect(formatNumber(40_312)).toBe("40.312")
    expect(formatNumber(1.5)).toBe("1,5")
    expect(formatNumber(4_000.5)).toBe("4.000,5")
  })

  it("formatReading lleva siempre la unidad", () => {
    expect(formatReading(40_312, "km")).toBe("40.312 km")
    expect(formatReading(5_400, "h")).toBe("5.400 h")
  })

  it("formatHours usa coma decimal", () => {
    expect(formatHours(1.5)).toBe("1,5 h")
    expect(formatHours(1)).toBe("1 h")
    expect(formatHours(72)).toBe("72 h")
  })

  it("nombres de unidad y de medidor", () => {
    expect(unitName("km")).toBe("kilómetros")
    expect(unitName("h")).toBe("horas")
    expect(meterName("km")).toBe("odómetro")
    expect(meterName("h")).toBe("horómetro")
  })

  it("brandAndModel no repite la marca cuando el modelo ya empieza con ella", () => {
    expect(brandAndModel("Scania", "R450")).toBe("Scania R450")
    expect(brandAndModel("Ford Cargo", "Ford Cargo 5032 E")).toBe("Ford Cargo 5032 E")
    // Sin tildes ni mayúsculas, y con la marca escrita aparte del modelo.
    expect(brandAndModel("Mercedes", "mercedes 1720")).toBe("mercedes 1720")
    expect(brandAndModel("Ford", "Cargo 2628")).toBe("Ford Cargo 2628")
    // La marca termina con la palabra con que empieza el modelo: va una sola vez.
    expect(brandAndModel("Ford Cargo", "Cargo 2628")).toBe("Ford Cargo 2628")
    expect(brandAndModel("Ford Cargo", "cargo 1722 E")).toBe("Ford Cargo 1722 E")
    // Un modelo que es SÓLO esa palabra no queda vacío.
    expect(brandAndModel("Ford Cargo", "Cargo")).toBe("Ford Cargo")
    // Sólo cuenta en el límite de una palabra.
    expect(brandAndModel("Ford", "Fordson")).toBe("Ford Fordson")
    expect(brandAndModel("Mercedes", "Mercedes-Benz 1720")).toBe("Mercedes-Benz 1720")
    // Sin modelo, o sin marca, queda lo que hay.
    expect(brandAndModel("Caterpillar", null)).toBe("Caterpillar")
    expect(brandAndModel("Caterpillar", "  ")).toBe("Caterpillar")
    expect(brandAndModel("", "M2")).toBe("M2")
    expect(brandAndModel(null, undefined)).toBe("")
  })

  it("plural cuenta con separador de miles y concuerda con 1", () => {
    expect(plural(1, "registro", "registros")).toBe("1 registro")
    expect(plural(0, "registro", "registros")).toBe("0 registros")
    expect(plural(1_000, "registro", "registros")).toBe("1.000 registros")
  })

  it("etiquetas de estado: hay una para cada estado de la regla 6", () => {
    for (const state of MANT_EQUIPMENT_STATES) expect(EQUIPMENT_STATE_LABEL[state], state).toBeTruthy()
    expect(EQUIPMENT_STATE_LABEL.baja).toBe("Dado de baja")
  })
})

describe("parseReadingInput", () => {
  it("separa miles mientras se escribe", () => {
    expect(parseReadingInput("40312")).toEqual({ value: 40_312, text: "40.312", stored: "40312" })
    expect(parseReadingInput("5400")).toEqual({ value: 5_400, text: "5.400", stored: "5400" })
  })

  it("el texto formateado que el campo recibe de vuelta sigue siendo la misma lectura (el punto es de miles)", () => {
    expect(parseReadingInput("5.400")).toEqual({ value: 5_400, text: "5.400", stored: "5400" })
    expect(parseReadingInput("8.100")).toEqual({ value: 8_100, text: "8.100", stored: "8100" })
    expect(parseReadingInput("40.312 km")).toEqual({ value: 40_312, text: "40.312", stored: "40312" })
  })

  it("un punto de miles mal ubicado es inválido y no se corrige en silencio (EQ-5)", () => {
    // «5.4005» no es un grupo de miles (son cuatro dígitos): antes se leía como 54.005.
    expect(parseReadingInput("5.4005")).toEqual({ value: null, text: "5.4005", stored: "5.4005", invalid: true })
    // Un punto seguido de tres dígitos que no forman grupos de miles válidos.
    expect(parseReadingInput("1234.567")).toEqual({ value: null, text: "1234.567", stored: "1234.567", invalid: true })
    expect(parseReadingInput("1.2345.678")).toEqual({ value: null, text: "1.2345.678", stored: "1.2345.678", invalid: true })
    expect(parseReadingInput("1.2.3")).toEqual({ value: null, text: "1.2.3", stored: "1.2.3", invalid: true })
  })

  it("«1234.50» es el decimal 1234,5, igual que «1234.5»; «5.40» es 5,4 y no 540 (EQ-5)", () => {
    expect(parseReadingInput("1234.50")).toEqual({ value: 1_234.5, text: "1.234,5", stored: "1234,5" })
    expect(parseReadingInput("5.40")).toEqual({ value: 5.4, text: "5,4", stored: "5,4" })
  })

  it("mezclar coma y punto mal ubicado, o dos comas, es inválido (EQ-5)", () => {
    // Antes «1,234.5» se leía como 1,2: el punto de después de la coma no tiene sentido.
    expect(parseReadingInput("1,234.5")).toEqual({ value: null, text: "1,234.5", stored: "1,234.5", invalid: true })
    expect(parseReadingInput("1,2,3")).toEqual({ value: null, text: "1,2,3", stored: "1,2,3", invalid: true })
    expect(parseReadingInput("12.3,5")).toEqual({ value: null, text: "12.3,5", stored: "12.3,5", invalid: true })
  })

  it("la coma es decimal: «5400,5» es 5.400,5 y no 54.005", () => {
    expect(parseReadingInput("5400,5")).toEqual({ value: 5_400.5, text: "5.400,5", stored: "5400,5" })
    expect(parseReadingInput("1,5")).toEqual({ value: 1.5, text: "1,5", stored: "1,5" })
    expect(parseReadingInput("1.234,5")).toEqual({ value: 1_234.5, text: "1.234,5", stored: "1234,5" })
    // Lo que se guarda en el borrador vuelve a leerse igual (idempotente).
    expect(parseReadingInput(parseReadingInput("5400,5").stored)).toEqual(parseReadingInput("5400,5"))
  })

  it("un punto con un solo dígito detrás es decimal y sólo se conserva un decimal", () => {
    expect(parseReadingInput("1234.5")).toEqual({ value: 1_234.5, text: "1.234,5", stored: "1234,5" })
    expect(parseReadingInput("5400,56")).toEqual({ value: 5_400.5, text: "5.400,5", stored: "5400,5" })
  })

  it("la coma recién escrita se conserva para poder seguir con el decimal", () => {
    expect(parseReadingInput("5400,")).toEqual({ value: 5_400, text: "5.400,", stored: "5400," })
    expect(parseReadingInput("12.")).toEqual({ value: 12, text: "12,", stored: "12," })
  })

  it("vacío o sin dígitos no es una lectura", () => {
    expect(parseReadingInput("")).toEqual({ value: null, text: "", stored: "" })
    expect(parseReadingInput("abc")).toEqual({ value: null, text: "", stored: "" })
    expect(parseReadingInput(",")).toEqual({ value: null, text: "", stored: "" })
  })

  it("quita ceros a la izquierda pero conserva un cero solo", () => {
    expect(parseReadingInput("0040")).toEqual({ value: 40, text: "40", stored: "40" })
    expect(parseReadingInput("0")).toEqual({ value: 0, text: "0", stored: "0" })
    expect(parseReadingInput(",5")).toEqual({ value: 0.5, text: "0,5", stored: "0,5" })
  })

  it("acepta hasta nueve dígitos y marca como inválido lo que pasa de ahí, sin cortarlo (EQ-5)", () => {
    expect(parseReadingInput("999.999.999")).toEqual({ value: 999_999_999, text: "999.999.999", stored: "999999999" })
    // Antes «1234567890» se guardaba como 123456789.
    expect(parseReadingInput("1234567890")).toEqual({ value: null, text: "1234567890", stored: "1234567890", invalid: true })
    expect(parseReadingInput("1.000.000.000")).toEqual({ value: null, text: "1.000.000.000", stored: "1.000.000.000", invalid: true })
  })
})

describe("textos de «le toca mantención»", () => {
  it("remainingText: faltan o pasada por", () => {
    expect(remainingText({ remaining: 141 }, "km")).toBe("faltan 141 km")
    expect(remainingText({ remaining: -312 }, "km")).toBe("pasada por 312 km")
    expect(remainingText({ remaining: 45 }, "h")).toBe("faltan 45 h")
    expect(remainingText({ remaining: null }, "km")).toBe("")
  })

  it("dueText: «Toca la de 40.000 km · faltan 141 km»", () => {
    expect(dueText({ remaining: 141, nextIntervalValue: 40_000 }, "km")).toBe("Toca la de 40.000 km · faltan 141 km")
    expect(dueText({ remaining: -20, nextIntervalValue: 900 }, "h")).toBe("Toca la de 900 h · pasada por 20 h")
  })

  it("dueText sin intervalo no dice nada", () => {
    expect(dueText({ remaining: null, nextIntervalValue: null }, "km")).toBe("")
  })

  it("recordKindText", () => {
    expect(recordKindText("P", 40_000, "km")).toBe("Preventiva 40.000 km")
    expect(recordKindText("P", null, "km")).toBe("Preventiva")
    expect(recordKindText("C", null, "h")).toBe("Correctiva")
    expect(recordKindText("C", 5, "km")).toBe("Correctiva")
  })
})

describe("regla 10 · otro mecánico", () => {
  it("quien registra y ejecuta es la misma persona: sólo su nombre", () => {
    expect(executorText({ executorKind: "yo", registeredByName: "Javier Roa", executorName: "Javier Roa" })).toBe("Javier Roa")
  })

  it("«Registrado por X en nombre de Y»", () => {
    expect(executorText({ executorKind: "otro_mecanico", registeredByName: "Javier Roa", executorName: "Luis Campos" }))
      .toBe("Registrado por Javier Roa en nombre de Luis Campos")
  })

  it("taller externo: nombra el taller y quién registró", () => {
    expect(executorText({ executorKind: "externo", registeredByName: "Javier Roa", executorName: "Maestranza Melo" }))
      .toBe("Maestranza Melo (taller externo) · registrado por Javier Roa")
  })
})

/** Lo que muestra el campo (`value={parseReadingInput(stored).text}`) para un valor guardado. */
const shown = (stored: string) => parseReadingInput(stored).text

describe("tecleo de la lectura (UI-APP-1, contrato C1)", () => {
  it("teclear «4», «0», «3», «1», «2» uno por uno da «40.312» en cada paso y nunca «inválida»", () => {
    let stored = ""
    const steps: string[] = []
    for (const key of ["4", "0", "3", "1", "2"]) {
      // El navegador entrega lo que el campo ya mostraba más la tecla.
      stored = readingFromTyping(stored, shown(stored) + key)
      steps.push(shown(stored))
      expect(parseReadingInput(stored).invalid).toBeUndefined()
    }
    expect(steps).toEqual(["4", "40", "403", "4.031", "40.312"])
    expect(parseReadingInput(stored).value).toBe(40_312)
  })

  it("sigue con 6 y 7 dígitos, y con la coma decimal al final", () => {
    expect(shown(readingFromTyping("123456", shown("123456") + "7"))).toBe("1.234.567")
    let stored = ""
    for (const key of ["5", "4", "0", "0", ",", "5"]) stored = readingFromTyping(stored, shown(stored) + key)
    expect(shown(stored)).toBe("5.400,5")
    expect(parseReadingInput(stored).value).toBe(5_400.5)
  })

  it("borrar desde el final no inventa un decimal: «40.312» sin el «2» es 4.031, no 4,0", () => {
    expect(readingFromTyping("40312", "40.31")).toBe("4031")
    expect(shown(readingFromTyping("4031", "4.03"))).toBe("403")
    expect(readingFromTyping("5400,", "5.400")).toBe("5400")
    expect(readingFromTyping("1", "")).toBe("")
  })

  it("pegar o editar en medio no es tecleo: lo que no se entiende queda marcado, y un número limpio se acepta", () => {
    expect(parseReadingInput(readingFromTyping("40312", "4.0312")).invalid).toBe(true)
    expect(parseReadingInput(readingFromTyping("", "5.4005")).invalid).toBe(true)
    expect(readingFromTyping("40312", "40312")).toBe("40312")
    expect(readingFromTyping("", "")).toBe("")
  })

  it("el texto de un valor ya guardado sigue la misma regla: el campo muestra «40.312» y tecla «3» da «403.123»", () => {
    expect(readingFromTyping("40312", shown("40312") + "3")).toBe("403123")
    expect(shown(readingFromTyping("40312", shown("40312") + "3"))).toBe("403.123")
  })
})

describe("horas, días en taller, revisión y unidades (UI-TRV-1, UI-FIC-4, UI-REG-6, UI-TRV-11)", () => {
  it("formatHours muestra hasta dos decimales: 1,25 h no es 1,3 h", () => {
    expect(formatHours(1.25)).toBe("1,25 h")
    expect(formatHours(12.75)).toBe("12,75 h")
    expect(formatHours(1.5)).toBe("1,5 h")
  })

  it("workshopDaysText: «—» sin días; «Mismo día» o «Desde hoy» según haya salido; «N días» con miles", () => {
    expect(workshopDaysText(null, { exited: true })).toBe("—")
    expect(workshopDaysText(null, { exited: false })).toBe("—")
    expect(workshopDaysText(0, { exited: true })).toBe("Mismo día")
    expect(workshopDaysText(0, { exited: false })).toBe("Desde hoy")
    expect(workshopDaysText(1, { exited: true })).toBe("1 día")
    expect(workshopDaysText(3, { exited: false })).toBe("3 días")
    expect(workshopDaysText(1_500, { exited: true })).toBe("1.500 días")
  })

  it("una sola fuente para «por revisar» y para las unidades", () => {
    expect(REVIEW_LABEL.pendiente).toBe("Por revisar")
    expect(UNIT_OPTIONS).toEqual([{ value: "km", label: "Kilómetros" }, { value: "h", label: "Horas" }])
    expect(unitLabel("km")).toBe("Kilómetros")
    expect(unitLabel("h")).toBe("Horas")
  })
})

describe("clipText: el comienzo de un texto largo en una línea", () => {
  it("deja el texto corto como está, con los espacios y saltos de línea colapsados", () => {
    expect(clipText("Se registró en el equipo equivocado", 200)).toBe("Se registró en el equipo equivocado")
    expect(clipText("  Primera línea\n\nsegunda   línea  ", 200)).toBe("Primera línea segunda línea")
  })

  it("corta en el largo pedido (contando la elipsis) y avisa que había más", () => {
    expect(clipText("a".repeat(10), 10)).toBe("a".repeat(10))
    const clipped = clipText("a".repeat(11), 10)
    expect(clipped).toBe(`${"a".repeat(9)}…`)
    expect(clipped).toHaveLength(10)
  })
})
