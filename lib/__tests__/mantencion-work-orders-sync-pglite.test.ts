import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, workOrderOpRequestSchema, type MantCatalog, type WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { nameKey } from "@/lib/mantencion/normalize"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { getRequest, jsonRequest, readJson } from "./mantencion-sync-http-helpers"
import { IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Órdenes de trabajo desde el teléfono: `POST /sync/ot` idempotente por `id`,
 * enlace registro ↔ OT (422/409), y la OT en el catálogo de la app (con ETag y
 * el interruptor del submódulo). Postgres real (PGlite con todas las migraciones).
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const { applyWorkOrderOp } = await import("@/lib/services/mantencion/work-orders/sync-ops")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { setSubmoduleToggle } = await import("@/lib/services/module-toggles")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const otRoute = await import("@/app/api/mantencion/sync/ot/route")
const catalogRoute = await import("@/app/api/mantencion/sync/catalogo/route")

const today = todayInChile()

async function contextOf(userId: string) {
  const rbac = (await getUserRbacById(userId, true))!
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

const OWN = { bio: "wk-own-bio", cho: "wk-own-cho", off: "wk-own-off" }

const tokens = new Map<string, string>()
async function tokenOf(userId: string) {
  const cached = tokens.get(userId)
  if (cached) return cached
  const { token } = await issueDeviceCredential({ userId, deviceId: crypto.randomUUID() })
  tokens.set(userId, token)
  return token
}

const entry = (overrides: Partial<WorkOrderEntryPayload> = {}): WorkOrderEntryPayload => ({
  workshopKind: "interno", workshopId: null, workshopManagerName: null, operatorDriverId: null, operatorName: null,
  entryAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), odometer: 12_000, hourmeter: null,
  estimatedDeliveryDate: addDaysToPlainDate(today, 3), ...overrides,
})

const base = (workOrderId: string, id: string = crypto.randomUUID()) => ({ id, workOrderId, createdAt: new Date().toISOString(), deviceId: crypto.randomUUID() })
const op = (payload: Record<string, unknown>) => workOrderOpRequestSchema.parse(payload)

async function send(userId: string, payload: Record<string, unknown>) {
  const outcome = await applyWorkOrderOp(op(payload), (await contextOf(userId)).sync)
  return outcome
}

// La jefatura crea «por asignar» (la del administrador de contrato nace asignada al mecánico de su faena).
async function newOt(overrides: Record<string, unknown> = {}, creator: string = IDS.jefe) {
  const result = await createWorkOrder(await actorOf(creator), createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today, requesterName: "Ana Contrato",
    repairDescription: "Fuga de aceite en el motor", observations: null, annexItems: ["Cambiar manguera de aire"], maintenanceItems: [],
    assignedToUserId: null, ...overrides,
  }))
  if (!result.ok) throw new Error(result.message)
  return result.value.id
}
async function inWorkshop(mechanic: string = IDS.mecBio, overrides: Record<string, unknown> = {}, odometer = 12_000) {
  const id = await newOt(overrides, IDS.jefe)
  const assign = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: id, assignedToUserId: mechanic })
  if (!assign.ok) throw new Error(assign.message)
  // La lectura de ingreso no puede quedar bajo la lectura inicial del equipo (EQ-2): cada caso pasa la suya.
  const start = await transitions.startWorkOrder(await actorOf(mechanic), { workOrderId: id, entry: entry({ odometer }) })
  if (!start.ok) throw new Error(start.message)
  return id
}

let readingCounter = 0
function recordBody(photoId: string, vehicleId: string, overrides: Record<string, unknown> = {}) {
  readingCounter += 10
  return {
    id: crypto.randomUUID(), vehicleId, reading: 12_000 + readingCounter, workDate: today, signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false, correctsRecordId: null,
    kind: "C", oilIds: [IDS.oilMotor], noOilChange: false, executor: { kind: "yo" },
    jobs: [{ workTypeId: IDS.wtMec, hours: 2, noParts: false, parts: [{ quantity: 1, description: "Manguera" }] }],
    description: "Cambio de manguera de aire", inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null,
    driverIds: [IDS.driver1], photos: [{ id: photoId, kind: "correctiva" }], ...overrides,
  }
}
async function record(userId: string, vehicleId: string, overrides: Record<string, unknown> = {}) {
  const photoId = crypto.randomUUID()
  await insertOrphanPhoto(testDb, { id: photoId, userId, kind: "correctiva" })
  const input = syncRecordSchema.parse(recordBody(photoId, vehicleId, overrides))
  return { input, outcome: await createRecord(input, (await contextOf(userId)).sync) }
}

