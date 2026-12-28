import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq, inArray } from "drizzle-orm"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { afterAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

import {
  ensureSystemRbac,
  GRANT_ADDITIONS,
  PERMISSION_MIRRORS,
  SYSTEM_ROLE_PERMISSIONS,
  getUserCount,
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/auth/bootstrap"

describe("auth bootstrap service", () => {
  afterAll(async () => {
    await pg.close()
  })

  it("ensureSystemRbac seeds database idempotently using default executor", async () => {
    // Run seeding
    await ensureSystemRbac()

    // Verify roles seeded
    const roles = await inMemoryDb.select().from(schema.roles)
    expect(roles.length).toBeGreaterThan(0)

    // Run seeding again (idempotent)
    await expect(ensureSystemRbac()).resolves.toBeUndefined()
  })

  it("ensureSystemRbac works with a transaction executor tx", async () => {
    await inMemoryDb.transaction(async (tx) => {
      await ensureSystemRbac(tx)
    })

    const roles = await inMemoryDb.select().from(schema.roles)
    expect(roles.length).toBeGreaterThan(0)
  })

  it("retires the obsolete PDTP permission and every existing grant", async () => {
    const retiredPermission = {
      id: "p-prev-pdtp-manage",
      name: "prevention:pdtp:manage",
      module: "prevention",
      description: "Permiso retirado",
    }
    await inMemoryDb.insert(schema.permissions).values(retiredPermission)
    await inMemoryDb.insert(schema.rolePermissions).values({
      roleId: "rol-prev",
      permissionId: retiredPermission.id,
    })
    await inMemoryDb.insert(schema.users).values({
      id: "user-retired-permission",
      name: "Permiso retirado",
      email: "retired-permission@example.com",
      hashedPassword: "password_hash",
      isActive: true,
    })
    await inMemoryDb.insert(schema.userPermissions).values({
      userId: "user-retired-permission",
      permissionId: retiredPermission.id,
    })

    await ensureSystemRbac()

    expect((await inMemoryDb.select().from(schema.permissions)).find((permission) => permission.id === retiredPermission.id)).toBeUndefined()
    expect((await inMemoryDb.select().from(schema.rolePermissions)).some((grant) => grant.permissionId === retiredPermission.id)).toBe(false)
    expect((await inMemoryDb.select().from(schema.userPermissions)).some((grant) => grant.permissionId === retiredPermission.id)).toBe(false)
  })

  it("retires every legacy fleet-maintenance permission and its grants", async () => {
    const retired = [
      { id: "p-legacy-maint-view", name: "mantenciones:view" },
      { id: "p-legacy-maint-create", name: "mantenciones:create" },
      { id: "p-legacy-maint-edit", name: "mantenciones:edit" },
      { id: "p-legacy-maint-approve", name: "mantenciones:approve_costs" },
    ]
    await inMemoryDb.insert(schema.permissions).values(retired.map(({ id, name }) => ({
      id,
      name,
      module: "mantenciones",
      description: "Permiso retirado",
    })))
    await inMemoryDb.insert(schema.rolePermissions).values(retired.map(({ id }) => ({
      roleId: "rol-prev",
      permissionId: id,
    })))
    await inMemoryDb.insert(schema.users).values({
      id: "user-legacy-maint-permissions",
      name: "Permisos antiguos",
      email: "legacy-maint-permissions@example.com",
      hashedPassword: "password_hash",
      isActive: true,
    })
    await inMemoryDb.insert(schema.userPermissions).values(retired.map(({ id }) => ({
      userId: "user-legacy-maint-permissions",
      permissionId: id,
    })))

    await ensureSystemRbac()

    const retiredIds = new Set(retired.map(({ id }) => id))
    expect((await inMemoryDb.select().from(schema.permissions)).some(({ id }) => retiredIds.has(id))).toBe(false)
    expect((await inMemoryDb.select().from(schema.rolePermissions)).some(({ permissionId }) => retiredIds.has(permissionId))).toBe(false)
    expect((await inMemoryDb.select().from(schema.userPermissions)).some(({ permissionId }) => retiredIds.has(permissionId))).toBe(false)
  })

  it("conserva los permisos que un administrador ajustó por la UI", async () => {
    // El caso que motiva todo: `deploy:prod` corre `sync-rbac` en cada deploy.
    // Antes borraba y reinsertaba los grants de los 15 roles del sistema, así
    // que cualquier ajuste hecho en /admin/roles se perdía en silencio.
    await ensureSystemRbac()

    const grantsDeSecretaria = () => inMemoryDb.select().from(schema.rolePermissions)
      .where(eq(schema.rolePermissions.roleId, "rol-sec"))

    const antes = await grantsDeSecretaria()
    const tenia = (id: string) => antes.some((g) => g.permissionId === id)

    // Quitar un permiso que el manifiesto sí le concede...
    const quitado = antes[0]!.permissionId
    await inMemoryDb.delete(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, "rol-sec"),
      eq(schema.rolePermissions.permissionId, quitado),
    ))
    // ...y concederle uno que el manifiesto no le da. Tiene que ser uno que no
    // tuviera ya, o la prueba chocaría con el que acabamos de quitar.
    const todos = await inMemoryDb.select().from(schema.permissions)
    const concedido = todos.find((p) => !tenia(p.id))!.id
    await inMemoryDb.insert(schema.rolePermissions)
      .values({ roleId: "rol-sec", permissionId: concedido })

    await ensureSystemRbac()

    const despues = await grantsDeSecretaria()
    expect(despues.some((g) => g.permissionId === quitado)).toBe(false)
    expect(despues.some((g) => g.permissionId === concedido)).toBe(true)
  })

  it("estrena los defaults de un permiso nuevo sin tocar el resto", async () => {
    // Un permiso recién agregado a un manifiesto (p. ej. `ti:reverse_retirement`)
    // sí debe llegar a los roles que lo declaran en su `defaultGrants`.
    await ensureSystemRbac()

    const objetivo = SYSTEM_ROLE_PERMISSIONS.find((grant) => grant.roleId !== "rol-admin")!
    // Simula "este permiso todavía no existía en esta BD".
    await inMemoryDb.delete(schema.rolePermissions)
      .where(eq(schema.rolePermissions.permissionId, objetivo.permissionId))
    await inMemoryDb.delete(schema.permissions)
      .where(eq(schema.permissions.id, objetivo.permissionId))

    await ensureSystemRbac()

    const grants = await inMemoryDb.select().from(schema.rolePermissions)
      .where(eq(schema.rolePermissions.permissionId, objetivo.permissionId))
    expect(grants.some((g) => g.roleId === objetivo.roleId)).toBe(true)
    // `administrador` recibe todo permiso nuevo automáticamente.
    expect(grants.some((g) => g.roleId === "rol-admin")).toBe(true)
  })

  it("lo propio de Recursos Humanos llega también a un rol creado a mano, y quitarlo después se respeta", async () => {
    await ensureSystemRbac()
    await inMemoryDb.insert(schema.roles).values({ id: "rol-a-mano", name: "coordinador", label: "Coordinador" })
    const own = and(eq(schema.rolePermissions.roleId, "rol-a-mano"), eq(schema.rolePermissions.permissionId, "p-rrhh-self"))
    // Simula la primera vez que el permiso llega a esta BD.
    await inMemoryDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, "p-rrhh-self"))
    await inMemoryDb.delete(schema.permissions).where(eq(schema.permissions.id, "p-rrhh-self"))

    await ensureSystemRbac()
    expect(await inMemoryDb.select().from(schema.rolePermissions).where(own)).toHaveLength(1)
    // Sólo eso: el resto de los permisos nuevos sigue sin tocar los roles hechos a mano.
    expect(await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, "rol-a-mano"))).toHaveLength(1)

    await inMemoryDb.delete(schema.rolePermissions).where(own)
    await ensureSystemRbac()
    expect(await inMemoryDb.select().from(schema.rolePermissions).where(own)).toHaveLength(0)
    await inMemoryDb.delete(schema.roles).where(eq(schema.roles.id, "rol-a-mano"))
  })

  it("un rol nuevo estrena sus permisos aunque ya existan en la BD", async () => {
    // Sin la condición por rol, un rol recién agregado al manifiesto nacería
    // sin permisos: los suyos ya existían, así que nada se consideraría nuevo.
    await ensureSystemRbac()

    const objetivo = SYSTEM_ROLE_PERMISSIONS.find((grant) => grant.roleId !== "rol-admin")!
    await inMemoryDb.delete(schema.rolePermissions)
      .where(eq(schema.rolePermissions.roleId, objetivo.roleId))
    await inMemoryDb.delete(schema.roles).where(eq(schema.roles.id, objetivo.roleId))

    await ensureSystemRbac()

    const grants = await inMemoryDb.select().from(schema.rolePermissions)
      .where(eq(schema.rolePermissions.roleId, objetivo.roleId))
    expect(grants.length).toBeGreaterThan(0)
  })

  /*
   * Un default nuevo sobre un permiso y un rol que YA existen no se propagaba
   * (sólo se estrenan los permisos o roles nuevos). Las altas puntuales se
   * aplican una sola vez por deploy y quedan registradas: si después un
   * administrador las quita por la UI, no vuelven.
   */
  it("aplica una alta puntual una vez y respeta que luego se quite", async () => {
    const grant = { roleId: "rol-prev", permissionId: "p-prev-inc-sensitive" }
    const marker = "rbac:grant-addition:2026-09-28-prevencionista-incidents-view-sensitive"
    await ensureSystemRbac()
    // Estado de producción: rol y permiso existen, el grant y la marca no.
    await inMemoryDb.delete(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, grant.roleId), eq(schema.rolePermissions.permissionId, grant.permissionId),
    ))
    await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, marker))

    await ensureSystemRbac()
    const applied = await inMemoryDb.select().from(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, grant.roleId), eq(schema.rolePermissions.permissionId, grant.permissionId),
    ))
    expect(applied).toHaveLength(1)

    // El administrador la quita: el siguiente deploy no la reinstala.
    await inMemoryDb.delete(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, grant.roleId), eq(schema.rolePermissions.permissionId, grant.permissionId),
    ))
    await ensureSystemRbac()
    const afterRemoval = await inMemoryDb.select().from(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, grant.roleId), eq(schema.rolePermissions.permissionId, grant.permissionId),
    ))
    expect(afterRemoval).toHaveLength(0)
  })

  /*
   * Decisión del 2026-11-07: mantención pide repuestos desde la OT. En
   * producción los roles y los permisos `repuestos:*` ya existen, así que el
   * cambio de `defaultGrants` sólo llega por una alta puntual.
   */
  it("concede repuestos:create a jefe_mantencion en una BD ya poblada", async () => {
    const jefe = { roleId: "rol-jefe-mant", permissionId: "p-rep-create" }
    const marker = "rbac:grant-addition:2026-11-07-rol-jefe-mant-p-rep-create"
    const grantsDelJefe = () => inMemoryDb.select().from(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, jefe.roleId), eq(schema.rolePermissions.permissionId, jefe.permissionId),
    ))
    await ensureSystemRbac()
    // Estado de producción: el rol y el permiso existen, el grant y la marca no.
    await inMemoryDb.delete(schema.rolePermissions).where(and(
      eq(schema.rolePermissions.roleId, jefe.roleId), eq(schema.rolePermissions.permissionId, jefe.permissionId),
    ))
    await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, marker))
    expect(await grantsDelJefe()).toHaveLength(0)

    await ensureSystemRbac()
    expect(await grantsDelJefe()).toHaveLength(1)
  })

  it("supervisión de mantención ve sus solicitudes en una BD ya poblada", () => {
    expect(GRANT_ADDITIONS).toContainEqual({ key: "2026-11-07-rol-sup-mantencion-p-req-own", roleId: "rol-sup-mantencion", permissionId: "p-req-own" })
    expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId: "rol-sup-mantencion", permissionId: "p-req-own" }))
  })

  /*
   * «Mis pendientes» de Mantención (decisión del 2026-11-26): la supervisión revisa los registros de su faena, y el
   * mecánico y la supervisión abren la bandeja. Los ids ya existen en producción, así que cambiar el manifiesto no
   * basta: cada default va además como alta puntual, con clave propia y fecha.
   */
  it("la supervisión revisa registros y el mecánico y la supervisión abren «Mis pendientes» en una BD ya poblada", async () => {
    const additions = [
      { key: "2026-11-26-rol-sup-mantencion-p-mant-records-review", roleId: "rol-sup-mantencion", permissionId: "p-mant-records-review" },
      { key: "2026-11-26-rol-sup-mantencion-p-ops-view-work", roleId: "rol-sup-mantencion", permissionId: "p-ops-view-work" },
      { key: "2026-11-26-rol-mecanico-p-ops-view-work", roleId: "rol-mecanico", permissionId: "p-ops-view-work" },
    ]
    for (const addition of additions) {
      expect(GRANT_ADDITIONS).toContainEqual(addition)
      expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId: addition.roleId, permissionId: addition.permissionId }))
    }

    // Estado de producción antes del deploy: los permisos existen, los roles no los tienen y las marcas no se aplicaron.
    await ensureSystemRbac()
    for (const addition of additions) {
      await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, addition.roleId), eq(schema.rolePermissions.permissionId, addition.permissionId)))
      await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, `rbac:grant-addition:${addition.key}`))
    }
    await ensureSystemRbac()
    const grants = await inMemoryDb.select().from(schema.rolePermissions)
    for (const addition of additions) {
      expect(grants.some((grant) => grant.roleId === addition.roleId && grant.permissionId === addition.permissionId), addition.key).toBe(true)
    }
    // El mecánico NO revisa registros: es quien los firma.
    expect(grants.some((grant) => grant.roleId === "rol-mecanico" && grant.permissionId === "p-mant-records-review")).toBe(false)
  })

  // PEND-002 en producción (decisión del 2026-12-22): el manifiesto lo daba desde septiembre, pero sin alta puntual no llegó.
  it("los seis roles que ejecutan el PDTP abren «Mis pendientes» en una BD ya poblada, y quitarlo después se respeta", async () => {
    const roleIds = ["rol-admin-contrato", "rol-jt", "rol-sup-terreno", "rol-cphs", "rol-gerente-legal", "rol-subgerente-ops"]
    const keyOf = (roleId: string) => `2026-12-22-${roleId}-p-ops-view-work`
    const holders = async () => (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, "p-ops-view-work"))).map((row) => row.roleId)
    const revoke = (ids: string[]) => inMemoryDb.delete(schema.rolePermissions)
      .where(and(eq(schema.rolePermissions.permissionId, "p-ops-view-work"), inArray(schema.rolePermissions.roleId, ids)))
    for (const roleId of roleIds) {
      expect(GRANT_ADDITIONS).toContainEqual({ key: keyOf(roleId), roleId, permissionId: "p-ops-view-work" })
      expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId, permissionId: "p-ops-view-work" }))
    }

    // Producción antes del deploy: el permiso y los roles existen, sin el grant ni la marca.
    await ensureSystemRbac()
    await revoke(roleIds)
    await inMemoryDb.delete(schema.systemSettings).where(inArray(schema.systemSettings.key, roleIds.map((roleId) => `rbac:grant-addition:${keyOf(roleId)}`)))
    await ensureSystemRbac()
    expect(await holders()).toEqual(expect.arrayContaining(roleIds))

    // Corre una sola vez: lo que un administrador quite en /admin/roles no vuelve con el siguiente deploy.
    await revoke(["rol-cphs"])
    await ensureSystemRbac()
    expect(await holders()).not.toContain("rol-cphs")
  })

  // Decisión del 2026-12-22: sin jefe de mantención, cada administrador de contrato hace ese trabajo en sus faenas.
  it("el administrador de contrato recibe la jefatura de mantención en una BD ya poblada, sin nada que abra todas las faenas", async () => {
    const roleId = "rol-admin-contrato"
    const granted = [
      "p-mant-app-use", "p-mant-records-own", "p-mant-records-observe", "p-mant-records-review", "p-mant-records-void",
      "p-mant-equipment-manage", "p-mant-devices-manage", "p-mant-ot-manage", "p-mant-ot-execute", "p-mant-np-create", "p-mant-np-reopen",
      "p-mant-np-approve",
    ]
    const held = async () => (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId))).map((row) => row.permissionId)
    for (const permissionId of granted) {
      expect(GRANT_ADDITIONS).toContainEqual({ key: `2026-12-22-${roleId}-${permissionId}`, roleId, permissionId })
      expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId, permissionId }))
    }

    await ensureSystemRbac()
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, roleId), inArray(schema.rolePermissions.permissionId, granted)))
    await inMemoryDb.delete(schema.systemSettings).where(inArray(schema.systemSettings.key, granted.map((id) => `rbac:grant-addition:2026-12-22-${roleId}-${id}`)))
    await ensureSystemRbac()
    const after = await held()
    expect(after).toEqual(expect.arrayContaining(granted))
    // Los `view_all` abren todas las faenas.
    for (const forbidden of ["p-mant-records-all", "p-mant-ot-view-all"]) expect(after).not.toContain(forbidden)
  })

  // Decisión del 2026-12-23: todo lo que hacía el jefe de mantención lo hace el administrador de contrato en sus faenas.
  it("el administrador de contrato tiene todo lo del jefe de mantención salvo lo que abre todas las faenas o las credenciales GPS", async () => {
    const byRole = (roleId: string) => SYSTEM_ROLE_PERMISSIONS.filter((row) => row.roleId === roleId).map((row) => row.permissionId)
    const contract = new Set(byRole("rol-admin-contrato"))
    expect(byRole("rol-jefe-mant").filter((id) => !contract.has(id)).sort()).toEqual(["p-flot-manage-gps", "p-mant-ot-view-all", "p-mant-records-all"])

    // Producción antes del deploy: el rol y los permisos existen, sin los grants ni sus marcas.
    const additions = GRANT_ADDITIONS.filter((row) => row.key.startsWith("2026-12-23-rol-admin-contrato-"))
    const ids = additions.map((row) => row.permissionId)
    expect(ids).toHaveLength(21)
    await ensureSystemRbac()
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, "rol-admin-contrato"), inArray(schema.rolePermissions.permissionId, ids)))
    await inMemoryDb.delete(schema.systemSettings).where(inArray(schema.systemSettings.key, additions.map((row) => `rbac:grant-addition:${row.key}`)))
    await ensureSystemRbac()
    const held = (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, "rol-admin-contrato"))).map((row) => row.permissionId)
    expect(held).toEqual(expect.arrayContaining(ids))
  })

  // Oleada 1 de fricciones (2026-12-13): los tres roles ya existen en producción, así que el manifiesto no basta.
  it("jefe de terreno, supervisor de terreno, aprobador de NP, jefa de Prevención y Legal reciben sus grants de las Oleadas 1 y 2 en una BD ya poblada", async () => {
    const additions = [
      { key: "2026-12-13-rol-jt-p-prev-capa-view", roleId: "rol-jt", permissionId: "p-prev-capa-view" },
      { key: "2026-12-13-rol-jt-p-prev-capa-complete", roleId: "rol-jt", permissionId: "p-prev-capa-complete" },
      { key: "2026-12-13-rol-sup-terreno-p-prev-permit-view", roleId: "rol-sup-terreno", permissionId: "p-prev-permit-view" },
      { key: "2026-12-13-rol-sup-terreno-p-prev-permit-request", roleId: "rol-sup-terreno", permissionId: "p-prev-permit-request" },
      { key: "2026-12-13-rol-sup-terreno-p-prev-inc-diffuse", roleId: "rol-sup-terreno", permissionId: "p-prev-inc-diffuse" },
      { key: "2026-12-13-rol-aprobador-np-p-ops-view-work", roleId: "rol-aprobador-np", permissionId: "p-ops-view-work" },
      { key: "2026-12-14-rol-prev-p-prev-capa-close", roleId: "rol-prev", permissionId: "p-prev-capa-close" },
      { key: "2026-12-14-rol-gerente-legal-p-prev-reserved-view", roleId: "rol-gerente-legal", permissionId: "p-prev-reserved-view" },
      { key: "2026-12-14-rol-gerente-legal-p-prev-reserved-invest", roleId: "rol-gerente-legal", permissionId: "p-prev-reserved-invest" },
    ]
    for (const addition of additions) {
      expect(GRANT_ADDITIONS).toContainEqual(addition)
      expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId: addition.roleId, permissionId: addition.permissionId }))
    }
    await ensureSystemRbac()
    for (const addition of additions) {
      await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, addition.roleId), eq(schema.rolePermissions.permissionId, addition.permissionId)))
      await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, `rbac:grant-addition:${addition.key}`))
    }
    await ensureSystemRbac()
    const grants = await inMemoryDb.select().from(schema.rolePermissions)
    for (const addition of additions) {
      expect(grants.some((grant) => grant.roleId === addition.roleId && grant.permissionId === addition.permissionId), addition.key).toBe(true)
    }
    // Segregación: el jefe de terreno no gestiona, verifica ni cierra CAPA.
    for (const name of ["manage", "verify", "close"]) {
      expect(grants.some((grant) => grant.roleId === "rol-jt" && grant.permissionId === `p-prev-capa-${name}`), name).toBe(false)
    }
  })

  /*
   * Oleada 3 (2026-12-14, D48): la subgerencia de operaciones ve flota, combustible y las OT de todas las faenas;
   * sin Panel ni compras. El rol existe en producción, así que cada default va además como alta puntual.
   *
   * Descarga de Flota (decisión del 2026-12-14): el rol también trae `flota:export` por manifiesto y por alta
   * puntual. Antes sólo una BD nueva lo recibía, por el espejo `flota:view` → `flota:export`, que corre UNA vez por
   * BD y ya tenía su marca puesta en producción desde 2026-11-15; ahora ambas BD terminan igual y sin depender del espejo.
   */
  it("la subgerencia de operaciones recibe flota, su descarga, combustible y OT en una BD ya poblada, sin depender del espejo", async () => {
    const additions = [
      { key: "2026-12-14-rol-subgerente-ops-p-flot-view", roleId: "rol-subgerente-ops", permissionId: "p-flot-view" },
      { key: "2026-12-14-rol-subgerente-ops-p-flot-export", roleId: "rol-subgerente-ops", permissionId: "p-flot-export" },
      { key: "2026-12-14-rol-subgerente-ops-p-fuel-view", roleId: "rol-subgerente-ops", permissionId: "p-fuel-view" },
      { key: "2026-12-14-rol-subgerente-ops-p-mant-ot-view-all", roleId: "rol-subgerente-ops", permissionId: "p-mant-ot-view-all" },
    ]
    for (const addition of additions) {
      expect(GRANT_ADDITIONS).toContainEqual(addition)
      expect(SYSTEM_ROLE_PERMISSIONS).toContainEqual(expect.objectContaining({ roleId: addition.roleId, permissionId: addition.permissionId }))
    }
    const grantsOf = async () => (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, "rol-subgerente-ops"))).map((row) => row.permissionId)
    const mirrorMarker = `rbac:permission-mirror:${PERMISSION_MIRRORS[0].key}`
    const markersOf = () => additions.map((addition) => `rbac:grant-addition:${addition.key}`)
    const denied = ["p-mant-records-all", "p-mant-records-worksite", "p-mant-ot-manage", "p-mant-ot-create", "p-pur-view", "p-fuel-view-costs", "p-flot-transfer", "p-flot-decommission"]

    // Base nueva: el rol aún no existe (estrena todos sus defaults) y no hay marca del espejo.
    await ensureSystemRbac()
    await inMemoryDb.delete(schema.roles).where(eq(schema.roles.id, "rol-subgerente-ops"))
    await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, mirrorMarker))
    await ensureSystemRbac()
    const fresh = await grantsOf()
    for (const addition of additions) expect(fresh, addition.key).toContain(addition.permissionId)

    // Producción antes del deploy: el espejo ya corrió (hay marca, así que no vuelve a dar `flota:export`) y el rol
    // aún no tiene esos cuatro permisos ni sus marcas de alta.
    await ensureSystemRbac()
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, "rol-subgerente-ops"), inArray(schema.rolePermissions.permissionId, additions.map((addition) => addition.permissionId))))
    await inMemoryDb.delete(schema.systemSettings).where(inArray(schema.systemSettings.key, markersOf()))
    await inMemoryDb.insert(schema.systemSettings).values({ key: mirrorMarker, value: "ya corrió" }).onConflictDoNothing()
    await ensureSystemRbac()
    const granted = await grantsOf()
    for (const addition of additions) expect(granted, addition.key).toContain(addition.permissionId)
    // Sin Panel ni registros de mantención, sin gestión de OT, sin compras, sin costos de combustible ni traslados.
    for (const permissionId of denied) expect(granted, permissionId).not.toContain(permissionId)

    // Cada alta corre una sola vez: si un administrador quita la descarga, el siguiente deploy no la reinstala.
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, "rol-subgerente-ops"), eq(schema.rolePermissions.permissionId, "p-flot-export")))
    await ensureSystemRbac()
    expect(await grantsOf()).not.toContain("p-flot-export")
  })

  it("las altas de repuestos para mantención no tocan la aprobación", () => {
    const repuestos = GRANT_ADDITIONS.filter((addition) => addition.key.startsWith("2026-11-07-") && addition.permissionId.startsWith("p-rep-"))
    // Tres roles: jefe (4 permisos), supervisor y administrador de contrato (3 c/u).
    expect(repuestos).toHaveLength(10)
    expect(repuestos.map((addition) => addition.permissionId)).not.toContain("p-rep-approve")
    expect(new Set(repuestos.map((addition) => addition.roleId))).toEqual(
      new Set(["rol-jefe-mant", "rol-sup-mantencion", "rol-admin-contrato"]),
    )
  })

  /*
   * Una alta puntual es la réplica en producción de un cambio de
   * `defaultGrants`: si no coincide con uno, o el id tiene un error de tipeo,
   * la BD nueva y la de producción terminan con permisos distintos (o el
   * deploy cae por la FK). Y una clave repetida se saltaría la segunda alta.
   */
  it("cada alta puntual replica un default declarado y tiene clave propia", () => {
    const defaults = new Set(SYSTEM_ROLE_PERMISSIONS.map((grant) => `${grant.roleId}|${grant.permissionId}`))
    const notDefault = GRANT_ADDITIONS.filter((addition) => !defaults.has(`${addition.roleId}|${addition.permissionId}`))
    expect(notDefault).toEqual([])
    const keys = GRANT_ADDITIONS.map((addition) => addition.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  /*
   * `flota:export` (decisión 2026-11-15) parte el Excel de Flota, que colgaba de `flota:view`.
   * En producción un administrador pudo dar `flota:view` a otros roles o personas: al estrenarse,
   * el permiso nuevo llega a todos ellos, una sola vez.
   */
  it("flota:export llega a todo rol y persona con flota:view, una sola vez", async () => {
    const marker = `rbac:permission-mirror:${PERMISSION_MIRRORS[0].key}`
    await ensureSystemRbac()
    // Estado de producción antes del deploy: `flota:view` dado a mano a un rol fuera del manifiesto
    // y a una persona; el permiso nuevo y la marca no existen.
    await inMemoryDb.insert(schema.rolePermissions).values({ roleId: "rol-prev", permissionId: "p-flot-view" }).onConflictDoNothing()
    await inMemoryDb.insert(schema.users).values({ id: "u-flota-qa", email: "qa-flota@example.cl", name: "QA Flota", hashedPassword: "x" }).onConflictDoNothing()
    await inMemoryDb.insert(schema.userPermissions).values({ userId: "u-flota-qa", permissionId: "p-flot-view" }).onConflictDoNothing()
    await inMemoryDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, "p-flot-export"))
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.permissionId, "p-flot-export"))
    await inMemoryDb.delete(schema.permissions).where(eq(schema.permissions.id, "p-flot-export"))
    await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, marker))

    await ensureSystemRbac()
    const roles = async () => (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, "p-flot-export"))).map((row) => row.roleId).sort()
    expect(await roles()).toEqual(expect.arrayContaining(["rol-admin", "rol-jefa", "rol-jefe-mant", "rol-prev"]))
    const users = await inMemoryDb.select().from(schema.userPermissions).where(eq(schema.userPermissions.permissionId, "p-flot-export"))
    expect(users.map((row) => row.userId)).toEqual(["u-flota-qa"])

    // Después manda la UI: si se le quita al rol, el siguiente deploy no lo devuelve.
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, "rol-prev"), eq(schema.rolePermissions.permissionId, "p-flot-export")))
    await ensureSystemRbac()
    expect(await roles()).not.toContain("rol-prev")
    // Deja la BD como la encontró: la prueba de `getUserCount` parte sin usuarios.
    await inMemoryDb.delete(schema.users).where(eq(schema.users.id, "u-flota-qa"))
    await inMemoryDb.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, "rol-prev"), eq(schema.rolePermissions.permissionId, "p-flot-view")))
  })

  it("cada espejo copia entre permisos que existen y tiene clave propia", async () => {
    const { SYSTEM_PERMISSIONS } = await import("@/lib/auth/system-rbac")
    const ids = new Set(SYSTEM_PERMISSIONS.map((permission) => permission.id))
    for (const mirror of PERMISSION_MIRRORS) {
      expect(ids.has(mirror.from), mirror.key).toBe(true)
      expect(ids.has(mirror.to), mirror.key).toBe(true)
    }
    expect(new Set(PERMISSION_MIRRORS.map((mirror) => mirror.key)).size).toBe(PERMISSION_MIRRORS.length)
  })

  /*
   * Decisión 2026-11-16: el Excel del stock de Bodega pasa a `warehouse:export`. Quien hoy lo
   * descarga con `warehouse:view_stock` (siete roles, entre ellos solicitante de faena) no lo pierde.
   */
  it("warehouse:export llega a los roles que veían el stock", async () => {
    const mirror = PERMISSION_MIRRORS.find((item) => item.to === "p-wh-export")!
    const marker = `rbac:permission-mirror:${mirror.key}`
    await ensureSystemRbac()
    await inMemoryDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, "p-wh-export"))
    await inMemoryDb.delete(schema.permissions).where(eq(schema.permissions.id, "p-wh-export"))
    await inMemoryDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, marker))

    await ensureSystemRbac()
    const holders = async (permissionId: string) => (await inMemoryDb.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.permissionId, permissionId))).map((row) => row.roleId).sort()
    expect(await holders("p-wh-export")).toEqual(expect.arrayContaining(await holders("p-wh-stock")))
  })

  it("getUserCount returns user count accurately", async () => {
    // Initial user count on empty db (since we haven't added users yet)
    await inMemoryDb.delete(schema.users)
    let countVal = await getUserCount()
    expect(countVal).toBe(0)

    // Insert user
    await inMemoryDb.insert(schema.users).values({
      id: "user-test-bootstrap",
      name: "Test User",
      email: "test@example.com",
      hashedPassword: "password_hash",
      isActive: true,
    })

    countVal = await getUserCount()
    expect(countVal).toBe(1)
  })

  it("generateInvitationToken returns base64url string", () => {
    const token = generateInvitationToken()
    expect(token).toBeTypeOf("string")
    expect(token.length).toBeGreaterThan(10)
  })

  it("hashInvitationToken returns hexadecimal sha256 hash", () => {
    const token = "my-token-123"
    const hashed = hashInvitationToken(token)
    expect(hashed).toBeTypeOf("string")
    expect(hashed).toHaveLength(64) // SHA-256 in hex is 64 characters
    expect(hashed).toBe(hashInvitationToken(token))
  })
})
