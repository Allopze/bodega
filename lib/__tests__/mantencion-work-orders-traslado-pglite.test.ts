import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Una OT abierta impide cambiar de faena al equipo (2026-12-02): el traslado se rechaza mientras la OT no se
 * cierre o se anule. Cerrada la OT, el equipo pasa a su nueva faena y la OT queda imputada a la faena donde se
 * hizo (`mant_work_orders.worksite_id`, que el traslado no toca). La faena actual del equipo
 * (`fuel_vehicles.worksite_id`) sólo cambia por `transferVehiclesTx`. Postgres real (PGlite).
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
const { loadWorkOrderDetail } = await import("@/lib/services/mantencion/work-orders/query")
const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { transferVehiclesTx, OPEN_WORK_ORDER_BLOCK } = await import("@/lib/services/fleet-transfers")

const today = todayInChile()
/** Tercera faena con su propio administrador de contrato: no tiene nada que ver con el traslado. */
const ADMIN_ARA = "u-admin-ara"

async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    rbac,
    sync: {
      userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
      viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
    },
  }
}
async function actorOf(userId: string) {
  const { rbac } = await contextOf(userId)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}
async function viewerOf(userId: string) {
  return (await contextOf(userId)).sync.viewer
}

function ok<T>(result: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(`Se esperaba éxito: ${result.message}`)
  return result.value
}
function refused(result: { ok: boolean; message?: string; code?: string }) {
  if (result.ok) throw new Error("Se esperaba un rechazo")
  return result as { ok: false; message: string; code?: string }
}

const entry = (): WorkOrderEntryPayload => ({
  workshopKind: "interno", workshopId: null, workshopManagerName: "Don Pedro", operatorDriverId: IDS.driver1, operatorName: null,
  entryAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), odometer: 12_000, hourmeter: null,
  estimatedDeliveryDate: addDaysToPlainDate(today, 3),
})

async function row(id: string) {
  const [ot] = await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, id))
  if (!ot) throw new Error("OT inexistente")
  return ot
}

/** Una OT del equipo KA-135 (faena de imputación: Biodiversa) que sale de taller y queda «por recibir». */
async function finishedInBio(): Promise<string> {
  const created = ok(await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today,
    requesterName: "Ana Contrato", repairDescription: "Fuga de aceite en el motor", observations: null,
    annexItems: ["Cambiar manguera de aire"], maintenanceItems: [], assignedToUserId: null,
  })))
  const mechanic = await actorOf(IDS.mecBio)
  ok(await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: created.id, assignedToUserId: IDS.mecBio }))
  ok(await transitions.startWorkOrder(mechanic, { workOrderId: created.id, entry: entry() }))
  const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, created.id))
  ok(await transitions.markWorkOrderItems(mechanic, { workOrderId: created.id, marks: items.map((item) => ({ itemId: item.id, done: "si" as const, note: null })), added: [] }))
  const photoId = crypto.randomUUID()
  await insertOrphanPhoto(testDb, { id: photoId, userId: IDS.mecBio, kind: "correctiva" })
  const input = syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading: 12_010, workDate: today, signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false, correctsRecordId: null,
    kind: "C", oilIds: [IDS.oilMotor], noOilChange: false, executor: { kind: "yo" },
    jobs: [{ workTypeId: IDS.wtMec, hours: 2, noParts: false, parts: [{ quantity: 1, description: "Manguera" }] }],
    description: "Cambio de manguera de aire", inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null,
    driverIds: [IDS.driver1], photos: [{ id: photoId, kind: "correctiva" }], workOrderId: created.id,
  })
  const outcome = await createRecord(input, (await contextOf(IDS.mecBio)).sync)
  if (!outcome.body.ok) throw new Error(`Registro rechazado: ${outcome.body.message}`)
  ok(await transitions.finishWorkOrder(mechanic, { workOrderId: created.id, exitAt: new Date(Date.now() - 60_000).toISOString(), note: null, workPerformed: "Cambio de manguera", diagnosis: "Manguera de aire rota en el colector" }))
  return created.id
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({ id: ADMIN_ARA, name: "Rosa Contrato Arauco", email: "rosa@chome.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.userRoles).values({ userId: ADMIN_ARA, roleId: "rol-admin-contrato" })
  await testDb.insert(schema.worksiteUsers).values({ userId: ADMIN_ARA, worksiteId: IDS.wsAra, isPrimary: true })
})

beforeEach(async () => {
  for (const table of [
    schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantRecordObservations, schema.mantRecordVoids, schema.mantWorkshopUpdates,
    schema.mantRecordPhotos, schema.mantRecords, schema.mantWorkOrders, schema.mantFolioCounters, schema.notifications, schema.auditLog,
    schema.fuelVehicleOperationalIntervals,
  ]) await testDb.delete(table)
  await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo" })
})

describe("con la OT abierta el equipo no cambia de faena; cerrada la OT, sí", () => {
  it("el traslado se rechaza mientras la OT está abierta; cerrada, el equipo pasa y la OT queda en su faena de imputación", async () => {
    const id = await finishedInBio()
    const adminBio = await actorOf(IDS.adminBio)
    const adminCho = await actorOf(IDS.adminCho)
    const move = () => testDb.transaction((tx) => transferVehiclesTx(
      tx,
      { userId: IDS.jefe, email: "jefe@chome.test", scope: "all" },
      { toWorksiteId: IDS.wsCho, effectiveDate: today, reason: "Refuerzo de la faena Cholguán", authorizedBy: "Gerencia", vehicleIds: [IDS.truckBio] },
      today,
    ))
    const vehicleWorksite = async () => (await testDb.select({ worksiteId: schema.fuelVehicles.worksiteId }).from(schema.fuelVehicles)
      .where(eq(schema.fuelVehicles.id, IDS.truckBio)))[0]?.worksiteId

    // ── OT abierta (trabajo terminado, por recibir): el traslado se rechaza y el equipo no se mueve. ──
    expect(await move()).toEqual({ ok: false, message: "Revisa los equipos marcados.", rowErrors: { [IDS.truckBio]: OPEN_WORK_ORDER_BLOCK } })
    expect(await vehicleWorksite()).toBe(IDS.wsBio)
    expect((await row(id)).status).toBe("trabajo_terminado")
    // Mientras el equipo está en Biodiversa, Cholguán no la ve ni la puede recibir.
    expect(await loadWorkOrderDetail(await viewerOf(IDS.adminCho), id)).toBeNull()
    expect(refused(await transitions.receiveWorkOrder(adminCho, { workOrderId: id, receivedAt: new Date().toISOString(), receiverName: "Carlos" })).code).toBe("forbidden")

    // ── La recibe y da la conformidad Biodiversa, que es su faena actual. Cerrada, el traslado pasa. ──
    ok(await transitions.receiveWorkOrder(adminBio, { workOrderId: id, receivedAt: new Date().toISOString(), receiverName: "Carlos Retira" }))
    ok(await transitions.conformWorkOrder(adminBio, { workOrderId: id, faenaReceivedAt: new Date().toISOString(), faenaReceiverName: "Carlos Faena" }))
    expect((await row(id)).status).toBe("cerrada")
    expect((await move()).ok).toBe(true)
    expect(await vehicleWorksite()).toBe(IDS.wsCho)
    // La OT cerrada queda imputada a Biodiversa: el traslado no la reescribe.
    expect(await row(id)).toMatchObject({ status: "cerrada", worksiteId: IDS.wsBio })
  })
})
