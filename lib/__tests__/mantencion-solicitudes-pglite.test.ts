import { PGlite } from "@electric-sql/pglite"
import { todayInChile } from "@/lib/utils"
import { drizzle } from "drizzle-orm/pglite"
import { and, asc, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { mechanicRequestSchema, partsNoteSchema, type WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { jsonRequest, readJson } from "./mantencion-sync-http-helpers"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Los pedidos del mecánico a su jefatura (`POST /sync/solicitudes`, idempotente por el id del teléfono: la PK de
 * `mant_mechanic_requests`), contra Postgres real (PGlite con todas las migraciones):
 *  - «Avisar a mi jefatura» (MEC-OT-REQ, M19, D26): pedir una OT desde el teléfono; la plataforma crea la orden «por asignar», a su
 *    nombre, con aviso a la jefatura. El reenvío no duplica la OT ni el aviso.
 *  - «Pedir corrección» (MEC-COR-1, A5, D27): pedir corregir un registro firmado, el ingreso de su OT o su nota de pedido. No cambia
 *    nada: deja el motivo, avisa a quien lo corrige (la regla de dueño de cada destino) y aparece en su «Mis pendientes» mientras
 *    el pedido siga abierto.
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
vi.mock("server-only", () => ({}))
vi.mock("@/lib/combustibles/copec-sync", () => ({ requestCopecRecheckFrom: async () => ({ requested: true }) }))

const { applyMechanicRequest } = await import("@/lib/services/mantencion/requests/apply")
const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { setSubmoduleToggle } = await import("@/lib/services/module-toggles")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { buildCatalog } = await import("@/lib/services/mantencion/catalog")
const { catalogVersion } = await import("@/lib/services/mantencion/sync-catalog-version")
const { listWorkOrders } = await import("@/lib/services/mantencion/work-orders/query/list")
const { suggestedMechanicsForOrders } = await import("@/lib/services/mantencion/requests/suggested-mechanic")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const solicitudesRoute = await import("@/app/api/mantencion/sync/solicitudes/route")
const anularRoute = await import("@/app/api/mantencion/sync/notas-pedido/anular/route")
const { acceptPartsNote } = await import("@/lib/services/mantencion/parts-notes/transitions")
const { createPartsNoteFromDevice } = await import("@/lib/services/mantencion/parts-notes/create")
const { rejectPartsNote } = await import("@/lib/services/mantencion/parts-notes/transitions")
const { markRecordReviewed, voidRecord } = await import("@/lib/services/mantencion/record-lifecycle")
const { getOperationalWorkQueue } = await import("@/lib/services/operational-work-queue")

const PATH = "/api/mantencion/sync/solicitudes"
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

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

const tokens = new Map<string, string>()
async function tokenOf(userId: string) {
  const cached = tokens.get(userId)
  if (cached) return cached
  const { token } = await issueDeviceCredential({ userId, deviceId: crypto.randomUUID() })
  tokens.set(userId, token)
  return token
}

const body = (overrides: Record<string, unknown> = {}) => ({
  kind: "work_order", id: crypto.randomUUID(), deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(),
  vehicleId: IDS.truckBio, text: "Se cortó una manguera del turbo y perdió aceite", ...overrides,
})
const parsed = (overrides: Record<string, unknown> = {}) => mechanicRequestSchema.parse(body(overrides))

async function send(userId: string, payload = parsed()) {
  return applyMechanicRequest(payload, (await contextOf(userId)).sync)
}

const requests = () => testDb.select().from(schema.mantMechanicRequests).orderBy(asc(schema.mantMechanicRequests.createdAt))
const orders = () => testDb.select().from(schema.mantWorkOrders).orderBy(asc(schema.mantWorkOrders.createdAt))
const notices = async (type: string) => (await testDb.select().from(schema.notifications)).filter((notice) => notice.type === type)
// La bitácora de la prueba trae también el interruptor del submódulo; sólo importan las filas del pedido y de la OT.
const audits = async () => (await testDb.select().from(schema.auditLog)).filter((audit) => audit.entityType !== "submodule_toggle")

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  for (const table of [
    // Las notas de pedido no se borran: su historial es de sólo agregar. No molestan: lo que mide cada prueba es el pedido.
    schema.mantMechanicRequests, schema.mantRecordVoids, schema.mantRecordObservations, schema.mantRecords,
    schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantWorkOrders, schema.mantFolioCounters,
    schema.notifications, schema.auditLog, schema.fuelVehicleOperationalIntervals, schema.rateLimits,
  ]) await testDb.delete(table)
  await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo" })
  await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", true, { userId: IDS.jefe })
})

