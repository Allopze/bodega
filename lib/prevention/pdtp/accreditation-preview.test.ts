import { describe, expect, it } from "vitest"
import type { PdtpInstrumentKind, PdtpInstrumentRef } from "@/lib/services/pdtp/instrument-links-contract"
import {
  accreditationChanged,
  accreditationChoiceOptions,
  buildAccreditationInput,
  buildMeasurementInput,
  defaultAccreditationChoice,
  describeAccreditationChanges,
  describeAccreditationPreview,
  emptyMeasurementDraft,
  instrumentNoun,
  knownPopulation,
  measurementChanged,
  measurementDraftFromSaved,
  measurementModesFor,
  reconcileAccreditationForConnector,
  reconcileMeasurementForSchedule,
  subjectSourceOptions,
  validateAccreditationDraft,
  validateMeasurementDraft,
  withDefiniteArticle,
  withIndefiniteArticle,
  type AccreditationConnector,
  type AccreditationPreviewInput,
  type MeasurementDraft,
} from "./accreditation-preview"

const COURSE: PdtpInstrumentKind = { sourceType: "capacitacion_ocurrencia", eventType: "close", label: "Curso", eventLabel: "al cerrar una sesión o capacitación del curso" }
const TEMPLATE_EXECUTE: PdtpInstrumentKind = { sourceType: "inspeccion", eventType: "execute", label: "Plantilla de inspección", eventLabel: "al declarar ejecutada una inspección" }
const TEMPLATE_REVIEW: PdtpInstrumentKind = { sourceType: "inspeccion", eventType: "review", label: "Plantilla de inspección (revisión)", eventLabel: "al revisar y cerrar una inspección" }

const TRAINING: AccreditationConnector = { key: "training", label: "Capacitación", instrumentKinds: [COURSE], supportedEvents: [] }
const INSPECTIONS: AccreditationConnector = {
  key: "inspections",
  label: "Inspecciones",
  instrumentKinds: [TEMPLATE_EXECUTE, TEMPLATE_REVIEW],
  supportedEvents: [{ key: "inspection_completed", label: "Inspección completada" }],
}
const INCIDENTS: AccreditationConnector = {
  key: "incidents",
  label: "Incidentes",
  instrumentKinds: [],
  supportedEvents: [{ key: "incident_registered", label: "Incidente registrado" }, { key: "incident_closed", label: "Incidente cerrado" }],
}
const BARE: AccreditationConnector = { key: "x", label: "Sin nada", instrumentKinds: [], supportedEvents: [] }

const COURSE_REF: PdtpInstrumentRef = { sourceType: "capacitacion_ocurrencia", sourceId: "item-1", eventType: "close" }

const values = (options: ReturnType<typeof accreditationChoiceOptions>) => options.map((option) => option.value)

