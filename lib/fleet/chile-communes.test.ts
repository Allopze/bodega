import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const { listChileCommunes } = await import("./chile-communes")

describe("comunas que se sugieren", () => {
  const communes = listChileCommunes()

  it("son nombres distintos, no vacíos y en orden alfabético del español", () => {
    expect(communes.length).toBeGreaterThan(300)
    expect(new Set(communes).size).toBe(communes.length)
    expect(communes.every((name) => name.trim() === name && name !== "")).toBe(true)
    expect(communes).toEqual([...communes].sort((a, b) => a.localeCompare(b, "es")))
    // La Ñ va después de la N, no al final del abecedario.
    expect(communes.indexOf("Ñuñoa")).toBeGreaterThan(communes.indexOf("Nueva Imperial"))
    expect(communes.indexOf("Ñuñoa")).toBeLessThan(communes.indexOf("Olivar"))
  })

  it("llevan el nombre oficial con tilde donde la fuente lo traía sin ella", () => {
    expect(communes).toEqual(expect.arrayContaining(["Cabrero", "Aysén", "Chillán", "Los Ángeles", "Río Bueno", "San José de Maipo", "O'Higgins", "Concepción"]))
    for (const sinTilde of ["Aisen", "Chillan", "Los Angeles", "Rio Bueno", "San Jose de Maipo", "O Higgins"]) {
      expect(communes).not.toContain(sinTilde)
    }
  })
})