async function row(id: string) {
  return (await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, id)))[0]!
}
async function eventsOf(id: string) {
  return testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, id)).orderBy(asc(schema.mantWorkOrderEvents.createdAt))
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  // Talleres propios (2026-12-17): uno de la faena de la OT, uno de otra faena y uno desactivado.
  const own = (id: string, name: string, worksiteId: string, isActive = true) => ({ id, name, nameKey: nameKey(name), kind: "interno", worksiteId, isActive })
  await testDb.insert(schema.mantWorkshops).values([
    own(OWN.bio, "Taller Biodiversa", IDS.wsBio), own(OWN.cho, "Taller Cholguán", IDS.wsCho), own(OWN.off, "Taller Antiguo", IDS.wsBio, false),
  ])
})

beforeEach(async () => {
  for (const table of [
    schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantRecordObservations, schema.mantRecordVoids, schema.mantWorkshopUpdates,
    schema.mantRecordPhotos, schema.mantRecords, schema.mantWorkOrders, schema.mantFolioCounters, schema.notifications, schema.auditLog,
    schema.fuelVehicleOperationalIntervals, schema.rateLimits,
  ]) await testDb.delete(table)
  await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo" })
  await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", true, { userId: IDS.jefe })
  readingCounter = 0
})

async function assignedTo(mechanic: string = IDS.mecBio, overrides: Record<string, unknown> = {}) {
  const id = await newOt(overrides)
  const assign = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: id, assignedToUserId: mechanic })
  if (!assign.ok) throw new Error(assign.message)
  return id
}
const startOp = (id: string) => ({ ...base(id), action: "start", entry: entry() })

describe("POST /sync/ot: idempotencia", () => {
  it("la misma operación enviada tres veces deja UN evento y devuelve siempre la misma OT", async () => {
    const id = await assignedTo()
    const payload = startOp(id)
    const first = await send(IDS.mecBio, payload)
    const second = await send(IDS.mecBio, payload)
    const third = await send(IDS.mecBio, payload)
    expect([first.status, second.status, third.status]).toEqual([200, 200, 200])
    if (!first.body.ok || !second.body.ok || !third.body.ok) throw new Error("se esperaba éxito")
    expect([first.body.duplicate, second.body.duplicate, third.body.duplicate]).toEqual([false, true, true])
    expect(first.body).toMatchObject({ workOrderId: id, status: "en_ejecucion", id: payload.id })
    expect(second.body.receivedAt).toBe(first.body.receivedAt)
    expect((await eventsOf(id)).filter((event) => event.clientOpId === payload.id)).toHaveLength(1)
    expect(await row(id)).toMatchObject({ status: "en_ejecucion", assignedToUserId: IDS.mecBio, version: 3 })
  })

  it("envíos simultáneos de la misma operación: un solo evento", async () => {
    const id = await assignedTo()
    const payload = startOp(id)
    const results = await Promise.all([send(IDS.mecBio, payload), send(IDS.mecBio, payload), send(IDS.mecBio, payload)])
    expect(results.every((result) => result.status === 200)).toBe(true)
    expect(results.filter((result) => result.body.ok && !result.body.duplicate)).toHaveLength(1)
    expect((await eventsOf(id)).filter((event) => event.clientOpId === payload.id)).toHaveLength(1)
  })

  it("un identificador de operación de otra persona es un 409, también si la OT es otra", async () => {
    const id = await assignedTo(IDS.mecBio)
    const other = await assignedTo(IDS.mecBio2)
    const payload = startOp(id)
    expect((await send(IDS.mecBio, payload)).status).toBe(200)
    const stolen = await send(IDS.mecBio2, { ...payload, workOrderId: other })
    expect(stolen.status).toBe(409)
    expect(stolen.body).toMatchObject({ ok: false, code: "rejected" })
    expect((await row(other)).status).toBe("asignada")
  })

  it("una OT inexistente o sin permiso de ejecutar es un 422", async () => {
    expect((await send(IDS.mecBio, startOp("no-existe"))).status).toBe(422)
    const id = await assignedTo()
    const noExecute = await applyWorkOrderOp(op(startOp(id)), (await contextOf(IDS.plain)).sync)
    expect(noExecute.status).toBe(422)
    expect((await row(id)).status).toBe("asignada")
  })
})

