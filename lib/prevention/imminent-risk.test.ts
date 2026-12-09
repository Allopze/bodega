import { describe, expect, it } from "vitest"
import {
  assessInterruptionTime,
  assessNoticeTime,
  assessResumeAuthorization,
  buildImminentRiskCapaFinding,
  buildImminentRiskTriggerDescription,
  imminentRiskStatus,
  IMMINENT_RISK_STOP_NOTICE,
} from "./imminent-risk"

const NOW = new Date("2026-12-09T15:00:00.000Z")

describe("assessInterruptionTime", () => {
  it("acepta el presente y una holgura de reloj de 5 minutos, no más", () => {
    expect(assessInterruptionTime("2026-12-09T14:59:00.000Z", NOW)).toBeNull()
    expect(assessInterruptionTime("2026-12-09T15:04:00.000Z", NOW)).toBeNull()
    expect(assessInterruptionTime("2026-12-09T15:30:00.000Z", NOW)).toMatch(/futuro/)
  })
  it("rechaza una hora que no se puede leer", () => {
    expect(assessInterruptionTime("mañana", NOW)).toMatch(/no es válida/)
  })
})

describe("assessResumeAuthorization", () => {
  const base = { interruptedAt: "2026-12-09T10:00:00.000Z", resumedAt: "2026-12-09T14:00:00.000Z" }
  it("exige 10 caracteres de autorización", () => {
    expect(assessResumeAuthorization({ ...base, authorization: "corto" })).toMatch(/mínimo 10/)
    expect(assessResumeAuthorization({ ...base, authorization: "          " })).toMatch(/mínimo 10/)
    expect(assessResumeAuthorization({ ...base, authorization: "Talud estabilizado" })).toBeNull()
  })
  it("no deja reanudar antes de la interrupción", () => {
    expect(assessResumeAuthorization({ authorization: "Talud estabilizado", interruptedAt: base.resumedAt, resumedAt: base.interruptedAt })).toMatch(/anterior/)
  })
})

describe("assessNoticeTime", () => {
  it("el aviso va entre la interrupción y ahora", () => {
    const interruptedAt = "2026-12-09T10:00:00.000Z"
    expect(assessNoticeTime({ at: "2026-12-09T11:00:00.000Z", interruptedAt }, NOW)).toBeNull()
    expect(assessNoticeTime({ at: "2026-12-09T09:00:00.000Z", interruptedAt }, NOW)).toMatch(/anterior/)
    expect(assessNoticeTime({ at: "2026-12-09T16:00:00.000Z", interruptedAt }, NOW)).toMatch(/futuro/)
  })
})

describe("estado y textos", () => {
  it("un evento sin reanudación está abierto", () => {
    expect(imminentRiskStatus({ resumedAt: null })).toBe("abierto")
    expect(imminentRiskStatus({ resumedAt: "2026-12-09T14:00:00.000Z" })).toBe("reanudado")
  })
  it("el aviso de arriba es el que pide el encargo", () => {
    expect(IMMINENT_RISK_STOP_NOTICE).toBe("Detén la labor y aléjate del peligro. Avisa a tu jefatura y a Prevención.")
  })
  it("la descripción del disparador y el hallazgo de la CAPA nombran el peligro, la labor y el lugar", () => {
    expect(buildImminentRiskTriggerDescription({ hazard: " Talud inestable ", location: "Patio norte" })).toContain("en Patio norte: Talud inestable")
    expect(buildImminentRiskCapaFinding({ hazard: "Talud inestable", task: "Carga", location: null })).toBe("Riesgo grave e inminente: Talud inestable. Labor: Carga")
  })
})
