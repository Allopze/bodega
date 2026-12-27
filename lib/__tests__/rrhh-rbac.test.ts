import { describe, expect, it } from "vitest"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from "@/lib/auth/system-rbac"

const nameById = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission.name]))
const hrPermissionsOf = (roleId: string) => SYSTEM_ROLE_PERMISSIONS
  .filter((grant) => grant.roleId === roleId)
  .map((grant) => nameById.get(grant.permissionId)!)
  .filter((name) => name.startsWith("rrhh:"))
  .sort()

describe("permisos de Recursos Humanos", () => {
  it("todo rol ve lo suyo: un rol nuevo sin `rrhh:self:use` dejaría a su gente sin pedir vacaciones", () => {
    for (const role of SYSTEM_ROLES) expect(hrPermissionsOf(role.id), role.name).toContain("rrhh:self:use")
  })

  it("el rol trabajador no puede nada más en toda la plataforma", () => {
    const all = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === "rol-trabajador").map((grant) => nameById.get(grant.permissionId))
    expect(all).toEqual(["rrhh:self:use"])
  })

  it("los datos de toda la dotación son sólo de RR. HH. y del administrador", () => {
    for (const permission of ["rrhh:absences:manage", "rrhh:health:view", "rrhh:people:manage", "rrhh:documents:view", "rrhh:transfer:manage"]) {
      const holders = SYSTEM_ROLES.filter((role) => hrPermissionsOf(role.id).includes(permission)).map((role) => role.name).sort()
      expect(holders, permission).toEqual(["administrador", "gerente_legal_rrhh"])
    }
  })

  it("quien aprueba en la faena no ve el tipo de una licencia", () => {
    expect(hrPermissionsOf("rol-admin-contrato")).toEqual(["rrhh:absences:approve", "rrhh:self:use"])
  })
})
