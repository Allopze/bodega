import { describe, expect, it } from "vitest"
import { integrationSummary } from "./integration-summary"

const TEXTS = {
  active: "Se actualiza cada mañana hacia las 06:00.",
  disabled: "Actualización diaria desactivada: cuando la actives se actualizará cada mañana hacia las 06:00.",
}

describe("resumen de una integración (UIUX-210)", () => {
  it("sólo promete la actualización diaria cuando está activada y con credenciales", () => {
    expect(integrationSummary({ hasCredentials: true, syncEnabled: true }, TEXTS)).toBe(TEXTS.active)
  })

  it("desactivada dice que está desactivada, no que se actualiza cada mañana", () => {
    const text = integrationSummary({ hasCredentials: true, syncEnabled: false }, TEXTS)
    expect(text).toBe(TEXTS.disabled)
    expect(text).toMatch(/desactivada/)
  })

  it("sin credenciales lo dice, aunque la actualización esté activada", () => {
    expect(integrationSummary({ hasCredentials: false, syncEnabled: true }, TEXTS)).toBe("Sin credenciales: no se actualiza.")
    expect(integrationSummary({ hasCredentials: false, syncEnabled: false }, TEXTS)).toBe("Sin credenciales: no se actualiza.")
  })
})