describe("pedir una OT desde la app", () => {
  it("crea la OT «por asignar» a nombre del mecánico, con su línea como falla, y deja el pedido y la auditoría", async () => {
    const payload = parsed()
    const outcome = await send(IDS.mecBio, payload)
    expect(outcome.status).toBe(200)
    if (!outcome.body.ok) throw new Error(outcome.body.message)
    expect(outcome.body).toMatchObject({ kind: "work_order", id: payload.id, duplicate: false, workOrderFolio: expect.stringMatching(/^OT-BIO-/) })

    const [order] = await orders()
    expect(order).toMatchObject({
      id: outcome.body.workOrderId, status: "solicitada", assignedToUserId: null, requestedByUserId: IDS.mecBio, requesterName: "Javier Roa",
      vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, repair: true, maintenance: false, actionType: "correctiva",
      repairDescription: "Se cortó una manguera del turbo y perdió aceite", clientRequestId: payload.id,
    })
    // Pedida desde la app: la jefatura lo ve en la OT.
    expect(order!.observations).toBe("Pedida desde la app del mecánico.")

    const [request] = await requests()
    expect(request).toMatchObject({
      id: payload.id, kind: "work_order", requestedByUserId: IDS.mecBio, worksiteId: IDS.wsBio, vehicleId: IDS.truckBio,
      workOrderId: order!.id, text: "Se cortó una manguera del turbo y perdió aceite", deviceId: "dev-test", targetType: null, targetId: null,
    })

    const trail = await audits()
    expect(trail.map((audit) => audit.entityType).sort()).toEqual(["mant_mechanic_request", "mant_work_order"])
    expect(trail.find((audit) => audit.entityType === "mant_mechanic_request")).toMatchObject({ userId: IDS.mecBio, action: "create", entityId: payload.id, worksiteId: IDS.wsBio })
    const events = await testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, order!.id))
    expect(events.map((event) => event.type)).toEqual(["created"])
  })

  it("avisa a quien asigna OT en la faena (su administrador de contrato), con la línea y el enlace a la OT; no a quien pide, y sólo una vez por pedido", async () => {
    const payload = parsed()
    const first = await send(IDS.mecBio, payload)
    if (!first.body.ok) throw new Error("se esperaba éxito")
    await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBeGreaterThan(0))
    const created = await notices("mant_ot_created")
    // Asigna quien administra Biodiversa; la jefatura global es el respaldo (la misma regla de «Asignar mecánico»).
    expect(created.map((notice) => notice.userId)).toEqual([IDS.adminBio])
    expect(created[0]).toMatchObject({
      title: "Piden una orden de trabajo para KA-135", entityType: "mant_work_order", entityId: first.body.workOrderId,
      entityHref: `/mantencion/ot/${first.body.workOrderId}`, dedupeKey: `mant-request:${payload.id}`,
    })
    expect(created[0]!.body).toContain("Javier Roa pide la OT")
    expect(created[0]!.body).toContain("«Se cortó una manguera del turbo y perdió aceite»")
    expect(created[0]!.body).toContain("Quedó por asignar: al abrir «Asignar» viene elegido quien la pide.")

    // Reenviar el mismo pedido no repite el aviso.
    await send(IDS.mecBio, payload)
    await settle()
    expect(await notices("mant_ot_created")).toHaveLength(1)
  })

  it("si quien pide era el único que asigna OT en la faena, el aviso sube a la jefatura global en vez de perderse", async () => {
    // Un mecánico con permiso de asignar OT sólo en su faena: él es el único dueño local. Sin sacarlo ANTES de elegir nivel, el aviso
    // quedaba sin destinatario (se le quitaba a él al final y no escalaba).
    const [perm] = await testDb.select({ id: schema.permissions.id }).from(schema.permissions).where(eq(schema.permissions.name, "mant:ot:manage"))
    const permissionId = perm?.id ?? "perm-ot-manage-test"
    if (!perm) await testDb.insert(schema.permissions).values({ id: permissionId, name: "mant:ot:manage", module: "mant", description: "mant:ot:manage" })
    await testDb.insert(schema.userPermissions).values({ userId: IDS.mecBio2, permissionId }).onConflictDoNothing()
    await testDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, IDS.adminBio))
    try {
      const first = await send(IDS.mecBio2, parsed())
      if (!first.body.ok) throw new Error("se esperaba éxito")
      await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBeGreaterThan(0))
      expect((await notices("mant_ot_created")).map((notice) => notice.userId)).toEqual([IDS.jefe])
    } finally {
      await testDb.update(schema.users).set({ isActive: true }).where(eq(schema.users.id, IDS.adminBio))
      await testDb.delete(schema.userPermissions).where(and(eq(schema.userPermissions.userId, IDS.mecBio2), eq(schema.userPermissions.permissionId, permissionId)))
    }
  })

  it("el reenvío (la respuesta se perdió) deja UNA fila, UNA OT y devuelve siempre el mismo folio", async () => {
    const payload = parsed()
    const first = await send(IDS.mecBio, payload)
    const second = await send(IDS.mecBio, payload)
    const third = await send(IDS.mecBio, payload)
    if (!first.body.ok || !second.body.ok || !third.body.ok) throw new Error("se esperaba éxito")
    expect([first.body.duplicate, second.body.duplicate, third.body.duplicate]).toEqual([false, true, true])
    expect(second.body.workOrderFolio).toBe(first.body.workOrderFolio)
    expect(third.body.workOrderId).toBe(first.body.workOrderId)
    expect(second.body.receivedAt).toBe(first.body.receivedAt)
    expect(await requests()).toHaveLength(1)
    expect(await orders()).toHaveLength(1)
  })

  it("envíos simultáneos del mismo pedido: una sola OT", async () => {
    const payload = parsed()
    const results = await Promise.all([send(IDS.mecBio, payload), send(IDS.mecBio, payload), send(IDS.mecBio, payload)])
    expect(results.map((result) => result.status)).toEqual([200, 200, 200])
    expect(results.filter((result) => result.body.ok && !result.body.duplicate)).toHaveLength(1)
    expect(await requests()).toHaveLength(1)
    expect(await orders()).toHaveLength(1)
    const folios = new Set(results.map((result) => (result.body.ok ? result.body.workOrderFolio : null)))
    expect(folios.size).toBe(1)
  })

  it("un id que ya usó otra persona, o que se usó para otro equipo, es un 409 y no crea nada", async () => {
    const payload = parsed()
    await send(IDS.mecBio, payload)
    // Otro mecánico con el mismo id: no se da por aplicado (contestar 200 lo borraría de su cola sin haberse guardado).
    const foreign = await send(IDS.mecBio2, payload)
    expect(foreign).toMatchObject({ status: 409, body: { ok: false, code: "rejected", message: "Ese identificador de solicitud ya pertenece a otra persona." } })
    // La misma persona con el mismo id pero otro equipo: es otro pedido.
    const other = await send(IDS.mecBio, mechanicRequestSchema.parse({ ...payload, vehicleId: IDS.machineBio }))
    expect(other).toMatchObject({ status: 409, body: { ok: false, message: "Ese identificador ya se usó en otro pedido." } })
    expect(await requests()).toHaveLength(1)
    expect(await orders()).toHaveLength(1)
  })

  it("el servidor decide el permiso y el estado del equipo; un rechazo no deja ni OT ni pedido ni aviso", async () => {
    // Sin `mant:ot:execute`: no pide OT desde la app.
    expect(await send(IDS.plain, parsed())).toMatchObject({ status: 403, body: { ok: false, message: expect.stringContaining("Habla con tu jefatura") } })
    // Un equipo dado de baja y uno que no existe.
    expect(await send(IDS.mecBio, parsed({ vehicleId: IDS.retired }))).toMatchObject({ status: 422, body: { ok: false, field: "vehicleId", message: expect.stringContaining("dado de baja") } })
    expect(await send(IDS.mecBio, parsed({ vehicleId: "v-no-existe" }))).toMatchObject({ status: 422, body: { ok: false, field: "vehicleId", message: expect.stringContaining("no existe") } })
    await settle()
    expect(await requests()).toEqual([])
    expect(await orders()).toEqual([])
    expect(await notices("mant_ot_created")).toEqual([])
    expect(await audits()).toEqual([])
  })

  it("un mecánico pide la OT de un equipo de otra faena: nace en la faena del equipo, avisa allí y sugiere a quien la pidió", async () => {
    // Decisión del usuario (2026-12-17): el mecánico elige cualquier equipo de cualquier faena.
    const outcome = await send(IDS.mecBio, parsed({ vehicleId: IDS.truckCho }))
    if (!outcome.body.ok) throw new Error(`se esperaba éxito: ${JSON.stringify(outcome.body)}`)
    expect(outcome.status).toBe(200)
    expect(await orders()).toEqual([expect.objectContaining({
      id: outcome.body.workOrderId, worksiteId: IDS.wsCho, vehicleId: IDS.truckCho, requestedByUserId: IDS.mecBio, status: "solicitada", assignedToUserId: null,
    })])
    expect(await requests()).toEqual([expect.objectContaining({ requestedByUserId: IDS.mecBio, worksiteId: IDS.wsCho, vehicleId: IDS.truckCho })])
    // El aviso va a quien asigna OT en Cholguán (la faena del equipo), nunca a quien pide.
    await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBeGreaterThan(0))
    expect((await notices("mant_ot_created")).map((notice) => notice.userId)).toEqual([IDS.adminCho])
    // Al asignar viene elegido quien la pidió, aunque sea de otra faena (los asignables son de todas).
    const suggested = await suggestedMechanicsForOrders([outcome.body.workOrderId!])
    expect(Object.fromEntries(suggested)).toEqual({ [outcome.body.workOrderId!]: IDS.mecBio })
  })

  it("un rol global pide para el equipo de cualquier faena", async () => {
    const outcome = await send(IDS.jefe, parsed({ vehicleId: IDS.truckCho }))
    expect(outcome.status).toBe(200)
    expect((await orders())[0]).toMatchObject({ worksiteId: IDS.wsCho, requestedByUserId: IDS.jefe, status: "solicitada" })
  })

  it("todo ocurre en una transacción: si la OT no se puede crear, no queda el pedido; y al revés", async () => {
    // Un estado incoherente de antes: una OT con la misma clave de cliente, sin pedido. El alta de la OT choca con el índice único.
    const payload = parsed()
    await testDb.insert(schema.mantWorkOrders).values({
      id: "ot-previa", folio: "OT-BIO-9999", clientRequestId: payload.id, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio,
      equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
      repair: true, maintenance: false, requestDate: "2026-12-14", requestedByUserId: IDS.jefe, requesterName: "Alexis Morales", repairDescription: "Fuga en el motor", status: "solicitada",
    })
    await expect(send(IDS.mecBio, payload)).rejects.toThrow()
    expect(await requests()).toEqual([])
    expect(await orders()).toHaveLength(1)
    expect(await audits()).toEqual([])
  })
})

