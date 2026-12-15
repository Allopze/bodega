import { describe, expect, it } from "vitest"
import { MANT_APP_PATH, mantAppCorrectionHref, mantAppNotesHref, mantAppOtHref, validNotesParam, validOtParam } from "../app-links"

describe("enlaces a la app del mecánico", () => {
  it("`?ot=` sólo vale con la forma de un id de OT", () => {
    expect(validOtParam("ot-9")).toBe("ot-9")
    expect(validOtParam("3f2c1d6e-8a1b-4c3d-9e0f-1a2b3c4d5e6f")).toBe("3f2c1d6e-8a1b-4c3d-9e0f-1a2b3c4d5e6f")
    for (const bad of ["", "ot 9", "ot/9", "../x", "a".repeat(65), null, undefined, ["ot-1", "ot-2"]]) expect(validOtParam(bad)).toBeNull()
  })

  it("la app abierta en una OT; sin OT válida, la app a secas", () => {
    expect(mantAppOtHref("ot-9")).toBe(`${MANT_APP_PATH}?ot=ot-9`)
    expect(mantAppOtHref(null)).toBe(MANT_APP_PATH)
    expect(mantAppOtHref("ot 9")).toBe(MANT_APP_PATH)
  })

  it("«Crear registro corregido»: el registro que se corrige y, si lo tiene, la OT que daba el trabajo", () => {
    expect(mantAppCorrectionHref("rec-1", "ot-9")).toBe("/m/mantencion?corregir=rec-1&ot=ot-9")
    expect(mantAppCorrectionHref("rec-1", null)).toBe("/m/mantencion?corregir=rec-1")
    expect(mantAppCorrectionHref("rec-1", undefined)).toBe("/m/mantencion?corregir=rec-1")
  })

  it("una OT con forma inválida no se cuela en el enlace, y el registro viaja codificado", () => {
    expect(mantAppCorrectionHref("rec-1", "ot&corregir=otro")).toBe("/m/mantencion?corregir=rec-1")
    expect(mantAppCorrectionHref("a b&c", "ot-9")).toBe("/m/mantencion?corregir=a+b%26c&ot=ot-9")
  })

  it("«Mis notas»: `?notas=1` abre la lista de notas de pedido y sólo con ese valor", () => {
    expect(mantAppNotesHref()).toBe(`${MANT_APP_PATH}?notas=1`)
    expect(validNotesParam("1")).toBe(true)
    for (const bad of ["", "0", "true", "1 ", null, undefined, ["1", "1"]]) expect(validNotesParam(bad)).toBe(false)
  })
})
