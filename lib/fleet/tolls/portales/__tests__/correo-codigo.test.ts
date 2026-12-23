import { describe, expect, it } from "vitest"
import { extraerCodigoDeCorreo } from "../correo/codigo"

describe("código de verificación por correo", () => {
  it("lee el código rotulado en el asunto o el cuerpo", () => {
    expect(extraerCodigoDeCorreo("Código de verificación", "Tu código de verificación es 4821 y vence en 10 minutos.")).toBe("4821")
    expect(extraerCodigoDeCorreo("Puente Industrial: código de acceso", "Ingresa el código: 903412 para continuar.")).toBe("903412")
    expect(extraerCodigoDeCorreo("Código de verificación", "Código: 4821\nNo lo compartas.")).toBe("4821")
  })

  it("no confunde los textos sin código ni los años", () => {
    expect(extraerCodigoDeCorreo("Verificación de acceso", "Hemos enviado un código de verificación de 4 dígitos a tu correo electrónico.")).toBeNull()
    expect(extraerCodigoDeCorreo("Código enviado el 2026", "Tu código de verificación vence pronto.")).toBeNull()
  })

  it("toma un número aislado de 4 a 8 dígitos cuando no hay etiqueta", () => {
    expect(extraerCodigoDeCorreo("Acceso a tu cuenta", "Ingresa 5739 en la oficina virtual.")).toBe("5739")
    expect(extraerCodigoDeCorreo("Aviso", "Monto $1.234 y teléfono 600 006 2100")).toBeNull()
  })
})