describe("una OT por equipo y por persona mientras siga «por asignar» (F95)", () => {
  it("quien ya espera una OT para el equipo no crea otra: el servidor contesta la que estaba (200, mismo folio), sin fila, sin OT, sin aviso y sin auditoría nuevos", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBe(1))
    const auditsBefore = (await audits()).length

    const again = parsed({ text: "Ahora también pierde aceite por el retén" })
    const second = await send(IDS.mecBio, again)
    expect(second.status).toBe(200)
    if (!second.body.ok) throw new Error(second.body.message)
    expect(second.body).toMatchObject({
      ok: true, id: again.id, kind: "work_order", duplicate: true, alreadyRequested: true,
      workOrderId: first.body.workOrderId, workOrderFolio: first.body.workOrderFolio,
    })

    await settle()
    expect(await requests()).toHaveLength(1)
    expect(await orders()).toHaveLength(1)
    expect(await notices("mant_ot_created")).toHaveLength(1)
    expect(await audits()).toHaveLength(auditsBefore)
  })

  it("reintentar el pedido que se contestó «ya estaba» da la misma respuesta (no crea la OT que no se creó)", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    const again = parsed()
    const a = await send(IDS.mecBio, again)
    const b = await send(IDS.mecBio, again)
    for (const outcome of [a, b]) {
      expect(outcome.body).toMatchObject({ ok: true, alreadyRequested: true, workOrderFolio: first.body.workOrderFolio })
    }
    expect(await orders()).toHaveLength(1)
  })

  it("«Pedir otra igual» (`allowDuplicate`) crea la segunda OT, con su pedido y su aviso; el que no lo pide sigue sin crearla", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    const explicit = parsed({ text: "Se rompió el retén delantero del cubo", allowDuplicate: true })
    const second = await send(IDS.mecBio, explicit)
    if (!second.body.ok) throw new Error(second.body.message)
    expect(second.body).toMatchObject({ duplicate: false, workOrderFolio: expect.stringMatching(/^OT-BIO-/) })
    expect(second.body.alreadyRequested).toBeUndefined()
    expect(second.body.workOrderId).not.toBe(first.body.workOrderId)
    expect(await orders()).toHaveLength(2)
    expect(await requests()).toHaveLength(2)
    await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBe(2))

    // Con dos esperando, un tercer pedido sin la marca sigue sin crear otra y contesta la más reciente.
    const third = await send(IDS.mecBio, parsed())
    expect(third.body).toMatchObject({ ok: true, alreadyRequested: true, workOrderId: second.body.workOrderId })
    expect(await orders()).toHaveLength(2)
  })

  it("sólo cuenta lo propio y del mismo equipo: otra persona, u otro equipo de la misma persona, pide su OT", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    // Otro mecánico, el mismo equipo: su pedido es suyo.
    const other = await send(IDS.mecBio2, parsed())
    expect(other.body).toMatchObject({ ok: true, duplicate: false })
    // El mismo mecánico, otro equipo de su faena.
    const otherEquipment = await send(IDS.mecBio, parsed({ vehicleId: IDS.machineBio }))
    expect(otherEquipment.body).toMatchObject({ ok: true, duplicate: false })
    expect(await orders()).toHaveLength(3)
  })

  it("cuando la OT ya no está «por asignar» (la jefatura la asignó o la anuló), pedir de nuevo crea una OT nueva", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    const assigned = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: first.body.workOrderId!, assignedToUserId: IDS.mecBio })
    expect(assigned.ok).toBe(true)
    const second = await send(IDS.mecBio, parsed({ text: "Ahora pierde presión el circuito hidráulico" }))
    if (!second.body.ok) throw new Error(second.body.message)
    expect(second.body.alreadyRequested).toBeUndefined()
    expect(second.body.workOrderId).not.toBe(first.body.workOrderId)
    expect(await orders()).toHaveLength(2)
  })

  it("dos pedidos distintos del mismo equipo que llegan a la vez: una sola OT, y el segundo contesta la del primero", async () => {
    const results = await Promise.all([send(IDS.mecBio, parsed()), send(IDS.mecBio, parsed()), send(IDS.mecBio, parsed())])
    expect(results.map((result) => result.status)).toEqual([200, 200, 200])
    expect(results.filter((result) => result.body.ok && !result.body.alreadyRequested)).toHaveLength(1)
    expect(await orders()).toHaveLength(1)
    expect(await requests()).toHaveLength(1)
    const folios = new Set(results.map((result) => (result.body.ok ? result.body.workOrderFolio : null)))
    expect(folios.size).toBe(1)
  })

  it("las validaciones van antes: un equipo dado de baja se rechaza aunque exista un pedido esperando para él", async () => {
    expect((await send(IDS.mecBio, parsed())).status).toBe(200)
    await testDb.update(schema.fuelVehicles).set({ isActive: false }).where(eq(schema.fuelVehicles.id, IDS.truckBio))
    try {
      expect(await send(IDS.mecBio, parsed())).toMatchObject({ status: 422, body: { ok: false, field: "vehicleId" } })
    } finally {
      await testDb.update(schema.fuelVehicles).set({ isActive: true }).where(eq(schema.fuelVehicles.id, IDS.truckBio))
    }
  })

  it("la ruta contesta `alreadyRequested` y acepta `allowDuplicate` en el cuerpo", async () => {
    const token = await tokenOf(IDS.mecBio)
    const created = await solicitudesRoute.POST(jsonRequest(PATH, token, body()))
    const first = await readJson(created)
    const same = await solicitudesRoute.POST(jsonRequest(PATH, token, body()))
    expect(await readJson(same)).toMatchObject({ ok: true, duplicate: true, alreadyRequested: true, workOrderFolio: (first as { workOrderFolio: string }).workOrderFolio })
    const forced = await solicitudesRoute.POST(jsonRequest(PATH, token, body({ allowDuplicate: true })))
    expect(await readJson(forced)).toMatchObject({ ok: true, duplicate: false })
    expect(await orders()).toHaveLength(2)
  })

  it("el catálogo del teléfono sigue trayendo cada pedido esperando, y el pedido «ya estaba» no suma uno propio", async () => {
    const first = await send(IDS.mecBio, parsed())
    if (!first.body.ok) throw new Error("se esperaba éxito")
    await send(IDS.mecBio, parsed())
    const { sync, rbac } = await contextOf(IDS.mecBio)
    const catalog = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    const own = (catalog.ownRequests ?? []).filter((request) => request.kind === "work_order")
    expect(own).toHaveLength(1)
    expect(own[0]).toMatchObject({ workOrderId: first.body.workOrderId, workOrderFolio: first.body.workOrderFolio, vehicleId: IDS.truckBio })
  })
})

