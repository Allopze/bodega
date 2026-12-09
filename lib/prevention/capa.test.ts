import { describe, expect, it } from "vitest"
import {
  CAPA_CHANGE_TYPE_LABELS,
  CAPA_EFFECTIVENESS_LABELS,
  CAPA_PRIORITY_LABELS,
  CAPA_RECONCILIATION_LABELS,
  CAPA_SOURCE_LABELS,
  capaChangeTypeLabel,
  capaEffectivenessLabel,
  capaOverdueText,
  capaPriorityLabel,
  capaReconciliationLabel,
  capaSourceDisplay,
  capaSourceLabel,
} from "./capa"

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
