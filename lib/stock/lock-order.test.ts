import { describe, expect, it } from "vitest"
import { compareLockKeys, sortLockKeys } from "./lock-order"

describe("orden global de bloqueo de filas de stock (ADR 0001, NP-3)", () => {
  it("ordena en unidades de código, igual que COLLATE \"C\" en Postgres", () => {
    // En C: «-» (0x2d) < «1» (0x31) < «A» (0x41) < «_» (0x5f) < «a» (0x61). Un collation como en_US ignora «-» y «_».
    expect(sortLockKeys(["b", "A", "_x", "-y", "a", "1", "A"])).toEqual(["-y", "1", "A", "_x", "a", "b"])
  })

  it("el comparador es antisimétrico y no depende de la configuración regional", () => {
    expect(compareLockKeys("a", "B")).toBe(1)
    expect(compareLockKeys("B", "a")).toBe(-1)
    expect(compareLockKeys("x", "x")).toBe(0)
  })
})
