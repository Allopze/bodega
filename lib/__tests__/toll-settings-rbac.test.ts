import { describe, expect, it } from "vitest"
import { getAdminAreas } from "@/components/layout/admin-nav"
import { isSensitiveGrant } from "@/lib/auth/sensitive-permissions"
import { adminModule } from "@/modules/admin/manifest"
import { registry } from "@/modules/registry"
import type { Session } from "next-auth"

/**
 * Configurar los portales de peajes (`admin:toll_settings`) guarda las claves de las concesionarias, así que es sólo de
 * administrador. Pedir consultas (`peajes:manage`) no lo implica.
 */
describe("RBAC de la configuración de los portales de peajes", () => {
  const PERMISSION = "admin:toll_settings"
  const linksFor = (...permissions: string[]) =>
    getAdminAreas({ user: { permissions }, expires: "2099-01-01" } as unknown as Session).flatMap((area) => area.items.map((item) => item.href))

  it("se declara con un id propio y de fábrica lo tiene sólo el administrador", () => {
    expect(adminModule.permissions).toContain(PERMISSION)
    const { id } = adminModule.permissionMeta[PERMISSION]
    const ids = registry.flatMap((module) => Object.values(module.permissionMeta ?? {}).map((meta) => meta.id))
    expect(ids.filter((other) => other === id)).toHaveLength(1)
    const grants = registry.flatMap((module) => module.defaultGrants ?? []).filter((grant) => grant.permission === PERMISSION)
    expect(grants.map((grant) => grant.roleSlug)).toEqual(["administrador"])
  })

  it("sólo un administrador puede concederlo", () => {
    expect(isSensitiveGrant({ name: PERMISSION, module: "admin" })).toBe(true)
  })

  it("abre la entrada de Administración; `peajes:manage` no", () => {
    expect(linksFor(PERMISSION)).toEqual(["/admin/peajes"])
    expect(linksFor("peajes:view", "peajes:manage")).toEqual([])
  })
})
