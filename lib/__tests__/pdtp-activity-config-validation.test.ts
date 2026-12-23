/**
 * lib/__tests__/pdtp-activity-config-validation.test.ts
 *
 * «¿Cómo se acredita?» y «¿cómo se mide?» de una actividad: las reglas puras
 * (`activity-config-rules`) y cómo las traducen los esquemas de las acciones a
 * un mensaje junto al campo. Sin base de datos: lo que se fija acá es qué
 * combinaciones se rechazan y con qué palabras, porque la persona sólo ve eso.
 */

import { describe, expect, it } from "vitest"
import {
  historicalPdtpMeasurement,
  isValidPdtpCompletionEventKey,
  pdtpAccreditationIssues,
  pdtpNativeCompletionEvents,
  pdtpInstrumentKindsPhrase,
  pdtpMeasurementIssues,
  pdtpMechanismForAccreditationMode,
  canReassignPdtpMechanism,
} from "@/lib/services/pdtp/activity-config-rules"
import { getPdtpExecutionConnector, pdtpConnectorCompletionEvents } from "@/lib/services/pdtp/connectors"
import { pdtpActivityUpdateSchema, pdtpProgramActivityCreateSchema } from "@/lib/validation/prevention-module/pdtp"

const INSPECTION_INSTRUMENT = { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" } as const
const COURSE_INSTRUMENT = { sourceType: "capacitacion_ocurrencia", sourceId: "cur-1", eventType: "close" } as const

function createPayload(overrides: Record<string, unknown> = {}) {
  return {
    programId: "pdtp-2027-v1",
    source: { kind: "catalog", catalogActivityId: "pdtp-catalog-1" },
    responsibleSlug: "prf",
    scheduleMode: "on_demand",
    scheduleDefinition: { version: 1, kind: "on_demand", dueValue: 5, dueUnit: "day" },
    executionConfig: {
      destinationConnectorKey: "training",
      completionPolicy: "manual_confirmed",
      evidencePolicy: { required: false, acceptedKinds: [] },
    },
    ...overrides,
  }
}

function fieldErrors(error: unknown): Record<string, string[]> {
  // Misma regla que `fail()` de las acciones: el campo es el último segmento de texto del path.
  const out: Record<string, string[]> = {}
  for (const issue of (error as { issues: Array<{ path: PropertyKey[]; message: string }> }).issues) {
    const key = [...issue.path].reverse().find((part): part is string => typeof part === "string")
    if (key) out[key] = [...(out[key] ?? []), issue.message]
  }
  return out
}

describe("cómo se acredita: reglas puras", () => {
  it("un destino sin instrumentos no admite el modo instrumento", () => {
    const issues = pdtpAccreditationIssues({ accreditation: { mode: "instrument" }, destinationConnectorKey: "campaigns" })
    expect(issues).toEqual([expect.objectContaining({ field: "mode", message: expect.stringMatching(/Campañas.*no tiene instrumentos que vincular/) })])
    expect(pdtpAccreditationIssues({ accreditation: { mode: "instrument" }, destinationConnectorKey: "training" })).toEqual([])
  })

  it("el vínculo inicial sólo cabe con instrumento y con una clase que el destino admite", () => {
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "instrument", initialLink: { instrument: INSPECTION_INSTRUMENT } },
      destinationConnectorKey: "inspections",
    })).toEqual([])
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE_INSTRUMENT } },
      destinationConnectorKey: "inspections",
    })).toEqual([expect.objectContaining({ field: "initialLink", message: expect.stringMatching(/no corresponde a «Inspecciones»/) })])
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "manual", initialLink: { instrument: COURSE_INSTRUMENT } },
      destinationConnectorKey: "training",
    })).toEqual([expect.objectContaining({ field: "initialLink", message: expect.stringMatching(/Sólo se puede vincular/) })])
  })

  it("native_event exige un evento <conector>:<evento> que el destino ofrece", () => {
    const ok = { accreditation: { mode: "native_event" as const, completionEventKey: "inspections:inspection_completed" }, destinationConnectorKey: "inspections" }
    expect(pdtpAccreditationIssues(ok)).toEqual([])
    expect(isValidPdtpCompletionEventKey("inspections", "inspections:inspection_completed")).toBe(true)

    expect(pdtpAccreditationIssues({ accreditation: { mode: "native_event" }, destinationConnectorKey: "inspections" }))
      .toEqual([expect.objectContaining({ field: "completionEventKey", message: expect.stringMatching(/Elige el evento/) })])
    // Evento de otro conector.
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "native_event", completionEventKey: "documentation:document_published" },
      destinationConnectorKey: "inspections",
    })).toEqual([expect.objectContaining({ field: "completionEventKey", message: expect.stringMatching(/no pertenece a «Inspecciones»/) })])
    // Evento que el conector no ofrece.
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "native_event", completionEventKey: "inspections:inventado" },
      destinationConnectorKey: "inspections",
    })).toEqual([expect.objectContaining({ field: "completionEventKey", message: expect.stringMatching(/no ofrece ese evento/) })])
    // Capacitación no declara eventos propios: se acredita con curso o constancia.
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "native_event", completionEventKey: "training:session_closed" },
      destinationConnectorKey: "training",
    })).toEqual([expect.objectContaining({ field: "completionEventKey", message: expect.stringMatching(/no ofrece eventos propios/) })])
    expect(isValidPdtpCompletionEventKey("inspections", "training:session_closed")).toBe(false)
    expect(isValidPdtpCompletionEventKey("inspections", null)).toBe(false)
  })

  it("el evento del sistema no puede viajar con otra forma de acreditar", () => {
    expect(pdtpAccreditationIssues({
      accreditation: { mode: "manual", completionEventKey: "inspections:inspection_completed" },
      destinationConnectorKey: "inspections",
    })).toEqual([expect.objectContaining({ field: "completionEventKey" })])
    expect(pdtpAccreditationIssues({ accreditation: { mode: "manual" }, destinationConnectorKey: "inspections" })).toEqual([])
  })

  it("el mecanismo clásico sigue a la intención sin pisar una clasificación hecha a propósito", () => {
    expect(pdtpMechanismForAccreditationMode("manual")).toBe("constancia")
    expect(pdtpMechanismForAccreditationMode("instrument")).toBe("enganche")
    expect(pdtpMechanismForAccreditationMode("native_event")).toBe("enganche")

    expect(canReassignPdtpMechanism({ currentMechanism: "sin_definir", previousMode: null })).toBe(true)
    expect(canReassignPdtpMechanism({ currentMechanism: "enganche", previousMode: "instrument" })).toBe(true)
    // Una N° heredada de la Base 2026 (enganche sin intención previa) o un formulario no se tocan.
    expect(canReassignPdtpMechanism({ currentMechanism: "enganche", previousMode: null })).toBe(false)
    expect(canReassignPdtpMechanism({ currentMechanism: "formulario", previousMode: "instrument" })).toBe(false)
  })

  it("nombra lo que falta elegir en minúscula y sin paréntesis", () => {
    expect(pdtpInstrumentKindsPhrase(getPdtpExecutionConnector("training")!)).toBe("curso")
    expect(pdtpInstrumentKindsPhrase(getPdtpExecutionConnector("inspections")!)).toBe("plantilla de inspección")
    expect(pdtpInstrumentKindsPhrase(getPdtpExecutionConnector("documentation")!)).toBe("tipo de documento")
    expect(pdtpInstrumentKindsPhrase(getPdtpExecutionConnector("emergencies")!)).toBe("plan de emergencia")
  })
})

