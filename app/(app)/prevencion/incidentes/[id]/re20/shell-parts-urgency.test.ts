import { describe, expect, it } from "vitest"
import { hasOverdueNotice } from "@/lib/prevention/incidents"
import { re20MissingSentence, re20NextStepUrgency } from "./shell-parts"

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

describe("IR-14 (F77): «Falta: …» del siguiente paso", () => {
  it("no pasa a minúscula el nombre de quien declara y dice dónde está la casilla", () => {
    const missing = [
      { label: "Casilla de la cláusula, al final de la tarjeta (Prueba Auditoria Testigo Uno)" },
      { label: "Fecha de la firma (Prueba Auditoria Testigo Uno)" },
      { label: "Relato libre (Ana Pérez)" },
    ]
    expect(re20MissingSentence(missing)).toBe(
      "Falta: casilla de la cláusula, al final de la tarjeta (Prueba Auditoria Testigo Uno) y fecha de la firma (Prueba Auditoria Testigo Uno) y 1 más.",
    )
  })

  it("con un solo dato lo nombra sin «y más»", () => {
    expect(re20MissingSentence([{ label: "Nombre de quien declara (Declaración 1)" }])).toBe("Falta: nombre de quien declara (Declaración 1).")
  })
})
