import { describe, expect, it } from "vitest"
import { equipmentText } from "./format"

describe("equipmentText", () => {
  it("código primero y patente después", () => {
    expect(equipmentText("KA-1", "AAAA-01")).toBe("KA-1 · AAAA-01")
  })

  it("no repite la patente cuando es igual al código", () => {
    expect(equipmentText("AAAA-01", "AAAA-01")).toBe("AAAA-01")
  })

  it("sin código, la patente sola; sin patente, el código solo", () => {
    expect(equipmentText(null, "AAAA-01")).toBe("AAAA-01")
    expect(equipmentText("", "AAAA-01")).toBe("AAAA-01")
    expect(equipmentText("KA-1", "")).toBe("KA-1")
    expect(equipmentText("KA-1", null)).toBe("KA-1")
  })
})
