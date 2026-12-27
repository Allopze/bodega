import { describe, expect, it } from "vitest"
import { accountNote } from "./labels"

describe("la nota de la cuenta en la ficha", () => {
  it("dice con qué correo entra cuando no es el personal: corregir la ficha no lo cambia", () => {
    expect(accountNote({ accountEmail: "antiguo@correo.test", personalEmail: "nuevo@correo.test" }))
      .toBe("Entra con antiguo@correo.test. Ese correo lo cambia TI.")
    expect(accountNote({ accountEmail: "antiguo@correo.test", personalEmail: null })).toContain("antiguo@correo.test")
  })

  it("no dice nada si es el mismo o si no hay cuenta", () => {
    expect(accountNote({ accountEmail: "Ana@Correo.test", personalEmail: "ana@correo.test" })).toBeNull()
    expect(accountNote({ accountEmail: null, personalEmail: "ana@correo.test" })).toBeNull()
  })
})
