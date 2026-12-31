import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { MANT_APP_PATH } from "@/lib/mantencion/app-links"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { todayInChile } from "@/lib/utils"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"
import { idParams, jsonRequest, makeJpeg, metaFor, photoRequest, readJson } from "./mantencion-sync-http-helpers"

/**
 * Lo que la sincronización de la app del mecánico rechaza queda también en la plataforma (MEC-REJ-1, F8), contra Postgres real
 * (PGlite con todas las migraciones) llamando los handlers de `/api/mantencion/sync/*` con `Request`:
 *  - un rechazo definitivo (409/422 con código de rechazo) deja UNA fila con quién, equipo, OT, motivo y fecha, y avisa al mecánico y
 *    a quien asigna OT en la faena; el reenvío del mismo envío suma `attempts` y no repite el aviso;
 *  - lo que no es un veredicto sobre el envío (aceptado, 401, 429, 5xx, el 409 «ya existe» de una foto) no deja nada;
 *  - guardar la bitácora nunca cambia lo que el teléfono recibe;
 *  - la jefatura ve lo de sus faenas y lo marca «Revisado»; el mecánico, sólo lo suyo.
 */

const storageRoot = mkdtempSync(path.join(tmpdir(), "mant-sync-rechazos-"))
process.env.STORAGE_PATH = storageRoot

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

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { setSubmoduleToggle } = await import("@/lib/services/module-toggles")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { DAILY_ROWS_PER_USER, listSyncRejections, logSyncRejection, recordSyncRejection, reviewSyncRejection, SIN_ID_PREFIX } = await import("@/lib/services/mantencion/sync-rejections")
const otRoute = await import("@/app/api/mantencion/sync/ot/route")
const solicitudesRoute = await import("@/app/api/mantencion/sync/solicitudes/route")
const registrosRoute = await import("@/app/api/mantencion/sync/registros/route")
const tallerRoute = await import("@/app/api/mantencion/sync/taller/route")
const fotosRoute = await import("@/app/api/mantencion/sync/fotos/[id]/route")

const OT_PATH = "/api/mantencion/sync/ot"
const REQUESTS_PATH = "/api/mantencion/sync/solicitudes"
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

async function viewerOf(userId: string) {
  const rbac = (await getUserRbacById(userId, true))!
  return { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}
async function actorOf(userId: string) {
  const viewer = await viewerOf(userId)
  return { userId: viewer.userId, name: (await getUserRbacById(userId, true))!.name, permissions: viewer.permissions, worksiteIds: viewer.worksiteIds, isGlobal: viewer.isGlobal }
}

const tokens = new Map<string, string>()
async function tokenOf(userId: string) {
  const cached = tokens.get(userId)
  if (cached) return cached
  const { token } = await issueDeviceCredential({ userId, deviceId: crypto.randomUUID() })
  tokens.set(userId, token)
  return token
}

const today = todayInChile()
async function assignedOt(mechanic: string = IDS.mecBio, vehicleId: string = IDS.truckBio) {
  const created = await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId, repair: true, maintenance: false, requestDate: today, requesterName: "Ana Contrato",
    repairDescription: "Fuga de aceite en el motor", observations: null, annexItems: [], maintenanceItems: [], assignedToUserId: null,
  }))
  if (!created.ok) throw new Error(created.message)
  const assigned = await transitions.assignWorkOrder(await actorOf(IDS.jefe), { workOrderId: created.value.id, assignedToUserId: mechanic })
  if (!assigned.ok) throw new Error(assigned.message)
  return { id: created.value.id, folio: created.value.folio }
}

/** Un «tomar» retirado: el servidor lo rechaza con 422 y un motivo legible (la OT existe y es del mecánico). */
const takeBody = (workOrderId: string, id: string = crypto.randomUUID()) => ({ id, workOrderId, action: "take", createdAt: new Date().toISOString(), deviceId: crypto.randomUUID() })
/**
 * Equipo de OTRA faena (Cholguán) dado de baja. Desde el 2026-12-17 el mecánico puede pedir la OT de un equipo activo de
 * cualquier faena, así que el rechazo de «otra faena» se arma con un equipo ajeno que el servidor igual rechaza.
 */
