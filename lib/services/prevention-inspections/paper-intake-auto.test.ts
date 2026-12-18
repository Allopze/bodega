/** Qué página del Reporte de Equipos en papel se registra sola (puro: sin BD ni lector). */
import { describe, expect, it } from "vitest"
import { readOf, reviewOf, summaryOf } from "@/app/(app)/mantencion/reportes-turno/_lib/test-fixtures"
import { EMPTY_DETAIL_VALUES } from "@/lib/services/inspection-forms/detail-read"
import { HEADER_READER_VERSION } from "@/lib/services/inspection-forms/header-read"
import type { PaperMark, PaperReadResult } from "@/lib/services/inspection-forms/paper-read"
import { AUTO_REGISTER_VERSION, autoRegisterVerdict, autoRegisterView } from "./paper-intake-auto"
import type { IntakePageReview } from "./paper-intake-types"

const TODAY = "2026-11-15"
/** Las 19 filas comunes en Normal: lo que trae una grúa horquilla sin novedad. */
const ALL_NORMAL: Record<number, PaperMark> = Object.fromEntries(Array.from({ length: 19 }, (_, index) => [index, "normal" as const]))

function extractionOf(over: { camion?: Record<number, PaperMark>; provider?: string; ink?: Partial<NonNullable<PaperReadResult["ink"]>> } = {}): PaperReadResult {
  const base = readOf({ camion: over.camion ?? ALL_NORMAL, ink: over.ink })
  const background = { status: "done" as const, attempts: 1, updatedAt: "2026-11-15T12:00:00.000Z", provider: over.provider ?? "anthropic", model: "claude-opus-5-5" }
  return {
    ...base,
    header: {
      ...background,
      readerVersion: HEADER_READER_VERSION,
      raw: { fecha: "14-11-26", equipo: "H 14", turno: null, inicio: "134130", termino: "134138" },
      ink: { fecha: true, equipo: true, turno: false, inicio: true, termino: true },
    },
    detail: {
      ...background,
      readerVersion: "detalle/test",
      raw: { ...EMPTY_DETAIL_VALUES, operador: "Juan Perez", area: "Patio madera" },
      ink: { operador: true, area: true, control: false, observaciones: false, solucionado: false },
    },
  }
}

/** Una página limpia: grúa horquilla con reporte programado, todo en Normal, operador de la lista y área conocida. */
function cleanReview(over: Partial<IntakePageReview> = {}): IntakePageReview {
  return reviewOf({
    page: summaryOf({ headerRead: "done", detailRead: "done", undecidedRows: 0 }),
    date: "2026-11-14",
    extraction: extractionOf(),
    header: {
      view: "done",
      suggestion: { date: "2026-11-14", vehicleId: "v-1", turno: null, horometroInicio: "134130", horometroTermino: "134138" },
      read: { fecha: "14-11-26", equipo: "H 14", turno: null, inicio: "134130", termino: "134138" },
    },
    detail: {
      view: "done",
      suggestion: { operador: "Juan Pérez", area: "Patio madera", controlMantencion: {}, observaciones: null, solucionado: null },
      read: { ...EMPTY_DETAIL_VALUES, operador: "Juan Perez", area: "Patio madera" },
    },
    vehicles: [
      { id: "v-1", code: "H-14", plate: null, type: "grua_horquilla", plannedRunId: "run-1" },
      { id: "v-2", code: "KPL-133", plate: null, type: "cargador", plannedRunId: null },
    ],
    ...over,
  })
}

function reasonsOf(review: IntakePageReview): string[] {
  const verdict = autoRegisterVerdict(review, { today: TODAY })
  return verdict.clean ? [] : verdict.reasons
}

