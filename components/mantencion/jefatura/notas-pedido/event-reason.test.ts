import { describe, expect, it } from "vitest"
import { eventReasonText } from "./parts-notes-format"

describe("eventReasonText (F111)", () => {
  it("antepone «Motivo:» a un motivo sin rótulo", () => {
    expect(eventReasonText("Falta confirmar el equipo")).toBe("Motivo: Falta confirmar el equipo")
  })

  it("no repite el rótulo cuando el motivo ya lo trae dentro (cancelación de la solicitud)", () => {
    const returned = "Vuelve a pendiente: se canceló la solicitud REP-1 que la compraba. Motivo: El repuesto no se consigue"
    expect(eventReasonText(returned)).toBe(returned)
    expect(eventReasonText("Motivo: ya lo traía")).toBe("Motivo: ya lo traía")
  })

  it("una palabra parecida no cuenta como rótulo", () => {
    expect(eventReasonText("Sin motivos para seguir esperando")).toBe("Motivo: Sin motivos para seguir esperando")
  })
})
