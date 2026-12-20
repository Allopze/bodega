import { describe, expect, it } from "vitest"
import { capabilityCodeLockReason, positionCodeLockReason } from "./code-lock"

describe("D4: razón por la que el código de un cargo es de sólo lectura", () => {
  it("sin trabajadores el código es libre", () => {
    expect(positionCodeLockReason(0)).toBeNull()
  })

  it("dice cuántos trabajadores lo usan, concordando el número", () => {
    expect(positionCodeLockReason(1)).toBe("Lo usa 1 trabajador.")
    expect(positionCodeLockReason(4)).toBe("Lo usan 4 trabajadores.")
  })
})

describe("D4: razón por la que el código de una capacidad es de sólo lectura", () => {
  const free = { positions: 0, overrides: 0, pdtpActivities: 0, readByPlatform: false }

  it("una capacidad que nadie usa tiene el código libre", () => {
    expect(capabilityCodeLockReason(free)).toBeNull()
  })

  it("enumera cargos, excepciones y actividades del PDTP que la usan", () => {
    expect(capabilityCodeLockReason({ ...free, positions: 2, overrides: 1 })).toBe("La usan 2 cargos y 1 excepción.")
    expect(capabilityCodeLockReason({ ...free, positions: 1 })).toBe("La usa 1 cargo.")
    expect(capabilityCodeLockReason({ ...free, positions: 3, overrides: 2, pdtpActivities: 1 }))
      .toBe("La usan 3 cargos, 2 excepciones y 1 actividad del PDTP.")
  })

  it("la nombra por texto una actividad del PDTP: eso solo basta para bloquearla", () => {
    expect(capabilityCodeLockReason({ ...free, pdtpActivities: 2 })).toBe("La usan 2 actividades del PDTP.")
  })

  it("un código que la plataforma lee queda bloqueado aunque ningún cargo lo use todavía", () => {
    expect(capabilityCodeLockReason({ ...free, readByPlatform: true }))
      .toBe("La plataforma lee este código para saber quién conduce u opera equipos.")
  })
})