describe("POST /sync/solicitudes", () => {
  it("autentica con Bearer, valida el cuerpo con el esquema del contrato y contesta lo que dice el servicio", async () => {
    expect((await solicitudesRoute.POST(jsonRequest(PATH, null, body()))).status).toBe(401)
    const token = await tokenOf(IDS.mecBio)
    const invalid = await solicitudesRoute.POST(jsonRequest(PATH, token, body({ text: "corto" })))
    expect(invalid.status).toBe(422)
    expect(await readJson(invalid)).toMatchObject({ ok: false, code: "invalid", field: "text", message: "Cuenta qué necesitas (al menos 10 letras)." })
    expect((await solicitudesRoute.POST(jsonRequest(PATH, token, "{no es json"))).status).toBe(422)

    const payload = body()
    const created = await solicitudesRoute.POST(jsonRequest(PATH, token, payload))
    expect(created.status).toBe(200)
    expect(await readJson(created)).toMatchObject({ ok: true, id: payload.id, kind: "work_order", duplicate: false, workOrderFolio: expect.stringMatching(/^OT-BIO-/) })
    const again = await solicitudesRoute.POST(jsonRequest(PATH, token, payload))
    expect(await readJson(again)).toMatchObject({ ok: true, duplicate: true })

    // Un rechazo del servicio (equipo dado de baja) llega tal cual por la ruta.
    const retired = await solicitudesRoute.POST(jsonRequest(PATH, token, body({ vehicleId: IDS.retired })))
    expect(retired.status).toBe(422)
    expect(await readJson(retired)).toMatchObject({ ok: false, field: "vehicleId", message: expect.stringContaining("dado de baja") })
    expect(await orders()).toHaveLength(1)
  })

  it("con el submódulo de OT apagado el envío se corta (503) y no crea nada", async () => {
    await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", false, { userId: IDS.jefe })
    const response = await solicitudesRoute.POST(jsonRequest(PATH, await tokenOf(IDS.mecBio), body()))
    expect(response.status).toBe(503)
    expect(await requests()).toEqual([])
  })
})

describe("la jefatura y el catálogo ven el pedido", () => {
  it("la OT aparece en «Por asignar» de la jefatura, a nombre de quien la pidió", async () => {
    await send(IDS.mecBio, parsed())
    const jefe = (await contextOf(IDS.jefe)).sync.viewer
    const list = await listWorkOrders(jefe, { tab: "solicitada", page: 1, pageSize: 20 })
    expect(list.rows).toHaveLength(1)
    expect(list.rows[0]).toMatchObject({ status: "solicitada", requesterName: "Javier Roa", equipmentCode: "KA-135", problem: "Se cortó una manguera del turbo y perdió aceite" })
  })

  it("D26: la OT pedida desde la app sugiere a quien la pidió; sigue «por asignar», sin asignado, y asigna la jefatura", async () => {
    const mine = await send(IDS.mecBio, parsed())
    const other = await send(IDS.mecBio2, parsed())
    if (!mine.body.ok || !other.body.ok) throw new Error("se esperaba éxito")
    expect((await orders()).map((order) => [order.status, order.assignedToUserId, order.assignedByUserId])).toEqual([
      ["solicitada", null, null], ["solicitada", null, null],
    ])
    // Cada OT sugiere a SU solicitante; nada más cambia en la OT.
    const suggested = await suggestedMechanicsForOrders([mine.body.workOrderId!, other.body.workOrderId!])
    expect(Object.fromEntries(suggested)).toEqual({ [mine.body.workOrderId!]: IDS.mecBio, [other.body.workOrderId!]: IDS.mecBio2 })
    // Quien asigna sigue siendo la jefatura: la sugerencia no asigna sola, y asignar a otro es posible.
    const assign = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: mine.body.workOrderId!, assignedToUserId: IDS.mecCho })
    expect(assign.ok).toBe(true)
    const [assigned] = await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, mine.body.workOrderId!))
    expect(assigned).toMatchObject({ assignedToUserId: IDS.mecCho, assignedByUserId: IDS.jefe, requestedByUserId: IDS.mecBio })
  })

  it("D26: la OT que dio de alta la jefatura en la web no sugiere a nadie (su solicitante no es un pedido del mecánico), ni una que no existe", async () => {
    const created = await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
      canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: todayInChile(), requesterName: "Ana Contrato",
      repairDescription: "Cambio de neumático delantero", observations: null, annexItems: [], maintenanceItems: [], assignedToUserId: null,
    }))
    if (!created.ok) throw new Error(created.message)
    const [order] = await orders()
    expect(order).toMatchObject({ requestedByUserId: IDS.jefe, status: "solicitada" })
    expect((await suggestedMechanicsForOrders([order!.id, "ot-que-no-existe"])).size).toBe(0)
    expect((await suggestedMechanicsForOrders([])).size).toBe(0)
  })

  it("el catálogo del mecánico trae el pedido mientras la OT sigue por asignar (formato 13) y lo suelta al asignarse", async () => {
    const { sync, rbac } = await contextOf(IDS.mecBio)
    const before = await catalogVersion(sync.viewer, "mias")
    const payload = parsed()
    const outcome = await send(IDS.mecBio, payload)
    if (!outcome.body.ok) throw new Error("se esperaba éxito")
    // Un pedido nuevo cambia la huella: el teléfono baja el catálogo y ve «Esperando OT».
    expect(await catalogVersion(sync.viewer, "mias")).not.toBe(before)

    const waiting = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    expect(waiting.ownRequests).toEqual([{
      id: payload.id, kind: "work_order", createdAt: expect.any(String), text: "Se cortó una manguera del turbo y perdió aceite",
      workOrderId: outcome.body.workOrderId, workOrderFolio: outcome.body.workOrderFolio, vehicleId: IDS.truckBio, equipmentCode: "KA-135", equipmentPlate: "RBYD-98", target: null,
    }])
    expect(waiting.workOrders).toEqual([])

    // La jefatura se la asigna: la OT pasa a «Órdenes de trabajo» y el pedido deja de ser «Esperando OT».
    const assign = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: outcome.body.workOrderId!, assignedToUserId: IDS.mecBio })
    expect(assign.ok).toBe(true)
    const assigned = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    expect(assigned.ownRequests).toEqual([])
    expect(assigned.workOrders?.map((order) => order.id)).toEqual([outcome.body.workOrderId])
  })

  it("el catálogo no mezcla pedidos ajenos y no los trae a quien no ejecuta OT", async () => {
    await send(IDS.mecBio2, parsed())
    const mine = await contextOf(IDS.mecBio)
    expect((await buildCatalog({ viewer: mine.sync.viewer, userName: mine.rbac.name })).ownRequests).toEqual([])
    const other = await contextOf(IDS.plain)
    expect((await buildCatalog({ viewer: other.sync.viewer, userName: other.rbac.name })).ownRequests).toBeUndefined()
  })
})

