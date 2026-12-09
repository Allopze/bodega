import { describe, expect, it } from "vitest"
import {
  computeLiftingGaps,
  liftingAccessoryBlockReason,
  liftingUtilizationPct,
  parseDecimal,
} from "@/lib/prevention/lifting"
import {
  liftingAccessoryInspectionSchema,
  liftingAccessorySchema,
  liftingPlanSchema,
} from "@/lib/validation/prevention-lifting"

const TODAY = "2026-12-09"

const planBase = { loadWeightKg: 4000, riggingWeightKg: 200, chartCapacityKg: 6000, operatorWorkerId: "op", riggerWorkerId: "rig" }
const okAccessory = { identifier: "ES-01", status: "operativo", certificateExpiresOn: "2027-06-01" }

describe("liftingUtilizationPct", () => {
  it("suma carga y accesorios sobre la capacidad de la tabla, con un decimal", () => {
    expect(liftingUtilizationPct({ loadWeightKg: 4000, riggingWeightKg: 200, chartCapacityKg: 6000 })).toBe(70)
    expect(liftingUtilizationPct({ loadWeightKg: 1000, riggingWeightKg: 0, chartCapacityKg: 3000 })).toBe(33.3)
  })
  it("devuelve null sin capacidad", () => {
    expect(liftingUtilizationPct({ loadWeightKg: 1000, riggingWeightKg: 0, chartCapacityKg: 0 })).toBeNull()
  })
})

describe("parseDecimal", () => {
  it.each([
    ["1.250,5", 1250.5],
    ["1250,5", 1250.5],
    ["1250.5", 1250.5],
    ["12.500", 12500],
    ["  7 ", 7],
  ])("lee %s", (raw, expected) => expect(parseDecimal(raw)).toBe(expected))
  it.each(["", "   ", "abc", "1,2,3", null, undefined])("rechaza %s", (raw) => expect(parseDecimal(raw as string | null)).toBeNull())
})

describe("liftingAccessoryBlockReason", () => {
  it("un accesorio operativo con certificado vigente no bloquea", () => {
    expect(liftingAccessoryBlockReason(okAccessory, TODAY)).toBeNull()
  })
  it("vence hoy todavía sirve; ayer ya no", () => {
    expect(liftingAccessoryBlockReason({ status: "operativo", certificateExpiresOn: TODAY }, TODAY)).toBeNull()
    expect(liftingAccessoryBlockReason({ status: "operativo", certificateExpiresOn: "2026-12-08" }, TODAY)).toBe("tiene el certificado vencido")
  })
  it("bloquea fuera de servicio, observado, de baja y sin fecha", () => {
    expect(liftingAccessoryBlockReason({ status: "fuera_de_servicio", certificateExpiresOn: "2027-01-01" }, TODAY)).toBe("está fuera de servicio")
    expect(liftingAccessoryBlockReason({ status: "observado", certificateExpiresOn: "2027-01-01" }, TODAY)).toContain("observado")
    expect(liftingAccessoryBlockReason({ status: "dado_de_baja", certificateExpiresOn: "2027-01-01" }, TODAY)).toBe("está dado de baja")
    expect(liftingAccessoryBlockReason({ status: "operativo", certificateExpiresOn: null }, TODAY)).toBe("no tiene fecha de certificado")
  })
})

