/**
 * UIUX-04 (auditoría UI/UX 2026-12-03): `admin:users` no tenía techo. La única
 * restricción era el rol `administrador` más cinco llaves nombradas, así que una
 * secretaria o un prevencionista podía concederse el rol `jefa_chome` (aprobar
 * propuestas, confirmar y revertir pagos) o llaves sueltas como
 * `billing:confirm_payments`, que no están en esa lista.
 *
 * Esto cubre la capa compartida de las tres acciones (`createUser`,
 * `updateUser`, `inviteUser`) y el predicado que `page.tsx` usa para reflejarla.
 *
 * Los catálogos no son inventados: los roles y sus permisos salen de
 * `SYSTEM_ROLES`/`SYSTEM_ROLE_PERMISSIONS`, que es lo que `ensureSystemRbac`
 * siembra en la base. Así el caso «Secretaría da de alta un solicitante de
 * faena» se mide contra la matriz real y no contra una suposición.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_PERMISSIONS } from "@/lib/auth/system-rbac"

const findRoles = vi.hoisted(() => vi.fn())
const findPermissions = vi.hoisted(() => vi.fn())
const findRolePermissionRows = vi.hoisted(() => vi.fn<() => Array<{ roleId: string; name: string; module: string }>>(() => []))

/*
 * La acción pide los permisos con `inArray(permissions.id, ids)`. El mock de la
 * base no interpreta SQL, así que aquí `inArray` se reduce a los ids pedidos y
 * la consulta falsa puede devolver exactamente ese subconjunto del catálogo: un
 * mock que devolviera todo haría fallar la comprobación de «no existe».
 */
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>()
  return { ...actual, inArray: (_column: unknown, values: string[]) => ({ ids: values }) }
})

vi.mock("@/db", () => ({
  db: {
    query: {
      roles: { findMany: findRoles },
      permissions: { findMany: findPermissions },
    },
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => Promise.resolve(findRolePermissionRows()),
        }),
      }),
    }),
  },
}))

const { validatePermissionRules, validateRoleWorksiteRules } = await import("./actions.helpers")
const { canGrantPermission, canGrantRole, grantCeilingFor, rolePermissionsBeyondCeiling } = await import("@/lib/auth/grant-ceiling")

const PERMISSION_BY_ID = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission]))
const PERMISSION_BY_NAME = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.name, permission]))
const ROLES = SYSTEM_ROLES.map(({ id, name, label }) => ({ id, name, label }))
const ROLE_ID_BY_NAME = new Map(ROLES.map((role) => [role.name, role.id]))

function permissionsOfRole(roleName: string) {
  const roleId = ROLE_ID_BY_NAME.get(roleName)
  if (!roleId) throw new Error(`rol desconocido: ${roleName}`)
  return SYSTEM_ROLE_PERMISSIONS
    .filter((grant) => grant.roleId === roleId)
    .map((grant) => PERMISSION_BY_ID.get(grant.permissionId))
    .filter((permission): permission is NonNullable<typeof permission> => Boolean(permission))
}

function grantRows(roleNames: string[]) {
  return roleNames.flatMap((roleName) => {
    const roleId = ROLE_ID_BY_NAME.get(roleName)
    if (!roleId) throw new Error(`rol desconocido: ${roleName}`)
    return permissionsOfRole(roleName).map((permission) => ({
      roleId, name: permission.name, module: permission.module,
    }))
  })
}

/** Conjunto efectivo que `session.user.permissions` trae para un rol real. */
function effectivePermissions(roleName: string): string[] {
  return [...new Set(permissionsOfRole(roleName).map((permission) => permission.name))]
}

function catalogo(roleNames: string[], extraPermissions: string[] = []) {
  findRoles.mockResolvedValue(ROLES)
  const disponible = new Map<string, { id: string; name: string; module: string }>()
  for (const name of roleNames.flatMap((roleName) => effectivePermissions(roleName)).concat(extraPermissions)) {
    const permission = PERMISSION_BY_NAME.get(name)
    if (!permission) throw new Error(`permiso desconocido: ${name}`)
    disponible.set(permission.id, permission)
  }
  findPermissions.mockImplementation(async ({ where }: { where: { ids: string[] } }) => (
    where.ids.map((id) => disponible.get(id)).filter((permission): permission is NonNullable<typeof permission> => Boolean(permission))
  ))
  findRolePermissionRows.mockReturnValue(grantRows(roleNames))
}

