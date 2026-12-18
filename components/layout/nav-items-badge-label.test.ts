import { describe, expect, it } from "vitest"
import { badgeLabelOf } from "./nav-items"

/** SIM-NAV-1: el número visible del menú dice qué cuenta, también para «Órdenes de trabajo» y «Mis pendientes». */
describe("badgeLabelOf", () => {
  it("«Órdenes de trabajo» dice que son las filas de OT que le tocan, con singular y plural", () => {
    expect(badgeLabelOf("/mantencion/ot", 1)).toBe("1 orden que te toca: asignar, recibir, dar conformidad o trabajar")
    expect(badgeLabelOf("/mantencion/ot", 6)).toBe("6 órdenes que te tocan: asignar, recibir, dar conformidad o trabajar")
  })

  it("«Mis pendientes» dice que cuenta todos los módulos", () => {
    expect(badgeLabelOf("/pendientes", 1)).toBe("1 pendiente de todos los módulos")
    expect(badgeLabelOf("/pendientes", 136)).toBe("136 pendientes de todos los módulos")
  })

  it("conserva los rótulos de notas y registros, y no inventa uno para los demás", () => {
    expect(badgeLabelOf("/mantencion/notas-pedido", 3)).toBe("3 notas por resolver que te tocan a ti")
    expect(badgeLabelOf("/mantencion/registros", 1)).toBe("1 registro por revisar que te toca a ti")
    expect(badgeLabelOf("/compras", 2)).toBeNull()
  })
})