describe("POST /sync/ot: «tomar» se retiró", () => {
  it("un «tomar» que quedó en la cola de un teléfono es un 422 legible y la OT sigue por asignar", async () => {
    const id = await newOt()
    const late = await send(IDS.mecBio, { ...base(id), action: "take" })
    expect(late.status).toBe(422)
    if (late.body.ok) throw new Error("se esperaba rechazo")
    expect(late.body.message).toContain("Las OT las asigna la jefatura")
    expect(await row(id)).toMatchObject({ status: "solicitada", assignedToUserId: null })
  })

  it("un «tomar» que ya se había aplicado antes del cambio sigue respondiendo su duplicado (200)", async () => {
    const id = await assignedTo()
    const payload = { ...base(id), action: "take" }
    await testDb.insert(schema.mantWorkOrderEvents).values({
      id: crypto.randomUUID(), workOrderId: id, type: "taken", fromStatus: "solicitada", toStatus: "asignada", actorUserId: IDS.mecBio, clientOpId: payload.id, changeSet: {},
    })
    expect((await send(IDS.mecBio, payload)).body).toMatchObject({ ok: true, duplicate: true, workOrderId: id })
  })
})

describe("POST /sync/ot: el flujo del mecánico", () => {
  it("ingreso → fecha estimada → ítems (con uno agregado por el teléfono) → registro → terminar", async () => {
    // La jefatura la asigna a un mecánico de otra faena.
    const mecanico = IDS.mecCho
    const id = await assignedTo(mecanico)

    const early = await send(mecanico, { ...base(id), action: "finish", exitAt: new Date().toISOString(), note: null })
    expect(early.status).toBe(409)

    const start = await send(mecanico, { ...base(id), action: "start", entry: entry({ workshopKind: "externo", workshopId: IDS.workshop, workshopManagerName: "Don Pedro", operatorDriverId: IDS.driver2 }) })
    expect(start.status).toBe(200)
    // Una faena distinta a la suya sólo avisa: puede trabajarla igual.
    if (!start.body.ok) throw new Error(start.body.message)
    expect(start.body.warnings.map((warning) => warning.code)).toEqual(["out_of_worksite"])
    expect(await row(id)).toMatchObject({ status: "en_ejecucion", workshopName: "Maestranza Melo", operatorName: "BELTRAN IRARRAZAVAL HECTOR A.", entryOdometer: 12_000, entryHourmeter: null })

    const newDate = addDaysToPlainDate(today, 5)
    const noReason = await send(mecanico, { ...base(id), action: "estimate", estimatedDeliveryDate: newDate, reason: null })
    expect(noReason.status).toBe(422)
    // Teléfono, web y servidor piden lo mismo (REASON_MIN_LENGTH, 10): ocho caracteres no alcanzan.
    const short = await send(mecanico, { ...base(id), action: "estimate", estimatedDeliveryDate: newDate, reason: "Repuesto" })
    expect(short.status).toBe(422)
    expect(short.body).toMatchObject({ ok: false, field: "reason" })
    expect((await send(mecanico, { ...base(id), action: "estimate", estimatedDeliveryDate: newDate, reason: "Repuesto importado" })).status).toBe(200)
    expect((await eventsOf(id)).find((event) => event.type === "estimate_changed")?.changeSet).toMatchObject({ to: newDate })

    // El ítem agregado en el teléfono conserva su uuid y una operación posterior lo puede marcar.
    const [requested] = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    const addedId = crypto.randomUUID()
    const addPayload = { ...base(id), action: "items", marks: [{ itemId: requested!.id, done: "si", note: null }], added: [{ id: addedId, kind: "anexo", description: "Cambiar abrazaderas" }] }
    expect((await send(mecanico, addPayload)).status).toBe(200)
    expect((await send(mecanico, addPayload)).body).toMatchObject({ ok: true, duplicate: true })
    // Reenviar el ítem agregado en OTRA operación (misma uuid) no lo duplica (sin evento nuevo, sin error).
    expect((await send(mecanico, { ...base(id), action: "items", marks: [], added: [{ id: addedId, kind: "anexo", description: "Cambiar abrazaderas" }] })).status).toBe(200)
    expect(await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))).toHaveLength(2)
    expect((await send(mecanico, { ...base(id), action: "items", marks: [{ itemId: addedId, done: "no", note: "No era necesario" }], added: [] })).status).toBe(200)
    const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    expect(items.find((item) => item.id === addedId)).toMatchObject({ origin: "taller", done: "no", note: "No era necesario" })

    // Sin un registro enlazado no se puede terminar.
    const noRecord = await send(mecanico, { ...base(id), action: "finish", exitAt: new Date(Date.now() - 60_000).toISOString(), note: null })
    expect(noRecord.status).toBe(422)
    if (noRecord.body.ok) throw new Error("se esperaba rechazo")
    expect(noRecord.body.field).toBe("records")
    const { outcome } = await record(mecanico, IDS.truckBio, { workOrderId: id })
    expect(outcome.status).toBe(200)

    const finish = { ...base(id), action: "finish", exitAt: new Date(Date.now() - 60_000).toISOString(), note: "Entrega al administrador" }
    const done = await send(mecanico, finish)
    expect(done.body).toMatchObject({ ok: true, status: "trabajo_terminado", duplicate: false })
    expect((await send(mecanico, finish)).body).toMatchObject({ ok: true, status: "trabajo_terminado", duplicate: true })
    expect(await row(id)).toMatchObject({ status: "trabajo_terminado", finishedByUserId: IDS.mecCho })
    // Una vez terminada, el mecánico ya no edita ítems.
    expect((await send(mecanico, { ...base(id), action: "items", marks: [{ itemId: addedId, done: "si", note: null }], added: [] })).status).toBe(409)
  })

  it("por HTTP: credencial obligatoria, cuerpo validado y respuesta con el mismo contrato", async () => {
    const id = await assignedTo()
    const payload = startOp(id)
    expect((await otRoute.POST(jsonRequest("/api/mantencion/sync/ot", null, payload))).status).toBe(401)
    expect((await otRoute.POST(jsonRequest("/api/mantencion/sync/ot", await tokenOf(IDS.mecBio), { ...payload, action: "volar" }))).status).toBe(422)
    const response = await otRoute.POST(jsonRequest("/api/mantencion/sync/ot", await tokenOf(IDS.mecBio), payload))
    expect(response.status).toBe(200)
    expect(await readJson(response)).toMatchObject({ ok: true, workOrderId: id, status: "en_ejecucion", duplicate: false })
    const again = await otRoute.POST(jsonRequest("/api/mantencion/sync/ot", await tokenOf(IDS.mecBio), payload))
    expect(await readJson(again)).toMatchObject({ ok: true, duplicate: true })
    // Con el submódulo apagado la ruta responde que el módulo está inactivo.
    await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", false, { userId: IDS.jefe })
    expect((await otRoute.POST(jsonRequest("/api/mantencion/sync/ot", await tokenOf(IDS.mecBio), { ...base(id), action: "estimate", estimatedDeliveryDate: today, reason: "Repuesto" }))).status).toBe(503)
  })
})

