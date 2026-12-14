import { describe, expect, it } from "vitest"
import { partsNoteUrgency, strongestPartsNoteReason } from "./parts-note-urgency"

describe("urgencia de la compra que nace de una nota de pedido (F15)", () => {
  it("equipo detenido es crítica; urgente es alta; sin marca es normal", () => {
    expect(partsNoteUrgency({ equipmentStopped: true, urgent: true })).toEqual({ urgency: "critical", reason: "Equipo detenido" })
    expect(partsNoteUrgency({ equipmentStopped: true, urgent: false })).toEqual({ urgency: "critical", reason: "Equipo detenido" })
    expect(partsNoteUrgency({ equipmentStopped: false, urgent: true })).toEqual({ urgency: "high", reason: "Urgente" })
    expect(partsNoteUrgency({ equipmentStopped: false, urgent: false })).toEqual({ urgency: "normal", reason: null })
  })

  it("varias notas: manda el motivo más grave, y ninguna marca no da motivo", () => {
    expect(strongestPartsNoteReason([])).toBeNull()
    expect(strongestPartsNoteReason([{ equipmentStopped: false, urgent: false }])).toBeNull()
    expect(strongestPartsNoteReason([{ equipmentStopped: false, urgent: true }, { equipmentStopped: false, urgent: false }])).toBe("Urgente")
    expect(strongestPartsNoteReason([{ equipmentStopped: false, urgent: true }, { equipmentStopped: true, urgent: true }])).toBe("Equipo detenido")
  })
})
