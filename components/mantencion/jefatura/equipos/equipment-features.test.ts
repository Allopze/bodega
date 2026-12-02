import { describe, expect, it } from "vitest"
import { featuresUsedBy } from "./equipment-features"

/** Sólo importa la forma que lee `featuresUsedBy`: grupos con puntos y su condición (`requires`). */
const snapshot = (groups: Array<{ name: string; items: Array<{ key: string; name: string; applies: boolean[]; requires?: string[] }> }>) => ({ groups })

describe("featuresUsedBy: las casillas de la ficha son las que usa la pauta", () => {
  it("reúne las características de todas las condiciones, sin repetir y en el orden del catálogo", () => {
    expect(featuresUsedBy(snapshot([
      { name: "Motor", items: [
        { key: "a", name: "A", applies: [true], requires: ["gas", "ampliroll"] },
        { key: "b", name: "B", applies: [true] },
      ] },
      { name: "Equipo", items: [{ key: "c", name: "C", applies: [true], requires: ["ampliroll"] }] },
    ]))).toEqual(["ampliroll", "gas"])
  })

  it("una pauta sin condiciones, o un snapshot anterior a 2026-12 sin `requires`, no usa ninguna", () => {
    expect(featuresUsedBy(snapshot([{ name: "Motor", items: [{ key: "a", name: "A", applies: [true] }] }]))).toEqual([])
    expect(featuresUsedBy(snapshot([]))).toEqual([])
  })
})
