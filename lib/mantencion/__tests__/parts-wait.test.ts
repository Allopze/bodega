import { describe, expect, it } from "vitest"
import { PARTS_WAIT_RANK, PARTS_WAIT_STAGES, partsWaitText } from "@/lib/mantencion/parts-wait"

describe("partsWaitText (M4)", () => {
  const today = "2026-12-14"

  it("«Pedido hace 6 días» mientras nada se compra; «En compra · pedido …» con la orden de compra; «Llegó una parte · pedido …» con una recepción parcial", () => {
    expect(partsWaitText({ stage: "pedido", since: "2026-12-08" }, today)).toBe("Pedido hace 6 días")
    expect(partsWaitText({ stage: "en_compra", since: "2026-12-08" }, today)).toBe("En compra · pedido hace 6 días")
    expect(partsWaitText({ stage: "llego_parte", since: "2026-12-08" }, today)).toBe("Llegó una parte · pedido hace 6 días")
  })

  it("hoy y ayer se dicen con palabras; un reloj adelantado no deja «hace -1 días»", () => {
    expect(partsWaitText({ stage: "pedido", since: "2026-12-14" }, today)).toBe("Pedido hoy")
    expect(partsWaitText({ stage: "en_compra", since: "2026-12-13" }, today)).toBe("En compra · pedido ayer")
    expect(partsWaitText({ stage: "pedido", since: "2026-12-16" }, today)).toBe("Pedido hoy")
  })

  it("las etapas van de menos a más avanzada: el SQL toma el mínimo", () => {
    expect(PARTS_WAIT_STAGES.map((stage) => PARTS_WAIT_RANK[stage])).toEqual([1, 2, 3])
  })
})
