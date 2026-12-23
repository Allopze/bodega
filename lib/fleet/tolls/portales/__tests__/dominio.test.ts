import { describe, expect, it } from "vitest"
import { dividirRangoFechas, parsearFechaHora, parsearMontoCLP, rangoDeMes } from "../dominio/formatos"
import {
  esPatenteValida,
  formatearPatente,
  normalizarPatente,
  parsearCeldaPatente,
} from "../dominio/patentes"
import { desglosarRut } from "../dominio/rut"

describe("patentes chilenas", () => {
  it("normaliza formatos antiguos, nuevos y con dígito verificador", () => {
    expect(normalizarPatente("JGZH-29")).toBe("JGZH29")
    expect(normalizarPatente(" jgzh 29 ")).toBe("JGZH29")
    expect(normalizarPatente("ZV-6852")).toBe("ZV6852")
    expect(normalizarPatente("TJ-8507-5")).toBe("TJ8507")
    expect(normalizarPatente("VPTR69-K")).toBe("VPTR69")
  })

  it("descarta valores sin patente o códigos internos", () => {
    expect(normalizarPatente("S/P")).toBeNull()
    expect(normalizarPatente("s/p")).toBeNull()
    expect(normalizarPatente("")).toBeNull()
    expect(normalizarPatente(null)).toBeNull()
    expect(normalizarPatente("TO-27")).toBeNull()
    expect(esPatenteValida("JGZH29")).toBe(true)
    expect(esPatenteValida("TO27")).toBe(false)
  })

  it("extrae alias históricos entre paréntesis", () => {
    expect(parsearCeldaPatente("PWTK-77 (ex JN-3337)")).toEqual({
      principal: "PWTK77",
      alias: ["JN3337"],
    })
  })

  it("formatea con guion para reportes", () => {
    expect(formatearPatente("JGZH29")).toBe("JGZH-29")
    expect(formatearPatente("ZV6852")).toBe("ZV-6852")
  })
})

describe("montos CLP y fechas", () => {
  it("interpreta montos en pesos chilenos", () => {
    expect(parsearMontoCLP("$11.200")).toBe(11200)
    expect(parsearMontoCLP(" $ 3.100 ")).toBe(3100)
    expect(parsearMontoCLP("1.250,40")).toBe(1250)
    expect(parsearMontoCLP("-$900")).toBe(-900)
    expect(parsearMontoCLP("(1.500)")).toBe(-1500)
    expect(parsearMontoCLP(4350)).toBe(4350)
    expect(parsearMontoCLP("")).toBeNull()
  })

  it("interpreta fechas chilenas, ISO y columna de hora separada", () => {
    expect(parsearFechaHora("28/10/2026 14:35:09")).toBe("2026-10-28T14:35:09")
    expect(parsearFechaHora("05-08-26", "08:15")).toBe("2026-08-05T08:15:00")
    expect(parsearFechaHora("2026-10-03T07:05:00")).toBe("2026-10-03T07:05:00")
    expect(parsearFechaHora("fecha inválida")).toBeNull()
  })

  it("calcula el primer y último día de un mes (incluyendo bisiestos)", () => {
    expect(rangoDeMes("2026-10")).toEqual({ desde: "2026-10-01", hasta: "2026-10-31" })
    expect(rangoDeMes("2024-02")).toEqual({ desde: "2024-02-01", hasta: "2024-02-29" })
    expect(() => rangoDeMes("2026-13")).toThrow()
  })

  it("divide un mes de 31 días en tramos de 30 días", () => {
    expect(dividirRangoFechas("2026-10-01", "2026-10-31")).toEqual([
      { desde: "2026-10-01", hasta: "2026-10-30" },
      { desde: "2026-10-31", hasta: "2026-10-31" },
    ])
    expect(dividirRangoFechas("2026-10-01", "2026-10-15")).toEqual([
      { desde: "2026-10-01", hasta: "2026-10-15" },
    ])
  })

  it("desglosa RUT chileno en todos los formatos usados por concesionarias", () => {
    expect(desglosarRut("78.023.530-6")).toEqual({
      cuerpo: "78023530",
      dv: "6",
      sinFormato: "780235306",
      conGuion: "78023530-6",
      conPuntosYGuion: "78.023.530-6",
    })
    expect(desglosarRut("780235306")?.conGuion).toBe("78023530-6")
    expect(desglosarRut("aesquerra.chome@gmail.com")).toBeNull()
  })
})

