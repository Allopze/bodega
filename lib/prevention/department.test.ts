import { describe, expect, it } from "vitest"
import {
  addYearsToPlainDate,
  buildStructure,
  dayBefore,
  expertCategoryMeets,
  isHeadcountLoaded,
  maxDelegateTermEnd,
  parseContributionRate,
  resolveCompanyHeadcount,
  suggestExpertCategory,
} from "./department"

const applies = (headcount: number | null, overCphs: number | null = 0) =>
  Object.fromEntries(buildStructure({ headcount, worksitesOverCphs: overCphs, worksitesTotal: 3 }).map((row) => [row.id, row.applies]))

describe("buildStructure: umbrales por dotación", () => {
  it.each([
    [9, { riohs: false, department: false, simplified: true, encargado: true }],
    [10, { riohs: true, department: false, simplified: true, encargado: true }],
    [25, { riohs: true, department: false, simplified: true, encargado: true }],
    [26, { riohs: true, department: false, simplified: false, encargado: true }],
    [100, { riohs: true, department: false, simplified: false, encargado: true }],
    [101, { riohs: true, department: true, simplified: false, encargado: false }],
    [150, { riohs: true, department: true, simplified: false, encargado: false }],
    [151, { riohs: true, department: true, simplified: false, encargado: false }],
  ])("con %i personas", (headcount, expected) => {
    expect(applies(headcount)).toMatchObject(expected)
  })

  it("con dotación nula o 0 nada se evalúa y se dice por qué", () => {
    for (const headcount of [null, 0]) {
      const rows = buildStructure({ headcount, worksitesOverCphs: null, worksitesTotal: 2 })
      expect(rows.every((row) => row.applies === null)).toBe(true)
      expect(rows.find((row) => row.id === "cphs")?.detail).toMatch(/Dotación no cargada/)
    }
  })

  it("el comité se mide por faena y cuenta las que superan 25", () => {
    const rows = buildStructure({ headcount: 60, worksitesOverCphs: 2, worksitesTotal: 3 })
    const cphs = rows.find((row) => row.id === "cphs")
    expect(cphs?.applies).toBe(true)
    expect(cphs?.detail).toContain("2 de 3 faenas")
  })

  it("el Departamento cita los arts. 50 y 55 del DS 44", () => {
    const department = buildStructure({ headcount: 120, worksitesOverCphs: 1, worksitesTotal: 1 }).find((row) => row.id === "department")
    expect(department?.detail).toBe("Corresponde Departamento de Prevención dirigido por un experto inscrito en la SEREMI (arts. 50 y 55 DS 44)")
  })
})

describe("categoría del experto (art. 54)", () => {
  it("101 a 150 con cotización de hasta 0,85: técnico o profesional", () => {
    expect(suggestExpertCategory(101, "0,85")).toMatchObject({ status: "ok", category: "tecnico_o_profesional" })
    expect(suggestExpertCategory(150, "0")).toMatchObject({ status: "ok", category: "tecnico_o_profesional" })
  })

  it("151 o más con cotización de hasta 0,85: profesional", () => {
    expect(suggestExpertCategory(151, "0,85")).toMatchObject({ status: "ok", category: "profesional" })
  })

  it("más de 100 con 1,7, 2,55 o 3,4: profesional", () => {
    for (const rate of ["1,7", "2,55", "3,4"]) {
      expect(suggestExpertCategory(101, rate)).toMatchObject({ status: "ok", category: "profesional" })
    }
  })

  it("cotización vacía: pide verificar", () => {
    expect(suggestExpertCategory(120, "")).toEqual({ status: "verificar", reason: "Verificar: falta la cotización adicional" })
    expect(suggestExpertCategory(120, null).status).toBe("verificar")
  })

  it("una cotización intermedia que la tabla no trae queda por verificar", () => {
    expect(suggestExpertCategory(120, "1,2").status).toBe("verificar")
  })

  it("dotación nula o hasta 100: sin sugerencia", () => {
    expect(suggestExpertCategory(null, "0,85").status).toBe("verificar")
    expect(suggestExpertCategory(100, "0,85").status).toBe("no_aplica")
  })

  it("avisa cuando la categoría registrada no cumple, y no reprocha sin sugerencia firme", () => {
    expect(expertCategoryMeets("tecnico", suggestExpertCategory(200, "0,85"))).toBe(false)
    expect(expertCategoryMeets("profesional", suggestExpertCategory(200, "0,85"))).toBe(true)
    expect(expertCategoryMeets("tecnico", suggestExpertCategory(120, "0,85"))).toBe(true)
    expect(expertCategoryMeets("tecnico", suggestExpertCategory(200, ""))).toBe(true)
  })

  it("lee la cotización con coma, punto o signo de porcentaje", () => {
    expect(parseContributionRate("0,85")).toBe(0.85)
    expect(parseContributionRate("0.85 %")).toBe(0.85)
    expect(parseContributionRate("abc")).toBeNull()
    expect(parseContributionRate("")).toBeNull()
  })
})

describe("dotación", () => {
  it("0 y ausente son «no cargada»", () => {
    expect(isHeadcountLoaded(0)).toBe(false)
    expect(isHeadcountLoaded(null)).toBe(false)
    expect(isHeadcountLoaded(1)).toBe(true)
  })

  it("la declarada manda; si no hay, la suma de las faenas; si tampoco, nada", () => {
    expect(resolveCompanyHeadcount({ declared: 120, worksiteSum: 90 })).toEqual({ value: 120, source: "declarada" })
    expect(resolveCompanyHeadcount({ declared: null, worksiteSum: 90 })).toEqual({ value: 90, source: "faenas" })
    expect(resolveCompanyHeadcount({ declared: 0, worksiteSum: 0 })).toBeNull()
  })
})

describe("mandato del delegado", () => {
  it("el tope es designación más 2 años", () => {
    expect(maxDelegateTermEnd("2026-12-09")).toBe("2028-12-09")
  })

  it("el 29 de febrero cae al 28 si el año destino no es bisiesto", () => {
    expect(addYearsToPlainDate("2024-02-29", 2)).toBe("2026-02-28")
    expect(addYearsToPlainDate("2024-02-29", 4)).toBe("2028-02-29")
  })

  it("calcula el día anterior", () => {
    expect(dayBefore("2026-03-01")).toBe("2026-02-28")
  })
})
