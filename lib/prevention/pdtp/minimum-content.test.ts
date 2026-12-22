import { describe, expect, it } from "vitest"
import {
  MINIMUM_CONTENT_ITEMS,
  minimumContentWarnings,
  normalizeMinimumContentCoverage,
  normalizeMinimumContentReasons,
  reviewMinimumContent,
} from "./minimum-content"
import { legalRepresentativeStatement, parseLegalRepresentativeDeclaration } from "./legal-representative"

const all = [87, 85, 56, 63].map((n) => ({ n, status: "active" }))

describe("reviewMinimumContent", () => {
  it("marca incluido cada elemento cubierto por una actividad activa", () => {
    const rows = reviewMinimumContent(all)
    expect(rows.map((row) => row.status)).toEqual(["included", "included", "included", "verify", "included"])
    expect(minimumContentWarnings(rows)).toEqual([])
  })

  it("el curso del art. 16 no se da por incluido por la N°15 ni la N°51: queda en Verificar", () => {
    const withInduction = reviewMinimumContent([...all, { n: 15, status: "active" }, { n: 51, status: "active" }])
    const row = withInduction.find((item) => item.key === "curso_art16")!
    expect(row.status).toBe("verify")
    expect(row.verifyNote).toMatch(/^Verificar/)
  })

  it("con evidencia explícita en la actividad el curso del art. 16 queda incluido", () => {
    const rows = reviewMinimumContent([...all, { n: 90, status: "active", explicitEvidence: ["curso_art16"] }])
    const row = rows.find((item) => item.key === "curso_art16")!
    expect(row.status).toBe("included")
    expect(row.verifyNote).toBeNull()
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
    expect(reviewMinimumContent([]).filter((row) => row.key !== "curso_art16").every((row) => row.status === "missing")).toBe(true)
    expect(MINIMUM_CONTENT_ITEMS).toHaveLength(5)
  })
})

describe("normalizeMinimumContentReasons", () => {
  it("descarta motivos cortos y claves desconocidas", () => {
    expect(normalizeMinimumContentReasons({ alcohol_drogas: "  no opera con vehículos  ", conduccion: "corto", otra: "x".repeat(20) }))
      .toEqual({ alcohol_drogas: "no opera con vehículos" })
  })
})

describe("normalizeMinimumContentCoverage", () => {
  it("se queda con los elementos conocidos que indican una actividad", () => {
    expect(normalizeMinimumContentCoverage({ conduccion: " act-1 ", epp_art13: "  ", otra: "act-2" })).toEqual({ conduccion: "act-1" })
    expect(normalizeMinimumContentCoverage({ conduccion: 7 } as unknown as Record<string, string>)).toEqual({})
    expect(normalizeMinimumContentCoverage(undefined)).toEqual({})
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
