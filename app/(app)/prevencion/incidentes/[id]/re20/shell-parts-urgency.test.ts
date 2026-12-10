import { describe, expect, it } from "vitest"
import { hasOverdueNotice } from "@/lib/prevention/incidents"
import { re20NextStepUrgency } from "./shell-parts"

const NOW = Date.parse("2026-12-10T12:00:00.000Z")

describe("INC-18: «Siguiente paso» usa el mismo atraso que «Plazo crítico»", () => {
  it("un aviso legal atrasado vuelve urgente el paso aunque su plazo interno esté en orden", () => {
    const overdue = hasOverdueNotice([{ notificationType: "diat", status: "pending", deadlineAt: "2026-12-10T08:00:00.000Z", sentAt: null }], NOW)
    expect(overdue).toBe(true)
    expect(re20NextStepUrgency("ok", overdue)).toEqual({ urgent: true, noticeOverdue: true })
  })

  it("sin aviso atrasado, manda el plazo interno de la etapa", () => {
    const calm = hasOverdueNotice([{ notificationType: "diat", status: "pending", deadlineAt: "2026-12-11T08:00:00.000Z", sentAt: null }], NOW)
    expect(re20NextStepUrgency("ok", calm)).toEqual({ urgent: false, noticeOverdue: false })
    expect(re20NextStepUrgency("soon", calm).urgent).toBe(true)
    expect(re20NextStepUrgency("overdue", calm).urgent).toBe(true)
    expect(re20NextStepUrgency(null, calm).urgent).toBe(false)
  })
})