const FOREIGN_RETIRED = "v-ka998-cho"
/** «Avisar a mi jefatura» con un equipo de otra faena dado de baja: 422 `invalid` con campo. */
const foreignRequest = (id: string = crypto.randomUUID()) => ({
  kind: "work_order", id, deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(),
  vehicleId: FOREIGN_RETIRED, text: "Se cortó una manguera del turbo y perdió aceite",
})

const rejections = () => testDb.select().from(schema.mantSyncRejections).orderBy(asc(schema.mantSyncRejections.createdAt))
const notices = async () => (await testDb.select().from(schema.notifications)).filter((notice) => notice.type === "mant_sync_rejected")

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  await testDb.insert(schema.fuelVehicles).values({
    id: FOREIGN_RETIRED, code: "KA-998", plate: "PRST-57", type: "Camión", equipmentTypeId: "fet-test-km", worksiteId: IDS.wsCho,
    isActive: false, model: "R450", year: 2021, brand: "Scania",
  })
  await testDb.insert(schema.mantEquipmentProfiles).values({
    vehicleId: FOREIGN_RETIRED, brandId: IDS.brandVolvo, scheduleId: IDS.schKm, initialReading: 1_000, initialReadingDate: "2026-06-01",
    retiredReason: "Siniestro",
  })
})

afterAll(() => rmSync(storageRoot, { recursive: true, force: true }))

beforeEach(async () => {
  for (const table of [
    schema.mantSyncRejections, schema.mantMechanicRequests, schema.mantRecordPhotos, schema.mantRecords,
    schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantWorkOrders, schema.mantFolioCounters,
    schema.notifications, schema.auditLog, schema.rateLimits, schema.mantDeviceCredentials,
  ]) await testDb.delete(table)
  // Cada prueba parte sin teléfonos conectados: quién tiene la app lo decide la prueba (`tokenOf`).
  tokens.clear()
  await setSubmoduleToggle("mantencion_equipos", "/mantencion/ot", true, { userId: IDS.jefe })
})