describe("opciones de «¿Cómo se acredita?» según el submódulo", () => {
  it("un destino con instrumentos ofrece vincular ahora y más adelante, y siempre la constancia", () => {
    expect(values(accreditationChoiceOptions(TRAINING, { editing: false, canLinkNow: true }))).toEqual(["link_now", "link_later", "manual"])
  })

  it("agrega el evento del sistema sólo si el destino emite eventos propios", () => {
    expect(values(accreditationChoiceOptions(INSPECTIONS, { editing: false, canLinkNow: true }))).toEqual(["link_now", "link_later", "native_event", "manual"])
    expect(values(accreditationChoiceOptions(INCIDENTS, { editing: false, canLinkNow: true }))).toEqual(["native_event", "manual"])
  })

  it("un destino sin instrumentos ni eventos sólo admite constancia", () => {
    expect(values(accreditationChoiceOptions(BARE, { editing: false, canLinkNow: true }))).toEqual(["manual"])
  })

  it("sin faenas donde vincular, «Vincular ahora» no se ofrece pero sí «más adelante»", () => {
    expect(values(accreditationChoiceOptions(TRAINING, { editing: false, canLinkNow: false }))).toEqual(["link_later", "manual"])
  })

  it("al editar, ahora y más adelante son una sola opción y una actividad anterior conserva «Como hasta ahora»", () => {
    expect(values(accreditationChoiceOptions(TRAINING, { editing: true, canLinkNow: true }))).toEqual(["instrument", "manual"])
    expect(values(accreditationChoiceOptions(TRAINING, { editing: true, canLinkNow: true, historical: true }))).toEqual(["historical", "instrument", "manual"])
  })

  it("las descripciones nombran el instrumento del submódulo con su artículo", () => {
    const [now] = accreditationChoiceOptions(TRAINING, { editing: false, canLinkNow: true })
    expect(now!.description).toBe("Elige un curso que ya exista.")
    const [templateNow] = accreditationChoiceOptions(INSPECTIONS, { editing: false, canLinkNow: true })
    expect(templateNow!.description).toBe("Elige una plantilla de inspección que ya exista.")
  })

  it("parte en «Vincular más adelante» si hay instrumentos y en constancia si no", () => {
    expect(defaultAccreditationChoice(TRAINING, false)).toBe("link_later")
    expect(defaultAccreditationChoice(TRAINING, true)).toBe("instrument")
    expect(defaultAccreditationChoice(INCIDENTS, false)).toBe("manual")
  })

  it("el sustantivo y los artículos salen del rótulo del instrumento", () => {
    expect(instrumentNoun([COURSE])).toBe("curso")
    expect(instrumentNoun([TEMPLATE_EXECUTE, TEMPLATE_REVIEW])).toBe("plantilla de inspección")
    expect(instrumentNoun([COURSE, TEMPLATE_EXECUTE])).toBe("instrumento")
    expect(instrumentNoun([])).toBe("instrumento")
    expect(withIndefiniteArticle("curso")).toBe("un curso")
    expect(withDefiniteArticle("plantilla de inspección")).toBe("la plantilla de inspección")
  })
})

describe("qué se envía en «accreditation»", () => {
  const base = { connectorKey: "training", eventKey: "", instrument: null, worksiteId: null }

  it("«Vincular ahora» con instrumento pide el vínculo inicial junto con la actividad", () => {
    expect(buildAccreditationInput({ ...base, choice: "link_now", instrument: { ref: COURSE_REF, name: "Conducción segura" }, worksiteId: "ws-1" }))
      .toEqual({ mode: "instrument", initialLink: { instrument: COURSE_REF, worksiteId: "ws-1" } })
    expect(buildAccreditationInput({ ...base, choice: "link_now", instrument: { ref: COURSE_REF, name: "Conducción segura" } }))
      .toEqual({ mode: "instrument", initialLink: { instrument: COURSE_REF, worksiteId: null } })
  })

  it("«Vincular más adelante» es el modo instrumento sin vínculo", () => {
    expect(buildAccreditationInput({ ...base, choice: "link_later" })).toEqual({ mode: "instrument" })
    expect(buildAccreditationInput({ ...base, choice: "instrument" })).toEqual({ mode: "instrument" })
  })

  it("el evento del sistema envía la clave <conector>:<evento>", () => {
    expect(buildAccreditationInput({ ...base, connectorKey: "incidents", choice: "native_event", eventKey: "incident_closed" }))
      .toEqual({ mode: "native_event", completionEventKey: "incidents:incident_closed" })
  })

  it("la constancia es modo manual y una actividad anterior sin tocar no envía nada", () => {
    expect(buildAccreditationInput({ ...base, choice: "manual" })).toEqual({ mode: "manual" })
    expect(buildAccreditationInput({ ...base, choice: "historical" })).toBeNull()
  })

  it("al editar sólo cuenta como cambio lo que realmente cambió", () => {
    const saved = { mode: "instrument" as const, completionEventKey: null }
    expect(accreditationChanged(saved, { ...base, choice: "instrument" })).toBe(false)
    expect(accreditationChanged(saved, { ...base, choice: "manual" })).toBe(true)
    expect(accreditationChanged({ mode: null, completionEventKey: null }, { ...base, choice: "historical" })).toBe(false)
    expect(accreditationChanged({ mode: null, completionEventKey: null }, { ...base, choice: "manual" })).toBe(true)
    const event = { mode: "native_event" as const, completionEventKey: "incidents:incident_closed" }
    expect(accreditationChanged(event, { ...base, connectorKey: "incidents", choice: "native_event", eventKey: "incident_closed" })).toBe(false)
    expect(accreditationChanged(event, { ...base, connectorKey: "incidents", choice: "native_event", eventKey: "incident_registered" })).toBe(true)
  })

  it("pide elegir el instrumento o el evento antes de guardar", () => {
    expect(validateAccreditationDraft({ choice: "link_now", eventKey: "", instrument: null }, TRAINING).instrument)
      .toBe("Elige el curso o marca «Todavía no, lo elijo después».")
    expect(validateAccreditationDraft({ choice: "link_later", eventKey: "", instrument: null }, TRAINING)).toEqual({})
    expect(validateAccreditationDraft({ choice: "native_event", eventKey: "", instrument: null }, INCIDENTS).event)
      .toBe("Elige qué tiene que ocurrir para darla por cumplida.")
  })
})

