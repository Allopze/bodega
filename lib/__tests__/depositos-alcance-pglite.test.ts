import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * Los depósitos (Flor del Laja) no tienen administrador: sus equipos los atiende quien puede trasladar equipos, sin tener
 * el depósito asignado (ADR 0001, D42, 2026-12-23). Vale para Mantención y la flota; en Prevención el depósito no es faena de nadie.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/combustibles/copec-sync", () => ({ requestCopecRecheckFrom: vi.fn(async () => ({ requested: true })) }))

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { canAccessWorksite, canAccessWorksiteOrDepot, serviceScopeWithDepots, serviceWorksiteScope } = await import("@/lib/auth/scope")
const { viewerFromSession } = await import("@/lib/services/mantencion/access")
const { getUserIdsWithPermissionForWorksite } = await import("@/lib/services/notification-targeting")
const { resolveWorksiteOwners } = await import("@/lib/services/notification-owners")
const { transferVehicles } = await import("@/lib/services/fleet-transfers")

const TODAY = "2026-11-18"
const PERMS = ["flota:transfer", "mant:ot:manage", "mant:np:approve", "prevention:capa:close"]

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC: ${userId}`)
  return { expires: "", user: { ...rbac } } as unknown as Session
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await testDb.insert(schema.worksites).values([
    { id: "ws-a", name: "Santa Fe", code: "A" },
    { id: "ws-b", name: "Teno", code: "B" },
    { id: "ws-dep", name: "Flor del Laja", code: "DEP", kind: "deposito" },
    { id: "ws-dep-old", name: "Depósito cerrado", code: "DEP-OLD", kind: "deposito", isActive: false },
  ])
  await testDb.insert(schema.users).values(["adm-a", "adm-b", "mec", "glob"].map((id) => ({ id, name: id, email: `${id}@example.com`, hashedPassword: "x" })))
  await testDb.insert(schema.roles).values([
    { id: "r-adm", name: "qa_admin_contrato", label: "Administrador QA" },
    { id: "r-mec", name: "qa_mecanico", label: "Mecánico QA" },
    { id: "r-glob", name: "qa_global", label: "Global QA", isGlobal: true },
  ])
  await testDb.insert(schema.permissions).values(PERMS.map((name) => ({ id: `p-${name}`, name, module: name.split(":")[0]! }))).onConflictDoNothing()
  const ids = new Map((await testDb.select({ id: schema.permissions.id, name: schema.permissions.name }).from(schema.permissions)).map((row) => [row.name, row.id]))
  const grant = (roleId: string, names: string[]) => names.map((name) => ({ roleId, permissionId: ids.get(name)! }))
  await testDb.insert(schema.rolePermissions).values([...grant("r-adm", PERMS), ...grant("r-glob", PERMS), ...grant("r-mec", ["mant:ot:manage"])])
  await testDb.insert(schema.userRoles).values([
    { userId: "adm-a", roleId: "r-adm" }, { userId: "adm-b", roleId: "r-adm" }, { userId: "mec", roleId: "r-mec" }, { userId: "glob", roleId: "r-glob" },
  ])
  await testDb.insert(schema.worksiteUsers).values([
    { userId: "adm-a", worksiteId: "ws-a", isPrimary: true }, { userId: "adm-b", worksiteId: "ws-b", isPrimary: true }, { userId: "mec", worksiteId: "ws-a", isPrimary: true },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-t", slug: "t-t", name: "Camión", category: "truck", defaultMeterType: "odometer" })
  await testDb.insert(schema.fuelVehicles).values({
    id: "v-1", plate: "DEP-1", code: "KA-1", type: "Camión", equipmentTypeId: "fet-t", meterType: "odometer", performanceUnit: "km_per_liter", worksiteId: "ws-a",
  })
})

describe("alcance de los depósitos", () => {
  it("la sesión de quien traslada trae los depósitos activos aparte de sus faenas", async () => {
    const admin = await sessionOf("adm-a")
    expect(admin.user.worksiteIds).toEqual(["ws-a"])
    expect(admin.user.depotWorksiteIds).toEqual(["ws-dep"])
    // Sin pedirlo, el depósito no es una faena suya: así lo ven Prevención, Solicitudes y Bodega.
    expect(serviceWorksiteScope(admin)).toEqual(["ws-a"])
    expect(canAccessWorksite(admin, "ws-dep")).toBe(false)
    // Donde se trata de los equipos, sí. Las faenas ajenas siguen cerradas.
    expect(serviceScopeWithDepots(admin)).toEqual(["ws-a", "ws-dep"])
    expect(canAccessWorksiteOrDepot(admin, "ws-dep")).toBe(true)
    expect(canAccessWorksiteOrDepot(admin, "ws-b")).toBe(false)
    expect(viewerFromSession(admin).worksiteIds).toEqual(["ws-a", "ws-dep"])
  })

  it("quien no puede trasladar no recibe el depósito, y un rol global no lo necesita", async () => {
    const mechanic = await sessionOf("mec")
    expect(mechanic.user.depotWorksiteIds).toEqual([])
    expect(canAccessWorksiteOrDepot(mechanic, "ws-dep")).toBe(false)
    const global = await sessionOf("glob")
    expect(global.user.depotWorksiteIds).toEqual([])
    expect(serviceScopeWithDepots(global)).toBe("all")
  })

  it("deja el equipo en el depósito y otro administrador se lo lleva a su faena", async () => {
    const actor = async (userId: string) => ({ userId, email: null, scope: serviceScopeWithDepots(await sessionOf(userId)) })
    const base = { reason: "Se deja para mantención", authorizedBy: "Gerencia", vehicleIds: ["v-1"] }
    expect((await transferVehicles(await actor("adm-a"), { ...base, toWorksiteId: "ws-dep", effectiveDate: "2026-11-10" }, TODAY)).ok).toBe(true)
    expect((await transferVehicles(await actor("adm-b"), { ...base, toWorksiteId: "ws-b", effectiveDate: "2026-11-15" }, TODAY)).ok).toBe(true)
    // Ya está en Teno: quien lo dejó no lo puede tomar.
    const taken = await transferVehicles(await actor("adm-a"), { ...base, toWorksiteId: "ws-a", effectiveDate: "2026-11-17" }, TODAY)
    expect(taken.ok === false && taken.rowErrors?.["v-1"]).toBe("Es de Teno, una faena que no administras.")
  })

  it("los avisos y pendientes de Mantención del depósito son de quienes lo atienden; los de Prevención, no", async () => {
    expect((await getUserIdsWithPermissionForWorksite("mant:ot:manage", "ws-dep")).toSorted()).toEqual(["adm-a", "adm-b", "glob"])
    expect(await getUserIdsWithPermissionForWorksite("prevention:capa:close", "ws-dep")).toEqual(["glob"])
    expect((await getUserIdsWithPermissionForWorksite("mant:ot:manage", "ws-a")).toSorted()).toEqual(["adm-a", "glob", "mec"])
    expect((await resolveWorksiteOwners("np_approve", "ws-dep")).toSorted()).toEqual(["adm-a", "adm-b"])
    expect(await resolveWorksiteOwners("capa_close", "ws-dep")).toEqual(["glob"])
  })
})
