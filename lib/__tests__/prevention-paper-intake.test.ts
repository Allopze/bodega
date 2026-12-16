/**
 * Piezas puras de la carga masiva del Reporte de Equipos en papel: fecha desde el
 * nombre del archivo, respuestas y firmas del acta y la lectura convertida a la
 * forma vieja del modo sombra. El registro contra la base está en
 * `prevention-paper-intake-pglite.test.ts`.
 */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

import {
  buildIntakeAnswers,
  buildIntakeSignatures,
  dateFromFileName,
  extractionToLegacy,
  intakeDocumentCaption,
  sectionVehicleTypesOf,
  SIGNATURE_WITHOUT_NAME,
} from "@/lib/services/prevention-inspections/paper-intake"
import type { RegisterIntakePageInput } from "@/lib/services/prevention-inspections/paper-intake-types"
import { EMPTY_READ, type PaperReadResult } from "@/lib/services/inspection-forms/read-reporte-equipos"
import { REPORTE_EQUIPOS } from "@/lib/sst/definitions/reporte-equipos"

describe("dateFromFileName", () => {
  it.each([
    ["Report De Equipos 02-12-2026.pdf", "2026-12-02"],
    ["report 23-11-2026.pdf", "2026-11-23"],
    ["reporte 2-12-26.pdf", "2026-12-02"],
    ["scan_05.12.2026_1.jpg", "2026-12-05"],
    ["IMG 2026-12-05.jpg", null],
    ["Report De Equipos.pdf", null],
    // Día o mes imposibles no se «corrigen»: sin fecha, se usará la de hoy.
    ["report 31-02-2026.pdf", null],
    ["report 45-13-2026.pdf", null],
    // Un número largo no es una fecha.
    ["WhatsApp 20261202123456.jpg", null],
  ])("%s → %s", (name, expected) => {
    expect(dateFromFileName(name)).toBe(expected)
  })

  it("sin nombre no hay fecha", () => {
    expect(dateFromFileName(null)).toBeNull()
    expect(dateFromFileName("")).toBeNull()
  })

  it("toma la primera fecha válida si el nombre trae varias", () => {
    expect(dateFromFileName("99-99-2026 reporte 03-12-2026.pdf")).toBe("2026-12-03")
  })
})

const definition = REPORTE_EQUIPOS

const baseInput = (overrides: Partial<RegisterIntakePageInput> = {}): RegisterIntakePageInput => ({
  pageId: "inspg-1", vehicleId: "veh-1", date: "2026-12-02", folio: "03101", turno: "dia", area: "Patio",
  operadorEntrante: "Ana Soto", operadorSaliente: "Luis Rojas", horometroInicio: "1000", horometroTermino: null,
  controlMantencion: {}, marks: [], observaciones: null, solucionado: null,
  closing: { result: "operativo", restrictions: null, signatures: { entrante: true, saliente: true, supervisor: true }, supervisorName: null },
  ...overrides,
})

describe("buildIntakeAnswers", () => {
  it("no envía lo vacío y sí graba al operador saliente cuando viene", () => {
    const rows = buildIntakeAnswers(baseInput({ area: "  ", observaciones: "" }), definition, "camion")
    expect(rows).toEqual([
      { sectionId: "identificacion", itemId: "turno", result: "recorded", value: "dia" },
      { sectionId: "identificacion", itemId: "operador_entrante", result: "recorded", value: "Ana Soto" },
      { sectionId: "identificacion", itemId: "operador_saliente", result: "recorded", value: "Luis Rojas" },
      { sectionId: "identificacion", itemId: "folio_papel", result: "recorded", value: "03101" },
      { sectionId: "horometro", itemId: "horometro_inicio", result: "recorded", value: "1000" },
    ])
  })

  it("ubica cada marca en su sección y deja fuera las de secciones que no le tocan al equipo", () => {
    const input = baseInput({
      marks: [
        { itemId: "luces", result: "conforming", comment: null },
        { itemId: "freno_servicio", result: "non_conforming", comment: "  no frena  " },
        { itemId: "estado_balde", result: "conforming", comment: null },
        { itemId: "acoplado_luces", result: "not_applicable", comment: null },
        { itemId: "item_que_no_existe", result: "conforming", comment: null },
      ],
    })
    // Un camión lleva acoplado pero no balde (sección de cargador/excavadora).
    const camion = buildIntakeAnswers(input, definition, "camion").filter((row) => row.result !== "recorded")
    expect(camion).toEqual([
      { sectionId: "estado_camion", itemId: "luces", result: "conforming", comment: null },
      { sectionId: "estado_camion", itemId: "freno_servicio", result: "non_conforming", comment: "no frena" },
      { sectionId: "estado_acoplado", itemId: "acoplado_luces", result: "not_applicable", comment: null },
    ])
    // Tipo desconocido: se conserva todo lo que exista en la plantilla, como el motor.
    const unknown = buildIntakeAnswers(input, definition, null).filter((row) => row.result !== "recorded")
    expect(unknown.map((row) => row.itemId)).toEqual(["luces", "freno_servicio", "estado_balde", "acoplado_luces"])
  })

  it("con una versión aprobada que no declara tipos (v02) rigen los de la definición vigente", () => {
    // La v02 no tenía `appliesToVehicleTypes`: a una grúa horquilla le habría grabado acoplado y balde.
    const v02 = { ...definition, sections: definition.sections.map(({ appliesToVehicleTypes: _types, ...section }) => section) }
    const input = baseInput({
      marks: [
        { itemId: "luces", result: "conforming", comment: null },
        { itemId: "estado_balde", result: "non_conforming", comment: null },
        { itemId: "estado_ampliroll", result: "conforming", comment: null },
        { itemId: "acoplado_luces", result: "conforming", comment: null },
      ],
    })
    const grua = buildIntakeAnswers(input, v02, "grua_horquilla").filter((row) => row.result !== "recorded")
    expect(grua.map((row) => row.itemId)).toEqual(["luces"])
    expect(sectionVehicleTypesOf({ id: "estado_acoplado" })).toEqual(["camion", "tracto"])
    expect(sectionVehicleTypesOf({ id: "estado_camion" })).toBeNull()
    // Lo que declare la versión aprobada gana sobre la definición vigente.
    expect(sectionVehicleTypesOf({ id: "estado_acoplado", appliesToVehicleTypes: ["grua_horquilla"] })).toEqual(["grua_horquilla"])
  })

  it("una fila marcada dos veces queda con la última marca", () => {
    const rows = buildIntakeAnswers(baseInput({
      marks: [
        { itemId: "luces", result: "conforming", comment: null },
        { itemId: "luces", result: "non_conforming", comment: "una no prende" },
      ],
    }), definition, "camion").filter((row) => row.itemId === "luces")
    expect(rows).toEqual([{ sectionId: "estado_camion", itemId: "luces", result: "non_conforming", comment: "una no prende" }])
  })

  it("control de mantención y observaciones: sólo lo conocido y lo no vacío", () => {
    const rows = buildIntakeAnswers(baseInput({
      controlMantencion: { carga_combustible: "120", lavado_hora_1: "08:30", faltante_otro: " ", inventado: "x" },
      observaciones: "Bocina no funciona", solucionado: "Se llevó a taller",
    }), definition, "camion")
    expect(rows.filter((row) => row.sectionId === "control_mantencion").map((row) => [row.itemId, row.value])).toEqual([
      ["carga_combustible", "120"], ["lavado_hora_1", "08:30"],
    ])
    expect(rows.filter((row) => row.sectionId === "observaciones").map((row) => row.itemId)).toEqual(["observaciones", "solucionado"])
  })
})

