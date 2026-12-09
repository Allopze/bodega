import { describe, expect, it } from "vitest"

import {
  acopladoUsedOnPaper,
  buildRegisterInput,
  defaultClosingResult,
  discardReasonText,
  fillUnansweredNormal,
  hasAcopladoColumn,
  initialFormState,
  markTotals,
  meterWarning,
  parseMeter,
  stateGroupsFor,
  validateReview,
  visibleMarkIds,
  type ReviewFormState,
} from "./review-form"
import { SECTION_VEHICLE_TYPES, readOf, reviewOf } from "./test-fixtures"

function ctxFor(review = reviewOf(), type: string | null = "camion") {
  const groups = stateGroupsFor(type, SECTION_VEHICLE_TYPES)
  return {
    requirements: review.requirements!,
    vehicles: review.vehicles,
    groups,
    acopladoUsed: hasAcopladoColumn(type, SECTION_VEHICLE_TYPES) && acopladoUsedOnPaper(review.extraction),
  }
}

function filled(over: Partial<ReviewFormState> = {}, review = reviewOf()): ReviewFormState {
  return { ...initialFormState(review, "2026-11-14"), vehicleId: "v-1", operadorEntrante: "Juan Pérez", ...over }
}

describe("filas según el tipo del equipo", () => {
  it("un camión ve estado, ampliroll y acoplado, y no las filas de carga", () => {
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES)
    expect(groups.map((group) => group.sectionId)).toEqual(["estado_camion", "exclusivo_camion"])
    expect(groups[0]?.rows).toHaveLength(19)
    expect(groups.every((group) => group.rows.every((row) => row.acopladoId === `acoplado_${row.id}`))).toBe(true)
  })

  it("un cargador ve las filas de carga y no lleva acoplado", () => {
    const groups = stateGroupsFor("cargador", SECTION_VEHICLE_TYPES)
    expect(groups.map((group) => group.sectionId)).toEqual(["estado_camion", "exclusivo_carga"])
    expect(groups.flatMap((group) => group.rows).every((row) => row.acopladoId === null)).toBe(true)
  })

  it("sin equipo (o con tipo desconocido) salen las 25 filas", () => {
    const groups = stateGroupsFor(null, SECTION_VEHICLE_TYPES)
    expect(groups.flatMap((group) => group.rows)).toHaveLength(25)
    expect(visibleMarkIds(groups)).toHaveLength(50)
  })
})

describe("estado inicial", () => {
  it("propone lo leído, deja sin responder lo dudoso y marca las firmas con tinta", () => {
    const review = reviewOf({ extraction: readOf({ camion: { 0: "normal", 1: "falla" }, folio: "03102" }) })
    const state = initialFormState(review, "2026-11-14")
    expect(state.marks.luces?.result).toBe("conforming")
    expect(state.marks.baliza?.result).toBe("non_conforming")
    expect(state.marks.bocina?.result).toBeNull()
    expect(state.folio).toBe("03102")
    expect(state.firmas).toEqual({ entrante: true, saliente: true, supervisor: false })
  })

  it("sin tabla reconocida no propone nada y las firmas parten sin marcar", () => {
    const review = reviewOf({ extraction: { ...readOf(), tableFound: false, rows: [], ink: null, folio: null, regions: null } })
    const state = initialFormState(review, "2026-11-14")
    expect(Object.keys(state.marks)).toEqual([])
    expect(state.firmas).toEqual({ entrante: false, saliente: false, supervisor: false })
  })

  it("la columna del acoplado cuenta sólo si el papel la trae llena, no por restos sueltos", () => {
    const rows = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [index, "normal" as const]))
    expect(acopladoUsedOnPaper(readOf())).toBe(false)
    expect(acopladoUsedOnPaper(readOf({ acoplado: rows(5) }))).toBe(false)
    expect(acopladoUsedOnPaper(readOf({ acoplado: rows(8) }))).toBe(true)
  })

  it("sin la columna del acoplado llena no se propone ninguna marca de acoplado", () => {
    const sparse = initialFormState(reviewOf({ extraction: readOf({ acoplado: { 0: "normal", 1: "falla" } }) }), "2026-11-14")
    expect(sparse.marks.acoplado_luces?.result).toBeNull()
    expect(sparse.marks.acoplado_baliza?.result).toBeNull()
    const full = Object.fromEntries(Array.from({ length: 19 }, (_, index) => [index, "normal" as const]))
    const used = initialFormState(reviewOf({ extraction: readOf({ acoplado: { ...full, 1: "falla" } }) }), "2026-11-14")
    expect(used.marks.acoplado_luces?.result).toBe("conforming")
    expect(used.marks.acoplado_baliza?.result).toBe("non_conforming")
  })
})

describe("marcas", () => {
  it("«Marcar como Normal» completa sólo lo visible y no inventa un acoplado que el papel no trae", () => {
    const review = reviewOf({ extraction: readOf({ camion: { 0: "falla" } }) })
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES)
    const next = fillUnansweredNormal(initialFormState(review, "2026-11-14"), groups, false)
    expect(next.marks.luces?.result).toBe("non_conforming")
    expect(next.marks.baliza?.result).toBe("conforming")
    expect(next.marks.estado_ampliroll?.result).toBe("conforming")
    expect(next.marks.acoplado_baliza?.result).toBeNull()
    expect(markTotals(next, groups, false)).toEqual({ falla: 1, unanswered: 0 })
  })

  it("el resultado de cierre sigue a las fallas", () => {
    expect(defaultClosingResult([{ result: "conforming" }, { result: null }])).toBe("operativo")
    expect(defaultClosingResult([{ result: "conforming" }, { result: "non_conforming" }])).toBe("operativo_con_observaciones")
  })
})

