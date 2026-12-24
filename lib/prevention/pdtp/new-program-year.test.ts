import { describe, expect, it } from "vitest"
import { listUnactivatedPdtpPrograms, nextFreePdtpYear, pdtpProgramOfYear, replaceablePdtpProgramOfYear, resolveNewPdtpProgramYear } from "./new-program-year"

/** Un activo o cerrado rigió alguna vez; el resto, salvo que se diga, nunca. */
const program = (year: number, status: string, version = 1, activatedAt: string | null = status === "active" || status === "closed" ? `${year}-01-05T12:00:00.000Z` : null) =>
  ({ year, version, status, activatedAt })

describe("resolveNewPdtpProgramYear", () => {
  it("con 2026, 2027 y 2028 en borrador se queda en 2026: no propone 2029 (producción, 2026-12-23)", () => {
    const programs = [program(2028, "draft"), program(2027, "draft"), program(2026, "draft")]
    expect(resolveNewPdtpProgramYear(programs, { requestedYear: null, currentYear: 2026 })).toEqual({ year: 2026, notice: null })
  })

  it("avanza sobre los años vigentes o cerrados y explica el salto", () => {
    expect(resolveNewPdtpProgramYear([program(2026, "active")], { requestedYear: null, currentYear: 2026 }))
      .toEqual({ year: 2027, notice: "El año 2026 ya tiene programa. Se propone 2027." })
    expect(resolveNewPdtpProgramYear([program(2026, "closed"), program(2027, "active"), program(2028, "active")], { requestedYear: null, currentYear: 2026 }))
      .toEqual({ year: 2029, notice: "Los años 2026, 2027 y 2028 ya tienen programa. Se propone 2029." })
  })

  it("se detiene en el primer programa sin activar que encuentra, sin proponer crear ahí", () => {
    expect(resolveNewPdtpProgramYear([program(2026, "active"), program(2027, "in_review")], { requestedYear: null, currentYear: 2026 }))
      .toEqual({ year: 2027, notice: "El año 2026 ya tiene programa." })
  })

  it("respeta el año pedido si está libre, aunque haya borradores de otros años", () => {
    expect(resolveNewPdtpProgramYear([program(2026, "draft")], { requestedYear: 2030, currentYear: 2026 })).toEqual({ year: 2030, notice: null })
  })

  it("una revisión v2 en borrador no convierte en pendiente a un año cuya v1 sigue activa", () => {
    const programs = [program(2026, "active", 1), program(2026, "draft", 2)]
    expect(pdtpProgramOfYear(programs, 2026)).toMatchObject({ version: 1, status: "active" })
    expect(resolveNewPdtpProgramYear(programs, { requestedYear: null, currentYear: 2026 }).year).toBe(2027)
    expect(listUnactivatedPdtpPrograms(programs, 2026)).toEqual([])
  })
})

describe("un programa archivado sin haber regido no ocupa su año", () => {
  it("el año queda libre y el nuevo sabe a cuál reemplaza", () => {
    const programs = [program(2027, "archived", 1), program(2027, "archived", 2)]
    expect(pdtpProgramOfYear(programs, 2027)).toBeNull()
    expect(replaceablePdtpProgramOfYear(programs, 2027)).toMatchObject({ version: 2 })
    expect(nextFreePdtpYear(programs, 2027)).toBe(2027)
    expect(resolveNewPdtpProgramYear(programs, { requestedYear: 2027, currentYear: 2026 })).toEqual({ year: 2027, notice: null })
  })

  it("uno archivado después de regir lo sigue ocupando", () => {
    const programs = [program(2027, "archived", 1, "2027-01-05T12:00:00.000Z")]
    expect(pdtpProgramOfYear(programs, 2027)).toMatchObject({ version: 1 })
    expect(replaceablePdtpProgramOfYear(programs, 2027)).toBeNull()
    expect(nextFreePdtpYear(programs, 2027)).toBe(2028)
  })

  it("el que lo reemplaza vuelve a ocuparlo", () => {
    const programs = [program(2027, "archived", 1), program(2027, "draft", 2)]
    expect(pdtpProgramOfYear(programs, 2027)).toMatchObject({ version: 2, status: "draft" })
    expect(replaceablePdtpProgramOfYear(programs, 2027)).toBeNull()
  })
})

describe("listUnactivatedPdtpPrograms y nextFreePdtpYear", () => {
  it("lista los que quedaron a medias desde el año en curso, uno por año y en orden", () => {
    const programs = [program(2028, "draft"), program(2025, "draft"), program(2027, "in_review"), program(2026, "active")]
    expect(listUnactivatedPdtpPrograms(programs, 2026).map((item) => item.year)).toEqual([2027, 2028])
  })

  it("el siguiente año libre salta los ocupados", () => {
    expect(nextFreePdtpYear([program(2027, "draft"), program(2028, "active")], 2027)).toBe(2029)
    expect(nextFreePdtpYear([], 2027)).toBe(2027)
  })
})