describe("registro automático: qué página está limpia", () => {
  it("una página limpia se registra con lo mismo que habría propuesto la revisión", () => {
    const verdict = autoRegisterVerdict(cleanReview(), { today: TODAY })
    expect(verdict.clean).toBe(true)
    if (!verdict.clean) return
    expect(verdict.input).toMatchObject({
      pageId: "inspg-1",
      vehicleId: "v-1",
      date: "2026-11-14",
      folio: "03101",
      // «Juan Pérez» del papel es «Juan Pérez Soto» de la lista de personas: viaja su clave.
      operadorEntrante: "w:juan",
      area: "Patio madera",
      horometroInicio: "134130",
      horometroTermino: "134138",
      observaciones: null,
      closing: { result: "operativo", signatures: { entrante: true, saliente: true, supervisor: false } },
    })
    // Las 19 filas comunes en Normal; nada del acoplado ni de los bloques exclusivos de otros equipos.
    expect(verdict.input.marks).toHaveLength(19)
    expect(verdict.input.marks.every((mark) => mark.result === "conforming" && !mark.itemId.startsWith("acoplado_"))).toBe(true)
  })

  it("una falla marcada o una fila sin marca clara la dejan para revisar", () => {
    expect(reasonsOf(cleanReview({ extraction: extractionOf({ camion: { ...ALL_NORMAL, 2: "falla" } }) }))).toEqual(["El papel marca 1 fila en Falla."])
    const { 5: _dropped, ...withoutRow } = ALL_NORMAL
    expect(reasonsOf(cleanReview({ extraction: extractionOf({ camion: { ...withoutRow, 6: "both" } }) }))).toEqual(["2 filas sin una marca clara."])
  })

  it("lo escrito en observaciones o en lo solucionado lo lee una persona, salvo un «Sin novedad»", () => {
    const withNotes = (observaciones: string | null, solucionado: string | null = null) => cleanReview({
      detail: { ...cleanReview().detail, suggestion: { ...cleanReview().detail.suggestion, observaciones, solucionado } },
    })
    // El caso real: ninguna palabra de falla, pero es una falla (07-12, p. 4).
    expect(reasonsOf(withNotes("Máquina queda pegado pedal de acercamiento")))
      .toEqual(["El papel trae observaciones: las lee una persona («Máquina queda pegado pedal de acercamie…»)."])
    // Si además contradice una fila en Normal, también lo dice.
    expect(reasonsOf(withNotes("Bocina no funciona"))).toEqual([
      "El papel trae observaciones: las lee una persona («Bocina no funciona»).",
      "Las observaciones contradicen una fila marcada Normal.",
    ])
    expect(reasonsOf(withNotes(null, "Se cambió foco quemado")))
      .toEqual(["El papel anota algo solucionado en el turno: lo lee una persona («Se cambió foco quemado»)."])
    // Lo que dice que no hay nada que informar viaja tal cual.
    const quiet = autoRegisterVerdict(withNotes("Sin novedad, equipo operativo"), { today: TODAY })
    expect(quiet.clean && quiet.input.observaciones).toBe("Sin novedad, equipo operativo")
  })

  it("un operador que no calza sin dudas con alguien de la faena, o un área nueva, los decide una persona", () => {
    const review = cleanReview()
    const withOperator = (operador: string) => ({ ...review, detail: { ...review.detail, suggestion: { ...review.detail.suggestion, operador } } })
    const doubtful = (operador: string) => `El operador leído («${operador}») no calza sin dudas con nadie de la faena en la lista de personas: lo elige una persona.`
    // Nadie se llama así.
    expect(reasonsOf(withOperator("Pedro Rojas"))).toEqual([doubtful("Pedro Rojas")])
    // Se parece (la revisión lo propondría) pero no lo bastante para registrar sin nadie.
    expect(reasonsOf(withOperator("Juan Pardo"))).toEqual([doubtful("Juan Pardo")])
    // Calza con alguien de otra faena: tampoco sin una persona.
    expect(reasonsOf(withOperator("Pedro Muñoz"))).toEqual([doubtful("Pedro Muñoz")])
    // La inicial del segundo apellido cambiada sí pasa: es la misma persona sin dudas.
    expect(reasonsOf(withOperator("Juan Pérez R."))).toEqual([])
    // Antes bastaba con haber aparecido en un reporte; ahora manda la lista: alguien de la faena que nunca
    // operó este equipo también pasa.
    expect(reasonsOf(withOperator("Ana Rojas"))).toEqual([])
    expect(reasonsOf({ ...review, detail: { ...review.detail, suggestion: { ...review.detail.suggestion, area: "Cancha 3" } } }))
      .toEqual(["El área «Cancha 3» no figura en reportes anteriores de la faena: la primera vez la confirma una persona."])
    // Escrito pero ilegible: tampoco.
    expect(reasonsOf({ ...review, detail: { ...review.detail, suggestion: { ...review.detail.suggestion, operador: null } } }))
      .toEqual(expect.arrayContaining(["No se pudo leer el operador."]))
  })

  it("lo escrito en el encabezado que no quedó propuesto la deja para revisar", () => {
    const review = cleanReview()
    // Un turno escrito que no calza con ninguna opción.
    expect(reasonsOf({ ...review, header: { ...review.header, read: { ...review.header.read!, turno: "Mañana" } } }))
      .toEqual(["Lo leído en el turno («Mañana») no cuadra."])
    // Un turno rotativo («B») no tiene dónde guardarse y la persona también lo deja en blanco: no es una duda.
    expect(reasonsOf({ ...review, header: { ...review.header, read: { ...review.header.read!, turno: "B" } } })).toEqual([])
    // Un horómetro que no calzó con las lecturas conocidas.
    expect(reasonsOf({ ...review, header: { ...review.header, suggestion: { ...review.header.suggestion, horometroTermino: null } } }))
      .toEqual(["Lo leído en el horómetro de término («134138») no cuadra."])
    // Un inicio por debajo de la última lectura registrada del equipo, de un día anterior al papel.
    expect(reasonsOf({ ...review, hints: [{ ...review.hints[0]!, lastMeter: { value: "134200", date: "2026-11-13" } }] }))
      .toEqual(["El horómetro de inicio es menor que la última lectura registrada del equipo."])
    // Un papel más antiguo que el último registrado trae, con razón, un horómetro menor.
    expect(reasonsOf({ ...review, hints: [{ ...review.hints[0]!, lastMeter: { value: "134200", date: "2026-11-20" } }] })).toEqual([])
  })

  it("equipo, fecha y reporte programado: sin los tres no se registra sola", () => {
    const review = cleanReview()
    expect(reasonsOf({ ...review, vehicles: review.vehicles.map((vehicle) => ({ ...vehicle, plannedRunId: null })) }))
      .toEqual(["H-14 no tiene un reporte programado sin registrar para el 14-11-2026."])
    expect(reasonsOf({ ...review, header: { ...review.header, suggestion: { ...review.header.suggestion, vehicleId: null } } }))
      .toEqual(expect.arrayContaining(["El equipo leído («H 14») no calza con los de la faena."]))
    expect(reasonsOf({ ...review, header: { ...review.header, suggestion: { ...review.header.suggestion, date: null } } }))
      .toEqual(["La fecha leída («14-11-26») no calza con la del archivo."])
    const tomorrow = autoRegisterVerdict(review, { today: "2026-11-13" })
    expect(tomorrow.clean ? [] : tomorrow.reasons).toEqual(["La fecha leída es posterior a hoy."])
    expect(reasonsOf({ ...review, duplicateOf: { pageId: "inspg-9", runCode: "INSP-2026-0009" } }))
      .toEqual(["Ya hay otra página registrada con el mismo N° impreso."])
  })

  it("sólo lo que leyó Claude se registra solo", () => {
    expect(reasonsOf(cleanReview({ extraction: extractionOf({ provider: "local" }) })))
      .toEqual(["La letra no la leyó Claude: sólo esas páginas se registran solas."])
  })

  it("lo que exige la versión aprobada (v02: turno, área, horómetros y las tres firmas)", () => {
    const review = cleanReview()
    const v02 = {
      ...review.requirements!,
      versionLabel: "v02",
      requiredItemIds: ["turno", "area_trabajo", "operador_entrante", "horometro_inicio", "horometro_termino"],
      allowMissingSignatures: false,
    }
    expect(reasonsOf({ ...review, requirements: v02 })).toEqual([
      "Falta el turno.",
      "El papel no trae las tres firmas que exige la versión aprobada.",
    ])
  })
})

