/**
 * Los formularios de «Parámetros de negocio» no dejan pasar un campo vacío en silencio: cada uno
 * devuelve su error EN SU CAMPO, todos a la vez, y no escribe nada. Antes un campo vacío se leía como
 * `undefined`, la acción decía «Guardado» y el valor anterior seguía igual.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ActionState } from "@/lib/validation/masters"

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  transaction: vi.fn(),
  updateOperationalSettings: vi.fn(),
  updateAnalyticsSettings: vi.fn(),
  updateAlertsSettings: vi.fn(),
  updateCapaSettings: vi.fn(),
  updateMantSettings: vi.fn(),
  updateWarehouseBackdatingDays: vi.fn(),
  createApprovalTier: vi.fn(),
}))

vi.mock("@/db", () => ({ db: { transaction: mocks.transaction } }))
vi.mock("@/lib/services/system-settings", () => ({ getOperationalSettings: async () => ({ purchasingClpTolerance: 0, repuestosQuotationThresholdClp: 200000 }), updateOperationalSettings: mocks.updateOperationalSettings }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({ requirePermission: mocks.requirePermission }))
vi.mock("@/lib/settings/analytics", () => ({
  ANALYTICS_SETTING_SPECS: {
    vehicleMonthlyAnomalyAmount: { default: 5_000_000, min: 0 },
    supplierConcentrationPct: { default: 60, min: 0, max: 100 },
    eppRecurringDeliveryCount: { default: 3, min: 1, max: 100 },
  },
  updateAnalyticsSettings: mocks.updateAnalyticsSettings,
}))
vi.mock("@/lib/settings/alerts", () => ({
  ALERTS_SETTINGS_SPECS: [
    { key: "maintenanceDocumentWarningDays", min: 1, max: 365 },
    { key: "riskReviewWarningDays", min: 1, max: 365 },
    { key: "privacyRequestWarningDays", min: 1, max: 30 },
  ],
  getAlertsSettings: vi.fn(async () => ({ maintenanceDocumentWarningDays: 30, riskReviewWarningDays: 30, privacyRequestWarningDays: 30 })),
  updateAlertsSettings: mocks.updateAlertsSettings,
}))
vi.mock("@/lib/settings/prevention", () => ({
  CAPA_ESCALATION_DAYS_MAX: 90,
  CAPA_ESCALATION_DAYS_MIN: 0,
  CAPA_TARGET_DAYS_MAX: 365,
  CAPA_TARGET_DAYS_MIN: 1,
  CAPA_TARGET_FIELDS: ["critical", "high", "medium", "low"],
  updateCapaSettings: mocks.updateCapaSettings,
}))
vi.mock("@/lib/settings/maintenance", () => ({
  getMantNextThresholdPct: async () => 15,
  MANT_NEXT_THRESHOLD_MAX_PCT: 50,
  MANT_NEXT_THRESHOLD_MIN_PCT: 1,
  updateMantSettings: mocks.updateMantSettings,
}))
vi.mock("@/lib/settings/warehouse", () => ({
  getWarehouseBackdatingDays: async () => 90,
  WAREHOUSE_BACKDATING_DAYS_MAX: 365,
  WAREHOUSE_BACKDATING_DAYS_MIN: 0,
  updateWarehouseBackdatingDays: mocks.updateWarehouseBackdatingDays,
}))
vi.mock("@/lib/settings/purchasing", () => ({
  OC_OVERDUE_DAYS_RANGE: { min: 1, max: 90 },
  QUOTATION_RULES_RANGES: { minCount: { min: 1, max: 10 }, servicesThresholdClp: { min: 0, max: 50_000_000 } },
  updateOcOverdueDays: vi.fn(),
  updateQuotationRules: vi.fn(),
}))
vi.mock("@/lib/settings/approvals", () => ({
  createApprovalTier: mocks.createApprovalTier,
  deleteApprovalTier: vi.fn(),
  setApprovalTierActive: vi.fn(),
  updateApprovalTier: vi.fn(),
}))

const SESSION = { user: { id: "admin", email: "admin@chome.cl" } }
const PREV: ActionState = { ok: false }

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requirePermission.mockResolvedValue(SESSION)
})

describe("campo vacío = error en ese campo", () => {
  it("Analítica: los tres campos vacíos vuelven juntos y no se escribe nada", async () => {
    const { saveAnalyticsSettingsAction } = await import("./analitica/actions")
    const result = await saveAnalyticsSettingsAction(PREV, form({}))
    expect(result.ok).toBe(false)
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual([
      "eppRecurringDeliveryCount", "supplierConcentrationPct", "vehicleMonthlyAnomalyAmount",
    ])
    expect(mocks.updateAnalyticsSettings).not.toHaveBeenCalled()
  })

  it("Analítica: acepta cualquier monto entero, no sólo múltiplos de 100.000, también con separador de miles", async () => {
    const { saveAnalyticsSettingsAction } = await import("./analitica/actions")
    const result = await saveAnalyticsSettingsAction(PREV, form({
      vehicleMonthlyAnomalyAmount: "5.250.001", supplierConcentrationPct: "60", eppRecurringDeliveryCount: "3",
    }))
    expect(result.ok).toBe(true)
    expect(mocks.updateAnalyticsSettings).toHaveBeenCalledWith(
      { vehicleMonthlyAnomalyAmount: 5_250_001, supplierConcentrationPct: 60, eppRecurringDeliveryCount: 3 },
      expect.objectContaining({ userId: "admin" }),
    )
  })

  it("Días de aviso: marca todos los campos malos a la vez, cada uno con su rango", async () => {
    const { saveAlertsSettingsAction } = await import("./alertas/actions")
    const result = await saveAlertsSettingsAction(PREV, form({
      maintenanceDocumentWarningDays: "", riskReviewWarningDays: "400", privacyRequestWarningDays: "45",
    }))
    expect(result.fieldErrors).toEqual({
      maintenanceDocumentWarningDays: ["Completa este campo"],
      riskReviewWarningDays: ["Debe estar entre 1 y 365 días"],
      privacyRequestWarningDays: ["Debe estar entre 1 y 30 días"],
    })
    expect(mocks.updateAlertsSettings).not.toHaveBeenCalled()
  })

  it("Prevención: un plazo vacío ya no conserva el anterior en silencio", async () => {
    const { savePreventionCapaSettingsAction } = await import("./prevencion/actions")
    const result = await savePreventionCapaSettingsAction(PREV, form({
      critical: "3", high: "", medium: "15", low: "30", escalationDays: "3",
    }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors).toEqual({ high: ["Completa este campo"] })
    expect(mocks.updateCapaSettings).not.toHaveBeenCalled()
  })

  const valid = {
    "original.deliveryBackdatingDays": "90", "original.nextThresholdPct": "15",
    "original.purchasingClpTolerance": "0", "original.repuestosQuotationThresholdClp": "200000",
    deliveryBackdatingDays: "5", nextThresholdPct: "10", purchasingClpTolerance: "1", repuestosQuotationThresholdClp: "750.000" }

  it("Operación valida todos los campos antes de escribir", async () => {
    const { saveOperationAction } = await import("./operation-actions")
    const result = await saveOperationAction(PREV, form({ ...valid, deliveryBackdatingDays: "", nextThresholdPct: "80", repuestosQuotationThresholdClp: "" }))
    expect(result.fieldErrors).toEqual({
      deliveryBackdatingDays: ["Completa este campo"],
      nextThresholdPct: ["Debe estar entre 1 y 50 %"],
      repuestosQuotationThresholdClp: ["Completa este campo"],
    })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each([["750.000", 750000], ["0", 0]] as const)("guarda el umbral %s y los otros valores en la misma transacción", async (input, expected) => {
    const { saveOperationAction } = await import("./operation-actions")
    const tx = { id: "tx", execute: vi.fn() }
    mocks.transaction.mockImplementationOnce((run) => run(tx))
    const result = await saveOperationAction(PREV, form({ ...valid, repuestosQuotationThresholdClp: input }))
    expect(result.ok).toBe(true)
    const actor = expect.objectContaining({ userId: "admin" })
    expect(mocks.updateWarehouseBackdatingDays).toHaveBeenCalledWith(5, actor, tx)
    expect(mocks.updateMantSettings).toHaveBeenCalledWith({ nextThresholdPct: 10 }, actor, tx)
    expect(mocks.updateOperationalSettings).toHaveBeenCalledWith({ purchasingClpTolerance: 1, repuestosQuotationThresholdClp: expected }, actor, tx)
  })

  it("exige una referencia inicial válida antes de comparar los cambios", async () => {
    const { saveOperationAction } = await import("./operation-actions")
    const data = form(valid)
    data.delete("original.deliveryBackdatingDays")
    expect((await saveOperationAction(PREV, data)).ok).toBe(false)
    data.set("original.deliveryBackdatingDays", "inválido")
    expect((await saveOperationAction(PREV, data)).ok).toBe(false)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("rechaza Operación sin permiso antes de escribir", async () => {
    const { saveOperationAction } = await import("./operation-actions")
    mocks.requirePermission.mockRejectedValueOnce(new Error("Forbidden"))
    expect((await saveOperationAction(PREV, form(valid))).ok).toBe(false)
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:ops_settings", "/admin/parametros/bodega")
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("Matriz de aprobación: el tope menor que el monto inicial es un error del campo «Hasta»", async () => {
    const { saveApprovalTierAction } = await import("./compras/actions")
    const result = await saveApprovalTierAction(PREV, form({
      requestType: "repuestos", requiredPermission: "repuestos:approve", minAmountClp: "1.000.000", maxAmountClp: "500.000",
    }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors).toEqual({ maxAmountClp: ["El tope no puede ser menor que el monto inicial"] })
    expect(mocks.createApprovalTier).not.toHaveBeenCalled()
  })

  it("Matriz de aprobación: el monto inicial vacío y el permiso vacío vuelven a la vez", async () => {
    const { saveApprovalTierAction } = await import("./compras/actions")
    const result = await saveApprovalTierAction(PREV, form({ requestType: "repuestos", requiredPermission: "", minAmountClp: "" }))
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["minAmountClp", "requiredPermission"])
  })
})