describe("al cambiar de submódulo no se borra nada en silencio", () => {
  const withCourse = { choice: "link_now" as const, eventKey: "", instrument: { ref: COURSE_REF, name: "Conducción segura" } }

  it("conserva el instrumento si el destino nuevo admite su clase", () => {
    const result = reconcileAccreditationForConnector(withCourse, TRAINING, { editing: false, canLinkNow: true })
    expect(result.draft.instrument).not.toBeNull()
    expect(result.notices).toEqual([])
  })

  it("lo quita con un aviso si el destino nuevo no admite esa clase", () => {
    const result = reconcileAccreditationForConnector(withCourse, INSPECTIONS, { editing: false, canLinkNow: true })
    expect(result.draft.instrument).toBeNull()
    expect(result.notices).toEqual(["Quitamos «Conducción segura» porque Inspecciones no usa esa clase de registro."])
  })

  it("avisa cuando el destino no tiene instrumentos y baja a la constancia", () => {
    const result = reconcileAccreditationForConnector(withCourse, INCIDENTS, { editing: false, canLinkNow: true })
    expect(result.draft.instrument).toBeNull()
    expect(result.draft.choice).toBe("manual")
    expect(result.notices).toEqual([
      "Quitamos «Conducción segura» porque en Incidentes no hay nada que elegir.",
      "«Sí, elegirlo ahora» no se puede con Incidentes; quedó «Alguien deja constancia».",
    ])
  })

  it("quita un evento que el destino nuevo no emite", () => {
    const result = reconcileAccreditationForConnector(
      { choice: "native_event", eventKey: "incident_closed", instrument: null },
      INSPECTIONS,
      { editing: false, canLinkNow: true },
    )
    expect(result.draft.eventKey).toBe("")
    expect(result.notices[0]).toBe("Quitamos lo que habías elegido que ocurra porque Inspecciones no lo registra.")
  })
})