describe("un rechazo definitivo queda en la plataforma", () => {
  it("una operación de OT rechazada deja una fila con quién, qué equipo, qué OT, el motivo y la acción, y la respuesta al teléfono no cambia", async () => {
    const ot = await assignedOt()
    const payload = takeBody(ot.id)
    const response = await otRoute.POST(jsonRequest(OT_PATH, await tokenOf(IDS.mecBio), payload))
    expect(response.status).toBe(422)
    const answer = await readJson(response)
    expect(answer).toMatchObject({ ok: false, code: "rejected" })

    const [row] = await rejections()
    expect(row).toMatchObject({
      kind: "work_order", operationId: payload.id, userId: IDS.mecBio, worksiteId: IDS.wsBio, vehicleId: IDS.truckBio, workOrderId: ot.id,
      action: "take", httpStatus: 422, code: "rejected", message: answer.message, attempts: 1, reviewedAt: null, reviewedByUserId: null,
    })
    expect(row!.deviceId).toEqual(expect.any(String))
  })

  it("«Avisar a mi jefatura» rechazado con un equipo de otra faena: la fila queda en la faena del AUTOR (no en la del equipo ajeno) y con el campo que falló", async () => {
    const payload = foreignRequest()
    const response = await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), payload))
    expect(response.status).toBe(422)
    const [row] = await rejections()
    // El equipo es de Cholguán y el mecánico es de Biodiversa: el cuerpo no manda sobre a qué jefatura llega ni dónde se archiva.
    expect(row).toMatchObject({ kind: "request", operationId: payload.id, action: "work_order", vehicleId: null, worksiteId: IDS.wsBio, workOrderId: null, httpStatus: 422, code: "invalid", field: "vehicleId" })
  })

  it("la faena no la decide el cuerpo: un `worksiteId` ajeno, una OT o un equipo de otra faena no llevan el rechazo ni el aviso a esa jefatura", async () => {
    const otCho = await assignedOt(IDS.mecCho, IDS.truckCho)
    const foreignNote = {
      id: crypto.randomUUID(), destination: "taller", workOrderId: otCho.id, worksiteId: IDS.wsCho, vehicleId: IDS.truckCho,
      deviceId: crypto.randomUUID(), appVersion: "test", createdAt: new Date().toISOString(), lines: [],
    }
    // Un mecánico de Biodiversa manda un pedido (inválido) que nombra la faena, la OT y el equipo de Cholguán.
    const response = await otRoute.POST(jsonRequest(OT_PATH, await tokenOf(IDS.mecBio), { ...takeBody(otCho.id), worksiteId: IDS.wsCho, vehicleId: IDS.truckCho }))
    expect(response.status).toBe(422)
    const noteResponse = await (await import("@/app/api/mantencion/sync/notas-pedido/route")).POST(jsonRequest("/api/mantencion/sync/notas-pedido", await tokenOf(IDS.mecBio), foreignNote))
    expect(noteResponse.status).toBe(422)
    const rows = await rejections()
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row, row.kind).toMatchObject({ userId: IDS.mecBio, worksiteId: IDS.wsBio, workOrderId: null, vehicleId: null })
    }
    await settle()
    // El aviso de la jefatura va a los dueños de la faena del AUTOR (en Biodiversa nadie local: la jefatura global), nunca a Cholguán.
    const boss = (await notices()).filter((notice) => notice.userId !== IDS.mecBio)
    expect(boss.every((notice) => !notice.entityHref?.includes(otCho.id))).toBe(true)
  })

  it("la OT que el mecánico tiene asignada vale aunque sea de otra faena (la jefatura puede mandársela): el rechazo llega a la jefatura de esa OT", async () => {
    const otCho = await assignedOt(IDS.mecBio, IDS.truckCho)
    const payload = takeBody(otCho.id)
    expect((await otRoute.POST(jsonRequest(OT_PATH, await tokenOf(IDS.mecBio), payload))).status).toBe(422)
    const [row] = await rejections()
    expect(row).toMatchObject({ userId: IDS.mecBio, workOrderId: otCho.id, vehicleId: IDS.truckCho, worksiteId: IDS.wsCho })
  })

  it("un rol global conserva el destino que nombra: no tiene una faena propia a la que volver", async () => {
    const otCho = await assignedOt(IDS.mecCho, IDS.truckCho)
    const context = { viewer: await viewerOf(IDS.jefe), userName: "Alexis Morales", deviceId: "dev", credentialId: "cred" }
    await recordSyncRejection({ kind: "work_order", context, payload: takeBody(otCho.id), status: 422, code: "rejected", message: "No se puede." })
    expect((await rejections())[0]).toMatchObject({ userId: IDS.jefe, workOrderId: otCho.id, worksiteId: IDS.wsCho })
  })

  it("un envío que no pasa el esquema también queda: con el id y el equipo que traía, sin confiar en lo demás", async () => {
    const id = crypto.randomUUID()
    const response = await registrosRoute.POST(jsonRequest("/api/mantencion/sync/registros", await tokenOf(IDS.mecBio), { id, vehicleId: IDS.truckBio, kind: "C", workOrderId: "ot-que-no-existe" }))
    expect(response.status).toBe(422)
    const [row] = await rejections()
    // La OT que dice el cuerpo no existe: no se guarda (llave foránea) y el equipo sí se resuelve.
    expect(row).toMatchObject({ kind: "record", operationId: id, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, workOrderId: null, httpStatus: 422, code: "invalid" })
  })

  it("un cuerpo que no es JSON se registra sin destino, en la faena del AUTOR, y los de ese día se juntan en UNA fila (no una por envío)", async () => {
    const token = await tokenOf(IDS.mecBio)
    const response = await tallerRoute.POST(jsonRequest("/api/mantencion/sync/taller", token, "esto no es json"))
    expect(response.status).toBe(422)
    const [row] = await rejections()
    expect(row).toMatchObject({ kind: "workshop", operationId: `${SIN_ID_PREFIX}${todayInChile()}`, userId: IDS.mecBio, worksiteId: IDS.wsBio, vehicleId: null, workOrderId: null, httpStatus: 422, attempts: 1 })

    for (let index = 0; index < 5; index++) await tallerRoute.POST(jsonRequest("/api/mantencion/sync/taller", token, `basura ${index}`))
    const rows = await rejections()
    expect(rows).toHaveLength(1)
    expect(rows[0]!.attempts).toBe(6)
    // Otra persona o otra clase de envío es otra fila.
    await tallerRoute.POST(jsonRequest("/api/mantencion/sync/taller", await tokenOf(IDS.mecBio2), "basura"))
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, token, "basura"))
    expect(await rejections()).toHaveLength(3)
  })

  it("quien manda ids al azar para llenar la bandeja topa en el límite diario y el resto se junta en la fila sin id", async () => {
    const now = new Date().toISOString()
    await testDb.insert(schema.mantSyncRejections).values(Array.from({ length: DAILY_ROWS_PER_USER }, (_, index) => ({
      id: `rej-tope-${index}`, kind: "request", operationId: `op-${index}`, userId: IDS.mecBio, worksiteId: IDS.wsBio, httpStatus: 422, code: "invalid", message: "No.", createdAt: now, lastRejectedAt: now,
    })))
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest()))
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest()))
    const rows = (await rejections()).filter((row) => !row.id.startsWith("rej-tope-"))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ operationId: `${SIN_ID_PREFIX}${todayInChile()}`, attempts: 2 })
  })

  it("una foto que el servidor rechaza queda; el 409 «ya existe con otro contenido» no", async () => {
    const token = await tokenOf(IDS.mecBio)
    const buffer = await makeJpeg()
    const photoId = crypto.randomUUID()
    // Sin `meta`: 422.
    const bad = await fotosRoute.PUT(await photoRequest(token, photoId, { file: buffer }), idParams(photoId))
    expect(bad.status).toBe(422)
    expect(await rejections()).toHaveLength(1)
    expect((await rejections())[0]).toMatchObject({ kind: "photo", operationId: photoId, httpStatus: 422 })

    // La misma foto, bien enviada, entra; otro contenido con el mismo id es un 409 y no se guarda.
    const good = await fotosRoute.PUT(await photoRequest(token, photoId, { file: buffer, meta: await metaFor(buffer) }), idParams(photoId))
    expect(good.status).toBe(200)
    const other = await makeJpeg(40, 30, "#aa2222")
    const clash = await fotosRoute.PUT(await photoRequest(token, photoId, { file: other, meta: await metaFor(other) }), idParams(photoId))
    expect(clash.status).toBe(409)
    expect(await rejections()).toHaveLength(1)
  })
})

