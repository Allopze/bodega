import { describe, expect, it } from "vitest"

import {
  acopladoColumn,
  acopladoUsedOnPaper,
  applyDetailSuggestion,
  applyHeaderSuggestion,
  buildRegisterInput,
  defaultClosingResult,
  detailFieldNote,
  discardReasonText,
  entranteChoices,
  fillUnansweredNormal,
  fuseObservationMarks,
  hasControlSuggestion,
  headerFieldNote,
  initialFormState,
  initialMarks,
  markNeedsConfirm,
  markTotals,
  meterWarning,
  operatorReadNote,
  parseMeter,
  patchMark,
  salienteChoices,
  stateGroupsFor,
  supervisorChoices,
  validateReview,
  visibleMarkIds,
  type ReviewFormState,
} from "./paper-intake-form"
import { EMPTY_SUGGESTION, type HeaderSuggestion } from "@/lib/services/inspection-forms/header-read"
import { EMPTY_DETAIL_SUGGESTION, EMPTY_DETAIL_VALUES, type DetailSuggestion } from "@/lib/services/inspection-forms/detail-read"
import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import type { IntakeDetailReview, IntakeHeaderReview } from "@/lib/services/prevention-inspections/paper-intake-types"
import { PEOPLE, SECTION_VEHICLE_TYPES, readOf, reviewOf } from "@/app/(app)/mantencion/reportes-turno/_lib/test-fixtures"

/** Las 19 filas comunes marcadas Normal en la columna indicada. */
const fullColumn = Object.fromEntries(Array.from({ length: 19 }, (_, index) => [index, "normal" as const]))

/** Layout con la columna del acoplado abierta: como antes del pliegue, para las pruebas que no tratan de él. */
const OPEN = { extraction: readOf(), acopladoOpen: true }

function ctxFor(review = reviewOf(), type: string | null = "camion") {
  const groups = stateGroupsFor(type, SECTION_VEHICLE_TYPES, { extraction: review.extraction, acopladoOpen: true })
  return {
    requirements: review.requirements!,
    vehicles: review.vehicles,
    groups,
    acopladoUsed: acopladoColumn(type, SECTION_VEHICLE_TYPES, review.extraction) === "used",
  }
}

function filled(over: Partial<ReviewFormState> = {}, review = reviewOf()): ReviewFormState {
  return { ...initialFormState(review, "2026-11-14"), vehicleId: "v-1", operadorEntrante: "w:juan", ...over }
}