describe("«¿Cómo se mide?»", () => {
  it("ofrece cantidad planificada y cobertura con calendario, y sólo casos a tiempo sin él", () => {
    expect(measurementModesFor("scheduled")).toEqual(["planned_vs_completed", "coverage"])
    expect(measurementModesFor("on_demand")).toEqual(["closed_on_time"])
    expect(measurementModesFor("triggered")).toEqual(["closed_on_time"])
    expect(measurementModesFor("triggered", "coverage")).toEqual(["closed_on_time", "coverage"])
  })

  it("al editar, la forma de medir guardada se sigue ofreciendo aunque el calendario no la traiga", () => {
    expect(measurementModesFor("scheduled", "closed_on_time")).toEqual(["planned_vs_completed", "closed_on_time", "coverage"])
  })

  it("al cambiar de calendario sólo se corrige una forma de medir que ya no corresponde", () => {
    const planned = emptyMeasurementDraft("scheduled")
    expect(reconcileMeasurementForSchedule(planned, "triggered").mode).toBe("closed_on_time")
    expect(reconcileMeasurementForSchedule({ ...planned, mode: "coverage" }, "triggered").mode).toBe("closed_on_time")
    // La que ya estaba guardada no se cambia sola.
    expect(reconcileMeasurementForSchedule({ ...planned, mode: "coverage" }, "triggered", true).mode).toBe("coverage")
    expect(reconcileMeasurementForSchedule({ ...planned, mode: "legacy", legacyMode: "completed_count" }, "triggered").mode).toBe("legacy")
  })

  it("cantidad planificada y casos a tiempo no llevan meta ni padrón", () => {
    expect(buildMeasurementInput(emptyMeasurementDraft("scheduled"))).toEqual({
      indicatorMode: "planned_vs_completed",
      coverageCounting: "quantity",
      targetValue: null,
      subjectSource: null,
      subjectCapabilityCodes: null,
    })
    expect(buildMeasurementInput(emptyMeasurementDraft("triggered"))?.indicatorMode).toBe("closed_on_time")
  })

  it("la cobertura de la dotación cuenta personas distintas y manda la meta", () => {
    const draft: MeasurementDraft = { ...emptyMeasurementDraft("scheduled"), mode: "coverage", subjectSource: "dotacion", targetPercent: "90" }
    expect(buildMeasurementInput(draft)).toEqual({
      indicatorMode: "coverage",
      coverageCounting: "distinct_subjects",
      targetValue: 90,
      subjectSource: "dotacion",
      subjectCapabilityCodes: null,
    })
  })

  it("la cobertura por capacidades manda los códigos y desmarcar «una vez por persona» vuelve a sumar cantidades", () => {
    const draft: MeasurementDraft = {
      ...emptyMeasurementDraft("scheduled"),
      mode: "coverage",
      subjectSource: "trabajadores_capacidad",
      capabilityCodes: ["drives_vehicle", "operates_equipment"],
      countDistinct: false,
    }
    expect(buildMeasurementInput(draft)).toMatchObject({
      coverageCounting: "quantity",
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle", "operates_equipment"],
    })
  })

  it("un padrón que no es de personas nunca cuenta personas distintas", () => {
    const draft: MeasurementDraft = { ...emptyMeasurementDraft("scheduled"), mode: "coverage", subjectSource: "extintores", countDistinct: true }
    expect(buildMeasurementInput(draft)?.coverageCounting).toBe("quantity")
  })

  it("exige capacidades y una meta entre 1 y 100 sólo en cobertura", () => {
    expect(validateMeasurementDraft(emptyMeasurementDraft("scheduled"))).toEqual({})
    const coverage: MeasurementDraft = { ...emptyMeasurementDraft("scheduled"), mode: "coverage", subjectSource: "trabajadores_capacidad", targetPercent: "0" }
    expect(validateMeasurementDraft(coverage)).toEqual({
      capabilities: "Elige al menos una capacidad para armar el grupo de personas.",
      target: "Ingresa una meta entre 1 y 100 %.",
    })
    expect(validateMeasurementDraft({ ...coverage, subjectSource: "" }).source).toBe("Elige el grupo de personas que se mide.")
    expect(validateMeasurementDraft({ ...coverage, capabilityCodes: ["a"], targetPercent: "101" }).target).toBe("Ingresa una meta entre 1 y 100 %.")
    expect(validateMeasurementDraft({ ...coverage, capabilityCodes: ["a"], targetPercent: "85,5" })).toEqual({})
  })

  it("al editar carga lo guardado y no lo da por cambiado si no se toca", () => {
    const saved = measurementDraftFromSaved({
      indicatorMode: "coverage",
      coverageCounting: "quantity",
      targetValue: 80,
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
    })
    expect(saved).toMatchObject({ mode: "coverage", targetPercent: "80", countDistinct: false, capabilityCodes: ["drives_vehicle"] })
    expect(measurementChanged(saved, { ...saved })).toBe(false)
    expect(measurementChanged(saved, { ...saved, targetPercent: "95" })).toBe(true)
    expect(measurementChanged(saved, { ...saved, capabilityCodes: ["drives_vehicle", "operates_equipment"] })).toBe(true)
    expect(measurementChanged(saved, { ...saved, countDistinct: true })).toBe(true)
  })

  it("un modo anterior (cantidad ejecutada, no aplica) se conserva y no se envía mientras no se cambie", () => {
    const saved = measurementDraftFromSaved({ indicatorMode: "completed_count", targetValue: 100 })
    expect(saved.mode).toBe("legacy")
    expect(buildMeasurementInput(saved)).toBeNull()
    expect(measurementChanged(saved, { ...saved })).toBe(false)
    expect(measurementChanged(saved, { ...saved, mode: "planned_vs_completed" })).toBe(true)
  })

  it("las poblaciones ofrecidas son personas; al editar se suma la guardada si es otra", () => {
    expect(subjectSourceOptions(null, false).map((option) => option.value)).toEqual(["dotacion", "trabajadores_capacidad"])
    expect(subjectSourceOptions("extintores", true).map((option) => option.value)).toEqual(["dotacion", "trabajadores_capacidad", "extintores"])
    // Una cobertura anterior sin población declarada no ofrece «sin población»: al cambiarla hay que elegir una.
    expect(subjectSourceOptions(null, true).map((option) => option.value)).toEqual(["dotacion", "trabajadores_capacidad"])
    expect(subjectSourceOptions("dotacion", true).map((option) => option.value)).toEqual(["dotacion", "trabajadores_capacidad"])
  })
})

