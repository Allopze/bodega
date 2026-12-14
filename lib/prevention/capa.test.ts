import { describe, expect, it } from "vitest"
import {
  CAPA_CHANGE_TYPE_LABELS,
  CAPA_EFFECTIVENESS_LABELS,
  CAPA_PRIORITY_LABELS,
  CAPA_RECONCILIATION_LABELS,
  CAPA_SOURCE_LABELS,
  capaChangeTypeLabel,
  capaNextStep,
  capaCloseConflict,
  capaVerificationConflict,
  capaEffectivenessLabel,
  capaOverdueText,
  capaPriorityLabel,
  capaReconciliationLabel,
  capaSourceDisplay,
  capaSourceLabel,
} from "./capa"
import { assertCapaTransition } from "@/lib/services/prevention-capa"

const RAW = /^[a-z_]+$/

describe("etiquetas de CAPA", () => {
  it.each([
    ["prioridad", ["low", "medium", "high", "critical"], capaPriorityLabel],
    ["conciliación", ["reconciled", "needs_assignment", "needs_evidence", "needs_review"], capaReconciliationLabel],
    ["eficacia", ["pending", "effective", "ineffective", "not_required", "legacy_not_assessed"], capaEffectivenessLabel],
    ["tipo de cambio", ["created", "status", "assignment", "target_date", "priority", "evidence", "followup", "backfill"], capaChangeTypeLabel],
    ["origen", ["pdtp", "sst_evaluation", "ppa", "incident", "risk", "legal_requirement", "training", "work_permit", "inspection", "cphs", "emergency", "epp", "external_engagement", "cgrd", "gps_onway", "manual"], capaSourceLabel],
  ] as const)("no deja valores crudos para %s", (_name, values, label) => {
    for (const value of values) {
      const text = label(value)
      expect(text).not.toBe(value)
      expect(text).not.toMatch(RAW)
    }
  })

  it("expone los mapas completos", () => {
    expect(Object.keys(CAPA_PRIORITY_LABELS)).toHaveLength(4)
    expect(Object.keys(CAPA_RECONCILIATION_LABELS)).toHaveLength(4)
    expect(Object.keys(CAPA_EFFECTIVENESS_LABELS)).toHaveLength(5)
    expect(Object.keys(CAPA_CHANGE_TYPE_LABELS)).toHaveLength(8)
    expect(CAPA_SOURCE_LABELS.cgrd).toContain("CGRD")
  })

  it("un valor desconocido se muestra tal cual", () => {
    expect(capaPriorityLabel("zzz")).toBe("zzz")
  })

  it("el origen manual no imprime el id interno", () => {
    expect(capaSourceDisplay("manual", "hallazgo-captura-1", true)).toBe("Registrada a mano")
    expect(capaSourceDisplay("cphs", "ses-1", false)).toBe("CPHS")
    expect(capaSourceDisplay("ppa", "PPA-0001", true)).toBe("PPA · PPA-0001")
  })

  it("calcula el plazo vencido sólo en acciones abiertas", () => {
    expect(capaOverdueText("pending", "2026-06-20", "2026-06-25")).toBe("plazo vencido hace 5 días")
    expect(capaOverdueText("in_progress", "2026-06-24", "2026-06-25")).toBe("plazo vencido hace 1 día")
    expect(capaOverdueText("pending", "2026-06-25", "2026-06-25")).toBeNull()
    expect(capaOverdueText("closed", "2026-01-01", "2026-06-25")).toBeNull()
  })
})

describe("capaNextStep y capaVerificationConflict", () => {
  const order = ["pending", "reopened", "in_progress", "pending_verification", "verified"] as const
  const base = { creatorUserId: "c", responsibleUserId: "r", completedByUserId: "k", actorUserId: "a" }

  it("cada paso lo permite assertCapaTransition con exactamente su permiso, y no sin él", () => {
    for (const status of order) {
      const step = capaNextStep(status)!
      const args = {
        fromStatus: status, toStatus: step.to, priority: "medium", evidenceRequired: false, evidenceCount: 0,
        creatorUserId: "c", actorUserId: "a", effectivenessStatus: "effective" as const, effectivenessAssessment: "Eficaz en terreno",
      }
      expect(() => assertCapaTransition({ ...args, permissions: [step.permission] })).not.toThrow()
      expect(() => assertCapaTransition({ ...args, permissions: [] })).toThrow()
    }
    expect(capaNextStep("closed")).toBeNull()
    expect(capaNextStep("cancelled")).toBeNull()
  })

  it("verificar: sin conflicto, bloqueo, motivo faltante, override y PPA exenta", () => {
    const ov = ["prevention:capa:override_segregation"]
    expect(capaVerificationConflict({ ...base, permissions: [] })).toBeNull()
    expect(capaVerificationConflict({ ...base, actorUserId: "r", permissions: [] })).toBe("blocked")
    expect(capaVerificationConflict({ ...base, actorUserId: "r", permissions: ov, segregationExceptionReason: "corto" })).toBe("needs_reason")
    expect(capaVerificationConflict({ ...base, actorUserId: "r", permissions: ov, segregationExceptionReason: "motivo suficiente" })).toBeNull()
    expect(capaVerificationConflict({ ...base, actorUserId: "c", permissions: [], sourceType: "ppa" })).toBeNull()
  })
})

describe("capaCloseConflict (AR-7)", () => {
  const ov = ["prevention:capa:override_segregation"]
  const base = { verifiedByUserId: "v", actorUserId: "v" }
  it("quien verificó no cierra salvo excepción con motivo; otros y PPA no tienen conflicto", () => {
    expect(capaCloseConflict({ ...base, permissions: [] })).toBe("blocked")
    expect(capaCloseConflict({ ...base, permissions: ov, segregationExceptionReason: "corto" })).toBe("needs_reason")
    expect(capaCloseConflict({ ...base, permissions: ov, segregationExceptionReason: "Única persona con permiso" })).toBeNull()
    expect(capaCloseConflict({ ...base, actorUserId: "x", permissions: [] })).toBeNull()
    expect(capaCloseConflict({ ...base, sourceType: "ppa", permissions: [] })).toBeNull()
    expect(capaCloseConflict({ verifiedByUserId: null, actorUserId: "v", permissions: [] })).toBeNull()
  })
})