describe("POST /sync/ot: taller propio en el ingreso (2026-12-17)", () => {
  it("la operación `start` con el taller propio elegido en el teléfono lo deja guardado con su nombre", async () => {
    const id = await assignedTo()
    const start = await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ workshopKind: "interno", workshopId: OWN.bio }) })
    expect(start.status).toBe(200)
    expect(await row(id)).toMatchObject({ status: "en_ejecucion", workshopKind: "interno", workshopId: OWN.bio, workshopName: "Taller Biodiversa" })
    expect((await eventsOf(id)).find((event) => event.type === "started")?.changeSet).toMatchObject({ workshopId: OWN.bio, workshopName: "Taller Biodiversa" })
  })

  it("un taller propio de otra faena se acepta (el mecánico lo eligió) y la faena de la OT no cambia", async () => {
    const id = await assignedTo()
    expect((await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ workshopKind: "interno", workshopId: OWN.cho }) })).status).toBe(200)
    expect(await row(id)).toMatchObject({ workshopId: OWN.cho, workshopName: "Taller Cholguán", worksiteId: IDS.wsBio, executionWorksiteId: null })
  })

  it("una app anterior manda «propio» sin taller (`workshopId: null`): se acepta como ingreso propio sin taller, con el texto de siempre", async () => {
    const id = await assignedTo()
    const start = await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ workshopKind: "interno", workshopId: null }) })
    expect(start.status).toBe(200)
    expect(await row(id)).toMatchObject({ status: "en_ejecucion", workshopKind: "interno", workshopId: null, workshopName: "Taller interno" })
  })

  it("un taller propio desactivado, o uno propio enviado como externo, se rechaza con 422 y la OT sigue asignada", async () => {
    const id = await assignedTo()
    const off = await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ workshopKind: "interno", workshopId: OWN.off }) })
    expect(off).toMatchObject({ status: 422, body: { ok: false, field: "workshopId" } })
    const crossed = await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ workshopKind: "externo", workshopId: OWN.bio }) })
    expect(crossed).toMatchObject({ status: 422, body: { ok: false, field: "workshopId" } })
    expect((await row(id)).status).toBe("asignada")
  })
})

