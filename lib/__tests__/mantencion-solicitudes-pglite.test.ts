import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { mechanicRequestSchema } from "@/lib/mantencion/contracts"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { jsonRequest, readJson } from "./mantencion-sync-http-helpers"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * «Avisar a mi jefatura» (MEC-OT-REQ, M19, D26): el mecánico pide una OT desde el teléfono y la plataforma crea la orden «por
 * asignar», a su nombre, con aviso a la jefatura. `POST /sync/solicitudes` es idempotente por el id del teléfono (la PK de
 * `mant_mechanic_requests`): el reenvío no duplica la OT ni el aviso. Postgres real (PGlite con todas las migraciones).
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

const { applyMechanicRequest } = await import("@/lib/services/mantencion/requests/apply")
const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { setSubmoduleToggle } = await import("@/lib/services/module-toggles")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { buildCatalog } = await import("@/lib/services/mantencion/catalog")
const { catalogVersion } = await import("@/lib/services/mantencion/sync-catalog-version")
const { listWorkOrders } = await import("@/lib/services/mantencion/work-orders/query/list")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const solicitudesRoute = await import("@/app/api/mantencion/sync/solicitudes/route")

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
    schema.mantMechanicRequests, schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantWorkOrders, schema.mantFolioCounters,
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

  it("avisa a quien asigna OT en la faena (la jefatura), con la línea y el enlace a la OT; no a quien pide, y sólo una vez por pedido", async () => {
    const payload = parsed()
    const first = await send(IDS.mecBio, payload)
    if (!first.body.ok) throw new Error("se esperaba éxito")
    await vi.waitFor(async () => expect((await notices("mant_ot_created")).length).toBeGreaterThan(0))
    const created = await notices("mant_ot_created")
    // En Biodiversa nadie local asigna OT: le toca a la jefatura global (la misma regla de «Asignar mecánico»).
    expect(created.map((notice) => notice.userId)).toEqual([IDS.jefe])
    expect(created[0]).toMatchObject({
      title: "Piden una orden de trabajo para KA-135", entityType: "mant_work_order", entityId: first.body.workOrderId,
      entityHref: `/mantencion/ot/${first.body.workOrderId}`, dedupeKey: `mant-request:${payload.id}`,
    })
    expect(created[0]!.body).toContain("Javier Roa pide la OT")
    expect(created[0]!.body).toContain("«Se cortó una manguera del turbo y perdió aceite»")
    expect(created[0]!.body).toContain("por asignar")

    // Reenviar el mismo pedido no repite el aviso.
    await send(IDS.mecBio, payload)
    await settle()
    expect(await notices("mant_ot_created")).toHaveLength(1)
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

  it("el servidor decide el permiso, el alcance y el estado del equipo; un rechazo no deja ni OT ni pedido ni aviso", async () => {
    // Sin `mant:ot:execute` (administración de contrato): no pide OT desde la app.
    expect(await send(IDS.adminBio, parsed())).toMatchObject({ status: 403, body: { ok: false, message: expect.stringContaining("Habla con tu jefatura") } })
    // Un equipo de otra faena: como el alta web, tiene que ser de una faena suya.
    expect(await send(IDS.mecBio, parsed({ vehicleId: IDS.truckCho }))).toMatchObject({
      status: 422, body: { ok: false, code: "invalid", field: "vehicleId", message: "El equipo KA-200 es de Cholguán, que no está entre tus faenas." },
    })
    // Un equipo dado de baja y uno que no existe.
    expect(await send(IDS.mecBio, parsed({ vehicleId: IDS.retired }))).toMatchObject({ status: 422, body: { ok: false, field: "vehicleId", message: expect.stringContaining("dado de baja") } })
    expect(await send(IDS.mecBio, parsed({ vehicleId: "v-no-existe" }))).toMatchObject({ status: 422, body: { ok: false, field: "vehicleId", message: expect.stringContaining("no existe") } })
    await settle()
    expect(await requests()).toEqual([])
    expect(await orders()).toEqual([])
    expect(await notices("mant_ot_created")).toEqual([])
    expect(await audits()).toEqual([])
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

    const outOfScope = await solicitudesRoute.POST(jsonRequest(PATH, token, body({ vehicleId: IDS.truckCho })))
    expect(outOfScope.status).toBe(422)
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
      workOrderId: outcome.body.workOrderId, workOrderFolio: outcome.body.workOrderFolio, vehicleId: IDS.truckBio, equipmentCode: "KA-135", equipmentPlate: "RBYD-98",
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
    const admin = await contextOf(IDS.adminBio)
    expect((await buildCatalog({ viewer: admin.sync.viewer, userName: admin.rbac.name })).ownRequests).toBeUndefined()
  })
})
