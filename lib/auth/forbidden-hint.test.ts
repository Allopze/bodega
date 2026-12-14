import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

import { canOpenPath, permissionsForPath } from "@/lib/auth/forbidden-hint"
import { capaViewIsOwnOnly, orderCapaAssignees, capaActPermissions } from "@/lib/prevention/capa"

describe("AR-5: /forbidden", () => {
  it("reconoce la pantalla por el prefijo más largo del menú", () => {
    expect(permissionsForPath("/prevencion/capa/abc?x=1")).toContain("prevention:capa:view")
    expect(permissionsForPath("/ruta/que/no/existe")).toBeNull()
    expect(permissionsForPath(null)).toBeNull()
  })

  it("no ofrece volver a lo que tampoco se puede abrir", () => {
    expect(canOpenPath("/prevencion/capa", [])).toBe(false)
    expect(canOpenPath("/prevencion/capa", ["prevention:capa:view"])).toBe(true)
    expect(canOpenPath("/ruta/que/no/existe", [])).toBe(true)
  })
})

describe("AR-1 / AR-6: reglas puras de CAPA", () => {
  it("quien no puede cumplirla va al final", () => {
    const list = [{ id: "a", name: "A", canAct: false }, { id: "b", name: "B", canAct: true }, { id: "c", name: "C" }]
    expect(orderCapaAssignees(list).map((item) => item.id)).toEqual(["b", "c", "a"])
  })

  it("el permiso con que se cumple depende del origen", () => {
    expect(capaActPermissions()).toEqual(["prevention:capa:complete"])
    expect(capaActPermissions({ sourceType: "pdtp" })).toContain("prevention:pdtp:action:manage")
    expect(capaActPermissions({ equipment: true })).toContain("mant:ot:execute")
  })

  it("sólo ve lo suyo quien completa sin gestionar, verificar ni cerrar", () => {
    expect(capaViewIsOwnOnly(["prevention:capa:view", "prevention:capa:complete"])).toBe(true)
    expect(capaViewIsOwnOnly(["prevention:capa:view", "prevention:capa:complete", "prevention:capa:manage"])).toBe(false)
    expect(capaViewIsOwnOnly(["prevention:capa:view"])).toBe(false)
  })
})