describe("lo que no es un veredicto sobre el envío no se guarda", () => {
  it("un envío aceptado, una credencial inválida y un reenvío ya guardado no dejan fila", async () => {
    const ot = await assignedOt()
    // Sin credencial: 401, antes de cualquier contexto.
    expect((await otRoute.POST(jsonRequest(OT_PATH, null, takeBody(ot.id)))).status).toBe(401)
    expect((await otRoute.POST(jsonRequest(OT_PATH, "token-que-no-existe", takeBody(ot.id)))).status).toBe(401)
    // Un envío aceptado.
    const accepted = await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), { ...foreignRequest(), vehicleId: IDS.truckBio }))
    expect(accepted.status).toBe(200)
    await settle()
    expect(await rejections()).toEqual([])
    expect(await notices()).toEqual([])
  })

  it("un 5xx, un 429 o un 409 que pide reenviar no se guardan, aunque lleven un cuerpo de rechazo", async () => {
    const context = { viewer: await viewerOf(IDS.mecBio), userName: "Javier Roa", deviceId: "dev", credentialId: "cred" }
    const answer = (status: number, code: string) => Response.json({ ok: false, code, message: "No." }, { status })
    for (const [status, code] of [[500, "error"], [503, "error"], [429, "rate_limited"], [401, "unauthorized"], [409, "retry"]] as const) {
      const response = answer(status, code)
      expect(await logSyncRejection("record", context, { id: "x" }, response)).toBe(response)
    }
    expect(await rejections()).toEqual([])
  })

  it("si la bitácora falla, la respuesta al teléfono sale igual", async () => {
    // Una persona que no existe: la llave foránea de `user_id` rompe el INSERT. El teléfono no debe enterarse.
    const context = { viewer: { ...(await viewerOf(IDS.mecBio)), userId: "u-fantasma" }, userName: "Fantasma", deviceId: "dev", credentialId: "cred" }
    const response = Response.json({ ok: false, code: "rejected", message: "No cabe." }, { status: 409 })
    const out = await logSyncRejection("record", context, { id: "x" }, response)
    expect(out).toBe(response)
    expect(out.status).toBe(409)
    expect(await rejections()).toEqual([])
  })
})