describe("enlace de un registro con su OT", () => {
  it("el mecánico asignado enlaza su correctiva: queda `work_order_id`, el evento `record_linked` y la OT se actualiza sin cambiar de versión", async () => {
    const id = await inWorkshop()
    const before = await row(id)
    const { input, outcome } = await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })
    expect(outcome.status).toBe(200)
    const [saved] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, input.id))
    expect(saved).toMatchObject({ workOrderId: id, kind: "C" })
    const linked = (await eventsOf(id)).find((event) => event.type === "record_linked")
    expect(linked).toMatchObject({ actorUserId: IDS.mecBio, changeSet: { recordId: input.id, kind: "C" } })
    const after = await row(id)
    expect(after.version).toBe(before.version)
    expect(new Date(after.updatedAt).getTime()).toBeGreaterThan(new Date(before.updatedAt).getTime())
  })

  it("un registro sin `workOrderId` (teléfono con cola antigua) sigue funcionando y no se enlaza", async () => {
    const { input, outcome } = await record(IDS.mecBio, IDS.truckBio)
    expect(outcome.status).toBe(200)
    expect((await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, input.id)))[0]?.workOrderId).toBeNull()
  })

  it("rechaza OT inexistente, de otro equipo o que no está en taller (422, con el campo)", async () => {
    const id = await inWorkshop()
    const missing = await record(IDS.mecBio, IDS.truckBio, { workOrderId: "no-existe" })
    expect(missing.outcome).toMatchObject({ status: 422, body: { ok: false, field: "workOrderId" } })

    const otherVehicle = await inWorkshop(IDS.mecCho, { vehicleId: IDS.truckCho }, 25_000)
    const wrongEquipment = await record(IDS.mecBio, IDS.truckBio, { workOrderId: otherVehicle })
    expect(wrongEquipment.outcome).toMatchObject({ status: 422, body: { ok: false, field: "workOrderId" } })
    if (wrongEquipment.outcome.body.ok) throw new Error("se esperaba rechazo")
    expect(wrongEquipment.outcome.body.message).toContain("otro equipo")

    const idle = await newOt()
    await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: idle, assignedToUserId: IDS.mecBio })
    const notStarted = await record(IDS.mecBio, IDS.truckBio, { workOrderId: idle })
    expect(notStarted.outcome).toMatchObject({ status: 422, body: { ok: false, field: "workOrderId" } })
    expect(await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.workOrderId, id))).toHaveLength(0)
  })

  it("un registro enlazado no puede declarar «queda en taller»: la OT manda (422 en `inWorkshop`)", async () => {
    const id = await inWorkshop()
    const { outcome } = await record(IDS.mecBio, IDS.truckBio, {
      workOrderId: id, inWorkshop: true, workshopEntryDate: today, workshopReason: "Sigue en el taller por repuestos",
    })
    expect(outcome).toMatchObject({ status: 422, body: { ok: false, field: "inWorkshop" } })
    expect(await testDb.select().from(schema.mantRecords)).toHaveLength(0)
  })

  it("el registro lo firma el asignado; otro mecánico (aunque el asignado lo nombre ejecutor) recibe 409; la jefatura puede", async () => {
    const id = await inWorkshop(IDS.mecBio)
    const stranger = await record(IDS.mecBio2, IDS.truckBio, { workOrderId: id })
    expect(stranger.outcome).toMatchObject({ status: 409, body: { ok: false, field: "workOrderId" } })
    const named = await record(IDS.mecBio2, IDS.truckBio, { workOrderId: id, executor: { kind: "otro_mecanico", userId: IDS.mecBio } })
    expect(named.outcome.status).toBe(409)
    // El asignado sí puede firmar y nombrar a otro como ejecutor: el autor sigue siendo él.
    const assignee = await record(IDS.mecBio, IDS.truckBio, { workOrderId: id, executor: { kind: "otro_mecanico", userId: IDS.mecBio2 } })
    expect(assignee.outcome.status).toBe(200)
    const manager = await record(IDS.jefe, IDS.truckBio, { workOrderId: id })
    expect(manager.outcome.status).toBe(200)
    expect(await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.workOrderId, id))).toHaveLength(2)
  })

  it("OT-10: un asignado al que le quitaron «mant:ot:execute» no firma en la OT desde el teléfono; con el permiso de vuelta, sí", async () => {
    const id = await inWorkshop(IDS.mecBio)
    // Sigue asignado y con la app, pero ya no ejecuta órdenes: sólo le queda `mant:app:use`.
    await testDb.insert(schema.roles).values({ id: "rol-firma-sin-ejecutar", name: "firma_sin_ejecutar_test", label: "Firma sin ejecutar", description: "Sólo la app", isGlobal: false })
    await testDb.insert(schema.rolePermissions).values({ roleId: "rol-firma-sin-ejecutar", permissionId: "p-mant-app-use" })
    await testDb.delete(schema.userRoles).where(eq(schema.userRoles.userId, IDS.mecBio))
    await testDb.insert(schema.userRoles).values({ userId: IDS.mecBio, roleId: "rol-firma-sin-ejecutar" })
    try {
      const without = await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })
      expect(without.outcome).toMatchObject({ status: 409, body: { ok: false, field: "workOrderId" } })
      if (without.outcome.body.ok) throw new Error("se esperaba rechazo")
      expect(without.outcome.body.message).toContain("permiso de ejecutar órdenes")
      expect(await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.workOrderId, id))).toHaveLength(0)
    } finally {
      await testDb.delete(schema.userRoles).where(eq(schema.userRoles.userId, IDS.mecBio))
      await testDb.insert(schema.userRoles).values({ userId: IDS.mecBio, roleId: "rol-mecanico" })
    }
    expect((await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })).outcome.status).toBe(200)
  })
})