describe("computeLiftingGaps", () => {
  it("sin plan: falta el plan de izaje", () => {
    expect(computeLiftingGaps({ plan: null, accessories: [], today: TODAY })).toEqual(["falta el plan de izaje"])
  })
  it("un plan completo no deja pendientes", () => {
    expect(computeLiftingGaps({ plan: planBase, accessories: [okAccessory], today: TODAY })).toEqual([])
  })
  it("sobre el 100 % es bloqueo, y el 100 % exacto no", () => {
    expect(computeLiftingGaps({ plan: { ...planBase, loadWeightKg: 5800, riggingWeightKg: 300 }, accessories: [okAccessory], today: TODAY }))
      .toEqual(["la carga supera la capacidad de la tabla (101.7 %)"])
    expect(computeLiftingGaps({ plan: { ...planBase, loadWeightKg: 5800, riggingWeightKg: 200 }, accessories: [okAccessory], today: TODAY })).toEqual([])
  })
  it("un plan sin accesorios no habilita", () => {
    expect(computeLiftingGaps({ plan: planBase, accessories: [], today: TODAY })).toEqual(["falta al menos un accesorio de izaje vigente"])
  })
  it("la certificación vencida de la grúa bloquea; sin dato o vigente no", () => {
    expect(computeLiftingGaps({ plan: planBase, accessories: [okAccessory], today: TODAY, craneCertificationExpiresOn: "2026-01-01" }))
      .toEqual(["la certificación de la grúa está vencida"])
    expect(computeLiftingGaps({ plan: planBase, accessories: [okAccessory], today: TODAY, craneCertificationExpiresOn: null })).toEqual([])
    expect(computeLiftingGaps({ plan: planBase, accessories: [okAccessory], today: TODAY, craneCertificationExpiresOn: "2030-01-01" })).toEqual([])
  })
  it("pide operador y rigger", () => {
    expect(computeLiftingGaps({ plan: { ...planBase, operatorWorkerId: null, riggerWorkerId: null }, accessories: [okAccessory], today: TODAY }))
      .toEqual(["falta el operador de la grúa", "falta el rigger"])
  })
  it("nombra cada accesorio vencido o no operativo", () => {
    const gaps = computeLiftingGaps({
      plan: planBase,
      accessories: [
        okAccessory,
        { identifier: "ES-02", status: "operativo", certificateExpiresOn: "2026-01-01" },
        { identifier: "GR-07", status: "fuera_de_servicio", certificateExpiresOn: "2027-01-01" },
      ],
      today: TODAY,
    })
    expect(gaps).toEqual(["el accesorio ES-02 tiene el certificado vencido", "el accesorio GR-07 está fuera de servicio"])
    for (const gap of gaps) {
      expect(gap.startsWith("el accesorio")).toBe(true)
      expect(gap.endsWith(".")).toBe(false)
    }
  })
})

describe("liftingPlanSchema", () => {
  const valid = {
    permitId: "p1", craneDescription: "Grúa móvil 25 t", craneIdentifier: null, loadWeightKg: 1000, riggingWeightKg: 0,
    radiusM: 8, configuration: "Pluma 20 m, contrapeso completo", chartCapacityKg: 4000, maxWindKmh: 30, hasAnemometer: true,
    powerLinesNearby: false, powerLineClearanceM: null, operatorWorkerId: null, riggerWorkerId: "", signalerWorkerId: undefined,
    accessoryIds: [], notes: "",
  }
  it("acepta un plan válido y normaliza vacíos a null", () => {
    const parsed = liftingPlanSchema.safeParse(valid)
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.riggerWorkerId).toBeNull()
      expect(parsed.data.signalerWorkerId).toBeNull()
      expect(parsed.data.notes).toBeNull()
    }
  })
  it("con líneas eléctricas exige la distancia", () => {
    const parsed = liftingPlanSchema.safeParse({ ...valid, powerLinesNearby: true })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.path).toEqual(["powerLineClearanceM"])
  })
  it("rechaza pesos y radio no positivos", () => {
    expect(liftingPlanSchema.safeParse({ ...valid, loadWeightKg: 0 }).success).toBe(false)
    expect(liftingPlanSchema.safeParse({ ...valid, radiusM: -1 }).success).toBe(false)
    expect(liftingPlanSchema.safeParse({ ...valid, chartCapacityKg: 0 }).success).toBe(false)
  })
})

describe("esquemas de accesorio e inspección", () => {
  it("el accesorio exige certificado subido y vencimiento real", () => {
    const base = { worksiteId: "w", kind: "eslinga", identifier: "ES-01", description: "", workingLoadLimitKg: 2000, certificatePath: "storage/lifting-evidence/a.pdf", certificateExpiresOn: "2027-01-31" }
    expect(liftingAccessorySchema.safeParse(base).success).toBe(true)
    expect(liftingAccessorySchema.safeParse({ ...base, certificatePath: "" }).success).toBe(false)
    expect(liftingAccessorySchema.safeParse({ ...base, certificateExpiresOn: "2027-02-30" }).success).toBe(false)
    expect(liftingAccessorySchema.safeParse({ ...base, kind: "cuerda" }).success).toBe(false)
  })
  it("una inspección no conforme exige observaciones", () => {
    const base = { accessoryId: "a", inspectedOn: "2026-12-09", result: "rechazado", notes: "" }
    expect(liftingAccessoryInspectionSchema.safeParse(base).success).toBe(false)
    expect(liftingAccessoryInspectionSchema.safeParse({ ...base, notes: "Cable cortado" }).success).toBe(true)
    expect(liftingAccessoryInspectionSchema.safeParse({ ...base, result: "conforme" }).success).toBe(true)
  })
})
