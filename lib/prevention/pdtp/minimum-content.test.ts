import { describe, expect, it } from "vitest"
import {
  MINIMUM_CONTENT_ITEMS,
  minimumContentWarnings,
  normalizeMinimumContentReasons,
  reviewMinimumContent,
} from "./minimum-content"
import { legalRepresentativeStatement, parseLegalRepresentativeDeclaration } from "./legal-representative"

const all = [87, 85, 56, 15, 63].map((n) => ({ n, status: "active" }))

describe("reviewMinimumContent", () => {
  it("marca incluido cada elemento cubierto por una actividad activa", () => {
    const rows = reviewMinimumContent(all)
    expect(rows.map((row) => row.status)).toEqual(["included", "included", "included", "included", "included"])
    expect(minimumContentWarnings(rows)).toEqual([])
  })

  it("el curso del art. 16 queda incluido pero con la nota Verificar", () => {
    const row = reviewMinimumContent(all).find((item) => item.key === "curso_art16")!
    expect(row.verifyNote).toMatch(/^Verificar/)
  })

  it("una actividad retirada no cuenta y el elemento falta", () => {
    const rows = reviewMinimumContent(all.map((a) => (a.n === 87 ? { ...a, status: "retired" } : a)))
    expect(rows.find((row) => row.key === "alcohol_drogas")!.status).toBe("missing")
    expect(minimumContentWarnings(rows)[0]).toMatch(/alcohol y drogas/)
  })

  it("cualquiera de las actividades de conducción basta", () => {
    for (const n of [56, 88, 89]) {
      const rows = reviewMinimumContent([{ n, status: "active" }])
      expect(rows.find((row) => row.key === "conduccion")!.status).toBe("included")
    }
  })

  it("un programa vacío no cubre ninguno", () => {
    expect(reviewMinimumContent([]).every((row) => row.status === "missing")).toBe(true)
    expect(MINIMUM_CONTENT_ITEMS).toHaveLength(5)
  })
})

describe("normalizeMinimumContentReasons", () => {
  it("descarta motivos cortos y claves desconocidas", () => {
    expect(normalizeMinimumContentReasons({ alcohol_drogas: "  no opera con vehículos  ", conduccion: "corto", otra: "x".repeat(20) }))
      .toEqual({ alcohol_drogas: "no opera con vehículos" })
  })
})

describe("firma del representante legal", () => {
  it("compone la declaración con la razón social o con «la empresa»", () => {
    expect(legalRepresentativeStatement("Servicios Industriales Chome")).toBe("Firmo como representante legal de Servicios Industriales Chome según poder vigente")
    expect(legalRepresentativeStatement("")).toBe("Firmo como representante legal de la empresa según poder vigente")
  })

  it("rechaza una declaración ausente, de otro tipo o demasiado corta", () => {
    expect(parseLegalRepresentativeDeclaration(null)).toBeNull()
    expect(parseLegalRepresentativeDeclaration({ actingAs: "otro", actingAsStatement: "x".repeat(20) })).toBeNull()
    expect(parseLegalRepresentativeDeclaration({ actingAs: "representante_legal", actingAsStatement: "corta" })).toBeNull()
    expect(parseLegalRepresentativeDeclaration({ actingAs: "representante_legal", actingAsStatement: legalRepresentativeStatement("Chome") }))
      .toMatchObject({ actingAs: "representante_legal" })
  })
})
