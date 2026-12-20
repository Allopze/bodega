import { describe, expect, it } from "vitest"
import { formatWorkOrderFolio, otLabel } from "../work-order-states"

describe("otLabel: cómo se nombra una OT en un texto", () => {
  it("un folio que ya trae «OT-» va tal cual, sin repetir «OT»", () => {
    expect(otLabel(formatWorkOrderFolio("BIO", 1))).toBe("OT-BIO-0001")
    expect(otLabel("ot-bio-0002")).toBe("ot-bio-0002")
  })

  it("un folio histórico sin prefijo se nombra «OT …»", () => {
    expect(otLabel("0001")).toBe("OT 0001")
    expect(otLabel("M-0042")).toBe("OT M-0042")
  })

  it("no confunde un folio que sólo empieza con las letras «OT»", () => {
    expect(otLabel("OTRO-1")).toBe("OT OTRO-1")
  })
})