describe("validación", () => {
  it("sin equipo ni operador entrante exige ambos", () => {
    const review = reviewOf()
    const errors = validateReview({ ...initialFormState(review, "2026-11-14") }, ctxFor(review))
    expect(errors.vehicleId).toBeDefined()
    expect(errors.operadorEntrante).toMatch(/operador entrante/)
    expect(errors.date).toBeUndefined()
  })

  it("con lo exigido completo no hay errores", () => {
    expect(validateReview(filled(), ctxFor())).toEqual({})
  })

  it("el término no puede ser menor que el inicio y la lectura va sin separador de miles", () => {
    expect(validateReview(filled({ horometroInicio: "1000", horometroTermino: "900" }), ctxFor()).horometroTermino).toMatch(/menor/)
    expect(validateReview(filled({ horometroInicio: "134.122,5" }), ctxFor()).horometroInicio).toMatch(/separador/)
    expect(validateReview(filled({ horometroInicio: "1000,5", horometroTermino: "1001" }), ctxFor())).toEqual({})
  })

  it("una versión que exige las tres firmas bloquea si falta alguna", () => {
    const base = reviewOf()
    const strict = reviewOf({ requirements: { ...base.requirements!, allowMissingSignatures: false } })
    expect(validateReview(filled({}, strict), ctxFor(strict)).firmas).toMatch(/tres firmas/)
    expect(validateReview(filled({ firmas: { entrante: true, saliente: true, supervisor: true } }, strict), ctxFor(strict))).toEqual({})
  })

  it("un ítem de estado obligatorio sin responder bloquea", () => {
    const base = reviewOf()
    const strict = reviewOf({ requirements: { ...base.requirements!, requiredItemIds: ["operador_entrante", "luces"] } })
    expect(validateReview(filled({}, strict), ctxFor(strict)).marks).toMatch(/1 filas obligatorias/)
  })

  it("rechaza un turno que la versión aprobada no ofrece", () => {
    expect(validateReview(filled({ turno: "madrugada" }), ctxFor()).turno).toBeDefined()
  })
})

describe("armado del envío", () => {
  it("sólo viajan las filas con respuesta, la falla lleva comentario y el cierre sale de las fallas", () => {
    const review = reviewOf({ extraction: readOf({ camion: { 0: "normal", 1: "falla" } }) })
    const state = filled({
      folio: " 03101 ", turno: "dia", horometroInicio: "1000,5", horometroTermino: "",
      controlMantencion: { faltante_ac_motor: "250,5", lavado_hora_1: " 08:30 ", faltante_otro: "  " },
      observaciones: "  Bocina no funciona ", supervisorName: " ",
    }, review)
    state.marks.baliza = { result: "non_conforming", comment: " no enciende " }
    state.marks.luces = { result: "conforming", comment: "se ignora" }
    state.marks.acoplado_luces = { result: "conforming", comment: "" }
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES)
    const input = buildRegisterInput("inspg-1", state, groups)
    expect(input.marks).toEqual([
      { itemId: "luces", result: "conforming", comment: null },
      { itemId: "acoplado_luces", result: "conforming", comment: null },
      { itemId: "baliza", result: "non_conforming", comment: "no enciende" },
    ])
    expect(input).toMatchObject({
      pageId: "inspg-1", vehicleId: "v-1", date: "2026-11-14", folio: "03101", turno: "dia",
      horometroInicio: "1000.5", horometroTermino: null, observaciones: "Bocina no funciona", solucionado: null,
      controlMantencion: { faltante_ac_motor: "250.5", lavado_hora_1: "08:30" },
      closing: { result: "operativo_con_observaciones", supervisorName: null, signatures: { entrante: true, saliente: true, supervisor: false } },
    })
  })

  it("un resultado elegido a mano no lo pisan las fallas, y las secciones ocultas no viajan", () => {
    const state = filled({ resultado: "fuera_de_servicio" })
    state.marks.estado_garra = { result: "non_conforming", comment: "" }
    const input = buildRegisterInput("inspg-1", state, stateGroupsFor("camion", SECTION_VEHICLE_TYPES))
    expect(input.closing.result).toBe("fuera_de_servicio")
    expect(input.marks.map((mark) => mark.itemId)).not.toContain("estado_garra")
  })
})

describe("avisos y motivos", () => {
  it("avisa si el inicio es menor que el último horómetro conocido y no si es igual o mayor", () => {
    const last = { value: "134122", date: "2026-11-13" }
    expect(meterWarning("134000", last)).toEqual({ value: 134122, date: "2026-11-13" })
    expect(meterWarning("134122", last)).toBeNull()
    expect(meterWarning("", last)).toBeNull()
    expect(meterWarning("100", null)).toBeNull()
  })

  it("parseMeter rechaza separadores de miles", () => {
    expect(parseMeter("1000")).toBe(1000)
    expect(parseMeter("1.000.5")).toBeNull()
    expect(parseMeter("abc")).toBeNull()
  })

  it("el motivo «otro» exige el detalle", () => {
    expect(discardReasonText("otro", " ")).toBeNull()
    expect(discardReasonText("otro", "hoja de otro equipo")).toBe("Otro: hoja de otro equipo")
    expect(discardReasonText("ilegible", "")).toBe("Ilegible")
  })
})
