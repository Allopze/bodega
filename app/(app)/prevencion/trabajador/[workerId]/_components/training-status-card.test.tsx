import { describe, expect, it } from "vitest"
import { art16Sentence } from "./training-status-card"
import type { Art16Evaluation } from "@/lib/prevention/courses"

const base: Art16Evaluation = {
  status: "sin_curso",
  totalMinutes: 0,
  startedOn: null,
  completedOn: null,
  expiresOn: null,
  windowEndsOn: null,
  daysToExpire: null,
  missingMinutes: 480,
  isPriorRecord: false,
}

describe("art16Sentence", () => {
  it("dice qué falta en cada estado, con fechas en formato de la app", () => {
    expect(art16Sentence(base)).toMatch(/No hay sesiones/)
    expect(art16Sentence({ ...base, status: "vigente", completedOn: "2026-11-02", expiresOn: "2028-11-02" })).toBe("Completado el 02-11-2026; vale hasta el 02-11-2028.")
    expect(art16Sentence({ ...base, status: "vigente", isPriorRecord: true, completedOn: "2025-03-10", expiresOn: "2027-03-10" })).toContain("Curso previo acreditado")
    expect(art16Sentence({ ...base, status: "por_vencer", expiresOn: "2027-01-05" })).toContain("Vence el 05-01-2027")
    expect(art16Sentence({ ...base, status: "vencido", expiresOn: "2026-01-05" })).toContain("Venció el 05-01-2026")
    expect(art16Sentence({ ...base, status: "en_curso", totalMinutes: 240, missingMinutes: 240, windowEndsOn: "2027-02-28" })).toBe("Lleva 4 h de 8 h; faltan 4 h y los módulos deben cerrarse antes del 28-02-2027.")
    expect(art16Sentence({ ...base, status: "no_completado_a_tiempo", totalMinutes: 240 })).toContain("empezar el curso de nuevo")
  })

  it("un ciclo sin plazo (anterior a la regla de 3 meses) no inventa una fecha", () => {
    const text = art16Sentence({ ...base, status: "en_curso", totalMinutes: 240, missingMinutes: 240, windowEndsOn: null, verifyWindow: true })
    expect(text).toContain("El plazo de 3 meses no se aplicó")
    expect(text).not.toContain("—")
  })

  it("una fecha que falta se dice con palabras, nunca con un guion", () => {
    expect(art16Sentence({ ...base, status: "vigente", completedOn: null, expiresOn: null })).not.toContain("—")
  })
})