// ── Pedir corrección (MEC-COR-1) ─────────────────────────────────────────────────────────────────────────────────────

const today = todayInChile()
const correction = (target: { type: "record" | "entry" | "note"; id: string }, overrides: Record<string, unknown> = {}) => mechanicRequestSchema.parse({
  kind: "correction", id: crypto.randomUUID(), deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(),
  target, text: "Puse el dato mal: era 12.350 y escribí 123.500", ...overrides,
})

async function sessionOf(userId: string): Promise<Session> {
  const rbac = (await getUserRbacById(userId, true))!
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}

async function insertRecord(id: string, overrides: Partial<typeof schema.mantRecords.$inferInsert> = {}) {
  const now = new Date().toISOString()
  await testDb.insert(schema.mantRecords).values({
    id, folio: `MC-BIO-${id.slice(-4)}`, kind: "C", vehicleId: IDS.truckBio,
    equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
    worksiteId: IDS.wsBio, reading: 12_100, unit: "km", workDate: today, registeredBy: IDS.mecBio, executorKind: "yo", executorUserId: IDS.mecBio,
    executorName: "Javier Roa", signedAt: now, receivedAt: now, ...overrides,
  })
}

const entryPayload = (overrides: Partial<WorkOrderEntryPayload> = {}): WorkOrderEntryPayload => ({
  workshopKind: "interno", workshopId: null, workshopManagerName: null, operatorDriverId: null, operatorName: null,
  entryAt: new Date(Date.now() - 3_600_000).toISOString(), odometer: 12_000, hourmeter: null, estimatedDeliveryDate: today, ...overrides,
})

/** Una OT de la jefatura asignada a `mechanic` y, con `started`, con su ingreso a taller registrado. */
async function orderOf(mechanic: string = IDS.mecBio, started = true): Promise<string> {
  const created = await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today, requesterName: "Ana Contrato",
    repairDescription: "Fuga de aceite en el motor", observations: null, annexItems: [], maintenanceItems: [], assignedToUserId: null,
  }))
  if (!created.ok) throw new Error(created.message)
  const assigned = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: created.value.id, assignedToUserId: mechanic })
  if (!assigned.ok) throw new Error(assigned.message)
  if (started) {
    const start = await transitions.startWorkOrder(await actorOf(mechanic), { workOrderId: created.value.id, entry: entryPayload() })
    if (!start.ok) throw new Error(start.message)
  }
  return created.value.id
}

async function noteOf(mechanic: string = IDS.mecBio): Promise<{ id: string; code: string }> {
  const payload = partsNoteSchema.parse({
    id: crypto.randomUUID(), destination: "taller", worksiteId: IDS.wsBio, deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(),
    equipmentStopped: false, notes: null, lines: [{ description: "Rodamiento 6205", quantity: 20, unitOfMeasure: "unidad", partNumber: null, productId: null }],
  })
  const outcome = await createPartsNoteFromDevice(payload, (await contextOf(mechanic)).sync)
  if (!outcome.body.ok) throw new Error(outcome.body.message)
  return { id: outcome.body.noteId, code: outcome.body.code }
}

const noticesFor = async (type: string, userId: string) => (await notices(type)).filter((notice) => notice.userId === userId)
const correctionRows = async (userId: string) => (await getOperationalWorkQueue(await sessionOf(userId), { limit: 100 })).items.filter((item) => item.sourceType === "mant_correction")

