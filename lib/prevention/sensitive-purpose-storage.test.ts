// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import { clearAllSensitivePurposes, readSensitivePurpose, writeSensitivePurpose } from "./sensitive-purpose-storage"

describe("AR-3 propósito de acceso reservado", () => {
  beforeEach(() => sessionStorage.clear())

  it("se guarda por persona y se borra entero al cerrar sesión", () => {
    writeSensitivePurpose("u1", "Investigación del caso")
    writeSensitivePurpose("u2", "Otra")
    expect(readSensitivePurpose("u1")).toBe("Investigación del caso")
    expect(readSensitivePurpose("u3")).toBe("")
    sessionStorage.setItem("otra-clave", "se queda")
    clearAllSensitivePurposes()
    expect(readSensitivePurpose("u1")).toBe("")
    expect(readSensitivePurpose("u2")).toBe("")
    expect(sessionStorage.getItem("otra-clave")).toBe("se queda")
  })
})
