import { describe, expect, it } from "vitest"
import { catalogAge, STALE_CATALOG_MS } from "../catalog-age"

// Diciembre: Chile está en UTC−3 (hora de verano), así que 11:40Z son las 08:40.
const NOW = Date.parse("2026-12-14T15:00:00.000Z")

describe("catalogAge (M14)", () => {
  it("de hoy: «Actualizado hoy 08:40», sin ámbar", () => {
    expect(catalogAge("2026-12-14T11:40:00.000Z", NOW)).toEqual({ label: "Actualizado hoy 08:40", stale: false })
  })

  it("de ayer: «Actualizado ayer 17:10»; con menos de 24 h todavía no es viejo", () => {
    expect(catalogAge("2026-12-13T20:10:00.000Z", NOW)).toEqual({ label: "Actualizado ayer 17:10", stale: false })
  })

  it("más viejo: la fecha completa, y pasadas 24 h sin confirmar va en ámbar", () => {
    expect(catalogAge("2026-12-12T11:40:00.000Z", NOW)).toEqual({ label: "Actualizado el 12-12-2026 08:40", stale: true })
    expect(catalogAge(new Date(NOW - STALE_CATALOG_MS - 1).toISOString(), NOW)?.stale).toBe(true)
    expect(catalogAge(new Date(NOW - STALE_CATALOG_MS).toISOString(), NOW)?.stale).toBe(false)
  })

  it("el día es el de Chile: a las 23:30 de Chile («02:30Z» del día siguiente) sigue siendo «hoy»", () => {
    const lateNow = Date.parse("2026-12-15T02:45:00.000Z")
    expect(catalogAge("2026-12-15T02:30:00.000Z", lateNow)?.label).toBe("Actualizado hoy 23:30")
  })

  it("sin catálogo guardado (o con una marca ilegible) no hay nada que decir", () => {
    expect(catalogAge(null, NOW)).toBeNull()
    expect(catalogAge(undefined, NOW)).toBeNull()
    expect(catalogAge("", NOW)).toBeNull()
    expect(catalogAge("ayer", NOW)).toBeNull()
  })
})