describe("pedir corrección de un registro firmado", () => {
  const R = "rec-00000001"

  it("deja el pedido y la auditoría, y avisa a quien anula en la faena (su administrador de contrato), con el motivo y el enlace al registro; no a quien pide", async () => {
    await insertRecord(R)
    const payload = correction({ type: "record", id: R })
    const outcome = await send(IDS.mecBio, payload)
    expect(outcome).toMatchObject({ status: 200, body: { ok: true, kind: "correction", id: payload.id, duplicate: false } })

    const [request] = await requests()
    expect(request).toMatchObject({
      id: payload.id, kind: "correction", requestedByUserId: IDS.mecBio, worksiteId: IDS.wsBio, vehicleId: IDS.truckBio,
      targetType: "record", targetId: R, workOrderId: null, text: "Puse el dato mal: era 12.350 y escribí 123.500", deviceId: "dev-test",
    })
    const audit = (await audits()).find((row) => row.entityType === "mant_mechanic_request")
    expect(audit).toMatchObject({ userId: IDS.mecBio, action: "create", entityId: payload.id, entityCode: "MC-BIO-0001", worksiteId: IDS.wsBio, reason: "Puse el dato mal: era 12.350 y escribí 123.500" })

    await vi.waitFor(async () => expect((await notices("mant_correction_requested")).length).toBeGreaterThan(0))
    const created = await notices("mant_correction_requested")
    // Quien anula en Biodiversa: su administrador de contrato. El supervisor no tiene `mant:records:void`.
    expect(created.map((notice) => notice.userId)).toEqual([IDS.adminBio])
    expect(created[0]).toMatchObject({
      title: "Piden corregir el registro MC-BIO-0001", entityType: "mant_record", entityId: R, entityHref: `/mantencion/registros/${R}`, dedupeKey: `mant-correction:${payload.id}`,
    })
    expect(created[0]!.body).toContain("Javier Roa pide la corrección")
    expect(created[0]!.body).toContain("KA-135 · Camión")
    expect(created[0]!.body).toContain("«Puse el dato mal: era 12.350 y escribí 123.500»")
    // El registro no cambia: pedir corregir no corrige nada.
    const [record] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, R))
    expect(record).toMatchObject({ status: "vigente", review: "pendiente" })
  })

  it("el reenvío no repite fila ni aviso, y pedir lo mismo con otro id mientras el primero sigue abierto se rechaza con su motivo", async () => {
    await insertRecord(R)
    const payload = correction({ type: "record", id: R })
    const first = await send(IDS.mecBio, payload)
    const again = await send(IDS.mecBio, payload)
    if (!first.body.ok || !again.body.ok) throw new Error("se esperaba éxito")
    expect([first.body.duplicate, again.body.duplicate]).toEqual([false, true])
    expect(again.body.receivedAt).toBe(first.body.receivedAt)
    // Otro pedido (otro id) sobre el mismo registro con el primero abierto: no se descarta su texto en silencio, se avisa.
    const other = await send(IDS.mecBio, correction({ type: "record", id: R }))
    expect(other).toMatchObject({ status: 409, body: { ok: false, field: "target", message: "Ya pediste corregir esto; espera a que jefatura lo resuelva." } })
    await settle()
    expect(await requests()).toHaveLength(1)
    expect(await notices("mant_correction_requested")).toHaveLength(1)
    // Un id que usó otra persona, o para otro destino, es un 409.
    expect(await send(IDS.mecBio2, payload)).toMatchObject({ status: 409, body: { ok: false, message: "Ese identificador de solicitud ya pertenece a otra persona." } })
    await insertRecord("rec-00000002")
    expect(await send(IDS.mecBio, correction({ type: "record", id: "rec-00000002" }, { id: payload.id }))).toMatchObject({ status: 409, body: { ok: false, message: "Ese identificador ya se usó en otro pedido." } })
  })

  it("lo pide quien lo firmó o lo ejecutó; lo ajeno responde como si no existiera, y no deja nada", async () => {
    // Firmado por Deivis a nombre de Javier: los dos pueden pedir la corrección.
    await insertRecord(R, { registeredBy: IDS.mecBio2, executorKind: "otro_mecanico", executorUserId: IDS.mecBio, executorName: "Javier Roa" })
    expect((await send(IDS.mecBio, correction({ type: "record", id: R }))).status).toBe(200)
    // Otro mecánico, el supervisor y un id que no existe: «no encontramos ese registro».
    await insertRecord("rec-00000002", { registeredBy: IDS.mecCho, executorUserId: IDS.mecCho, executorName: "Pedro Cholguán", worksiteId: IDS.wsCho, vehicleId: IDS.truckCho })
    for (const [user, id] of [[IDS.mecBio, "rec-00000002"], [IDS.supBio, R], [IDS.mecBio, "no-existe"]] as const) {
      expect(await send(user, correction({ type: "record", id }))).toMatchObject({ status: 422, body: { ok: false, field: "target", message: "No encontramos ese registro." } })
    }
    expect(await requests()).toHaveLength(1)
  })

  it("la ventana es hasta que esté «revisado» (D27): un registro anulado o revisado ya no admite el pedido", async () => {
    await insertRecord(R)
    await insertRecord("rec-00000002")
    await insertRecord("rec-00000003")
    await markRecordReviewed({ recordId: "rec-00000002", viewer: (await contextOf(IDS.jefe)).sync.viewer })
    await voidRecord({ recordId: "rec-00000003", reason: "Se registró en el equipo equivocado", viewer: (await contextOf(IDS.jefe)).sync.viewer })
    expect(await send(IDS.mecBio, correction({ type: "record", id: "rec-00000002" }))).toMatchObject({
      status: 422, body: { ok: false, message: "El registro MC-BIO-0002 ya fue revisado: no admite pedir corrección desde la app. Habla con tu jefatura." },
    })
    expect(await send(IDS.mecBio, correction({ type: "record", id: "rec-00000003" }))).toMatchObject({
      status: 422, body: { ok: false, message: "El registro MC-BIO-0003 ya está anulado: no hay nada que corregir." },
    })
    // «Observado» todavía no es «revisado»: el pedido sigue valiendo.
    await testDb.update(schema.mantRecords).set({ review: "observado" }).where(eq(schema.mantRecords.id, R))
    expect((await send(IDS.mecBio, correction({ type: "record", id: R }))).status).toBe(200)
    await settle()
    expect(await requests()).toHaveLength(1)
  })

  it("aparece en «Mis pendientes» de quien anula, con el motivo, y sale de la cola cuando el registro se revisa o se anula", async () => {
    await insertRecord(R)
    await send(IDS.mecBio, correction({ type: "record", id: R }))
    const [row] = await correctionRows(IDS.adminBio)
    expect(row).toMatchObject({
      module: "mantencion", sourceType: "mant_correction", actionKey: "correct", sourceId: (await requests())[0]!.id, code: "MC-BIO-0001",
      title: "Corregir el registro MC-BIO-0001", statusLabel: "Corrección pedida", href: `/mantencion/registros/${R}`, ctaLabel: "Abrir registro",
      worksiteId: IDS.wsBio,
    })
    expect(row!.subtitle).toContain("Javier Roa: «Puse el dato mal: era 12.350 y escribí 123.500»")
    // Quien no anula registros no la recibe: ni el supervisor, ni el mecánico que la pidió.
    expect(await correctionRows(IDS.supBio)).toEqual([])
    expect(await correctionRows(IDS.mecBio)).toEqual([])
    // Revisado: la jefatura ya decidió y la ventana se cierra.
    await markRecordReviewed({ recordId: R, viewer: (await contextOf(IDS.jefe)).sync.viewer })
    expect(await correctionRows(IDS.adminBio)).toEqual([])

    await insertRecord("rec-00000002")
    await send(IDS.mecBio, correction({ type: "record", id: "rec-00000002" }))
    expect(await correctionRows(IDS.adminBio)).toHaveLength(1)
    await voidRecord({ recordId: "rec-00000002", reason: "Se registró en el equipo equivocado", viewer: (await contextOf(IDS.jefe)).sync.viewer })
    expect(await correctionRows(IDS.adminBio)).toEqual([])
  })
})

