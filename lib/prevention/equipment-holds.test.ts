import { describe, expect, it } from "vitest"
import { holdPolicyForInspectionDate, RECENT_INSPECTION_HOURS } from "./equipment-holds"

const NOW = new Date("2026-12-10T12:00:00.000Z")
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000)

describe("holdPolicyForInspectionDate (T3-10)", () => {
  it("una inspección de hace menos de 48 h abre paro", () => {
    expect(holdPolicyForInspectionDate(hoursAgo(1), NOW)).toBe("open")
    expect(holdPolicyForInspectionDate(hoursAgo(47.9), NOW)).toBe("open")
  })

  it("el límite de 48 h exactas todavía es reciente; pasado el límite es sólo hallazgo", () => {
    expect(holdPolicyForInspectionDate(hoursAgo(RECENT_INSPECTION_HOURS), NOW)).toBe("open")
    expect(holdPolicyForInspectionDate(hoursAgo(RECENT_INSPECTION_HOURS + 0.01), NOW)).toBe("finding_only")
    expect(holdPolicyForInspectionDate(hoursAgo(24 * 20), NOW)).toBe("finding_only")
  })

  it("una fecha futura cuenta como reciente", () => {
    expect(holdPolicyForInspectionDate(new Date(NOW.getTime() + 3_600_000), NOW)).toBe("open")
  })

  it("acepta ISO como texto", () => {
    expect(holdPolicyForInspectionDate(hoursAgo(2).toISOString(), NOW)).toBe("open")
    expect(holdPolicyForInspectionDate(hoursAgo(100).toISOString(), NOW)).toBe("finding_only")
  })

  it("sin fecha o con fecha inválida no confía en el reporte: sólo hallazgo", () => {
    expect(holdPolicyForInspectionDate(null, NOW)).toBe("finding_only")
    expect(holdPolicyForInspectionDate(undefined, NOW)).toBe("finding_only")
    expect(holdPolicyForInspectionDate("no-es-fecha", NOW)).toBe("finding_only")
  })
})