describe("catálogo de la app con OT", () => {
  async function catalogOf(userId: string, ifNoneMatch?: string) {
    const response = await catalogRoute.GET(getRequest("/api/mantencion/sync/catalogo", await tokenOf(userId), ifNoneMatch ? { "if-none-match": ifNoneMatch } : {}))
    return { response, status: response.status, etag: response.headers.get("etag"), body: response.status === 200 ? ((await response.json()) as MantCatalog) : null }
  }

  it("trae sólo mis OT (con el equipo resumido y las listas): las «por asignar» no, porque ya no se toman", async () => {
    const mine = await inWorkshop(IDS.mecBio)
    await newOt()
    await newOt({ vehicleId: IDS.truckCho })
    const { body } = await catalogOf(IDS.mecBio)
    expect(body?.workOrders?.map((order) => order.id)).toEqual([mine])
    const own = body!.workOrders![0]!
    expect(own).toMatchObject({
      folio: "OT-BIO-0001", status: "en_ejecucion", equipmentCode: "KA-135", unit: "km", worksiteName: "Biodiversa", currentWorksiteName: "Biodiversa", outOfWorksite: false,
      assignedToName: "Javier Roa", lastRejection: null,
    })
    expect(own.entry).toMatchObject({ workshopKind: "interno", odometer: 12_000, hourmeter: null })
    expect(own.items).toEqual([expect.objectContaining({ kind: "anexo", origin: "solicitud", done: null })])
    expect(body).not.toHaveProperty("availableWorkOrders")
    // El equipo de la OT figura «en taller» en el catálogo, con el folio de la OT.
    expect(body?.equipment.find((item) => item.id === IDS.truckBio)?.workshop).toMatchObject({ folio: "OT-BIO-0001", recordId: mine })
    // Un mecánico sin OT asignadas no ve ninguna.
    expect((await catalogOf(IDS.mecCho)).body?.workOrders).toEqual([])
  })

  it("«Devuelta»: el último rechazo y los registros enlazados desde entonces", async () => {
    const id = await inWorkshop(IDS.mecBio)
    const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    await transitions.markWorkOrderItems(await actorOf(IDS.mecBio), { workOrderId: id, marks: items.map((item) => ({ itemId: item.id, done: "si" as const, note: null })), added: [] })
    await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })
    expect((await catalogOf(IDS.mecBio)).body?.workOrders?.[0]?.linkedRecords).toHaveLength(1)
    await transitions.finishWorkOrder(await actorOf(IDS.mecBio), { workOrderId: id, exitAt: new Date(Date.now() - 60_000).toISOString(), note: null, workPerformed: "Cambio de manguera", diagnosis: "Manguera de aire rota en el colector" })
    await transitions.receiveWorkOrder(await actorOf(IDS.adminBio), { workOrderId: id, receivedAt: new Date().toISOString(), receiverName: "Ana Faena" })
    await transitions.rejectWorkOrder(await actorOf(IDS.adminBio), { workOrderId: id, reason: "Todavía gotea el aceite" })
    const order = (await catalogOf(IDS.mecBio)).body?.workOrders?.[0]
    expect(order?.status).toBe("en_ejecucion")
    expect(order?.lastRejection).toMatchObject({ count: 1, reason: "Todavía gotea el aceite" })
    expect(order?.linkedRecords).toEqual([])
    expect(order?.exitAt).toBeNull()
  })

  it("OT-6: tras una reapertura el catálogo también trae el motivo, no sólo tras un rechazo", async () => {
    const id = await inWorkshop(IDS.mecBio)
    const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    await transitions.markWorkOrderItems(await actorOf(IDS.mecBio), { workOrderId: id, marks: items.map((item) => ({ itemId: item.id, done: "si" as const, note: null })), added: [] })
    await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })
    await transitions.finishWorkOrder(await actorOf(IDS.mecBio), { workOrderId: id, exitAt: new Date(Date.now() - 60_000).toISOString(), note: null, workPerformed: "Cambio de manguera", diagnosis: "Manguera de aire rota en el colector" })
    await transitions.receiveWorkOrder(await actorOf(IDS.adminBio), { workOrderId: id, receivedAt: new Date().toISOString(), receiverName: "Ana Faena" })
    await transitions.conformWorkOrder(await actorOf(IDS.adminBio), { workOrderId: id, faenaReceivedAt: new Date().toISOString(), faenaReceiverName: "Ana Faena" })
    const reopened = await transitions.reopenWorkOrder(await actorOf(IDS.jefe), { workOrderId: id, reason: "Falta revisar el filtro de aire" })
    expect(reopened.ok).toBe(true)
    const order = (await catalogOf(IDS.mecBio)).body?.workOrders?.[0]
    expect(order?.status).toBe("en_ejecucion")
    expect(order?.lastRejection).toMatchObject({ reason: "Falta revisar el filtro de aire" })
  })

  it("el ETag cambia cuando cambia una OT (aunque no cambie ningún registro) y 304 si no cambió nada", async () => {
    const id = await newOt()
    const first = await catalogOf(IDS.mecBio)
    expect((await catalogOf(IDS.mecBio, first.etag!)).status).toBe(304)
    await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: id, assignedToUserId: IDS.mecBio })
    const second = await catalogOf(IDS.mecBio, first.etag!)
    expect(second.status).toBe(200)
    expect(second.etag).not.toBe(first.etag)
    expect(second.body?.workOrders?.map((order) => order.id)).toEqual([id])
  })

  it("con el submódulo de OT apagado el catálogo no trae OT y su ETag es otro", async () => {
    await assignedTo(IDS.mecBio)
    const on = await catalogOf(IDS.mecBio)
    expect(on.body?.workOrders).toHaveLength(1)
    await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", false, { userId: IDS.jefe })
    const off = await catalogOf(IDS.mecBio, on.etag!)
    expect(off.status).toBe(200)
    expect(off.etag).not.toBe(on.etag)
    expect(off.body?.workOrders).toBeUndefined()
    await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", true, { userId: IDS.jefe })
    expect((await catalogOf(IDS.mecBio)).body?.workOrders).toHaveLength(1)
  })
})