describe("registro automático: lo que muestran la cola y la revisión", () => {
  const decided = (status: "registered" | "skipped" | "failed", version = AUTO_REGISTER_VERSION) =>
    ({ version, status, reasons: status === "registered" ? [] : ["Motivo"], at: "2026-11-15T12:00:00.000Z" })

  it("pendiente: espera mientras falta decidir, y después dice por qué no se registró", () => {
    expect(autoRegisterView({ status: "pending", decided: null, readsDone: true, active: true })).toEqual({ state: "waiting" })
    expect(autoRegisterView({ status: "pending", decided: null, readsDone: false, active: true })).toEqual({ state: "off" })
    expect(autoRegisterView({ status: "pending", decided: decided("skipped"), readsDone: true, active: true })).toEqual({ state: "skipped", reasons: ["Motivo"] })
    expect(autoRegisterView({ status: "pending", decided: decided("failed"), readsDone: true, active: true })).toEqual({ state: "skipped", reasons: ["Motivo"] })
    // Con reglas nuevas se vuelve a decidir.
    expect(autoRegisterView({ status: "pending", decided: decided("skipped", "limpia/vieja"), readsDone: true, active: true })).toEqual({ state: "waiting" })
  })

  it("apagado (o con otro lector) las pendientes no dicen nada; las registradas solas lo siguen diciendo", () => {
    expect(autoRegisterView({ status: "pending", decided: decided("skipped"), readsDone: true, active: false })).toEqual({ state: "off" })
    expect(autoRegisterView({ status: "registered", decided: decided("registered"), readsDone: true, active: false })).toEqual({ state: "registered" })
    // Registrada por una persona aunque antes quedara para revisar.
    expect(autoRegisterView({ status: "registered", decided: decided("skipped"), readsDone: true, active: true })).toEqual({ state: "off" })
    expect(autoRegisterView({ status: "discarded", decided: null, readsDone: true, active: true })).toEqual({ state: "off" })
  })
})