describe("cómo se mide: reglas puras", () => {
  const coverage = { indicatorMode: "coverage" as const, targetValue: 90, subjectSource: "dotacion" as const }

  it("lo programado se contrasta con lo planificado; lo demás, con casos a tiempo; cobertura sirve en los dos", () => {
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "planned_vs_completed" }, scheduleMode: "scheduled" })).toEqual([])
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "closed_on_time" }, scheduleMode: "scheduled" }))
      .toEqual([expect.objectContaining({ field: "indicatorMode" })])
    for (const scheduleMode of ["on_demand", "triggered"]) {
      expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "closed_on_time" }, scheduleMode })).toEqual([])
      expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "planned_vs_completed" }, scheduleMode }))
        .toEqual([expect.objectContaining({ field: "indicatorMode" })])
    }
    expect(pdtpMeasurementIssues({ measurement: coverage, scheduleMode: "scheduled" })).toEqual([])
    expect(pdtpMeasurementIssues({ measurement: coverage, scheduleMode: "triggered" })).toEqual([])
  })

  it("cobertura exige población y una meta entre 1 % y 100 %", () => {
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "coverage", targetValue: 90 } }))
      .toEqual([expect.objectContaining({ field: "subjectSource", message: expect.stringMatching(/población/) })])
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "coverage", subjectSource: "dotacion" } }))
      .toEqual([expect.objectContaining({ field: "targetValue", message: expect.stringMatching(/meta de cobertura/) })])
    for (const targetValue of [0, 101]) {
      expect(pdtpMeasurementIssues({ measurement: { ...coverage, targetValue } }))
        .toEqual([expect.objectContaining({ field: "targetValue" })])
    }
    expect(pdtpMeasurementIssues({ measurement: { ...coverage, targetValue: 1 } })).toEqual([])
    expect(pdtpMeasurementIssues({ measurement: { ...coverage, targetValue: 100 } })).toEqual([])
  })

  it("contar personas distintas sólo con población nominal", () => {
    const distinct = (measurement: Parameters<typeof pdtpMeasurementIssues>[0]["measurement"]) =>
      pdtpMeasurementIssues({ measurement: { coverageCounting: "distinct_subjects", ...measurement } })
    expect(distinct(coverage)).toEqual([])
    expect(distinct({ ...coverage, subjectSource: "trabajadores_capacidad", subjectCapabilityCodes: ["conduccion"] })).toEqual([])
    expect(distinct({ ...coverage, subjectSource: "trabajadores_capacidad", subjectCapabilityCodes: [] }))
      .toEqual([expect.objectContaining({ field: "coverageCounting" })])
    for (const subjectSource of ["extintores", "expuestos_ges", "equipos", "trabajadores_nuevos"] as const) {
      expect(distinct({ ...coverage, subjectSource })).toEqual([expect.objectContaining({ field: "coverageCounting", message: expect.stringMatching(/con nombres/) })])
    }
    // Y nunca fuera de la cobertura.
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "planned_vs_completed", coverageCounting: "distinct_subjects" } }))
      .toEqual([expect.objectContaining({ field: "coverageCounting" })])
  })

  it("la población sólo corresponde a una cobertura", () => {
    expect(pdtpMeasurementIssues({ measurement: { indicatorMode: "closed_on_time", subjectSource: "dotacion" } }))
      .toEqual([expect.objectContaining({ field: "subjectSource" })])
  })

  it("los valores históricos del creador no cambian", () => {
    expect(historicalPdtpMeasurement("scheduled")).toMatchObject({ indicatorMode: "planned_vs_completed", targetValue: 100, coverageCounting: "quantity" })
    expect(historicalPdtpMeasurement("on_demand")).toMatchObject({ indicatorMode: "closed_on_time", targetValue: 100 })
    expect(historicalPdtpMeasurement("triggered")).toMatchObject({ indicatorMode: "closed_on_time", targetValue: 100 })
  })
})

