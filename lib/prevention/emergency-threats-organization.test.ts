import { describe, expect, it } from "vitest"
import {
  ADMIN_ORGANIZATION_MARKER,
  EMERGENCY_THREAT_CATALOG,
  resolveAdminOrganizationText,
} from "./emergency-threats"

describe("RIE-23: organismo administrador en los procedimientos", () => {
  it("el catálogo no trae teléfonos ni la Mutual escrita a mano", () => {
    for (const threat of EMERGENCY_THREAT_CATALOG) {
      expect(threat.responseProcedure).not.toMatch(/1407|Mutual/)
    }
  })

  it("los procedimientos que nombran al organismo usan el marcador", () => {
    const withMarker = EMERGENCY_THREAT_CATALOG.filter((threat) => threat.responseProcedure.includes(ADMIN_ORGANIZATION_MARKER))
    expect(withMarker.length).toBeGreaterThan(0)
  })

  it("resuelve con el organismo del perfil", () => {
    const text = EMERGENCY_THREAT_CATALOG[0]!.responseProcedure
    const resolved = resolveAdminOrganizationText(text, "ACHS")
    expect(resolved).toContain("ACHS, con su teléfono de emergencias")
    expect(resolved).not.toContain(ADMIN_ORGANIZATION_MARKER)
  })

  it("sin organismo declarado dice «organismo administrador (Verificar)»", () => {
    const resolved = resolveAdminOrganizationText(`Avisar a ${ADMIN_ORGANIZATION_MARKER}.`, null)
    expect(resolved).toBe("Avisar a organismo administrador (Verificar).")
  })

  it("corrige los textos ya sembrados con la redacción anterior", () => {
    const legacy = "Contactos externos: Mutual de Seguridad 1407, SAMU 131. Se avisa al 131 o 1407 ante síntomas. Se da aviso a la Mutual."
    const resolved = resolveAdminOrganizationText(legacy, "IST")
    expect(resolved).not.toMatch(/1407|Mutual/)
    expect(resolved).toContain("IST, con su teléfono de emergencias")
  })
})
