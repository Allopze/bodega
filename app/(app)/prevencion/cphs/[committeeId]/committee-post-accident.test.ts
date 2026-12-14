import { describe, expect, it } from "vitest"
import {
  buildPostAccidentPayload,
  MEETING_PART_MAX,
  PAM,
  postAccidentIssue,
  postAccidentPrefill,
  postAccidentToastLine,
  readPostAccident,
} from "./committee-post-accident"

describe("«Registrar también como reunión post accidente» (IR-10)", () => {
  it("al marcarla precarga la fecha del acta, las causas desde el acta y las medidas desde los acuerdos", () => {
    const prefill = postAccidentPrefill({
      heldAt: "2026-12-10T10:30",
      minutes: "  Se revisó el accidente y se acordó reforzar el resguardo.  ",
      agreementActions: ["Instalar resguardo fijo", " ", "Revisarlo cada turno"],
    })
    expect(prefill).toEqual({
      [PAM.enabled]: "1",
      [PAM.date]: "2026-12-10",
      [PAM.causes]: "Se revisó el accidente y se acordó reforzar el resguardo.",
      [PAM.measures]: "Instalar resguardo fijo; Revisarlo cada turno",
    })
  })

  it("respeta el tope de 620 caracteres de cada parte del expediente", () => {
    const prefill = postAccidentPrefill({ heldAt: "", minutes: "x".repeat(2000), agreementActions: ["y".repeat(2000)] })
    expect(prefill[PAM.causes]).toHaveLength(MEETING_PART_MAX)
    expect(prefill[PAM.measures]).toHaveLength(MEETING_PART_MAX)
    expect(prefill[PAM.date]).toBe("")
  })

  it("dice qué falta, con nombre, mientras la casilla esté marcada, y nada si no se pidió", () => {
    expect(postAccidentIssue({})).toBeNull()
    const extras = { ...postAccidentPrefill({ heldAt: "2026-12-10T10:30", minutes: "Acta", agreementActions: [] }) }
    expect(postAccidentIssue(extras)).toBe("Falta las nuevas medidas, la reinstrucción de la persona: complétalo o desmarca «Registrar también como reunión post accidente».")
    expect(postAccidentIssue({ ...extras, [PAM.measures]: "Medida", [PAM.reinstruction]: "Reinstruida" })).toBeNull()
  })

  it("arma el envío sólo si se pidió, con los textos recortados", () => {
    expect(buildPostAccidentPayload({})).toBeNull()
    expect(buildPostAccidentPayload({
      [PAM.enabled]: "1", [PAM.date]: "2026-12-24", [PAM.causes]: " causas ", [PAM.measures]: " medidas ", [PAM.reinstruction]: " reinstrucción ",
    })).toEqual({ reintegrationDate: "2026-12-24", causesReviewed: "causas", newMeasures: "medidas", reinstruction: "reinstrucción" })
  })

  it("lee el resultado de la acción sin confiar en su forma y nunca promete lo que no quedó registrado", () => {
    expect(readPostAccident(undefined)).toBeNull()
    expect(readPostAccident({ postAccident: null })).toBeNull()
    expect(readPostAccident({ postAccident: { recorded: true } })).toEqual({ recorded: true })
    expect(readPostAccident({ postAccident: { recorded: "sí", message: 3 } })).toEqual({ recorded: false })

    expect(postAccidentToastLine(null)).toBeUndefined()
    expect(postAccidentToastLine({ recorded: true })).toBe("También quedó registrada la reunión post accidente en el expediente.")
    expect(postAccidentToastLine({ recorded: false, message: "El incidente está cerrado." })).toBe(
      "El acta quedó cerrada, pero la reunión post accidente no se registró: El incidente está cerrado. Regístrala desde la etapa 7 del expediente.",
    )
  })
})