describe("filas según el tipo del equipo", () => {
  it("un camión ve estado, ampliroll y acoplado (abierto), y no las filas de carga", () => {
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, OPEN)
    expect(groups.map((group) => group.sectionId)).toEqual(["estado_camion", "exclusivo_camion"])
    expect(groups[0]?.rows).toHaveLength(19)
    expect(groups.every((group) => group.rows.every((row) => row.acopladoId === `acoplado_${row.id}`))).toBe(true)
  })

  it("un cargador ve las filas de carga y no lleva acoplado", () => {
    const groups = stateGroupsFor("cargador", SECTION_VEHICLE_TYPES, OPEN)
    expect(groups.map((group) => group.sectionId)).toEqual(["estado_camion", "exclusivo_carga"])
    expect(groups.flatMap((group) => group.rows).every((row) => row.acopladoId === null)).toBe(true)
  })

  it("una grúa horquilla (H-14) ve sólo las 19 filas comunes, sin acoplado ni bloques exclusivos", () => {
    // Aunque el papel traiga un tachado de «no aplica» en garra y balde, que se lee como marca.
    const extraction = readOf({ camion: { ...fullColumn, 20: "falla", 23: "falla" }, acoplado: { 9: "normal" } })
    const groups = stateGroupsFor("grua_horquilla", SECTION_VEHICLE_TYPES, { extraction, acopladoOpen: true })
    expect(groups.map((group) => group.sectionId)).toEqual(["estado_camion"])
    expect(visibleMarkIds(groups)).toHaveLength(19)
    expect(acopladoColumn("grua_horquilla", SECTION_VEHICLE_TYPES, extraction)).toBe("excluded")
  })

  it("el acoplado se pliega si el papel no lo trae y se muestra al abrirlo", () => {
    const extraction = readOf({ camion: fullColumn })
    expect(acopladoColumn("camion", SECTION_VEHICLE_TYPES, extraction)).toBe("collapsed")
    const closed = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, { extraction, acopladoOpen: false })
    expect(closed.flatMap((group) => group.rows).every((row) => row.acopladoId === null)).toBe(true)
    const open = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, { extraction, acopladoOpen: true })
    expect(open.flatMap((group) => group.rows).every((row) => row.acopladoId !== null)).toBe(true)
    const used = readOf({ camion: fullColumn, acoplado: fullColumn })
    expect(acopladoColumn("camion", SECTION_VEHICLE_TYPES, used)).toBe("used")
    expect(stateGroupsFor("camion", SECTION_VEHICLE_TYPES, { extraction: used, acopladoOpen: false })[0]?.rows[0]?.acopladoId).toBe("acoplado_luces")
  })

  it("sin tipo conocido salen las comunes y sólo los bloques exclusivos con marcas en el papel", () => {
    const plain = stateGroupsFor(null, SECTION_VEHICLE_TYPES, { extraction: readOf({ camion: fullColumn }), acopladoOpen: false })
    expect(plain.map((group) => group.sectionId)).toEqual(["estado_camion"])
    const withBalde = stateGroupsFor(null, SECTION_VEHICLE_TYPES, { extraction: readOf({ camion: { ...fullColumn, 23: "normal" } }), acopladoOpen: false })
    expect(withBalde.map((group) => group.sectionId)).toEqual(["estado_camion", "exclusivo_carga"])
  })

  it("sin tabla reconocida y sin tipo salen las 25 filas: la persona marca mirando la foto", () => {
    const extraction = { ...readOf(), tableFound: false, rows: [], ink: null, folio: null, regions: null }
    const groups = stateGroupsFor(null, SECTION_VEHICLE_TYPES, { extraction, acopladoOpen: true })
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
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, { extraction: review.extraction, acopladoOpen: true })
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
      observaciones: "  Bocina no funciona ", operadorSaliente: "w:luis",
    }, review)
    state.marks.baliza = { result: "non_conforming", comment: " no enciende " }
    state.marks.luces = { result: "conforming", comment: "se ignora" }
    state.marks.acoplado_luces = { result: "conforming", comment: "" }
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, OPEN)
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
      // Las personas viajan como claves de la lista: el nombre lo pone el servidor.
      operadorEntrante: "w:juan", operadorSaliente: "w:luis",
      closing: { result: "operativo_con_observaciones", supervisor: null, signatures: { entrante: true, saliente: true, supervisor: false } },
    })
  })

  it("un resultado elegido a mano no lo pisan las fallas, y las secciones ocultas no viajan", () => {
    const state = filled({ resultado: "fuera_de_servicio" })
    state.marks.estado_garra = { result: "non_conforming", comment: "" }
    const input = buildRegisterInput("inspg-1", state, stateGroupsFor("camion", SECTION_VEHICLE_TYPES, OPEN))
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

describe("encabezado leído del papel", () => {
  const suggestion: HeaderSuggestion = { date: "2026-11-13", vehicleId: "v-2", turno: "noche", horometroInicio: "4210", horometroTermino: "4218" }
  const done = (over: Partial<IntakeHeaderReview> = {}): IntakeHeaderReview => ({
    view: "done",
    suggestion,
    read: { fecha: "13-11", equipo: "kpl 133", turno: "N", inicio: "4210", termino: "4218" },
    ...over,
  })

  it("llega propuesto al abrir si la lectura ya terminó; un equipo que no está en la lista no", () => {
    const state = initialFormState(reviewOf({ header: done() }), "2026-11-13")
    expect(state).toMatchObject({ vehicleId: "v-2", turno: "noche", horometroInicio: "4210", horometroTermino: "4218", date: "2026-11-13" })
    const ajeno = initialFormState(reviewOf({ header: done({ suggestion: { ...suggestion, vehicleId: "v-otra-faena" } }) }), "2026-11-13")
    expect(ajeno.vehicleId).toBe("")
  })

  it("si termina con la pantalla abierta, completa sólo lo que la persona no tocó", () => {
    const opened = initialFormState(reviewOf(), "2026-11-14")
    const touched = { ...opened, turno: "dia", horometroInicio: "4000", date: "2026-11-12" }
    const next = applyHeaderSuggestion(touched, suggestion, { openedDate: "2026-11-14", vehicleIds: ["v-1", "v-2"] })
    expect(next).toMatchObject({ vehicleId: "v-2", turno: "dia", horometroInicio: "4000", horometroTermino: "4218", date: "2026-11-12" })

    const untouched = applyHeaderSuggestion(opened, suggestion, { openedDate: "2026-11-14", vehicleIds: ["v-1", "v-2"] })
    expect(untouched.date).toBe("2026-11-13")
    expect(applyHeaderSuggestion(opened, EMPTY_SUGGESTION, { openedDate: "2026-11-14", vehicleIds: ["v-1"] })).toEqual(opened)
    expect(applyHeaderSuggestion(opened, suggestion, { openedDate: "2026-11-14", vehicleIds: ["v-1"] }).vehicleId).toBe("")
  })

  it("bajo cada campo: confirmar lo propuesto con la foto, o qué se leyó si no calzó", () => {
    expect(headerFieldNote("turno", "noche", done())).toBe("Leído del papel: confírmalo con la foto.")
    expect(headerFieldNote("turno", "dia", done())).toBeUndefined()
    const sinCalzar = done({ suggestion: { ...suggestion, horometroInicio: null } })
    expect(headerFieldNote("horometroInicio", "", sinCalzar)).toBe("Se leyó «4210», pero no calza: revísalo en la foto.")
    expect(headerFieldNote("turno", "noche", { view: "pending", suggestion: EMPTY_SUGGESTION, read: null })).toBeUndefined()
    expect(headerFieldNote("turno", "noche", undefined)).toBeUndefined()
  })
})

describe("el resto de la letra leído del papel", () => {
  const suggestion: DetailSuggestion = {
    operador: "Juan Pérez",
    area: "Patio madera",
    controlMantencion: { faltante_ac_motor: "250", lavado_hora_1: "08:30" },
    observaciones: "Hidráulico bajo",
    solucionado: "Se cambió la ampolleta",
  }
  const done = (over: Partial<IntakeDetailReview> = {}): IntakeDetailReview => ({
    view: "done",
    suggestion,
    read: { ...EMPTY_DETAIL_VALUES, operador: "juan perez", area: "patio madera", observaciones: "hidraulico bajo", solucionado: "se cambió la ampolleta" },
    ...over,
  })

  it("llega propuesto al abrir si la lectura ya terminó; pendiente o sin leer no propone nada", () => {
    const state = initialFormState(reviewOf({ detail: done() }), "2026-11-14")
    // «Juan Pérez» del papel es «Juan Pérez Soto» de la lista: llega elegido.
    expect(state).toMatchObject({
      operadorEntrante: "w:juan", area: "Patio madera", observaciones: "Hidráulico bajo", solucionado: "Se cambió la ampolleta",
      controlMantencion: { faltante_ac_motor: "250", lavado_hora_1: "08:30" },
    })
    for (const view of ["pending", "failed", "off"] as const) {
      const empty = initialFormState(reviewOf({ detail: done({ view }) }), "2026-11-14")
      expect(empty).toMatchObject({ operadorEntrante: "", area: "", observaciones: "", solucionado: "", controlMantencion: {} })
    }
  })

  it("si termina con la pantalla abierta, completa sólo lo vacío y nunca pisa lo tecleado", () => {
    const opened = initialFormState(reviewOf(), "2026-11-14")
    const touched: ReviewFormState = {
      ...opened, operadorEntrante: "w:luis", observaciones: "Escribí otra cosa", controlMantencion: { faltante_ac_motor: "999" },
    }
    const next = applyDetailSuggestion(touched, suggestion, readOf(), PEOPLE)
    expect(next).toMatchObject({
      operadorEntrante: "w:luis", area: "Patio madera", observaciones: "Escribí otra cosa", solucionado: "Se cambió la ampolleta",
      controlMantencion: { faltante_ac_motor: "999", lavado_hora_1: "08:30" },
    })
    // Un campo con sólo espacios cuenta como vacío.
    expect(applyDetailSuggestion({ ...opened, area: "  " }, suggestion, readOf(), PEOPLE).area).toBe("Patio madera")
  })

  it("sin propuesta no cambia nada", () => {
    const opened = initialFormState(reviewOf(), "2026-11-14")
    expect(applyDetailSuggestion(opened, EMPTY_DETAIL_SUGGESTION, readOf(), PEOPLE)).toEqual(opened)
    expect(hasControlSuggestion(EMPTY_DETAIL_SUGGESTION)).toBe(false)
    expect(hasControlSuggestion(suggestion)).toBe(true)
    expect(hasControlSuggestion({ ...suggestion, controlMantencion: {} })).toBe(false)
  })

  it("bajo cada campo: confirmar lo propuesto, o qué se leyó si no hubo propuesta", () => {
    expect(detailFieldNote("area", "Patio madera", done())).toBe("Leído del papel: confírmalo con la foto.")
    // Lo propuesto ya se editó: no hay nada que confirmar.
    expect(detailFieldNote("area", "Patio 2", done())).toBeUndefined()
    // Sin propuesta pero con algo transcrito: se dice qué (30 caracteres, en un renglón).
    const sinCalzar = done({
      suggestion: { ...suggestion, area: null, observaciones: null },
      read: { ...EMPTY_DETAIL_VALUES, area: "p. m.", observaciones: "Hidráulico bajo\ny una pérdida de aceite en el costado derecho" },
    })
    expect(detailFieldNote("area", "", sinCalzar)).toBe("Se leyó «p. m.»: revísalo en la foto.")
    expect(detailFieldNote("observaciones", "", sinCalzar)).toBe("Se leyó «Hidráulico bajo y una pérdida»: revísalo en la foto.")
    expect(detailFieldNote("solucionado", "", done({ suggestion: { ...suggestion, solucionado: null }, read: null }))).toBeUndefined()
    expect(detailFieldNote("area", "Patio madera", done({ view: "pending" }))).toBeUndefined()
    expect(detailFieldNote("area", "Patio madera", undefined)).toBeUndefined()
  })
})

describe("operador entrante, saliente y supervisor: se eligen de la lista", () => {
  const detailOf = (operador: string | null, raw: string | null = operador): IntakeDetailReview => ({
    view: "done",
    suggestion: { ...EMPTY_DETAIL_SUGGESTION, operador },
    read: { ...EMPTY_DETAIL_VALUES, operador: raw },
  })

  it("lo leído entra como la persona más parecida; sin una clara, queda sin elegir y lo exige la validación", () => {
    // La inicial del segundo apellido llega cambiada (S. por R.): sigue siendo Luis Soto Rivas.
    expect(initialFormState(reviewOf({ detail: detailOf("Luis Soto S.") }), "2026-11-14").operadorEntrante).toBe("w:luis")
    const nadie = reviewOf({ detail: detailOf("Carolina Fuenzalida") })
    const state = initialFormState(nadie, "2026-11-14")
    expect(state.operadorEntrante).toBe("")
    expect(validateReview({ ...state, vehicleId: "v-1" }, ctxFor(nadie)).operadorEntrante).toMatch(/operador entrante/)
  })

  it("bajo el operador entrante se dice qué se leyó, para compararlo con la persona elegida", () => {
    const review = reviewOf({ detail: detailOf("Juan Pérez", "juan perez") })
    expect(operatorReadNote("w:juan", review)).toBe("En el papel se leyó «juan perez»: confírmalo con la foto.")
    expect(operatorReadNote("w:ana", review)).toBe("En el papel se leyó «juan perez».")
    expect(operatorReadNote("", reviewOf({ detail: detailOf("Carolina Fuenzalida") })))
      .toBe("En el papel se leyó «Carolina Fuenzalida», pero no calza claro con nadie de la lista: búscalo por nombre.")
    expect(operatorReadNote("", reviewOf({ detail: detailOf(null, null) }))).toBeUndefined()
    expect(operatorReadNote("", reviewOf())).toBeUndefined()
  })

  it("entrante: primero lo parecido a lo escrito; después quienes operaron el equipo; luego la faena y al final las otras", () => {
    const keys = (review = reviewOf(), vehicleId = "v-1") => entranteChoices(review, vehicleId).map((person) => person.key)
    expect(keys(reviewOf({ detail: detailOf("Ana Rojas") }))[0]).toBe("w:ana")
    // Sin lectura: los del historial del equipo (Juan Pérez y Luis Soto), luego la faena y la otra faena al final.
    expect(keys()).toEqual(["w:juan", "w:luis", "w:ana", "u:marta", "w:pedro"])
    // Otro equipo sin historial: la faena en orden alfabético.
    expect(keys(reviewOf(), "v-2")).toEqual(["w:ana", "w:juan", "w:luis", "u:marta", "w:pedro"])
  })

  it("saliente: quienes operaron el equipo primero, sin repetir al entrante; el supervisor, quienes firmaron antes", () => {
    expect(salienteChoices(reviewOf(), "v-1", "w:juan").map((person) => person.key)).toEqual(["w:luis", "w:ana", "w:juan", "u:marta", "w:pedro"])
    // «Marta Díaz» firmó como supervisora los últimos reportes: va primero (con cuenta, además).
    expect(supervisorChoices(reviewOf()).map((person) => person.key)[0]).toBe("u:marta")
    expect(supervisorChoices(reviewOf({ recentSupervisors: [] })).map((person) => person.key)).toEqual(["u:marta", "w:ana", "w:juan", "w:luis", "w:pedro"])
  })
})

describe("las fallas: observaciones cruzadas con las filas del papel", () => {
  const rowIndex = (itemId: string) => REPORTE_EQUIPOS_FILAS.findIndex((item) => item.id === itemId)
  const marksOf = (camion: Record<string, "normal" | "falla">) =>
    initialFormState(reviewOf({ extraction: readOf({ camion: Object.fromEntries(Object.entries(camion).map(([id, mark]) => [rowIndex(id), mark])) }) }), "2026-11-14")
  const extraction = readOf()

  it("una falla del papel sin comentario recibe lo que dicen las observaciones de esa fila", () => {
    const { marks } = marksOf({ tableros_instrumentos: "falla" })
    const next = fuseObservationMarks(marks, extraction, "Código de falla = #522736-4")
    expect(next.tableros_instrumentos).toMatchObject({ result: "non_conforming", comment: "Código de falla = #522736-4" })
    // Ya venía en falla: no hace falta pedir confirmación ni se marca la fila.
    expect(next.tableros_instrumentos?.note).toBeUndefined()
    expect(markNeedsConfirm(next.tableros_instrumentos!)).toBe(false)
  })

  it("una falla con comentario ya escrito no se pisa", () => {
    const { marks } = marksOf({ tableros_instrumentos: "falla" })
    marks.tableros_instrumentos = { result: "non_conforming", comment: "Testigo del motor encendido" }
    expect(fuseObservationMarks(marks, extraction, "Código de falla = #522736-4")).toBe(marks)
  })

  it("lo solucionado en el turno completa el comentario de una falla sin él, sin proponer ni avisar nada", () => {
    // Papel real de una grúa: FALLA en neumáticos y «Neumáticos 50%» bajo «solucionado durante el turno».
    const extraction = readOf({ camion: { 10: "falla", 0: "normal" } })
    const marks = initialMarks(extraction)
    const next = fuseObservationMarks(marks, extraction, "Vidrio trizado frontal", "Neumáticos 50%")
    expect(next.neumaticos_llantas).toMatchObject({ result: "non_conforming", comment: "Solucionado en el turno: Neumáticos 50%" })
    // Lo solucionado no propone una falla ni deja aviso en una fila que el papel no marcó.
    const quiet = fuseObservationMarks(marks, extraction, null, "Se cambió ampolleta de luces")
    expect(quiet.luces).toEqual(marks.luces)
    // Un comentario que ya trae algo (de la observación o tecleado) no se pisa.
    const withComment = { ...marks, neumaticos_llantas: { result: "non_conforming" as const, comment: "Rueda trasera baja" } }
    expect(fuseObservationMarks(withComment, extraction, null, "Neumáticos 50%").neumaticos_llantas?.comment).toBe("Rueda trasera baja")
  })

  it("una fila sin decidir que las observaciones dan por mala se propone en Falla, con su aviso", () => {
    const { marks } = marksOf({})
    expect(marks.alarma_retroceso?.result).toBeNull()
    const next = fuseObservationMarks(marks, extraction, "Alarma de retroceso mala")
    expect(next.alarma_retroceso).toEqual({
      result: "non_conforming",
      comment: "Alarma de retroceso mala",
      note: "Propuesto por las observaciones: «Alarma de retroceso mala». Confírmalo con la foto.",
    })
    expect(markNeedsConfirm(next.alarma_retroceso!)).toBe(true)
    // El resto de las filas queda como estaba.
    expect(next.luces).toEqual(marks.luces)
  })

  it("una fila en Normal que las observaciones dan por mala conserva el resultado y lleva el aviso", () => {
    const { marks } = marksOf({ alarma_retroceso: "normal" })
    const next = fuseObservationMarks(marks, extraction, "Alarma de retroceso mala")
    expect(next.alarma_retroceso).toEqual({
      result: "conforming",
      comment: "",
      note: "Las observaciones dicen «Alarma de retroceso mala»: revisa la foto.",
    })
    expect(markNeedsConfirm(next.alarma_retroceso!)).toBe(true)
  })

  it("una fila que la persona ya tocó no se toca, sea cual sea su resultado", () => {
    const { marks } = marksOf({ tableros_instrumentos: "falla", luces: "normal" })
    marks.tableros_instrumentos = { result: "non_conforming", comment: "", confirmed: true }
    marks.luces = { result: "conforming", comment: "", confirmed: true }
    marks.alarma_retroceso = { result: null, comment: "", confirmed: true }
    const next = fuseObservationMarks(marks, extraction, "Código de falla = #522736-4; luces malas; alarma de retroceso mala")
    expect(next).toBe(marks)
  })

  it("lo que sólo menciona la fila sin decir que está mal no cambia nada, ni lo que no es una fila", () => {
    const { marks } = marksOf({ alarma_retroceso: "normal" })
    expect(fuseObservationMarks(marks, extraction, "Se revisó la alarma de retroceso")).toBe(marks)
    expect(fuseObservationMarks(marks, extraction, "Cadena de levante floja")).toBe(marks)
    expect(fuseObservationMarks(marks, extraction, null)).toBe(marks)
    expect(fuseObservationMarks(marks, extraction, "   ")).toBe(marks)
  })

  it("sin la fila en la lectura del papel no se inventa nada, y el acoplado nunca se toca", () => {
    const { marks } = marksOf({})
    const sinTabla = { ...extraction, tableFound: false, rows: [] }
    expect(fuseObservationMarks(marks, sinTabla, "Alarma de retroceso mala")).toBe(marks)
    const next = fuseObservationMarks(marks, extraction, "Alarma de retroceso mala")
    expect(next.acoplado_alarma_retroceso).toEqual(marks.acoplado_alarma_retroceso)
  })

  it("junta los trozos de una misma fila en el comentario y en el aviso", () => {
    const { marks } = marksOf({})
    const next = fuseObservationMarks(marks, extraction, "Bocina mala; la bocina suena bajo")
    expect(next.bocina?.comment).toBe("Bocina mala; la bocina suena bajo")
    expect(next.bocina?.note).toBe("Propuesto por las observaciones: «Bocina mala; la bocina suena bajo». Confírmalo con la foto.")
  })

  it("al abrir con la lectura lista, el cruce llega con el prellenado y la propuesta de Falla cuenta en el resumen", () => {
    const detail: IntakeDetailReview = {
      view: "done",
      suggestion: { ...EMPTY_DETAIL_SUGGESTION, observaciones: "Alarma de retroceso mala. Código de falla = #522736-4" },
      read: null,
    }
    const review = reviewOf({ detail, extraction: readOf({ camion: { [rowIndex("tableros_instrumentos")]: "falla" } }) })
    const state = initialFormState(review, "2026-11-14")
    expect(state.marks.alarma_retroceso).toMatchObject({ result: "non_conforming", comment: "Alarma de retroceso mala" })
    expect(state.marks.tableros_instrumentos).toMatchObject({ result: "non_conforming", comment: "Código de falla = #522736-4" })
    const groups = stateGroupsFor("camion", SECTION_VEHICLE_TYPES, { extraction: review.extraction, acopladoOpen: false })
    expect(markTotals(state, groups, false).falla).toBe(2)
  })

  it("llegar tarde no pisa lo que la persona ya decidió en esa fila", () => {
    const opened = marksOf({})
    // La persona dejó la alarma en Normal con la foto delante.
    const touched: ReviewFormState = { ...opened, marks: patchMark(opened.marks, "alarma_retroceso", { result: "conforming" }) }
    const next = applyDetailSuggestion(touched, { ...EMPTY_DETAIL_SUGGESTION, observaciones: "Alarma de retroceso mala" }, extraction, PEOPLE)
    expect(next.marks.alarma_retroceso).toEqual({ result: "conforming", comment: "", confirmed: true })
  })

  it("elegir un resultado confirma la fila; escribir el comentario no, y el aviso se conserva", () => {
    const { marks } = marksOf({})
    const proposed = fuseObservationMarks(marks, extraction, "Alarma de retroceso mala")
    const commented = patchMark(proposed, "alarma_retroceso", { comment: "No suena al retroceder" })
    expect(markNeedsConfirm(commented.alarma_retroceso!)).toBe(true)
    expect(commented.alarma_retroceso?.confirmed).toBeUndefined()
    const confirmed = patchMark(commented, "alarma_retroceso", { result: "non_conforming" })
    expect(confirmed.alarma_retroceso).toMatchObject({ result: "non_conforming", comment: "No suena al retroceder", confirmed: true })
    expect(markNeedsConfirm(confirmed.alarma_retroceso!)).toBe(false)
    // Dejarla sin responder también cuenta como tocarla.
    expect(patchMark(proposed, "alarma_retroceso", { result: null }).alarma_retroceso).toMatchObject({ result: null, confirmed: true })
  })
})
