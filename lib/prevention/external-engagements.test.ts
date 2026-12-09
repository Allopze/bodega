import { describe, expect, it } from "vitest"
import { assessArt20Reciprocity, engagementMeasureKey } from "./external-engagements"

describe("assessArt20Reciprocity — simetría del DS 44 art. 20", () => {
  it("marca incumplimiento cuando sólo se recibió información", () => {
    const result = assessArt20Reciprocity([
      { kind: "coordinacion", direction: "received", infoTypes: ["riesgos", "plan_emergencia"] },
    ])

    expect(result.received).toEqual(["riesgos", "plan_emergencia"])
    expect(result.delivered).toEqual([])
    expect(result.missingDelivery).toEqual(["riesgos", "plan_emergencia"])
    expect(result.compliant).toBe(false)
  })

  it("cumple cuando cada tipo recibido tiene su contraparte entregada", () => {
    const result = assessArt20Reciprocity([
      { kind: "coordinacion", direction: "received", infoTypes: ["riesgos", "medidas"] },
      { kind: "coordinacion", direction: "delivered", infoTypes: ["riesgos"] },
      { kind: "coordinacion", direction: "delivered", infoTypes: ["medidas"] },
    ])

    expect(result.missingDelivery).toEqual([])
    expect(result.compliant).toBe(true)
  })

  it("detecta la entrega parcial, que es el caso real", () => {
    const result = assessArt20Reciprocity([
      { kind: "coordinacion", direction: "received", infoTypes: ["riesgos", "medidas", "plan_emergencia"] },
      { kind: "coordinacion", direction: "delivered", infoTypes: ["riesgos"] },
    ])

    expect(result.missingDelivery).toEqual(["medidas", "plan_emergencia"])
    expect(result.compliant).toBe(false)
  })

  it("ignora fiscalizaciones y visitas de la mutualidad: no exigen reciprocidad", () => {
    const result = assessArt20Reciprocity([
      { kind: "fiscalizacion", direction: "received", infoTypes: ["riesgos"] },
      { kind: "organismo_administrador", direction: "received", infoTypes: ["medidas"] },
    ])

    expect(result.received).toEqual([])
    expect(result.compliant).toBe(true)
  })

  it("no declara incumplimiento sin registros: la faena puede no compartir centro de trabajo", () => {
    expect(assessArt20Reciprocity([]).compliant).toBe(true)
  })

  it("descarta tipos de información desconocidos", () => {
    const result = assessArt20Reciprocity([
      { kind: "coordinacion", direction: "received", infoTypes: ["riesgos", "inventado"] },
      { kind: "coordinacion", direction: "delivered", infoTypes: ["riesgos"] },
    ])

    expect(result.received).toEqual(["riesgos"])
    expect(result.compliant).toBe(true)
  })
})

describe("engagementMeasureKey — idempotencia de las medidas prescritas", () => {
  it("es estable para la misma visita y número", () => {
    expect(engagementMeasureKey("eng-1", 2)).toBe("eng-1:2")
    expect(engagementMeasureKey("eng-1", 2)).toBe(engagementMeasureKey("eng-1", 2))
  })

  it("distingue medidas de visitas distintas", () => {
    expect(engagementMeasureKey("eng-1", 1)).not.toBe(engagementMeasureKey("eng-2", 1))
  })
})

describe("INC-09 / INC-20: coordinación y fiscalización", () => {
  it("una coordinación con lo recibido y lo entregado en el mismo encuentro cumple la reciprocidad", async () => {
    const { assessArt20Reciprocity: assess } = await import("./external-engagements")
    const result = assess([{ kind: "coordinacion", direction: "delivered", infoTypes: ["riesgos"], receivedInfoTypes: ["riesgos"] }])
    expect(result.missingDelivery).toEqual([])
    expect(result.received).toEqual(["riesgos"])
  })

  it("la lista de verificación marca entregada y recibida por tipo", async () => {
    const { buildCoordinationChecklist } = await import("./external-engagements")
    const groups = buildCoordinationChecklist([
      { kind: "coordinacion", direction: "delivered", infoTypes: ["medidas"], receivedInfoTypes: ["dotacion"] },
    ])
    const rows = groups.flatMap((group) => group.rows)
    expect(rows.find((row) => row.type === "medidas")).toMatchObject({ delivered: true, received: false })
    expect(rows.find((row) => row.type === "dotacion")).toMatchObject({ delivered: false, received: true })
    expect(rows.find((row) => row.type === "riesgos")).toMatchObject({ delivered: false, received: false })
  })

  it("dice de dónde vienen las medidas", async () => {
    const { measuresOriginLabel } = await import("./external-engagements")
    expect(measuresOriginLabel("fiscalizacion", "direccion_trabajo")).toBe("Prescritas por la IT")
    expect(measuresOriginLabel("fiscalizacion", "seremi_salud")).toBe("Prescritas por la SEREMI de Salud")
    expect(measuresOriginLabel("organismo_administrador", "mutual")).toBe("Prescritas por el organismo administrador")
    expect(measuresOriginLabel("coordinacion", "mandante")).toBe("Compromisos de la coordinación")
  })

  it("alerta el plazo: vencido, próximo, lejano y cerrado", async () => {
    const { complianceDeadlineState } = await import("./external-engagements")
    const today = "2026-12-09"
    expect(complianceDeadlineState({ complianceDueOn: "2026-12-01", closed: false, today })).toBe("overdue")
    expect(complianceDeadlineState({ complianceDueOn: "2026-12-15", closed: false, today })).toBe("soon")
    expect(complianceDeadlineState({ complianceDueOn: "2027-01-30", closed: false, today })).toBe("ok")
    expect(complianceDeadlineState({ complianceDueOn: "2026-12-01", closed: true, today })).toBeNull()
    expect(complianceDeadlineState({ complianceDueOn: null, closed: false, today })).toBeNull()
  })

  it("normaliza los datos extra según el tipo y rechaza fechas incoherentes", async () => {
    const { normalizeEngagementExtras } = await import("./external-engagements")
    const coord = normalizeEngagementExtras("coordinacion", "2026-12-09", { receivedInfoTypes: ["riesgos", "riesgos"], inspectorName: "X", actDate: "2026-12-01" })
    expect(coord).toEqual({ ok: true, value: { receivedInfoTypes: ["riesgos"], inspectorName: null, actDate: null, complianceDueOn: null } })
    const fisc = normalizeEngagementExtras("fiscalizacion", "2026-12-09", { inspectorName: " Ana ", actDate: "2026-12-09", complianceDueOn: "2026-12-30" })
    expect(fisc).toEqual({ ok: true, value: { receivedInfoTypes: null, inspectorName: "Ana", actDate: "2026-12-09", complianceDueOn: "2026-12-30" } })
    expect(normalizeEngagementExtras("fiscalizacion", "2026-12-09", { actDate: "2026-12-10" }).ok).toBe(false)
    expect(normalizeEngagementExtras("fiscalizacion", "2026-12-09", { actDate: "2026-12-09", complianceDueOn: "2026-12-01" }).ok).toBe(false)
  })
})
