import { describe, expect, it } from "vitest"
import { stateChanges } from "./state-diff"

describe("diff del log de auditoría (UIUX-68)", () => {
  it("muestra qué cambió con antes y después", () => {
    expect(stateChanges(
      JSON.stringify({ estado: "abierto", prioridad: "normal" }),
      JSON.stringify({ estado: "resuelto", prioridad: "normal" }),
    )).toEqual([{ field: "estado", before: "abierto", after: "resuelto" }])
  })
  it("no inventa un cambio cuando los dos estados son iguales", () => {
    expect(stateChanges(JSON.stringify({ a: 1 }), JSON.stringify({ a: 1 }))).toEqual([])
  })
  it("dice «—» para un valor que no existía y lista arreglos legibles", () => {
    expect(stateChanges(null, JSON.stringify({ tags: ["uno", "dos"] })))
      .toEqual([{ field: "tags", before: "—", after: "uno, dos" }])
  })
  it("no rompe con un estado que no es JSON", () => {
    expect(stateChanges("no-json", JSON.stringify({ x: 1 })))
      .toEqual([
        { field: "valor", before: "no-json", after: "—" },
        { field: "x", before: "—", after: "1" },
      ])
  })
  it("ordena los campos para que dos eventos iguales se lean igual", () => {
    expect(stateChanges(JSON.stringify({ b: 1, a: 1 }), JSON.stringify({ b: 2, a: 2 })).map((c) => c.field))
      .toEqual(["a", "b"])
  })
})
