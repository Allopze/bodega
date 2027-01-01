import { describe, expect, it } from "vitest"
import { fuelPendingText } from "./summary-text"

describe("Resumen de la ficha: textos", () => {
  it("lo pendiente de combustible con la definición del Panel operacional: cargas y pedidos por decidir, casos aparte", () => {
    expect(fuelPendingText({ carga: 0, caso: 0, pedido: 0 })).toBe("nada pendiente")
    expect(fuelPendingText({ carga: 2, caso: 0, pedido: 1 })).toBe("3 por decidir")
    expect(fuelPendingText({ carga: 0, caso: 1, pedido: 0 })).toBe("1 caso en seguimiento")
    expect(fuelPendingText({ carga: 1, caso: 14, pedido: 0 })).toBe("1 por decidir · 14 casos en seguimiento")
  })
})
