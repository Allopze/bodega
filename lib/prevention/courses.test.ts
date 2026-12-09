import { describe, expect, it } from "vitest"
import {
  ART16_MIN_MINUTES,
  addMonthsIso,
  evaluateArt16Course,
  evaluateEppTraining,
  formatMinutes,
} from "./courses"

const mod = (startsOn: string, minutes: number, extra: Record<string, unknown> = {}) => ({
  startsOn,
  minutes,
  attended: true,
  ...extra,
})

describe("addMonthsIso", () => {
  it("acota el día al último del mes", () => {
    expect(addMonthsIso("2026-11-30", 3)).toBe("2027-02-28")
    expect(addMonthsIso("2026-01-31", 1)).toBe("2026-02-28")
    expect(addMonthsIso("2026-03-15", 24)).toBe("2028-03-15")
  })
})

describe("evaluateArt16Course", () => {
  it("sin módulos: Sin curso", () => {
    expect(evaluateArt16Course([], "2026-12-09").status).toBe("sin_curso")
  })

  it("8 h en un día: vigente y vence 2 años después", () => {
    const result = evaluateArt16Course([mod("2026-11-02", ART16_MIN_MINUTES)], "2026-12-09")
    expect(result.status).toBe("vigente")
    expect(result.expiresOn).toBe("2028-11-02")
    expect(result.completedOn).toBe("2026-11-02")
  })

  it("7 h 59 min no completan el curso", () => {
    const result = evaluateArt16Course([mod("2026-12-01", 479)], "2026-12-09")
    expect(result.status).toBe("en_curso")
    expect(result.missingMinutes).toBe(1)
  })

  it("suma módulos dentro de 3 meses y la vigencia corre desde el último", () => {
    const result = evaluateArt16Course([mod("2026-09-01", 240), mod("2026-11-30", 240)], "2026-12-09")
    expect(result.status).toBe("vigente")
    expect(result.expiresOn).toBe("2028-11-30")
  })

  it("el tercer mes es inclusive; un día más ya no suma (módulos desde el 01-11-2026)", () => {
    expect(evaluateArt16Course([mod("2026-11-01", 240), mod("2027-02-01", 240)], "2027-03-01").status).toBe("vigente")
    const late = evaluateArt16Course([mod("2026-11-01", 240), mod("2027-02-02", 240)], "2027-06-01")
    expect(late.status).toBe("no_completado_a_tiempo")
    expect(late.totalMinutes).toBe(240)
  })

  it("antes del 01-11-2026 no se aplica la ventana de 3 meses y se rotula «Verificar»", () => {
    const old = evaluateArt16Course([mod("2026-06-01", 240)], "2026-12-09")
    expect(old.status).toBe("en_curso")
    expect(old.windowEndsOn).toBeNull()
    expect(old.verifyWindow).toBe(true)
    const joined = evaluateArt16Course([mod("2026-06-01", 240), mod("2026-09-15", 240)], "2026-12-09")
    expect(joined.status).toBe("vigente")
    expect(joined.verifyWindow).toBe(true)
    expect(evaluateArt16Course([mod("2026-11-01", 240)], "2026-12-09").verifyWindow).toBe(false)
  })

  it("dentro de la ventana está En curso, fuera No completado a tiempo", () => {
    expect(evaluateArt16Course([mod("2026-11-01", 240)], "2026-12-09").status).toBe("en_curso")
    const expired = evaluateArt16Course([mod("2026-11-01", 240)], "2027-02-02")
    expect(expired.status).toBe("no_completado_a_tiempo")
    expect(expired.windowEndsOn).toBe("2027-02-01")
  })

  it("alerta a 60 días: por vencer, y vencido al día siguiente", () => {
    const base = [mod("2024-12-09", ART16_MIN_MINUTES)] // vence 2026-12-09
    expect(evaluateArt16Course(base, "2026-10-09").status).toBe("vigente") // faltan 61 días
    expect(evaluateArt16Course(base, "2026-10-10").status).toBe("por_vencer") // faltan 60 días
    expect(evaluateArt16Course(base, "2026-12-09").status).toBe("por_vencer")
    expect(evaluateArt16Course(base, "2026-12-10").status).toBe("vencido")
  })

  it("curso previo acreditado vale desde su fecha si es del 01-02-2025 en adelante y dura 8 h o más", () => {
    const result = evaluateArt16Course([mod("2025-03-10", ART16_MIN_MINUTES, { isPriorRecord: true })], "2026-12-09")
    expect(result.status).toBe("vigente")
    expect(result.isPriorRecord).toBe(true)
    expect(result.expiresOn).toBe("2027-03-10")
    expect(evaluateArt16Course([mod("2025-03-10", ART16_MIN_MINUTES, { isPriorRecord: true })], "2027-03-11").status).toBe("vencido")
  })

  it("curso previo de menos de 8 h o anterior al 01-02-2025 no equivale al curso completo", () => {
    const short = evaluateArt16Course([mod("2025-03-10", 120, { isPriorRecord: true })], "2026-12-09")
    expect(short.isPriorRecord).toBe(false)
    expect(short.status).not.toBe("vigente")
    const old = evaluateArt16Course([mod("2025-01-31", ART16_MIN_MINUTES, { isPriorRecord: true })], "2026-12-09")
    expect(old.isPriorRecord).toBe(false)
    expect(evaluateArt16Course([mod("2025-02-01", ART16_MIN_MINUTES, { isPriorRecord: true })], "2026-11-30").status).toBe("vigente")
  })

  it("módulo reprobado o sin asistencia no suma", () => {
    expect(evaluateArt16Course([mod("2026-12-01", 480, { evaluationResult: "reprobado" })], "2026-12-09").status).toBe("sin_curso")
    expect(evaluateArt16Course([{ startsOn: "2026-12-01", minutes: 480, attended: false }], "2026-12-09").status).toBe("sin_curso")
  })

  it("un curso nuevo completo reemplaza al vencido", () => {
    const result = evaluateArt16Course([mod("2020-01-10", 480), mod("2026-10-01", 480)], "2026-12-09")
    expect(result.status).toBe("vigente")
    expect(result.expiresOn).toBe("2028-10-01")
  })

  it("un ciclo nuevo en curso no oculta el curso vigente anterior", () => {
    const result = evaluateArt16Course([mod("2026-02-10", 480), mod("2026-12-01", 120)], "2026-12-09")
    expect(result.status).toBe("vigente")
  })
})

describe("evaluateEppTraining", () => {
  it("pide 1 h como mínimo y refuerzo anual", () => {
    expect(evaluateEppTraining([], "2026-12-09").status).toBe("sin_capacitacion")
    expect(evaluateEppTraining([{ startsOn: "2026-05-01", minutes: 45, attended: true }], "2026-12-09").status).toBe("sin_capacitacion")
    expect(evaluateEppTraining([{ startsOn: "2026-05-01", minutes: 60, attended: true }], "2026-12-09").status).toBe("vigente")
    const stale = evaluateEppTraining([{ startsOn: "2025-05-01", minutes: 90, attended: true }], "2026-12-09")
    expect(stale.status).toBe("refuerzo_pendiente")
    expect(stale.refreshDueOn).toBe("2026-05-01")
  })
})

describe("formatMinutes", () => {
  it("muestra horas y minutos", () => {
    expect(formatMinutes(30)).toBe("30 min")
    expect(formatMinutes(480)).toBe("8 h")
    expect(formatMinutes(510)).toBe("8 h 30 min")
  })
})
