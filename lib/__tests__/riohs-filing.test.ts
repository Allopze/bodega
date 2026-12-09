import { describe, expect, it } from "vitest"
import {
  addCalendarDays,
  addCalendarYears,
  consultationDates,
  effectiveBeforeThirtyDays,
  riohsConsultationSchema,
  riohsDtFilingSchema,
  riohsExemptionConstancySchema,
  riohsFilingSteps,
  riohsObservationsSchema,
  riohsReviewAlert,
  suggestedNextReviewOn,
} from "@/lib/prevention/riohs-filing"

describe("fechas de la remisión del RIOHS (art. 57 DS 44)", () => {
  it("las observaciones vencen 10 días corridos después de la remisión", () => {
    expect(consultationDates("2026-12-01").observationsDueOn).toBe("2026-12-11")
    // Cruza fin de mes y de año: son días corridos, no hábiles.
    expect(consultationDates("2026-12-28").observationsDueOn).toBe("2027-01-07")
  })

  it("puede regir 30 días después de la remisión", () => {
    expect(consultationDates("2026-12-01").earliestEffectiveFrom).toBe("2026-12-31")
    expect(consultationDates("2027-02-01").earliestEffectiveFrom).toBe("2027-03-03")
    // 2028 es bisiesto: febrero tiene 29 días.
    expect(consultationDates("2028-02-01").earliestEffectiveFrom).toBe("2028-03-02")
  })

  it("rige antes de los 30 días: se detecta para advertir, no para rechazar", () => {
    expect(effectiveBeforeThirtyDays("2026-12-01", "2026-12-30")).toBe(true)
    expect(effectiveBeforeThirtyDays("2026-12-01", "2026-12-31")).toBe(false)
    expect(effectiveBeforeThirtyDays(null, "2026-12-30")).toBe(false)
  })
})

describe("revisión anual", () => {
  it("la próxima revisión es un año después de que rige", () => {
    expect(suggestedNextReviewOn("2026-12-31")).toBe("2027-12-31")
  })

  it("un 29 de febrero cae el 28 en un año no bisiesto, y se mantiene en uno bisiesto", () => {
    expect(addCalendarYears("2028-02-29", 1)).toBe("2029-02-28")
    expect(addCalendarYears("2028-02-29", 4)).toBe("2032-02-29")
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29")
  })

  it("alerta 30 días antes y vencida después", () => {
    expect(riohsReviewAlert("2027-01-31", "2026-12-31")).toEqual({ status: "al_dia", daysLeft: 31 })
    expect(riohsReviewAlert("2027-01-30", "2026-12-31")).toEqual({ status: "por_vencer", daysLeft: 30 })
    expect(riohsReviewAlert("2027-01-29", "2026-12-31")).toEqual({ status: "por_vencer", daysLeft: 29 })
    expect(riohsReviewAlert("2026-12-31", "2026-12-31")).toEqual({ status: "por_vencer", daysLeft: 0 })
    expect(riohsReviewAlert("2026-12-30", "2026-12-31")).toEqual({ status: "vencida", daysLeft: -1 })
    expect(riohsReviewAlert(null, "2026-12-31")).toBeNull()
  })
})

describe("estado de los pasos", () => {
  const base = { consultationSentOn: null, observationsDueOn: null, observationsResolution: null, dtFiledOn: null, nextReviewDueOn: null }
  const status = (filing: Parameters<typeof riohsFilingSteps>[0], today = "2026-12-20") =>
    Object.fromEntries(riohsFilingSteps(filing, today).map((step) => [step.key, step.status]))

  it("sin tramitación todo está pendiente", () => {
    expect(status(null)).toEqual({ remision: "pendiente", observaciones: "pendiente", ingreso_dt: "pendiente", revision: "pendiente" })
  })

  it("el plazo de observaciones vencido sin resultado es una alerta", () => {
    const filing = { ...base, consultationSentOn: "2026-12-01", observationsDueOn: "2026-12-11" }
    expect(status(filing, "2026-12-11").observaciones).toBe("pendiente")
    expect(status(filing, "2026-12-12").observaciones).toBe("alerta")
    expect(status({ ...filing, observationsResolution: "sin_observaciones" }, "2026-12-12").observaciones).toBe("completo")
  })
})

describe("validación de lo que se registra", () => {
  it("la remisión pide fecha, destinatarios y medio", () => {
    expect(riohsConsultationSchema.safeParse({ consultationSentOn: "2026-12-01", recipients: [], medium: "correo_electronico" }).success).toBe(false)
    expect(riohsConsultationSchema.safeParse({ consultationSentOn: "2026-02-30", recipients: ["sindicatos"], medium: "otro" }).success).toBe(false)
    expect(riohsConsultationSchema.safeParse({ consultationSentOn: "2026-12-01", recipients: ["sindicatos"], medium: "otro" }).success).toBe(true)
  })

  it("rige antes que la remisión se rechaza; antes de los 30 días se acepta", () => {
    const base = { consultationSentOn: "2026-12-10", recipients: ["cphs_delegado"], medium: "plataforma" }
    expect(riohsConsultationSchema.safeParse({ ...base, effectiveFrom: "2026-12-09" }).success).toBe(false)
    expect(riohsConsultationSchema.safeParse({ ...base, effectiveFrom: "2026-12-15" }).success).toBe(true)
    expect(riohsConsultationSchema.safeParse({ ...base, effectiveFrom: "" }).success).toBe(true)
  })

  it("las observaciones incorporadas o rechazadas exigen resumen; «sin observaciones» no", () => {
    expect(riohsObservationsSchema.safeParse({ resolution: "sin_observaciones" }).success).toBe(true)
    expect(riohsObservationsSchema.safeParse({ resolution: "incorporadas", summary: "corto" }).success).toBe(false)
    expect(riohsObservationsSchema.safeParse({ resolution: "rechazadas", summary: "Se rechaza la observación 2 porque excede el art. 58." }).success).toBe(true)
  })

  it("el ingreso a la DT exige folio", () => {
    expect(riohsDtFilingSchema.safeParse({ dtFiledOn: "2026-12-12", dtFilingReference: "" }).success).toBe(false)
    expect(riohsDtFilingSchema.safeParse({ dtFiledOn: "2026-12-12", dtFilingReference: "AB" }).success).toBe(false)
    expect(riohsDtFilingSchema.safeParse({ dtFiledOn: "2026-12-12", dtFilingReference: "DT-2026-1234" }).success).toBe(true)
  })

  it("la constancia de entrega exige medio y archivo", () => {
    expect(riohsExemptionConstancySchema.safeParse({ medium: "entrega_personal", evidencePath: "" }).success).toBe(false)
    expect(riohsExemptionConstancySchema.safeParse({ medium: "palomas", evidencePath: "storage/riohs-evidence/a.pdf" }).success).toBe(false)
    expect(riohsExemptionConstancySchema.safeParse({ medium: "entrega_personal", evidencePath: "storage/riohs-evidence/a.pdf" }).success).toBe(true)
  })
})