describe("padrón conocido", () => {
  const hints = { dotacion: { "ws-1": 20, "ws-2": 8 }, capability: { drives_vehicle: { "ws-1": 12 } } }

  it("sólo entrega una cifra cuando hay una única faena", () => {
    expect(knownPopulation(hints, "dotacion", [], ["ws-1"])).toBe(20)
    expect(knownPopulation(hints, "dotacion", [], ["ws-1", "ws-2"])).toBeNull()
    expect(knownPopulation(hints, "dotacion", [], [])).toBeNull()
  })

  it("por capacidades sólo se conoce con una capacidad", () => {
    expect(knownPopulation(hints, "trabajadores_capacidad", ["drives_vehicle"], ["ws-1"])).toBe(12)
    expect(knownPopulation(hints, "trabajadores_capacidad", ["drives_vehicle", "operates_equipment"], ["ws-1"])).toBeNull()
    expect(knownPopulation(undefined, "dotacion", [], ["ws-1"])).toBeNull()
  })
})

describe("vista previa en lenguaje natural", () => {
  const coverage: MeasurementDraft = {
    ...emptyMeasurementDraft("scheduled"),
    mode: "coverage",
    subjectSource: "trabajadores_capacidad",
    capabilityCodes: ["drives_vehicle"],
    targetPercent: "90",
  }
  const base: AccreditationPreviewInput = {
    connectorLabel: "Capacitación",
    kinds: [COURSE],
    scheduleMode: "scheduled",
    choice: "link_now",
    instrument: { name: "Conducción segura", kindLabel: "Curso", eventLabel: "al cerrar una sesión o capacitación del curso", sourceType: "capacitacion_ocurrencia" },
    scopeWorksiteName: "Faena Norte",
    measurement: coverage,
    capabilityNames: ["Conduce vehículos"],
    population: 20,
    singleWorksite: true,
  }

  it("cuenta una vez a cada persona y dice cuántas exige la meta cuando el padrón es conocido", () => {
    const preview = describeAccreditationPreview(base)
    expect(preview.measurement).toBe(
      "En esta faena, se contará una vez a cada trabajador con la capacidad «Conduce vehículos» que complete el curso «Conducción segura» dentro del año del programa. La meta requiere 18 de 20.",
    )
    expect(preview.accreditation).toBe(
      "Se acreditará con «Conducción segura» (curso) al cerrar una sesión o capacitación del curso. Vale sólo para Faena Norte.",
    )
  })

  it("sin padrón conocido no inventa cifras", () => {
    const preview = describeAccreditationPreview({ ...base, population: null, singleWorksite: false, scopeWorksiteName: null })
    expect(preview.measurement).toBe(
      "En cada faena, se contará una vez a cada trabajador con la capacidad «Conduce vehículos» que complete el curso «Conducción segura» dentro del año del programa. La meta es el 90 % del grupo.",
    )
    expect(preview.measurement).not.toMatch(/\d+ de \d+/)
    expect(preview.accreditation).toContain("Vale para todas las faenas del programa.")
  })

  it("con varias capacidades nombra todas", () => {
    const preview = describeAccreditationPreview({ ...base, capabilityNames: ["Conduce vehículos", "Opera equipos"], population: null })
    expect(preview.measurement).toContain("con alguna de las capacidades «Conduce vehículos», «Opera equipos»")
  })

  it("cobertura de la dotación con vínculo pendiente habla del curso que se vincule", () => {
    const preview = describeAccreditationPreview({
      ...base,
      choice: "link_later",
      instrument: null,
      measurement: { ...coverage, subjectSource: "dotacion", targetPercent: "100" },
      population: 20,
    })
    expect(preview.measurement).toBe(
      "En esta faena, se contará una vez a cada trabajador de la dotación que complete el curso que se elija dentro del año del programa. La meta requiere 20 de 20.",
    )
    expect(preview.accreditation).toBe(
      "Quedará «Pendiente de vinculación» hasta que se elija un curso. El programa se puede tramitar igual.",
    )
  })

  it("mientras no se elige el grupo no explica cómo se cuenta", () => {
    expect(describeAccreditationPreview({ ...base, measurement: { ...coverage, subjectSource: "" } }).measurement).toBe("")
  })

  it("cobertura por cantidad avisa que una persona puede repetirse", () => {
    const preview = describeAccreditationPreview({ ...base, measurement: { ...coverage, countDistinct: false } })
    expect(preview.measurement).toContain("se suman las ejecuciones registradas")
    expect(preview.measurement).toContain("una misma persona puede contar más de una vez")
  })

  it("cantidad planificada y casos a tiempo", () => {
    expect(describeAccreditationPreview({ ...base, measurement: emptyMeasurementDraft("scheduled") }).measurement)
      .toBe("Se mide contra lo planificado: cada fecha del calendario debe quedar cumplida.")
    expect(describeAccreditationPreview({ ...base, scheduleMode: "triggered", measurement: emptyMeasurementDraft("triggered") }).measurement)
      .toBe("Se mide por casos: cuenta cada caso que se cierra dentro de su plazo.")
  })

  it("evento del sistema: dice cuál y, si la actividad nace por un evento, que cierra el mismo caso", () => {
    const event = { ...base, connectorLabel: "Incidentes", kinds: [], choice: "native_event" as const, eventLabel: "Incidente cerrado", instrument: null, measurement: emptyMeasurementDraft("triggered") }
    expect(describeAccreditationPreview(event).accreditation).toBe("Se acreditará sola cuando ocurra «Incidente cerrado» en Incidentes.")
    expect(describeAccreditationPreview({ ...event, scheduleMode: "triggered" }).accreditation).toBe(
      "Se acreditará sola cuando ocurra «Incidente cerrado» en Incidentes. Si ese evento corresponde al mismo caso que abrió la obligación, la cierra.",
    )
  })

  it("constancia y actividad anterior", () => {
    expect(describeAccreditationPreview({ ...base, choice: "manual" }).accreditation)
      .toBe("Se acreditará con una constancia: quien ejecuta registra lo realizado y su evidencia.")
    expect(describeAccreditationPreview({ ...base, choice: "historical" }).accreditation).toContain("como hasta ahora")
  })

  it("«Vincular ahora» sin elegir avisa que faltaría el instrumento", () => {
    expect(describeAccreditationPreview({ ...base, instrument: null }).accreditation)
      .toBe("Falta elegir el curso; sin él la actividad quedaría «Pendiente de vinculación».")
  })

  it("una forma de medir anterior se nombra tal cual", () => {
    const legacy = measurementDraftFromSaved({ indicatorMode: "completed_count" })
    expect(describeAccreditationPreview({ ...base, measurement: legacy }).measurement)
      .toBe("Se mantiene la forma de medir actual: cantidad ejecutada.")
  })
})

