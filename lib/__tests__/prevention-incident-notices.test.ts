import { describe, expect, it } from "vitest"
import {
  IMMEDIATE_NOTICE_ESCALATION_MINUTES,
  formatElapsed,
  hasOverdueNotice,
  incidentNextAction,
  noticeTimingLabel,
  suspensionLabel,
} from "@/lib/prevention/incidents"

const KNOWN = "2026-11-24T13:32:00.000Z"
const knownMs = Date.parse(KNOWN)
const min = (n: number) => n * 60_000

describe("avisos inmediatos a la DT y la SEREMI (INC-22)", () => {
  it("un aviso inmediato pendiente cuenta el tiempo transcurrido y no se marca atrasado", () => {
    const lane = { notificationType: "fatal_dt", status: "pending", deadlineAt: null, sentAt: null }
    expect(noticeTimingLabel(lane, KNOWN, knownMs + min(12))).toEqual({
      text: "Inmediato · han pasado 12 min desde que se conoció", tone: "pending",
    })
    expect(hasOverdueNotice([lane], knownMs + min(12))).toBe(false)
    // Aun pasada la hora, sólo el servidor lo escala (status overdue); el reloj solo no lo marca.
    expect(hasOverdueNotice([lane], knownMs + min(IMMEDIATE_NOTICE_ESCALATION_MINUTES + 30))).toBe(false)
  })

  it("un aviso inmediato escalado por el servidor sí cuenta como atrasado", () => {
    expect(hasOverdueNotice([{ notificationType: "fatal_seremi", status: "overdue", deadlineAt: null }], knownMs + min(90))).toBe(true)
  })

  it("un aviso hecho a los 38 minutos dice cuánto tardó, no «fuera de plazo»", () => {
    const lane = { notificationType: "fatal_dt", status: "sent", deadlineAt: KNOWN, sentAt: new Date(knownMs + min(38)).toISOString() }
    expect(noticeTimingLabel(lane, KNOWN, knownMs + min(300))).toEqual({
      text: "Avisado a los 38 min de conocerse el evento", tone: "ok",
    })
    expect(hasOverdueNotice([lane], knownMs + min(300))).toBe(false)
  })

  it("la DIAT conserva su plazo legal de 24 h", () => {
    const deadlineAt = new Date(knownMs + 24 * 3_600_000).toISOString()
    const lane = { notificationType: "diat", status: "pending", deadlineAt, sentAt: null }
    expect(noticeTimingLabel(lane, KNOWN, knownMs + min(60)).tone).toBe("pending")
    expect(noticeTimingLabel(lane, KNOWN, knownMs + 25 * 3_600_000)).toEqual({ text: "Vencida hace 1 h", tone: "late" })
    expect(hasOverdueNotice([lane], knownMs + 25 * 3_600_000)).toBe(true)
  })

  it("el aviso al mandante no tiene plazo legal", () => {
    expect(noticeTimingLabel({ notificationType: "mandante", status: "pending" }, KNOWN, knownMs + min(5000)).text).toBe("Sin plazo legal")
  })
})

describe("qué falta en la bandeja (INC-14)", () => {
  const base = { status: "triage", eventType: "work_accident", isFatalOrSerious: true, operationsSuspended: true, knownAt: KNOWN }
  const diat = { notificationType: "diat", status: "pending", deadlineAt: new Date(knownMs + 24 * 3_600_000).toISOString(), sentAt: null }

  it("lo primero es avisar a la autoridad, con el tiempo que lleva", () => {
    const lanes = [diat, { notificationType: "fatal_dt", status: "pending" }, { notificationType: "fatal_seremi", status: "pending" }]
    expect(incidentNextAction({ ...base, lanes }, knownMs + min(20))).toEqual({
      action: "Avisar a la Inspección del Trabajo y a la SEREMI de Salud", urgent: true, detail: "Han pasado 20 min desde que se conoció",
    })
  })

  it("con uno solo de los avisos hecho, nombra el que falta", () => {
    const lanes = [{ notificationType: "fatal_dt", status: "sent" }, { notificationType: "fatal_seremi", status: "pending" }]
    expect(incidentNextAction({ ...base, lanes }, knownMs + min(20)).action).toBe("Avisar a la SEREMI de Salud")
  })

  it("hechos los avisos, sigue la DIAT y después el paso del flujo", () => {
    const sent = [{ notificationType: "fatal_dt", status: "sent" }, { notificationType: "fatal_seremi", status: "sent" }]
    expect(incidentNextAction({ ...base, lanes: [...sent, diat] }, knownMs + min(60)).action).toBe("Presentar la DIAT")
    expect(incidentNextAction({ ...base, lanes: [...sent, { ...diat, status: "sent" }] }, knownMs + min(60)).action).toBe("Pasar a medidas inmediatas")
  })

  it("el evento cerrado no tiene nada pendiente", () => {
    expect(incidentNextAction({ ...base, status: "closed", lanes: [] }, knownMs).action).toBeNull()
  })
})

describe("suspensión (INC-23)", () => {
  const format = (value: string) => `<${value}>`
  it("muestra desde cuándo y quién la ordenó", () => {
    expect(suspensionLabel({ suspendedAt: "2026-11-24T13:25:00.000Z", suspendedByName: "Jefa de faena" }, format))
      .toBe("Operación suspendida: desde <2026-11-24T13:25:00.000Z> · ordenada por Jefa de faena")
  })
  it("datos anteriores sin hora: no inventa", () => {
    expect(suspensionLabel({ suspendedAt: null, suspendedByName: null }, format)).toBe("Operación suspendida: hora no registrada")
  })
})

describe("formatElapsed", () => {
  it("usa minutos, horas y días", () => {
    expect(formatElapsed(min(38))).toBe("38 min")
    expect(formatElapsed(min(125))).toBe("2 h 5 min")
    expect(formatElapsed(min(60))).toBe("1 h")
    expect(formatElapsed(3 * 24 * 3_600_000)).toBe("3 días")
  })
})
