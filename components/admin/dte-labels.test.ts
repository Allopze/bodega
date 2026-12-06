import { describe, expect, it } from "vitest"
import { parseDteFailure } from "./dte-labels"

describe("causa legible de una corrida DTE (UIUX-33)", () => {
  it("convierte el código en causa y acción, y guarda el código aparte", () => {
    const parsed = parseDteFailure("DTE_TIMEOUT: El portal DTE no respondió dentro del tiempo esperado.")
    expect(parsed?.code).toBe("DTE_TIMEOUT")
    expect(parsed?.label.summary).toContain("El portal DTE no respondió a tiempo.")
    expect(parsed?.label.action).toContain("Vuelve a intentar")
  })
  it("explica la conciliación pendiente sin el prefijo técnico", () => {
    const parsed = parseDteFailure("DTE_RECONCILIATION_PENDING: 2 vínculos con diferencia de monto")
    expect(parsed?.label.summary).toContain("La conciliación del período quedó pendiente.")
    expect(parsed?.label.summary).not.toContain("DTE_RECONCILIATION_PENDING")
  })
  it("deja intacto un motivo ya redactado en español", () => {
    expect(parseDteFailure("La ingesta falló antes de ejecutar la conciliación."))
      .toEqual({ code: null, label: { summary: "La ingesta falló antes de ejecutar la conciliación.", action: "" } })
  })
  it("no imprime un código desconocido cuando hay detalle legible", () => {
    expect(parseDteFailure("DTE_NUEVO_CODIGO: El portal cambió de versión.")?.label.summary)
      .toBe("El portal cambió de versión.")
  })
  it("no inventa texto cuando no hay error", () => {
    expect(parseDteFailure(null)).toBeNull()
  })
})
