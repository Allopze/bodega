import { describe, expect, it } from "vitest"
import { isSensitiveGrant, SENSITIVE_GRANT_PERMISSIONS } from "./sensitive-permissions"

/**
 * USR-001: conceder permisos sólo bloqueaba los del módulo `admin`, y las cuatro
 * llaves de gobierno de Prevención viven en el módulo `prevention`. Un rol no
 * administrador con `admin:users` podía concedérselas a sí mismo.
 */
describe("isSensitiveGrant", () => {
  it("marca los permisos del módulo admin", () => {
    expect(isSensitiveGrant({ name: "admin:users", module: "admin" })).toBe(true)
    expect(isSensitiveGrant({ name: "admin:roles", module: "admin" })).toBe(true)
  })

  it("marca las tres excepciones de segregación de Prevención", () => {
    for (const name of [
      "prevention:risk:override_segregation",
      "prevention:capa:override_segregation",
      "prevention:incidents:override_segregation",
    ]) {
      expect(isSensitiveGrant({ name, module: "prevention" })).toBe(true)
    }
  })

  it("marca la firma del propio trabajo", () => {
    expect(isSensitiveGrant({ name: "prevention:sign_own_work", module: "prevention" })).toBe(true)
  })

  it("marca la reversión de una baja de TI", () => {
    // Doble control: quien registra la baja no hereda el permiso de deshacerla,
    // así que tampoco puede concedérselo con `admin:users`.
    expect(isSensitiveGrant({ name: "ti:reverse_retirement", module: "ti" })).toBe(true)
  })

  it("marca los datos laborales y de salud de toda la dotación", () => {
    for (const name of ["rrhh:health:view", "rrhh:documents:view", "rrhh:transfer:manage"]) {
      expect(isSensitiveGrant({ name, module: "rrhh" })).toBe(true)
    }
    expect(isSensitiveGrant({ name: "rrhh:self:use", module: "rrhh" })).toBe(false)
  })

  it("marca abrirle la plataforma a la gente de un mandante, no el resto del módulo", () => {
    expect(isSensitiveGrant({ name: "mandantes:manage_access", module: "mandantes" })).toBe(true)
    expect(isSensitiveGrant({ name: "mandantes:configure", module: "mandantes" })).toBe(true)
    expect(isSensitiveGrant({ name: "mandantes:view", module: "mandantes" })).toBe(false)
  })

  it("no marca un permiso operativo corriente", () => {
    expect(isSensitiveGrant({ name: "prevention:capa:complete", module: "prevention" })).toBe(false)
    expect(isSensitiveGrant({ name: "receiving:register_faena", module: "receiving" })).toBe(false)
    expect(isSensitiveGrant({ name: "warehouse:adjust_stock", module: "warehouse" })).toBe(false)
  })

  it("la lista sensible es explícita y no se deriva del nombre", () => {
    // Un permiso que "parece" de gobierno pero no está declarado NO se bloquea:
    // la lista se mantiene a mano justamente para que agregarlo sea deliberado.
    expect(isSensitiveGrant({ name: "prevention:override_algo_nuevo", module: "prevention" })).toBe(false)
    expect(SENSITIVE_GRANT_PERMISSIONS.size).toBe(10)
  })
})
