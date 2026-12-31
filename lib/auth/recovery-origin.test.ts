import { describe, expect, it } from "vitest"
import { recoveryHref, recoveryLoginHref, validRecoveryOrigin } from "@/lib/auth/recovery-origin"

describe("origen de la recuperación de contraseña (M11)", () => {
  it("sólo reconoce los de las dos apps", () => {
    expect(validRecoveryOrigin("mi")).toBe("mi")
    expect(validRecoveryOrigin("mantencion")).toBe("mantencion")
    for (const invalido of ["Mantencion", "/m/mantencion/entrar", "https://ejemplo.cl", "constructor", "__proto__", "", ["mantencion"], ["mantencion", "x"], undefined, null, 7]) {
      expect(validRecoveryOrigin(invalido), JSON.stringify(invalido)).toBeNull()
    }
  })

  it("la salida vuelve al ingreso de la app, o a /login sin origen", () => {
    expect(recoveryLoginHref("mantencion")).toBe("/m/mantencion/entrar")
    expect(recoveryLoginHref("mi")).toBe("/mi/entrar")
    expect(recoveryLoginHref(null)).toBe("/login")
  })

  it("las rutas de la recuperación conservan sólo el origen válido", () => {
    expect(recoveryHref("/recuperar", "mantencion")).toBe("/recuperar?origen=mantencion")
    expect(recoveryHref("/recuperar/abc", "mantencion")).toBe("/recuperar/abc?origen=mantencion")
    expect(recoveryHref("/recuperar", null)).toBe("/recuperar")
  })
})
