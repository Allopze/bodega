import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * El administrador de contrato recibió los catálogos del jefe de mantención (2026-12-23), que era un rol global:
 * equipos de servicio, estanques y el filtro de equipos de Analítica se acotan a sus faenas.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
const { session } = vi.hoisted(() => ({
  session: {
    user: {
      id: "u-t", email: "ana@example.com", isGlobal: false, worksiteIds: ["ws-a"], roles: [] as string[],
      permissions: ["admin:service_equipment", "admin:fleet_catalog", "analytics:view", "combustibles:view"],
    },
  },
}))
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/combustibles/revalidate", () => ({ revalidateFuel: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: async () => session,
  can: (current: typeof session, permission: string) => current.user.permissions.includes(permission),
}))

const equipment = await import("@/app/(app)/admin/equipos/actions")
const { loadEquipmentFormOptions } = await import("@/app/(app)/admin/equipos/form-options")
const storage = await import("@/app/(app)/admin/flota-catalogos/estanques-combustible/actions")
const { getFilterOptions } = await import("@/app/(app)/analitica/analytics-page.helpers")

const asSession = session as unknown as Session
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.set(key, value)
  return data
}
const equipmentForm = (values: Record<string, string>) => form({ code: "MG-1", name: "Monogás", kind: "monogas", isActive: "on", ...values })
const equipmentRow = async (id: string) => (await testDb.select().from(schema.serviceEquipment).where(eq(schema.serviceEquipment.id, id)))[0]!
const tankRow = async (id: string) => (await testDb.select().from(schema.fuelStorageLocations).where(eq(schema.fuelStorageLocations.id, id)))[0]!
const NONE = { ok: false }

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: "u-t", name: "Ana", email: "ana@example.com", hashedPassword: "x" })
  await testDb.insert(schema.worksites).values(["a", "b"].map((key) => ({ id: `ws-${key}`, name: `Faena ${key}`, code: `FN-${key}`, isActive: true, createdAt: now, updatedAt: now })))
  await testDb.insert(schema.serviceEquipment).values(["a", "b"].map((key) => ({ id: `eq-${key}`, code: `EQ-${key}`, name: `Equipo ${key}`, kind: "monogas", worksiteId: `ws-${key}` })))
  await testDb.insert(schema.fuelProducts).values({ id: "prod-t", code: "TEST", name: "Diésel prueba" } as typeof schema.fuelProducts.$inferInsert)
  await testDb.insert(schema.fuelStorageLocations).values(["a", "b"].map((key) => ({ id: `tk-${key}`, name: `Estanque ${key}`, worksiteId: `ws-${key}`, productId: "prod-t" })))
})

describe("equipos de servicio", () => {
  it("no deja crear, editar, mover ni dar de baja fuera de sus faenas", async () => {
    expect(await equipment.createServiceEquipment(NONE, equipmentForm({ worksiteId: "ws-b" }))).toMatchObject({ ok: false, fieldErrors: { worksiteId: [expect.any(String)] } })
    expect(await equipment.updateServiceEquipment(NONE, equipmentForm({ id: "eq-b", worksiteId: "ws-a" }))).toMatchObject({ ok: false, message: "Equipo no encontrado" })
    expect(await equipment.updateServiceEquipment(NONE, equipmentForm({ id: "eq-a", worksiteId: "ws-b" }))).toMatchObject({ ok: false })
    expect(await equipment.toggleServiceEquipmentActive(NONE, form({ id: "eq-b", activate: "false" }))).toMatchObject({ ok: false, message: "Equipo no encontrado" })
    expect(await equipmentRow("eq-a")).toMatchObject({ worksiteId: "ws-a", code: "EQ-a" })
    expect(await equipmentRow("eq-b")).toMatchObject({ worksiteId: "ws-b", isActive: true })
  })

  it("en su faena sí, y el formulario sólo ofrece sus faenas", async () => {
    expect(await equipment.createServiceEquipment(NONE, equipmentForm({ worksiteId: "ws-a" }))).toMatchObject({ ok: true })
    expect(await equipment.toggleServiceEquipmentActive(NONE, form({ id: "eq-a", activate: "false" }))).toMatchObject({ ok: true })
    expect((await loadEquipmentFormOptions(asSession, [])).worksites.map((row) => row.id)).toEqual(["ws-a"])
  })
})

describe("estanques de combustible", () => {
  it("no deja crear, editar, mover ni desactivar fuera de sus faenas", async () => {
    const values = { name: "Nuevo", productId: "prod-t" }
    expect(await storage.createFuelStorageLocationAction(NONE, form({ ...values, worksiteId: "ws-b" }))).toMatchObject({ ok: false, fieldErrors: { worksiteId: [expect.any(String)] } })
    expect(await storage.updateFuelStorageLocationAction(NONE, form({ ...values, id: "tk-b", worksiteId: "ws-a" }))).toMatchObject({ ok: false, message: "Estanque no encontrado" })
    expect(await storage.updateFuelStorageLocationAction(NONE, form({ ...values, id: "tk-a", worksiteId: "ws-b" }))).toMatchObject({ ok: false })
    expect(await storage.setFuelStorageLocationStatusAction("tk-b", false)).toMatchObject({ ok: false, message: "Estanque no encontrado" })
    expect(await tankRow("tk-a")).toMatchObject({ worksiteId: "ws-a", name: "Estanque a" })
    expect(await tankRow("tk-b")).toMatchObject({ worksiteId: "ws-b", isActive: true })
  })

  it("en su faena sí", async () => {
    expect(await storage.createFuelStorageLocationAction(NONE, form({ name: "Nuevo", productId: "prod-t", worksiteId: "ws-a" }))).toMatchObject({ ok: true })
    expect(await storage.setFuelStorageLocationStatusAction("tk-a", false)).toMatchObject({ ok: true })
  })
})

describe("filtro de Analítica", () => {
  it("ofrece sólo los equipos de sus faenas; un rol global, todos", async () => {
    const now = new Date().toISOString()
    await testDb.insert(schema.fuelVehicles).values(["a", "b"].map((key) => ({
      id: `v-${key}`, plate: `PLACA-${key}`, code: `C-${key}`, type: "camioneta", equipmentTypeId: "fet-camioneta", worksiteId: `ws-${key}`, isActive: true, createdAt: now, updatedAt: now,
    })))
    expect((await getFilterOptions(asSession)).vehicles.map((row) => row.id)).toEqual(["v-a"])
    session.user.isGlobal = true
    expect((await getFilterOptions(asSession)).vehicles.map((row) => row.id)).toEqual(["v-a", "v-b"])
    session.user.isGlobal = false
  })
})