describe("sincronización: revisiones de la auditoría de Control operacional (L1)", () => {
  it("OT-5: un ingreso con el reloj del teléfono adelantado 10 min entra con la hora del servidor y lo deja escrito; la web lo rechaza", async () => {
    const id = await assignedTo(IDS.mecBio)
    const ahead = new Date(Date.now() + 10 * 60_000).toISOString()
    const start = await send(IDS.mecBio, { ...base(id), action: "start", entry: entry({ entryAt: ahead }) })
    expect(start.status).toBe(200)
    expect(new Date((await row(id)).workshopEntryAt!).getTime()).toBeLessThanOrEqual(Date.now() + 1_000)
    expect((await eventsOf(id)).find((event) => event.type === "started")?.changeSet).toMatchObject({ clamped: { field: "entryAt", from: ahead } })
    // La web no recorta: quien tipea una hora futura la corrige.
    const web = await assignedTo(IDS.mecBio)
    const typed = await transitions.startWorkOrder(await actorOf(IDS.mecBio), { workOrderId: web, entry: entry({ entryAt: ahead }) })
    expect(typed).toMatchObject({ ok: false, field: "entryAt" })
  })

  it("OT-7: las horas hombre que manda el teléfono al terminar llegan a la OT", async () => {
    const id = await inWorkshop(IDS.mecBio)
    const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    await transitions.markWorkOrderItems(await actorOf(IDS.mecBio), { workOrderId: id, marks: items.map((item) => ({ itemId: item.id, done: "si" as const, note: null })), added: [] })
    await record(IDS.mecBio, IDS.truckBio, { workOrderId: id })
    const finish = await send(IDS.mecBio, { ...base(id), action: "finish", exitAt: new Date(Date.now() - 60_000).toISOString(), note: null, laborHours: 2.5 })
    expect(finish.status).toBe(200)
    expect(await row(id)).toMatchObject({ status: "trabajo_terminado", laborHours: 2.5 })
  })

  it("APP-3: el reenvío de una fecha estimada sin cambios no revierte el cambio que la jefatura hizo después", async () => {
    const id = await inWorkshop(IDS.mecBio)
    const current = (await row(id)).estimatedDeliveryDate!
    const sent = { ...base(id), action: "estimate", estimatedDeliveryDate: current, reason: null }
    expect((await send(IDS.mecBio, sent)).status).toBe(200)
    const newDate = addDaysToPlainDate(today, 6)
    const changed = await transitions.changeWorkOrderEstimate(await actorOf(IDS.jefe), { workOrderId: id, estimatedDeliveryDate: newDate, reason: "Falta un repuesto importado" })
    expect(changed.ok).toBe(true)
    // La respuesta del primer envío se perdió: el teléfono reenvía la misma operación.
    const retry = await send(IDS.mecBio, sent)
    expect(retry.status).toBe(200)
    expect(retry.body).toMatchObject({ ok: true, duplicate: true })
    expect((await row(id)).estimatedDeliveryDate).toBe(newDate)
  })

  it("APP-4: una marca del teléfono no pisa la que la jefatura hizo después de su operación; gana la más reciente, ítem por ítem", async () => {
    const id = await inWorkshop(IDS.mecBio, { annexItems: ["Cambiar manguera de aire", "Revisar sistema de frenos"] })
    const [first, second] = await testDb.select().from(schema.mantWorkOrderItems)
      .where(eq(schema.mantWorkOrderItems.workOrderId, id)).orderBy(asc(schema.mantWorkOrderItems.sortOrder))
    if (!first || !second) throw new Error("La OT debía traer dos ítems")
    // El mecánico marcó hace una hora, sin señal. La jefatura corrigió una de las marcas después.
    const phoneOpAt = new Date(Date.now() - 60 * 60_000).toISOString()
    const corrected = await transitions.markWorkOrderItems(await actorOf(IDS.jefe), {
      workOrderId: id, marks: [{ itemId: first.id, done: "no", note: "Revisada por jefatura" }], added: [],
    })
    expect(corrected.ok).toBe(true)
    const phone = await send(IDS.mecBio, {
      ...base(id), createdAt: phoneOpAt, action: "items",
      marks: [{ itemId: first.id, done: "si", note: null }, { itemId: second.id, done: "si", note: null }], added: [],
    })
    expect(phone.status).toBe(200)
    const items = await testDb.select().from(schema.mantWorkOrderItems).where(eq(schema.mantWorkOrderItems.workOrderId, id))
    expect(items.find((item) => item.id === first.id)).toMatchObject({ done: "no", note: "Revisada por jefatura" })
    expect(items.find((item) => item.id === second.id)).toMatchObject({ done: "si" })
  })
})