function sessionConRol(roleName: string, permissions = effectivePermissions(roleName)): Session {
  return {
    user: {
      id: "actor-1",
      name: "Actor",
      email: "actor@example.com",
      roles: [roleName],
      permissions,
      worksiteIds: ["ws-1"],
      primaryWorksiteId: "ws-1",
      avatarColor: null,
      isActive: true,
      isGlobal: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  }
}

const JEFA = ROLE_ID_BY_NAME.get("jefa_chome")!
const CPHS = ROLE_ID_BY_NAME.get("cphs")!

describe("techo de concesión de /admin/usuarios", () => {
  beforeEach(() => vi.clearAllMocks())

  it("secretaria no puede asignar el rol jefa_chome", async () => {
    catalogo(["secretaria", "jefa_chome"])

    const error = await validateRoleWorksiteRules(
      [JEFA],
      [],
      grantCeilingFor(sessionConRol("secretaria")),
    )

    expect(error?.ok).toBe(false)
    const mensaje = error?.fieldErrors?.roleIds?.[0] ?? ""
    expect(mensaje).toMatch(/Solo puedes asignar roles cuyos permisos también tengas/i)
    expect(mensaje).toContain("Jefatura")

    // Y lo que queda fuera del techo incluye justo lo que el manifiesto de
    // Facturación reserva a Jefatura: aprobar propuestas y confirmar pagos.
    const faltantes = rolePermissionsBeyondCeiling(
      { name: "jefa_chome", permissions: permissionsOfRole("jefa_chome") },
      grantCeilingFor(sessionConRol("secretaria")),
    )
    expect(faltantes).toContain("billing:confirm_payments")
    expect(faltantes).toContain("billing:approve_proposal")
    expect(faltantes).toContain("billing:revert_payments")
    expect(faltantes).toContain("admin:backups")
  })

  it("secretaria no puede conceder un permiso suelto que no posee (billing:confirm_payments)", async () => {
    catalogo(["secretaria", "jefa_chome"])

    const error = await validatePermissionRules(
      [PERMISSION_BY_NAME.get("billing:confirm_payments")!.id],
      grantCeilingFor(sessionConRol("secretaria")),
    )

    expect(error?.ok).toBe(false)
    expect(error?.fieldErrors?.permissionIds?.[0]).toMatch(/Solo puedes asignar permisos que tú también tengas/i)
    expect(error?.fieldErrors?.permissionIds?.[0]).toContain("billing:confirm_payments")
  })

  it("un actor con admin:manage_admins sí puede concederlos", async () => {
    catalogo(["secretaria", "jefa_chome"])
    const ceiling = grantCeilingFor(sessionConRol("administrador"))

    await expect(validateRoleWorksiteRules([JEFA], [], ceiling)).resolves.toBeNull()
    await expect(
      validatePermissionRules([PERMISSION_BY_NAME.get("billing:confirm_payments")!.id], ceiling),
    ).resolves.toBeNull()
  })

  it("el caso que ya funcionaba sigue pasando: el prevencionista da de alta un cphs con su faena", async () => {
    catalogo(["prevencionista", "cphs"])
    const ceiling = grantCeilingFor(sessionConRol("prevencionista"))

    await expect(
      validateRoleWorksiteRules([CPHS], [{ worksiteId: "ws-1", isPrimary: true }], ceiling),
    ).resolves.toBeNull()
    await expect(
      validateRoleWorksiteRules([CPHS], [], ceiling),
    ).resolves.toMatchObject({
      ok: false,
      fieldErrors: { worksiteAssignments: ["Este rol de faena debe tener al menos una faena asignada"] },
    })
  })

  it("secretaria sigue pudiendo dar de alta a un trabajador de faena (no queda forzada a regalar su propio rol)", async () => {
    // `solicitante_faena` pide `warehouse:receive_guide` y `combustibles:view`,
    // que Secretaría no tiene. Exigirle el subconjunto estricto la dejaría con
    // una sola opción al dar de alta: su propio rol, que incluye `admin:users`.
    // Sería peor que el defecto. El rol de faena no contiene `admin:users` y su
    // alcance lo acota la asignación de faena.
    const SOLICITANTE = ROLE_ID_BY_NAME.get("solicitante_faena")!
    catalogo(["secretaria", "solicitante_faena"])
    const ceiling = grantCeilingFor(sessionConRol("secretaria"))

    expect(effectivePermissions("secretaria")).not.toContain("combustibles:view")
    expect(canGrantRole(
      { name: "solicitante_faena", permissions: permissionsOfRole("solicitante_faena") },
      ceiling,
    )).toBe(true)

    await expect(
      validateRoleWorksiteRules([SOLICITANTE], [{ worksiteId: "ws-1", isPrimary: true }], ceiling),
    ).resolves.toBeNull()
  })

  it("conservar un rol que la ficha ya tenía no se mide contra el techo", async () => {
    catalogo(["secretaria", "jefa_chome"])

    await expect(validateRoleWorksiteRules(
      [JEFA],
      [],
      grantCeilingFor(sessionConRol("secretaria")),
      [JEFA],
    )).resolves.toBeNull()
  })

  it("una llave de gobierno sigue vetada aunque el actor la tenga en su conjunto efectivo", async () => {
    // `prevention:sign_own_work` viaja de verdad en la sesión del prevencionista
    // (rol `prevencionista`). El veto de `isSensitiveGrant` no se relaja por
    // poseerla: la concesión de una llave de gobierno queda para quien tiene
    // `admin:manage_admins`.
    catalogo(["prevencionista"])
    const error = await validatePermissionRules(
      [PERMISSION_BY_NAME.get("prevention:sign_own_work")!.id],
      grantCeilingFor(sessionConRol("prevencionista")),
    )

    expect(effectivePermissions("prevencionista")).toContain("prevention:sign_own_work")
    expect(error?.ok).toBe(false)
    expect(error?.fieldErrors?.permissionIds?.[0]).toMatch(/permisos de gobierno/i)
  })
})

describe("predicado compartido con la UI", () => {
  const ceilingSecretaria = grantCeilingFor(sessionConRol("secretaria"))
  const ADMIN_WORKERS = PERMISSION_BY_NAME.get("admin:workers")!
  const CONFIRM_PAYMENTS = PERMISSION_BY_NAME.get("billing:confirm_payments")!

  it("mide permisos por el conjunto efectivo del actor", () => {
    const viewStock = PERMISSION_BY_NAME.get("warehouse:view_stock")!
    expect(canGrantPermission(viewStock, ceilingSecretaria)).toBe(true)
    expect(canGrantPermission(CONFIRM_PAYMENTS, ceilingSecretaria)).toBe(false)
    expect(canGrantPermission(CONFIRM_PAYMENTS, grantCeilingFor(sessionConRol("administrador")))).toBe(true)
    // Las llaves del módulo `admin` siguen vetadas aunque el actor las tenga:
    // Secretaría tiene `admin:workers` y aun así no puede repartirlo.
    expect(effectivePermissions("secretaria")).toContain("admin:workers")
    expect(canGrantPermission(ADMIN_WORKERS, ceilingSecretaria)).toBe(false)
  })

  it("mide roles por lo que aportan, no por su nombre", () => {
    const jefaChome = permissionsOfRole("jefa_chome")

    // `solicitante_faena` es un rol de faena: su alcance lo acota la asignación
    // de faena, que el servidor valida contra el alcance del actor.
    expect(canGrantRole(
      { name: "solicitante_faena", permissions: permissionsOfRole("solicitante_faena") },
      ceilingSecretaria,
    )).toBe(true)
    expect(canGrantRole({ name: "jefa_chome", permissions: jefaChome }, ceilingSecretaria)).toBe(false)
    expect(canGrantRole({ name: "administrador", permissions: [] }, ceilingSecretaria)).toBe(false)
    expect(canGrantRole({ name: "jefa_chome", permissions: jefaChome }, grantCeilingFor(sessionConRol("administrador")))).toBe(true)
  })

  it("un rol de faena no sirve de puente para una llave de gobierno", () => {
    // El mismo permiso que hace concesible un rol de faena sigue vetado suelto:
    // la excepción es de alcance de faena, no de sensibilidad.
    const conFirma = {
      name: "mecanico",
      permissions: [
        PERMISSION_BY_NAME.get("mant:ot:execute")!,
        PERMISSION_BY_NAME.get("prevention:sign_own_work")!,
      ],
    }
    expect(canGrantRole(conFirma, ceilingSecretaria)).toBe(false)
    expect(rolePermissionsBeyondCeiling(conFirma, ceilingSecretaria)).toEqual(["prevention:sign_own_work"])
  })
})
