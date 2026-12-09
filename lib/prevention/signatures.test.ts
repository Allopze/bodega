import { describe, expect, it } from "vitest"
import { missingSignatureRoles, readSignatureFromForm } from "./signatures"

const SHA = "a".repeat(64)

function form(entries: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

describe("readSignatureFromForm", () => {
  it("sin método no hay firma", () => {
    expect(readSignatureFromForm(form({ "firma.signerName": "Juana" }), "firma")).toBeNull()
  })

  it("lee una firma en pantalla completa", () => {
    const result = readSignatureFromForm(form({
      "firma.method": "pantalla", "firma.signerName": "Juana Pérez",
      "firma.imagePath": "storage/signature-evidence/abc_DEF-12.png", "firma.imageSha256": SHA,
    }), "firma")
    expect(result?.success).toBe(true)
  })

  it("rechaza una ruta que no es del dominio de firmas", () => {
    const result = readSignatureFromForm(form({
      "firma.method": "papel", "firma.signerName": "Juana Pérez", "firma.paperEvidencePath": "storage/capa-evidence/abc.pdf",
    }), "firma")
    expect(result?.success).toBe(false)
  })

  it("«no pudo firmar» exige motivo", () => {
    expect(readSignatureFromForm(form({ "firma.method": "no_pudo_firmar", "firma.signerName": "Juana Pérez", "firma.unableReason": "no" }), "firma")?.success).toBe(false)
    expect(readSignatureFromForm(form({ "firma.method": "no_pudo_firmar", "firma.signerName": "Juana Pérez", "firma.unableReason": "Mano lesionada" }), "firma")?.success).toBe(true)
  })
})

describe("missingSignatureRoles", () => {
  it("«no pudo firmar» y las anuladas no cuentan", () => {
    const signatures = [
      { role: "trabajador", method: "no_pudo_firmar", voidedAt: null },
      { role: "informante", method: "pantalla", voidedAt: "2026-12-09T00:00:00.000Z" },
    ]
    expect(missingSignatureRoles(["trabajador", "informante"], signatures)).toEqual(["trabajador", "informante"])
    expect(missingSignatureRoles(["trabajador"], [{ role: "trabajador", method: "papel", voidedAt: null }])).toEqual([])
  })
})