describe("pedir corrección del ingreso a taller", () => {
  it("quien tiene la OT asignada y en taller la pide; avisa a quien asigna OT y aparece en su cola hasta que corrige el ingreso", async () => {
    const orderId = await orderOf()
    const [order] = await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, orderId))
    const payload = correction({ type: "entry", id: orderId }, { text: "Puse 12.000 km y el camión marcaba 120.000" })
    expect(await send(IDS.mecBio, payload)).toMatchObject({ status: 200, body: { ok: true, kind: "correction", duplicate: false } })
    const [request] = await requests()
    expect(request).toMatchObject({ targetType: "entry", targetId: orderId, workOrderId: orderId, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio })

    await vi.waitFor(async () => expect((await noticesFor("mant_correction_requested", IDS.adminBio)).length).toBe(1))
    const [notice] = await noticesFor("mant_correction_requested", IDS.adminBio)
    expect(notice).toMatchObject({
      title: `Piden corregir el ingreso a taller de la ${order!.folio}`, entityType: "mant_work_order", entityId: orderId, entityHref: `/mantencion/ot/${orderId}`,
    })
    expect(notice!.body).toContain("«Puse 12.000 km y el camión marcaba 120.000»")

    const [row] = await correctionRows(IDS.adminBio)
    expect(row).toMatchObject({ title: "Corregir el ingreso de KA-135", code: order!.folio, href: `/mantencion/ot/${orderId}`, ctaLabel: "Abrir orden" })

    // Pedirlo otra vez (otro id) mientras sigue abierto se rechaza y no repite nada.
    expect(await send(IDS.mecBio, correction({ type: "entry", id: orderId }))).toMatchObject({ status: 409, body: { ok: false, message: "Ya pediste corregir esto; espera a que jefatura lo resuelva." } })
    expect(await requests()).toHaveLength(1)

    // La jefatura corrige el ingreso: el pedido se cierra solo y la cola queda limpia.
    const fix = await transitions.updateWorkOrderEntry(await actorOf(IDS.jefe), { workOrderId: orderId, entry: entryPayload({ odometer: 12_050 }) })
    expect(fix.ok).toBe(true)
    expect(await correctionRows(IDS.adminBio)).toEqual([])
    // Y un error nuevo se puede pedir de nuevo: es otro pedido abierto.
    expect(await send(IDS.mecBio, correction({ type: "entry", id: orderId }))).toMatchObject({ status: 200, body: { ok: true, duplicate: false } })
    expect(await correctionRows(IDS.adminBio)).toHaveLength(1)
  })

  it("sólo el asignado, y sólo con el ingreso registrado y la OT en taller", async () => {
    const started = await orderOf()
    const notStarted = await orderOf(IDS.mecBio, false)
    // Otro mecánico, la jefatura y una OT que no existe: como si no existiera.
    for (const [user, id] of [[IDS.mecBio2, started], [IDS.supBio, started], [IDS.mecBio, "ot-no-existe"]] as const) {
      expect(await send(user, correction({ type: "entry", id }))).toMatchObject({ status: 422, body: { ok: false, field: "target", message: "No encontramos esa orden de trabajo." } })
    }
    // Asignada, sin ingreso: no hay nada que corregir.
    expect(await send(IDS.mecBio, correction({ type: "entry", id: notStarted }))).toMatchObject({ status: 422, body: { ok: false, message: expect.stringContaining("todavía no tiene el ingreso registrado") } })
    // Ya salió de taller: el ingreso sólo se corrige mientras está en taller.
    await testDb.update(schema.mantWorkOrders).set({ status: "trabajo_terminado", workshopExitAt: new Date().toISOString(), finishedAt: new Date().toISOString(), finishedByUserId: IDS.mecBio }).where(eq(schema.mantWorkOrders.id, started))
    expect(await send(IDS.mecBio, correction({ type: "entry", id: started }))).toMatchObject({ status: 422, body: { ok: false, message: expect.stringContaining("el ingreso sólo se corrige mientras está en taller") } })
    expect(await requests()).toEqual([])
  })
})

describe("pedir corrección de una nota de pedido", () => {
  it("la pide quien la hizo; avisa a quienes resuelven notas en la faena y aparece en su cola hasta que la nota se resuelve o cierra", async () => {
    const note = await noteOf()
    const payload = correction({ type: "note", id: note.id }, { text: "Pedí 20 rodamientos y eran 2" })
    expect(await send(IDS.mecBio, payload)).toMatchObject({ status: 200, body: { ok: true, kind: "correction", duplicate: false } })
    const [request] = await requests()
    expect(request).toMatchObject({ targetType: "note", targetId: note.id, worksiteId: IDS.wsBio, workOrderId: null })

    await vi.waitFor(async () => expect((await notices("mant_correction_requested")).length).toBeGreaterThan(0))
    const created = await notices("mant_correction_requested")
    // `mant:np:manage` es de reparto «local primero» (2026-12-22): la supervisión y la administración de la faena.
    expect(created.map((notice) => notice.userId).sort()).toEqual([IDS.adminBio, IDS.supBio].sort())
    expect(created[0]).toMatchObject({
      title: `Piden corregir la nota de pedido ${note.code}`, entityType: "mant_parts_note", entityId: note.id, entityHref: `/mantencion/notas-pedido/${note.id}`,
    })
    const [row] = await correctionRows(IDS.adminBio)
    expect(row).toMatchObject({ title: `Corregir la nota ${note.code}`, code: note.code, href: `/mantencion/notas-pedido/${note.id}`, ctaLabel: "Abrir nota" })
    expect(await correctionRows(IDS.supBio)).toHaveLength(1)
    // La jefatura global no es el nivel más cercano, y otra faena tampoco: no la reciben.
    expect(await correctionRows(IDS.jefe)).toEqual([])
    expect(await correctionRows(IDS.adminCho)).toEqual([])

    // La jefatura decide (rechaza la nota para que la rehaga): la ventana se cierra.
    const rejected = await rejectPartsNote((await contextOf(IDS.jefe)).sync.viewer, { noteId: note.id, reason: "La cantidad no corresponde: vuelve a pedir" })
    expect(rejected.ok).toBe(true)
    expect(await correctionRows(IDS.adminBio)).toEqual([])
    expect(await send(IDS.mecBio, correction({ type: "note", id: note.id }))).toMatchObject({
      status: 422, body: { ok: false, message: `La nota ${note.code} ya está rechazada: pide con una nota nueva.` },
    })
  })

  it("sólo la propia: la nota de otro mecánico, o una que no existe, responden como si no existieran", async () => {
    const mine = await noteOf(IDS.mecBio)
    expect(await send(IDS.mecBio2, correction({ type: "note", id: mine.id }))).toMatchObject({ status: 422, body: { ok: false, field: "target", message: "No encontramos esa nota de pedido." } })
    expect(await send(IDS.mecBio, correction({ type: "note", id: "np-no-existe" }))).toMatchObject({ status: 422, body: { ok: false, message: "No encontramos esa nota de pedido." } })
    expect(await requests()).toEqual([])
  })

  it("una nota sin líneas por resolver no admite el pedido: no hay nada que corregir", async () => {
    const note = await noteOf()
    await testDb.update(schema.mantPartsNoteItems).set({ resolution: "rechazada", resolutionReason: "No se consigue", resolvedByUserId: IDS.jefe, resolvedAt: new Date().toISOString() }).where(eq(schema.mantPartsNoteItems.noteId, note.id))
    expect(await send(IDS.mecBio, correction({ type: "note", id: note.id }))).toMatchObject({
      status: 422, body: { ok: false, message: `Todo lo de la nota ${note.code} ya se resolvió: pide con una nota nueva.` },
    })
  })
})

