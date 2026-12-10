import { describe, expect, it } from "vitest"
import { isImmediateMeasureChecked, toggleImmediateMeasure } from "./immediate-measures"

describe("casillas rápidas de medidas inmediatas (FR-25)", () => {
  it("marcar escribe la frase y cumple el mínimo de 10 caracteres sin tipear", () => {
    const text = toggleImmediateMeasure("", "first_aid", true)
    expect(text.length).toBeGreaterThanOrEqual(10)
    expect(isImmediateMeasureChecked(text, "first_aid")).toBe(true)
  })
  it("agrega a lo ya escrito sin duplicar y desmarcar quita sólo su frase", () => {
    let text = toggleImmediateMeasure("Se avisó al jefe de turno.", "isolated", true)
    text = toggleImmediateMeasure(text, "isolated", true)
    expect(text).toBe("Se avisó al jefe de turno. Área aislada.")
    text = toggleImmediateMeasure(text, "equipment_stopped", true)
    text = toggleImmediateMeasure(text, "isolated", false)
    expect(text).toBe("Se avisó al jefe de turno. Equipo detenido.")
    expect(isImmediateMeasureChecked(text, "isolated")).toBe(false)
  })
})