describe("buildIntakeSignatures", () => {
  it("sólo las firmas que el papel trae; sin nombre se dice, no se inventa", () => {
    expect(buildIntakeSignatures(baseInput({ operadorSaliente: null }))).toEqual([
      { role: "operador_entrante", name: "Ana Soto" },
      { role: "operador_saliente", name: SIGNATURE_WITHOUT_NAME },
      { role: "supervisor_turno", name: SIGNATURE_WITHOUT_NAME },
    ])
    const named = buildIntakeSignatures(baseInput({
      closing: { result: "operativo", restrictions: null, signatures: { entrante: true, saliente: false, supervisor: true }, supervisorName: "Marta Díaz" },
    }))
    expect(named).toEqual([
      { role: "operador_entrante", name: "Ana Soto" },
      { role: "supervisor_turno", name: "Marta Díaz" },
    ])
    expect(buildIntakeSignatures(baseInput({
      closing: { result: "operativo", restrictions: null, signatures: { entrante: false, saliente: false, supervisor: false }, supervisorName: null },
    }))).toEqual([])
  })
})

describe("extractionToLegacy", () => {
  const read: PaperReadResult = {
    ...EMPTY_READ,
    tableFound: true,
    rows: [
      { rowIndex: 0, itemId: "luces", camion: { mark: "normal", confidence: 0.9 }, acoplado: { mark: "blank", confidence: 0.8 } },
      { rowIndex: 1, itemId: "baliza", camion: { mark: "falla", confidence: 0.7 }, acoplado: { mark: "both", confidence: 0.1 } },
      { rowIndex: 2, itemId: "bocina", camion: { mark: "blank", confidence: 0.9 }, acoplado: { mark: "normal", confidence: 0.6 } },
    ],
  }

  it("sólo viajan las celdas normal/falla, con su sección y en el vocabulario del motor", () => {
    expect(extractionToLegacy(read, definition)).toEqual({
      layoutVersion: read.readerVersion,
      cells: [
        { sectionId: "estado_camion", itemId: "luces", result: "conforming", confidence: 0.9 },
        { sectionId: "estado_camion", itemId: "baliza", result: "non_conforming", confidence: 0.7 },
        { sectionId: "estado_acoplado", itemId: "acoplado_bocina", result: "conforming", confidence: 0.6 },
      ],
    })
  })

  it("sin tabla reconocida o sin celdas marcadas no hay nada que medir", () => {
    expect(extractionToLegacy(EMPTY_READ, definition)).toBeNull()
    expect(extractionToLegacy({ ...read, rows: [read.rows[2]!].map((row) => ({ ...row, acoplado: { mark: "blank" as const, confidence: 1 } })) }, definition)).toBeNull()
  })
})

describe("intakeDocumentCaption", () => {
  it("lleva folio, fecha, página y archivo", () => {
    expect(intakeDocumentCaption({ folio: "03101", date: "2026-12-02", pageNumber: 3, sourceFileName: "Report De Equipos 02-12-2026.pdf" }))
      .toBe("Reporte en papel N° 03101 del 02-12-2026 (página 3 de «Report De Equipos 02-12-2026.pdf»).")
    expect(intakeDocumentCaption({ folio: null, date: "2026-12-02", pageNumber: 1, sourceFileName: null }))
      .toBe("Reporte en papel N° S/N del 02-12-2026 (página 1).")
  })
})