describe("«Qué cambiará» al editar", () => {
  const planned = emptyMeasurementDraft("scheduled")
  const coverage: MeasurementDraft = { ...planned, mode: "coverage", subjectSource: "trabajadores_capacidad", capabilityCodes: ["drives_vehicle"], targetPercent: "90" }
  const snapshot = (mode: "instrument" | "native_event" | "manual" | null, measurement: MeasurementDraft, eventLabel: string | null = null) =>
    ({ mode, eventLabel, measurement, capabilityNames: ["Conduce vehículos"] })

  it("sin cambios no dice nada", () => {
    expect(describeAccreditationChanges(snapshot("instrument", planned), snapshot("instrument", planned))).toEqual({ changes: [], notes: [] })
  })

  it("dice de qué a qué cambia la forma de acreditar y avisa que los vínculos ya no acreditan", () => {
    const result = describeAccreditationChanges(snapshot("instrument", planned), snapshot("manual", planned))
    expect(result.changes).toEqual([{ label: "Cómo sabremos que se cumplió", before: "Con un curso, plantilla u otro registro", after: "Alguien deja constancia" }])
    expect(result.notes).toEqual(["Lo que ya está elegido (cursos, plantillas u otros) se conserva y sigue contando mientras no uses «Desvincular»."])
  })

  it("una actividad anterior que se define por primera vez pasa de «Como hasta ahora» a la opción nueva", () => {
    const result = describeAccreditationChanges(snapshot(null, planned), snapshot("instrument", planned))
    expect(result.changes[0]).toEqual({ label: "Cómo sabremos que se cumplió", before: "Como hasta ahora", after: "Con un curso, plantilla u otro registro" })
    expect(result.notes).toEqual([])
  })

  it("dice cuándo cambia sólo el evento del sistema", () => {
    const result = describeAccreditationChanges(snapshot("native_event", planned, "Incidente registrado"), snapshot("native_event", planned, "Incidente cerrado"))
    expect(result.changes).toEqual([{
      label: "Cómo sabremos que se cumplió",
      before: "Se marca sola cuando ocurre («Incidente registrado»)",
      after: "Se marca sola cuando ocurre («Incidente cerrado»)",
    }])
  })

  it("lista modo, grupo y meta cuando pasa a cobertura", () => {
    const result = describeAccreditationChanges(snapshot("instrument", planned), snapshot("instrument", coverage))
    expect(result.changes).toEqual([
      { label: "Qué se exige", before: "Cumplir cada fecha", after: "Llegar a un % de personas" },
      { label: "Qué personas", before: "Sin grupo", after: "Personas con capacidades: Conduce vehículos" },
      { label: "Meta", before: "Sin meta", after: "90 %" },
    ])
  })

  it("lista sólo la meta y el conteo cuando cambian dentro de la cobertura", () => {
    const result = describeAccreditationChanges(
      snapshot("instrument", { ...coverage, targetPercent: "80", countDistinct: false }),
      snapshot("instrument", { ...coverage, targetPercent: "90", countDistinct: true }),
    )
    expect(result.changes).toEqual([
      { label: "Meta", before: "80 %", after: "90 %" },
      { label: "Cómo se cuenta", before: "Suma de ejecuciones", after: "Una vez por persona" },
    ])
  })
})

describe("las palabras de la persona", () => {
  const JARGON = /vincular|instrumento|submódulo|evento del sistema/i

  it("las opciones y sus descripciones no usan jerga del sistema", () => {
    for (const connector of [TRAINING, INSPECTIONS, INCIDENTS, BARE]) {
      for (const editing of [false, true]) {
        for (const option of accreditationChoiceOptions(connector, { editing, canLinkNow: true, historical: editing })) {
          expect(option.title).not.toMatch(JARGON)
          expect(option.description).not.toMatch(JARGON)
        }
      }
    }
  })

  it("dejar el curso para después conserva el nombre del estado y lo explica", () => {
    const later = accreditationChoiceOptions(TRAINING, { editing: false, canLinkNow: true }).find((option) => option.value === "link_later")!
    expect(later.title).toBe("Todavía no, lo elijo después")
    expect(later.description).toBe("Queda «Pendiente de vinculación»: falta elegir el curso.")
  })
})