describe("el mismo envío que se rechaza otra vez", () => {
  it("no duplica la fila: suma `attempts`, vuelve a pendiente si ya estaba revisado, y no repite el aviso", async () => {
    const ot = await assignedOt()
    const token = await tokenOf(IDS.mecBio)
    const payload = takeBody(ot.id)
    await otRoute.POST(jsonRequest(OT_PATH, token, payload))
    await vi.waitFor(async () => expect((await notices()).length).toBeGreaterThan(0))
    await settle()
    const first = (await notices()).length

    const [row] = await rejections()
    expect((await reviewSyncRejection(await viewerOf(IDS.jefe), row!.id)).ok).toBe(true)
    expect((await rejections())[0]!.reviewedAt).not.toBeNull()

    await otRoute.POST(jsonRequest(OT_PATH, token, payload))
    await settle()
    const rows = await rejections()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ attempts: 2, reviewedAt: null, reviewedByUserId: null })
    expect(Date.parse(rows[0]!.lastRejectedAt)).toBeGreaterThanOrEqual(Date.parse(rows[0]!.createdAt))
    expect(await notices()).toHaveLength(first)

    // Otro envío (otro id) es otra fila.
    await otRoute.POST(jsonRequest(OT_PATH, token, takeBody(ot.id)))
    expect(await rejections()).toHaveLength(2)
  })

  it("dos personas con el mismo id son filas distintas: la clave incluye a quien envía", async () => {
    const id = crypto.randomUUID()
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest(id)))
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio2), foreignRequest(id)))
    const rows = await rejections()
    expect(rows.map((row) => row.userId).sort()).toEqual([IDS.mecBio, IDS.mecBio2].sort())
  })
})

