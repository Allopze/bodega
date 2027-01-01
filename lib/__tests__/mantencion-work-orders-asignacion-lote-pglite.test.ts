import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq, inArray } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { assignWorkOrdersSchema, createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * «Asignar a…» en lote desde «Por asignar» (crítica 2026-12-01, P1). El lote es la MISMA `assignWorkOrder` OT por OT:
 * mismo permiso, mismo alcance de faena, misma versión esperada, mismo evento y mismo aviso al mecánico. Una que falla no
 * deshace las demás. Postgres real (PGlite).
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))
vi.mock("@/lib/combustibles/copec-sync", () => ({ requestCopecRecheckFrom: async () => ({ requested: true }) }))

const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { listAssignableMechanics, listWorkOrders } = await import("@/lib/services/mantencion/work-orders/query")
const { getUserRbacById } = await import("@/lib/auth/rbac")

const today = todayInChile()
/** Jefatura con `mant:ot:manage` SÓLO en Biodiversa (rol no global): el alcance que el lote debe respetar. */
const JEFE_BIO = "u-jefe-bio"

async function actorOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}
async function viewerOf(userId: string) {
  const actor = await actorOf(userId)
  return { userId: actor.userId, email: `${userId}@chome.test`, permissions: actor.permissions, worksiteIds: actor.worksiteIds, isGlobal: actor.isGlobal }
}

function ok<T>(result: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(`Se esperaba éxito: ${result.message}`)
  return result.value
}

/** Una OT «por asignar» del equipo dado, pedida por la jefatura. */
async function pending(vehicleId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  return ok(await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId, repair: true, maintenance: false, requestDate: today,
    requesterName: "Ana Contrato", repairDescription: "Fuga de aceite en el motor", observations: null,
    annexItems: [], maintenanceItems: [], assignedToUserId: null, ...overrides,
  }))).id
}

async function rowsOf(ids: string[]) {
  return testDb.select().from(schema.mantWorkOrders).where(inArray(schema.mantWorkOrders.id, ids))
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  const now = new Date().toISOString()
  await testDb.insert(schema.roles).values({ id: "rol-test-manage-bio", name: "manage_bio_test", label: "Jefatura de faena (prueba)", description: "manage sólo en sus faenas", isGlobal: false })
  await testDb.insert(schema.rolePermissions).values([
    { roleId: "rol-test-manage-bio", permissionId: "p-mant-ot-manage" },
    { roleId: "rol-test-manage-bio", permissionId: "p-mant-ot-view-worksite" },
  ])
  await testDb.insert(schema.users).values({ id: JEFE_BIO, name: "Jefa Biodiversa", email: "jefa-bio@chome.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.userRoles).values({ userId: JEFE_BIO, roleId: "rol-test-manage-bio" })
  await testDb.insert(schema.worksiteUsers).values({ userId: JEFE_BIO, worksiteId: IDS.wsBio, isPrimary: true })
})

beforeEach(async () => {
  for (const table of [schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantWorkOrders, schema.mantFolioCounters, schema.notifications, schema.auditLog]) {
    await testDb.delete(table)
  }
})

describe("asignar en lote", () => {
  it("asigna cada OT con su evento y su aviso; la de versión vieja no se asigna y no deshace las demás", async () => {
    const [a, b, c] = [await pending(IDS.truckBio), await pending(IDS.machineBio), await pending(IDS.truckCho)]
    const result = ok(await transitions.assignWorkOrders(await actorOf(IDS.jefe), {
      assignedToUserId: IDS.mecBio,
      workOrders: [{ workOrderId: a, expectedVersion: 1 }, { workOrderId: b, expectedVersion: 7 }, { workOrderId: c, expectedVersion: 1 }],
    }))
    expect(result.assigned.map((item) => item.workOrderId)).toEqual([a, c])
    expect(result.assigned.every((item) => item.version === 2)).toBe(true)
    expect(result.failed).toEqual([{ workOrderId: b, message: expect.stringContaining("otra sesión") }])

    const byId = new Map((await rowsOf([a, b, c])).map((row) => [row.id, row]))
    expect(byId.get(a)).toMatchObject({ status: "asignada", assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe })
    expect(byId.get(c)).toMatchObject({ status: "asignada", assignedToUserId: IDS.mecBio })
    expect(byId.get(b)).toMatchObject({ status: "solicitada", assignedToUserId: null, version: 1 })

    // La misma auditoría que la asignación de a una: un evento «assigned» por OT asignada, ninguno en la que falló.
    const events = await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.type, "assigned"))
    expect(events.map((event) => event.workOrderId).sort()).toEqual([a, c].sort())
    // Y el mismo aviso: uno al mecánico por cada OT asignada.
    await settle()
    const notices = (await testDb.select().from(schema.notifications)).filter((notice) => notice.type === "mant_ot_assigned")
    expect(notices.map((notice) => notice.userId)).toEqual([IDS.mecBio, IDS.mecBio])
  })

  it("alcance: la jefatura de una faena asigna lo suyo y la OT de otra faena queda fuera, con el motivo de la ficha", async () => {
    const [bio, cho] = [await pending(IDS.truckBio), await pending(IDS.truckCho)]
    const result = ok(await transitions.assignWorkOrders(await actorOf(JEFE_BIO), {
      assignedToUserId: IDS.mecBio2,
      workOrders: [{ workOrderId: bio, expectedVersion: 1 }, { workOrderId: cho, expectedVersion: 1 }],
    }))
    expect(result.assigned.map((item) => item.workOrderId)).toEqual([bio])
    expect(result.failed).toEqual([{ workOrderId: cho, message: "El equipo de esta OT es de otra faena: no es de tu alcance." }])
    expect((await rowsOf([cho]))[0]).toMatchObject({ status: "solicitada", assignedToUserId: null })
  })

  it("permiso: sin `mant:ot:manage` el servicio no asigna ninguna, aunque la acción se saltara", async () => {
    const id = await pending(IDS.truckBio)
    const result = ok(await transitions.assignWorkOrders(await actorOf(IDS.supBio), {
      assignedToUserId: IDS.mecBio,
      workOrders: [{ workOrderId: id, expectedVersion: 1 }],
    }))
    expect(result.assigned).toEqual([])
    expect(result.failed).toEqual([{ workOrderId: id, message: "No tienes permiso para esta acción." }])
    expect((await rowsOf([id]))[0]?.status).toBe("solicitada")
  })

  it("un mecánico inactivo o sin `execute` rechaza el lote entero sin tocar ninguna OT", async () => {
    const id = await pending(IDS.truckBio)
    for (const mechanic of [IDS.inactive, IDS.plain]) {
      const result = await transitions.assignWorkOrders(await actorOf(IDS.jefe), { assignedToUserId: mechanic, workOrders: [{ workOrderId: id, expectedVersion: 1 }] })
      expect(result).toMatchObject({ ok: false, field: "assignedToUserId" })
    }
    expect((await rowsOf([id]))[0]).toMatchObject({ status: "solicitada", version: 1 })
    expect(await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.type, "assigned"))).toEqual([])
  })

  it("el esquema pone el tope (50) y no acepta una OT repetida", () => {
    const item = { workOrderId: "ot-1", expectedVersion: 1 }
    expect(assignWorkOrdersSchema.safeParse({ assignedToUserId: IDS.mecBio, workOrders: Array.from({ length: 50 }, (_, i) => ({ ...item, workOrderId: `ot-${i}` })) }).success).toBe(true)
    expect(assignWorkOrdersSchema.safeParse({ assignedToUserId: IDS.mecBio, workOrders: Array.from({ length: 51 }, (_, i) => ({ ...item, workOrderId: `ot-${i}` })) }).success).toBe(false)
    expect(assignWorkOrdersSchema.safeParse({ assignedToUserId: IDS.mecBio, workOrders: [item, item] }).success).toBe(false)
  })
})