describe("los esquemas de las acciones ponen el mensaje junto al campo", () => {
  it("sin accreditation ni measurement el payload histórico sigue siendo válido", () => {
    expect(pdtpProgramActivityCreateSchema.safeParse(createPayload()).success).toBe(true)
  })

  it("crear con instrumento y vínculo inicial válidos", () => {
    const parsed = pdtpProgramActivityCreateSchema.safeParse(createPayload({
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE_INSTRUMENT, worksiteId: null } },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: "90", subjectSource: "dotacion" },
    }))
    expect(parsed.success).toBe(true)
    // La meta llega como texto desde el formulario y se normaliza a número.
    if (parsed.success) expect(parsed.data.measurement?.targetValue).toBe(90)
  })

  it("un destino sin instrumentos rechaza el modo instrumento en el campo «mode»", () => {
    const result = pdtpProgramActivityCreateSchema.safeParse(createPayload({
      executionConfig: { destinationConnectorKey: "campaigns", completionPolicy: "manual_confirmed", evidencePolicy: { required: false, acceptedKinds: [] } },
      accreditation: { mode: "instrument" },
    }))
    expect(result.success).toBe(false)
    if (!result.success) expect(fieldErrors(result.error).mode?.[0]).toMatch(/no tiene instrumentos que vincular/)
  })

  it("el vínculo inicial de otro destino y el evento ajeno se rechazan con su campo", () => {
    const link = pdtpProgramActivityCreateSchema.safeParse(createPayload({
      accreditation: { mode: "instrument", initialLink: { instrument: INSPECTION_INSTRUMENT } },
    }))
    expect(link.success).toBe(false)
    if (!link.success) expect(fieldErrors(link.error).initialLink?.[0]).toMatch(/no corresponde a «Capacitación»/)

    const event = pdtpProgramActivityCreateSchema.safeParse(createPayload({
      executionConfig: { destinationConnectorKey: "inspections", completionPolicy: "manual_confirmed", evidencePolicy: { required: false, acceptedKinds: [] } },
      accreditation: { mode: "native_event", completionEventKey: "documentation:document_published" },
    }))
    expect(event.success).toBe(false)
    if (!event.success) expect(fieldErrors(event.error).completionEventKey?.[0]).toMatch(/no pertenece/)
  })

  it("la medición se contrasta con cuándo se hace la actividad y exige población y meta en cobertura", () => {
    const wrongMode = pdtpProgramActivityCreateSchema.safeParse(createPayload({ measurement: { indicatorMode: "planned_vs_completed" } }))
    expect(wrongMode.success).toBe(false)
    if (!wrongMode.success) expect(fieldErrors(wrongMode.error).indicatorMode?.[0]).toMatch(/a demanda o por evento/)

    const noPopulation = pdtpProgramActivityCreateSchema.safeParse(createPayload({ measurement: { indicatorMode: "coverage" } }))
    expect(noPopulation.success).toBe(false)
    if (!noPopulation.success) {
      const errors = fieldErrors(noPopulation.error)
      expect(errors.subjectSource?.[0]).toMatch(/población/)
      expect(errors.targetValue?.[0]).toMatch(/meta de cobertura/)
    }

    const noCodes = pdtpProgramActivityCreateSchema.safeParse(createPayload({
      measurement: { indicatorMode: "coverage", targetValue: 80, subjectSource: "trabajadores_capacidad", coverageCounting: "distinct_subjects" },
    }))
    expect(noCodes.success).toBe(false)
    if (!noCodes.success) expect(fieldErrors(noCodes.error).subjectCapabilityCodes?.[0]).toMatch(/al menos una capacidad/)
  })

  it("al editar, accreditation y measurement son opcionales y el vínculo inicial no aplica", () => {
    expect(pdtpActivityUpdateSchema.safeParse({ activityId: "a-1", evidenceRequirement: "Registro" }).success).toBe(true)
    expect(pdtpActivityUpdateSchema.safeParse({ activityId: "a-1", accreditation: { mode: "manual" } }).success).toBe(true)

    const withLink = pdtpActivityUpdateSchema.safeParse({
      activityId: "a-1",
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE_INSTRUMENT } },
    })
    expect(withLink.success).toBe(false)
    if (!withLink.success) expect(fieldErrors(withLink.error).initialLink?.[0]).toMatch(/usa «Vincular»/)

    // Sin destino en el payload sólo se validan las reglas que no lo necesitan: el servicio valida el resto.
    expect(pdtpActivityUpdateSchema.safeParse({
      activityId: "a-1",
      accreditation: { mode: "native_event", completionEventKey: "inspections:inspection_completed" },
    }).success).toBe(true)
  })

  it("al editar sin scheduleMode la compatibilidad de la medición queda para el servicio", () => {
    expect(pdtpActivityUpdateSchema.safeParse({
      activityId: "a-1",
      measurement: { indicatorMode: "closed_on_time" },
    }).success).toBe(true)
    const withMode = pdtpActivityUpdateSchema.safeParse({
      activityId: "a-1",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      measurement: { indicatorMode: "closed_on_time" },
    })
    expect(withMode.success).toBe(false)
    if (!withMode.success) expect(fieldErrors(withMode.error).indicatorMode?.[0]).toMatch(/programada/)
  })
})

describe("eventos que pueden acreditar solos («Usar evento del sistema»)", () => {
  it("el cierre de campañas dispara obligaciones pero no acredita: las campañas ya no se crean y las CAM-* viven en Capacitación", () => {
    const campaigns = getPdtpExecutionConnector("campaigns")!
    expect(campaigns.supportedEvents.map((event) => event.key)).toContain("campaign_closed")
    expect(pdtpConnectorCompletionEvents(campaigns)).toEqual([])
    expect(pdtpNativeCompletionEvents(campaigns)).toEqual([])
    expect(isValidPdtpCompletionEventKey("campaigns", "campaigns:campaign_closed")).toBe(false)
  })

  it("los demás eventos emitidos siguen disponibles para acreditar", () => {
    const incidents = getPdtpExecutionConnector("incidents")!
    expect(pdtpNativeCompletionEvents(incidents).map((event) => event.key)).toEqual(["incidents:incident_registered", "incidents:incident_closed"])
    expect(isValidPdtpCompletionEventKey("incidents", "incidents:incident_closed")).toBe(true)
  })
})