describe("los avisos", () => {
  it("avisa al mecánico (abre la app) y a quien asigna OT en la faena (abre la OT), una vez por envío", async () => {
    const ot = await assignedOt()
    const payload = takeBody(ot.id)
    await otRoute.POST(jsonRequest(OT_PATH, await tokenOf(IDS.mecBio), payload))
    await vi.waitFor(async () => expect((await notices()).length).toBe(2))
    const sent = await notices()
    const [row] = await rejections()

    const mechanic = sent.find((notice) => notice.userId === IDS.mecBio)!
    const dedupeKey = `mant-sync-rejected:${IDS.mecBio}:work_order:take:${ot.id}:${todayInChile()}`
    expect(mechanic).toMatchObject({ entityType: "mant_sync_rejection", entityId: row!.id, entityHref: MANT_APP_PATH, dedupeKey })
    expect(mechanic.title).toBe("La plataforma no aceptó tu envío: Cambio en una orden de trabajo · Tomar la OT")
    expect(mechanic.body).toContain("KA-135")
    expect(mechanic.body).toContain(ot.folio)
    expect(mechanic.body).toContain("Sigue guardado en tu teléfono")

    // Asigna quien administra Biodiversa.
    const boss = sent.find((notice) => notice.userId === IDS.adminBio)!
    expect(boss).toMatchObject({ entityHref: `/mantencion/ot/${ot.id}`, dedupeKey })
    expect(boss.title).toBe("El teléfono de Javier Roa no pudo enviar: Cambio en una orden de trabajo · Tomar la OT")
  })

  it("varios envíos rechazados del mismo destino el mismo día son varias filas pero un solo aviso por persona: una app desactualizada no inunda de correos", async () => {
    const ot = await assignedOt()
    const token = await tokenOf(IDS.mecBio)
    for (let index = 0; index < 4; index++) await otRoute.POST(jsonRequest(OT_PATH, token, takeBody(ot.id)))
    await vi.waitFor(async () => expect((await notices()).length).toBe(2))
    await settle()
    expect(await rejections()).toHaveLength(4)
    expect((await notices()).map((notice) => notice.userId).sort()).toEqual([IDS.adminBio, IDS.mecBio].sort())

    // Otro destino (otra OT) sí es otro aviso.
    const other = await assignedOt()
    await otRoute.POST(jsonRequest(OT_PATH, token, takeBody(other.id)))
    await vi.waitFor(async () => expect((await notices()).length).toBe(4))
  })

  it("otra ACCIÓN rechazada sobre la misma OT el mismo día sí es otro aviso: no queda oculta tras el primero (S1)", async () => {
    const ot = await assignedOt()
    const token = await tokenOf(IDS.mecBio)
    await otRoute.POST(jsonRequest(OT_PATH, token, takeBody(ot.id)))
    await vi.waitFor(async () => expect((await notices()).length).toBe(2))
    // Una entrega estimada sobre una OT que todavía no está en taller: el servidor la rechaza.
    const estimate = { id: crypto.randomUUID(), workOrderId: ot.id, action: "estimate", createdAt: new Date().toISOString(), deviceId: crypto.randomUUID(), estimatedDeliveryDate: todayInChile(new Date(Date.now() + 5 * 86_400_000)), reason: null }
    const response = await otRoute.POST(jsonRequest(OT_PATH, token, estimate))
    expect(response.status).toBeGreaterThanOrEqual(409)
    await vi.waitFor(async () => expect((await notices()).length).toBe(4))
    expect((await rejections()).map((row) => row.action).sort()).toEqual(["estimate", "take"])
    expect(new Set((await notices()).map((notice) => notice.dedupeKey)).size).toBe(2)
  })

  it("a quien no tiene la app conectada el aviso no le dice que la use: lleva al PC y le dice que lo resuelva su jefatura (S5)", async () => {
    // `mecBio2` no tiene credencial de dispositivo: el aviso cae al camino sin app (el mismo que si no se pudo leer si la tiene).
    const ot = await assignedOt(IDS.mecBio2)
    const context = { viewer: await viewerOf(IDS.mecBio2), userName: "Deivis González", deviceId: "dev", credentialId: "cred" }
    await recordSyncRejection({ kind: "work_order", context, payload: takeBody(ot.id), status: 422, code: "rejected", message: "Ya no admite el cambio." })
    await vi.waitFor(async () => expect((await notices()).length).toBe(2))
    const mechanic = (await notices()).find((notice) => notice.userId === IDS.mecBio2)!
    expect(mechanic.entityHref).toBe(`/mantencion/ot/${ot.id}`)
    expect(mechanic.body).not.toMatch(/app|teléfono/i)
    expect(mechanic.body).toContain("pídele que lo haga desde el PC")
    // Con la app, en cambio, abre la app y dice que el envío sigue guardado ahí.
    const withApp = await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest()))
    expect(withApp.status).toBe(422)
    await vi.waitFor(async () => expect((await notices()).filter((notice) => notice.userId === IDS.mecBio)).toHaveLength(1))
    expect((await notices()).find((notice) => notice.userId === IDS.mecBio)!.body).toContain("desde la app")
  })

  it("sin OT, a la jefatura se le lleva a la lista de órdenes, donde están los envíos sin revisar", async () => {
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest()))
    await vi.waitFor(async () => expect((await notices()).length).toBe(2))
    const boss = (await notices()).find((notice) => notice.userId === IDS.adminBio)!
    expect(boss.entityHref).toBe("/mantencion/ot?estado=abiertas")
  })

  it("si quien envió es el único que asigna OT en la faena, el aviso sube a la jefatura global en vez de perderse", async () => {
    const [perm] = await testDb.select({ id: schema.permissions.id }).from(schema.permissions).where(eq(schema.permissions.name, "mant:ot:manage"))
    await testDb.insert(schema.userPermissions).values({ userId: IDS.mecBio2, permissionId: perm!.id }).onConflictDoNothing()
    await testDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, IDS.adminBio))
    try {
      await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio2), { ...foreignRequest(), vehicleId: IDS.truckBio, text: "x" }))
      await vi.waitFor(async () => expect((await rejections()).length).toBe(1))
      await vi.waitFor(async () => expect((await notices()).length).toBeGreaterThan(0))
      const recipients = (await notices()).map((notice) => notice.userId)
      expect(recipients).toContain(IDS.jefe)
      expect(recipients.filter((id) => id === IDS.mecBio2)).toHaveLength(1)
    } finally {
      await testDb.update(schema.users).set({ isActive: true }).where(eq(schema.users.id, IDS.adminBio))
      await testDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, IDS.mecBio2))
    }
  })
})