describe("las correcciones en el catálogo y en la ruta", () => {
  it("el catálogo del mecánico trae sus correcciones abiertas, con su destino, y las suelta cuando se cierran", async () => {
    await insertRecord("rec-00000001")
    const note = await noteOf()
    const recordRequest = correction({ type: "record", id: "rec-00000001" })
    await send(IDS.mecBio, recordRequest)
    await send(IDS.mecBio, correction({ type: "note", id: note.id }))
    const { sync, rbac } = await contextOf(IDS.mecBio)
    const open = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    const corrections = (open.ownRequests ?? []).filter((request) => request.kind === "correction")
    expect(corrections.map((request) => request.target)).toEqual(expect.arrayContaining([{ type: "record", id: "rec-00000001" }, { type: "note", id: note.id }]))
    expect(corrections.find((request) => request.id === recordRequest.id)).toMatchObject({ equipmentCode: "KA-135", equipmentPlate: "RBYD-98", workOrderId: null, text: recordRequest.text })

    await markRecordReviewed({ recordId: "rec-00000001", viewer: (await contextOf(IDS.jefe)).sync.viewer })
    const after = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    expect((after.ownRequests ?? []).filter((request) => request.kind === "correction").map((request) => request.target?.type)).toEqual(["note"])
  })

  it("POST /sync/solicitudes acepta la corrección con el mismo contrato y la misma idempotencia", async () => {
    await insertRecord("rec-00000001")
    const token = await tokenOf(IDS.mecBio)
    const payload = { kind: "correction", id: crypto.randomUUID(), deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(), target: { type: "record", id: "rec-00000001" }, text: "El horómetro está mal" }
    const created = await solicitudesRoute.POST(jsonRequest(PATH, token, payload))
    expect(created.status).toBe(200)
    expect(await readJson(created)).toMatchObject({ ok: true, id: payload.id, kind: "correction", duplicate: false })
    expect(await readJson(await solicitudesRoute.POST(jsonRequest(PATH, token, payload)))).toMatchObject({ ok: true, duplicate: true })
    const invalid = await solicitudesRoute.POST(jsonRequest(PATH, token, { ...payload, id: crypto.randomUUID(), target: { type: "otra-cosa", id: "x" } }))
    expect(invalid.status).toBe(422)
    const tooShort = await solicitudesRoute.POST(jsonRequest(PATH, token, { ...payload, id: crypto.randomUUID(), text: "mal" }))
    expect(await readJson(tooShort)).toMatchObject({ ok: false, code: "invalid", field: "text", message: "Cuenta qué hay que corregir (al menos 10 letras)." })
    expect(await requests()).toHaveLength(1)
  })
})

describe("anular el propio pedido de repuestos (MEC-COR-4)", () => {
  const ANULAR = "/api/mantencion/sync/notas-pedido/anular"
  const REASON = "La pedí dos veces por error"
  const noteRow = async (id: string) => (await testDb.select().from(schema.mantPartsNotes).where(eq(schema.mantPartsNotes.id, id)))[0]!
  const noteEvents = async (id: string) => testDb.select().from(schema.mantPartsNoteEvents).where(eq(schema.mantPartsNoteEvents.noteId, id)).orderBy(asc(schema.mantPartsNoteEvents.seq))

  it("POST /sync/notas-pedido/anular: sin credencial 401, motivo corto 422, la nota «Enviada» se anula y repetirlo contesta lo mismo sin escribir nada", async () => {
    const note = await noteOf()
    const token = await tokenOf(IDS.mecBio)
    expect((await anularRoute.POST(jsonRequest(ANULAR, null, { noteId: note.id, reason: REASON }))).status).toBe(401)
    const tooShort = await anularRoute.POST(jsonRequest(ANULAR, token, { noteId: note.id, reason: "error" }))
    expect(tooShort.status).toBe(422)
    expect(await readJson(tooShort)).toMatchObject({ ok: false, code: "invalid", field: "reason", message: "Cuenta por qué lo anulas (al menos 10 letras)." })
    expect((await anularRoute.POST(jsonRequest(ANULAR, token, "{no es json"))).status).toBe(422)
    expect((await noteRow(note.id)).status).toBe("enviada")

    const done = await anularRoute.POST(jsonRequest(ANULAR, token, { noteId: note.id, reason: REASON }))
    expect(done.status).toBe(200)
    expect(await readJson(done)).toMatchObject({ ok: true, message: `Anulaste el pedido ${note.code}.`, receivedAt: expect.any(String) })
    expect(await noteRow(note.id)).toMatchObject({ status: "anulada", voidReason: REASON, voidedByUserId: IDS.mecBio })
    const eventsAfterFirst = await noteEvents(note.id)
    expect(eventsAfterFirst.at(-1)).toMatchObject({ kind: "transicion", fromStatus: "enviada", toStatus: "anulada", actorUserId: IDS.mecBio, reason: REASON })

    // El reenvío (se perdió la respuesta) es el mismo envío: 200, ni evento nuevo ni cambio de motivo.
    const again = await anularRoute.POST(jsonRequest(ANULAR, token, { noteId: note.id, reason: "Un motivo distinto que no debe pisar al anterior" }))
    expect(again.status).toBe(200)
    expect(await readJson(again)).toMatchObject({ ok: true, message: `El pedido ${note.code} ya estaba anulado.` })
    expect(await noteEvents(note.id)).toEqual(eventsAfterFirst)
    expect((await noteRow(note.id)).voidReason).toBe(REASON)
  })

  it("sólo la propia y sólo «Enviada»: la de otro mecánico («ya no existe») y la ya aceptada (manda a pedir la corrección) se rechazan con 409 y no cambian", async () => {
    const mine = await noteOf(IDS.mecBio)
    const foreign = await anularRoute.POST(jsonRequest(ANULAR, await tokenOf(IDS.mecBio2), { noteId: mine.id, reason: REASON }))
    expect(foreign.status).toBe(409)
    expect(await readJson(foreign)).toMatchObject({ ok: false, code: "rejected", message: "Esa nota de pedido ya no existe." })
    expect((await noteRow(mine.id)).status).toBe("enviada")

    const accepted = await noteOf(IDS.mecBio)
    // La acepta quien aprueba: la jefatura de la semilla no aprueba, así que se le da el permiso sólo a esta prueba.
    const approver = (await contextOf(IDS.jefe)).sync.viewer
    expect((await acceptPartsNote({ ...approver, permissions: [...approver.permissions, "mant:np:approve"] }, { noteId: accepted.id })).ok).toBe(true)
    const late = await anularRoute.POST(jsonRequest(ANULAR, await tokenOf(IDS.mecBio), { noteId: accepted.id, reason: REASON }))
    expect(late.status).toBe(409)
    expect(await readJson(late)).toMatchObject({
      ok: false, code: "rejected",
      message: `El pedido ${accepted.code} ya está «Aceptada»: sólo se anula mientras está «Enviada». Pide la corrección a tu jefatura.`,
    })
    expect((await noteRow(accepted.id)).status).toBe("aceptada")
  })

  it("el catálogo del mecánico la pasa a «Anulada», con huella nueva", async () => {
    const note = await noteOf()
    const { sync, rbac } = await contextOf(IDS.mecBio)
    const before = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    expect(before.ownPartsNotes?.find((entry) => entry.id === note.id)).toMatchObject({ status: "enviada" })
    const versionBefore = await catalogVersion(sync.viewer, "mias")

    expect((await anularRoute.POST(jsonRequest(ANULAR, await tokenOf(IDS.mecBio), { noteId: note.id, reason: REASON }))).status).toBe(200)
    const after = await buildCatalog({ viewer: sync.viewer, userName: rbac.name })
    expect(after.ownPartsNotes?.find((entry) => entry.id === note.id)).toMatchObject({ status: "anulada" })
    expect(await catalogVersion(sync.viewer, "mias")).not.toBe(versionBefore)
  })
})