describe("lo que la lista necesita para asignar", () => {
  it("cada fila trae su versión, el problema pedido y si Flota tiene el equipo detenido", async () => {
    const repair = await pending(IDS.truckBio)
    const maintenance = await pending(IDS.machineBio, { repair: false, maintenance: true, repairDescription: null, maintenanceItems: ["Cambio de aceite", "Engrase general"] })
    await testDb.update(schema.fuelVehicles).set({ operationalStatus: "reparacion" }).where(eq(schema.fuelVehicles.id, IDS.machineBio))
    try {
      const { rows } = await listWorkOrders(await viewerOf(IDS.jefe), { tab: "solicitada", page: 1, pageSize: 25 })
      const byId = new Map(rows.map((row) => [row.id, row]))
      expect(byId.get(repair)).toMatchObject({ version: 1, problem: "Fuga de aceite en el motor", equipmentStopped: false, equipmentOverdue: false, equipmentUrgentNote: false })
      // Sin descripción de reparación, el problema son los trabajos pedidos.
      expect(byId.get(maintenance)).toMatchObject({ version: 1, problem: "Cambio de aceite · Engrase general", equipmentStopped: true })
    } finally {
      await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo" }).where(eq(schema.fuelVehicles.id, IDS.machineBio))
    }
  })

  it("una nota de pedido abierta y urgente del equipo marca la OT por asignar; una cerrada no (crítica 2026-12-01, P9)", async () => {
    const urgent = await pending(IDS.truckBio)
    const quiet = await pending(IDS.machineBio, { repair: false, maintenance: true, repairDescription: null, maintenanceItems: ["Cambio de aceite"] })
    const noteBase = { worksiteId: IDS.wsBio, vehicleId: IDS.truckBio, requestedByUserId: IDS.jefe, urgent: true, equipmentStopped: false, legacyWithoutWorkOrder: true }
    await testDb.insert(schema.mantPartsNotes).values({ id: "np-p9-abierta", code: "NP-P9-0001", status: "enviada", ...noteBase })
    await testDb.insert(schema.mantPartsNotes).values({ id: "np-p9-cerrada", code: "NP-P9-0002", status: "cerrada", ...noteBase, vehicleId: IDS.machineBio })
    try {
      const { rows } = await listWorkOrders(await viewerOf(IDS.jefe), { tab: "solicitada", page: 1, pageSize: 25 })
      const byId = new Map(rows.map((row) => [row.id, row]))
      expect(byId.get(urgent)).toMatchObject({ equipmentUrgentNote: true })
      expect(byId.get(quiet)).toMatchObject({ equipmentUrgentNote: false })
    } finally {
      await testDb.delete(schema.mantPartsNotes).where(inArray(schema.mantPartsNotes.id, ["np-p9-abierta", "np-p9-cerrada"]))
    }
  })

  it("los mecánicos asignables traen sus faenas (ids y nombres) y su carga de OT abiertas; quién es elegible no cambia", async () => {
    const [a, b] = [await pending(IDS.truckBio), await pending(IDS.truckCho)]
    ok(await transitions.assignWorkOrders(await actorOf(IDS.jefe), { assignedToUserId: IDS.mecCho, workOrders: [{ workOrderId: a, expectedVersion: 1 }, { workOrderId: b, expectedVersion: 1 }] }))
    const mechanics = await listAssignableMechanics()
    expect(mechanics.find((mechanic) => mechanic.id === IDS.mecCho)).toMatchObject({ worksiteIds: [IDS.wsCho], worksiteNames: ["Cholguán"], openWorkOrders: 2 })
    expect(mechanics.find((mechanic) => mechanic.id === IDS.mecBio)).toMatchObject({ worksiteIds: [IDS.wsBio], openWorkOrders: 0 })
    expect(mechanics.map((mechanic) => mechanic.id)).toEqual(expect.arrayContaining([IDS.mecBio, IDS.mecBio2, IDS.mecCho, IDS.jefe, IDS.supBio]))
    expect(mechanics.map((mechanic) => mechanic.id)).not.toContain(IDS.inactive)
    // El rol de mecánico separa a quien sólo ejecuta por otro rol (jefatura): quién es elegible no cambia.
    expect(mechanics.find((mechanic) => mechanic.id === IDS.mecBio)).toMatchObject({ isMechanicRole: true })
    expect(mechanics.find((mechanic) => mechanic.id === IDS.jefe)).toMatchObject({ isMechanicRole: false })
  })

  it("el administrador de contrato no sale entre los mecánicos ni se le puede asignar una OT, salvo que además tenga el rol", async () => {
    const listed = async () => (await listAssignableMechanics()).map((mechanic) => mechanic.id)
    const id = await pending(IDS.truckBio)
    const assign = async () => transitions.assignWorkOrders(await actorOf(IDS.adminBio), { assignedToUserId: IDS.adminBio, workOrders: [{ workOrderId: id, expectedVersion: 1 }] })
    expect(await listed()).not.toContain(IDS.adminBio)
    expect((await assign()).ok).toBe(false)

    const both = { userId: IDS.adminBio, roleId: "rol-mecanico" }
    await testDb.insert(schema.userRoles).values(both)
    try {
      expect(await listed()).toContain(IDS.adminBio)
      ok(await assign())
    } finally {
      await testDb.delete(schema.userRoles).where(and(eq(schema.userRoles.userId, both.userId), eq(schema.userRoles.roleId, both.roleId)))
    }
  })

  it("cada mecánico dice si tiene la app conectada y cuándo sincronizó (AV-7, F9); sin credencial vigente, «sin app»", async () => {
    const { issueDeviceCredential, revokeDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
    const connected = await issueDeviceCredential({ userId: IDS.mecBio, deviceId: crypto.randomUUID() })
    const revoked = await issueDeviceCredential({ userId: IDS.mecBio2, deviceId: crypto.randomUUID() })
    await revokeDeviceCredential({ credentialId: revoked.credentialId, actorUserId: IDS.jefe })
    try {
      const mechanics = await listAssignableMechanics()
      expect(mechanics.find((mechanic) => mechanic.id === IDS.mecBio)?.appState).toEqual({ connected: true, lastUsedAt: null })
      expect(mechanics.find((mechanic) => mechanic.id === IDS.mecBio2)?.appState).toEqual({ connected: false, lastUsedAt: null })
      expect(mechanics.find((mechanic) => mechanic.id === IDS.mecCho)?.appState).toEqual({ connected: false, lastUsedAt: null })
      // Todos traen el dato: el selector no tiene que adivinar.
      expect(mechanics.every((mechanic) => mechanic.appState !== undefined)).toBe(true)
    } finally {
      await testDb.delete(schema.mantDeviceCredentials).where(inArray(schema.mantDeviceCredentials.id, [connected.credentialId, revoked.credentialId]))
    }
  })
})