describe("quién ve y quién revisa", () => {
  async function seedRejections() {
    const otBio = await assignedOt()
    await otRoute.POST(jsonRequest(OT_PATH, await tokenOf(IDS.mecBio), takeBody(otBio.id)))
    // El equipo dado de baja de Biodiversa: para el mecánico de Cholguán es de otra faena y se rechaza.
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecCho), { ...foreignRequest(), vehicleId: IDS.retired }))
    await solicitudesRoute.POST(jsonRequest(REQUESTS_PATH, await tokenOf(IDS.mecBio), foreignRequest()))
    await settle()
    return otBio
  }

  it("la jefatura global ve todo; el administrador de contrato, su faena; el mecánico sólo lo suyo; quien no asigna OT, sólo lo propio", async () => {
    await seedRejections()
    const boss = await listSyncRejections(await viewerOf(IDS.jefe))
    expect(boss.rows).toHaveLength(3)
    expect(boss.openCount).toBe(3)
    expect(boss.rows[0]).toMatchObject({ reviewed: false, userName: expect.any(String) })

    const own = await listSyncRejections(await viewerOf(IDS.mecBio))
    expect(own.rows.map((row) => row.userId)).toEqual([IDS.mecBio, IDS.mecBio])
    expect((await listSyncRejections(await viewerOf(IDS.mecBio2))).rows).toEqual([])
    // El administrador de contrato gestiona las OT de Biodiversa: ve los de su faena y los puede revisar.
    const admin = await listSyncRejections(await viewerOf(IDS.adminBio))
    expect(admin.rows.map((row) => row.worksiteName)).toEqual(["Biodiversa", "Biodiversa"])
    expect(admin.rows.every((row) => row.canReview)).toBe(true)
    // La supervisión (sin `mant:ot:manage`) no ve los de la faena.
    expect((await listSyncRejections(await viewerOf(IDS.supBio))).rows).toEqual([])
  })

  it("la ficha de la OT trae los de esa orden, con equipo y folio; sin OT no aparecen ahí", async () => {
    const ot = await seedRejections()
    const { rows } = await listSyncRejections(await viewerOf(IDS.jefe), { workOrderId: ot.id })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: "work_order", title: "Cambio en una orden de trabajo · Tomar la OT", workOrderId: ot.id, workOrderFolio: ot.folio, equipment: expect.stringContaining("KA-135"), worksiteName: "Biodiversa", userName: "Javier Roa" })
  })

  it("revisar exige `mant:ot:manage` y la faena en el alcance; es idempotente, deja auditoría y saca el envío de los pendientes", async () => {
    await seedRejections()
    const [target] = (await listSyncRejections(await viewerOf(IDS.jefe))).rows

    expect(await reviewSyncRejection(await viewerOf(IDS.mecBio), target!.id)).toMatchObject({ ok: false, message: expect.stringContaining("No tienes permiso") })
    expect(await reviewSyncRejection(await viewerOf(IDS.jefe), "no-existe")).toMatchObject({ ok: false, message: "Ese envío ya no está." })

    expect(await reviewSyncRejection(await viewerOf(IDS.jefe), target!.id)).toEqual({ ok: true, message: "Marcado como revisado." })
    expect(await reviewSyncRejection(await viewerOf(IDS.jefe), target!.id)).toEqual({ ok: true, message: "Ya estaba revisado." })
    const audits = (await testDb.select().from(schema.auditLog)).filter((audit) => audit.entityType === "mant_sync_rejection")
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ userId: IDS.jefe, entityId: target!.id, action: "update" })

    const open = await listSyncRejections(await viewerOf(IDS.jefe), { onlyOpen: true })
    expect(open.rows.map((row) => row.id)).not.toContain(target!.id)
    expect(open.openCount).toBe(2)
    const all = await listSyncRejections(await viewerOf(IDS.jefe))
    expect(all.rows.find((row) => row.id === target!.id)).toMatchObject({ reviewed: true, reviewedByName: "Alexis Morales" })
  })

  it("ver otras faenas (`mant:ot:view_all`) no da derecho a revisarlas: con manage sólo en su faena, revisar una ajena contesta «no está» y la fila no ofrece revisar (S2)", async () => {
    const perms = await testDb.select({ id: schema.permissions.id, name: schema.permissions.name }).from(schema.permissions)
    const grant = (name: string) => perms.find((perm) => perm.name === name)!.id
    await testDb.insert(schema.userPermissions).values([
      { userId: IDS.mecCho, permissionId: grant("mant:ot:manage") }, { userId: IDS.mecCho, permissionId: grant("mant:ot:view_all") },
    ]).onConflictDoNothing()
    try {
      const ot = await seedRejections()
      const local = await viewerOf(IDS.mecCho)
      expect(local.isGlobal).toBe(false)
      const seen = await listSyncRejections(local)
      // Con `view_all` ve las tres filas, pero sólo puede revisar las de su faena (Cholguán).
      expect(seen.rows).toHaveLength(3)
      for (const row of seen.rows) expect(row.canReview, `${row.worksiteName} ${row.userName}`).toBe(row.worksiteName === "Cholguán")
      const [foreign] = (await listSyncRejections(await viewerOf(IDS.jefe), { workOrderId: ot.id })).rows
      expect(foreign!.worksiteName).toBe("Biodiversa")
      expect(await reviewSyncRejection(local, foreign!.id)).toMatchObject({ ok: false, message: "Ese envío ya no está." })
      expect((await rejections()).find((row) => row.id === foreign!.id)!.reviewedAt).toBeNull()
      // La de su faena sí.
      const own = seen.rows.find((row) => row.canReview)!
      expect(await reviewSyncRejection(local, own.id)).toEqual({ ok: true, message: "Marcado como revisado." })
      // La jefatura global revisa cualquiera, y los listados le dicen que puede.
      expect((await listSyncRejections(await viewerOf(IDS.jefe))).rows.every((row) => row.canReview)).toBe(true)
    } finally {
      await testDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, IDS.mecCho))
    }
  })

  it("una jefatura local no revisa lo de otra faena: contesta como si no existiera", async () => {
    // Un titular local de Cholguán con `mant:ot:manage`: su alcance es sólo esa faena.
    const [perm] = await testDb.select({ id: schema.permissions.id }).from(schema.permissions).where(eq(schema.permissions.name, "mant:ot:manage"))
    await testDb.insert(schema.userPermissions).values({ userId: IDS.mecCho, permissionId: perm!.id }).onConflictDoNothing()
    try {
      const ot = await seedRejections()
      const local = await viewerOf(IDS.mecCho)
      expect(local.isGlobal).toBe(false)
      const seen = await listSyncRejections(local)
      expect(seen.rows.every((row) => row.worksiteName === "Cholguán" || row.userId === IDS.mecCho)).toBe(true)
      const [foreign] = (await listSyncRejections(await viewerOf(IDS.jefe), { workOrderId: ot.id })).rows
      expect(await reviewSyncRejection(local, foreign!.id)).toMatchObject({ ok: false, message: "Ese envío ya no está." })
    } finally {
      await testDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, IDS.mecCho))
    }
  })
})
