import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, inArray, sql } from "drizzle-orm"
import path from "node:path"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { MantCatalog, MantCatalogOthers } from "@/lib/mantencion/contracts"
import { nameKey } from "@/lib/mantencion/normalize"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"
import { correctiveBody, getRequest, jsonRequest, preventiveBody, readJson } from "./mantencion-sync-http-helpers"

/**
 * Catálogo de la app (alcance por faena, ETag), actualizaciones de taller y
 * respuesta a observaciones por el endpoint Bearer. Postgres real (PGlite).
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { issueDeviceCredential } = await import("@/lib/services/mantencion/device-credentials")
const { observeRecord, replyObservation, voidRecord } = await import("@/lib/services/mantencion/record-lifecycle")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { CATALOG_FORMAT } = await import("@/lib/services/mantencion/sync-catalog-version")
const catalogo = await import("@/app/api/mantencion/sync/catalogo/route")
const registros = await import("@/app/api/mantencion/sync/registros/route")
const taller = await import("@/app/api/mantencion/sync/taller/route")
const observaciones = await import("@/app/api/mantencion/sync/observaciones/route")

const tokens = new Map<string, string>()
async function tokenOf(userId: string): Promise<string> {
  const cached = tokens.get(userId)
  if (cached) return cached
  const { token } = await issueDeviceCredential({ userId, deviceId: crypto.randomUUID() })
  tokens.set(userId, token)
  return token
}

async function viewerOf(userId: string) {
  const rbac = (await getUserRbacById(userId, true))!
  return { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}

async function fetchCatalog(userId: string, query = "") {
  const response = await catalogo.GET(getRequest(`/api/mantencion/sync/catalogo${query}`, await tokenOf(userId)))
  expect(response.status).toBe(200)
  return { response, body: (await response.json()) as MantCatalog & MantCatalogOthers }
}

async function post(handler: { POST: (request: Request) => Promise<Response> }, path: string, userId: string, body: unknown) {
  const response = await handler.POST(jsonRequest(path, await tokenOf(userId), body))
  return { status: response.status, body: await readJson(response) }
}

async function createCorrective(userId: string, overrides: Record<string, unknown> = {}) {
  const photo = { id: crypto.randomUUID(), kind: "correctiva" }
  await insertOrphanPhoto(testDb, { id: photo.id, userId, kind: "correctiva" })
  const body = correctiveBody([photo], overrides)
  const result = await post(registros, "/api/mantencion/sync/registros", userId, body)
  expect(result.status).toBe(200)
  return { id: String(body.id), folio: String(result.body.folio) }
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  for (const table of [
    schema.mantRecordObservations, schema.mantRecordVoids, schema.mantWorkshopUpdates, schema.mantRecordPhotos,
    schema.mantRecords, schema.mantFolioCounters, schema.auditLog, schema.rateLimits,
  ]) await testDb.delete(table)
})

describe("catálogo", () => {
  it("un mecánico recibe los equipos activos de SUS faenas; `alcance=todos` trae el resto, livianos", async () => {
    const { body } = await fetchCatalog(IDS.mecBio)
    expect(body.equipment.map((equipment) => equipment.code).sort()).toEqual(["KA-135", "MQ-01"])
    expect(body.worksites).toEqual([{ id: IDS.wsBio, name: "Biodiversa" }])
    expect(body.user).toMatchObject({ id: IDS.mecBio, name: "Javier Roa", worksiteIds: [IDS.wsBio] })
    expect(body.equipment.find((equipment) => equipment.code === "KA-999")).toBeUndefined()

    const truck = body.equipment.find((equipment) => equipment.code === "KA-135")!
    // Sin ninguna preventiva y ya en el primer servicio: «sin información de preventiva», sin próxima (Trinorma, 2026-11-21).
    expect(truck).toMatchObject({ plate: "RBYD-98", unit: "km", brandName: "Scania", scheduleId: IDS.schKm, state: "sin_preventiva", nextReading: null, remaining: null, noPlate: false })
    expect(truck.readings).toEqual([{ value: 10_000, date: daysAgo(200), source: "Lectura inicial" }])
    const machine = body.equipment.find((equipment) => equipment.code === "MQ-01")!
    expect(machine).toMatchObject({ unit: "h", noPlate: true })

    expect(body.schedules.map((schedule) => schedule.name).sort()).toEqual(["Camiones y tractos", "Maquinaria pesada"])
    expect(body.brands.map((brand) => brand.name).sort()).toEqual(["Scania", "Volvo"])
    expect(body.workTypes).toHaveLength(2)
    expect(body.oils).toHaveLength(2)
    expect(body.drivers).toHaveLength(2)
    expect(body.workshops).toEqual([{ id: IDS.workshop, name: "Maestranza Melo" }])
    // Otros mecánicos: activos, con la app y que comparten faena. Ni él mismo, ni el inactivo, ni el de otra faena.
    // El administrador de contrato de la faena también registra desde la app (2026-12-22).
    expect(body.mechanics).toEqual([{ id: IDS.adminBio, name: "Ana Contrato Biodiversa" }, { id: IDS.mecBio2, name: "Deivis González" }, { id: IDS.supBio, name: "Francisco Amestica" }])

    const others = (await fetchCatalog(IDS.mecBio, "?alcance=todos")).body
    expect(others.equipment.map((equipment) => equipment.code).sort()).toEqual(["KA-200", "KA-300"])
    expect(others.equipment.every((equipment) => equipment.recentPreventives.length === 0 && equipment.workshop === null)).toBe(true)
    expect(others.equipment.find((equipment) => equipment.code === "KA-200")).toMatchObject({ brandName: "Volvo", worksiteName: "Cholguán" })
  })

  it("APP-6: `alcance=todos` no entrega la flota a una cuenta que no es global y no tiene faenas", async () => {
    const { buildOthersCatalog } = await import("@/lib/services/mantencion/catalog")
    const outsider = { userId: "u-sin-faena", email: null, permissions: ["mant:equipment:view"], worksiteIds: [], isGlobal: false }
    expect((await buildOthersCatalog(outsider)).equipment).toEqual([])
    // Con una faena asignada, las de las demás siguen disponibles (la vista cruzada se mantiene).
    expect((await buildOthersCatalog({ ...outsider, worksiteIds: [IDS.wsBio] })).equipment.length).toBeGreaterThan(0)
  })

  it("rol global sin faenas asignadas ve todas; sin permiso de lectura de equipos no ve flota ajena", async () => {
    const { body } = await fetchCatalog(IDS.jefe)
    expect(body.equipment.map((equipment) => equipment.code).sort()).toEqual(["KA-135", "KA-200", "KA-300", "MQ-01"])
    expect((await fetchCatalog(IDS.jefe, "?alcance=todos")).body.equipment).toHaveLength(0)
  })

  it("`alcance` inválido es un 422", async () => {
    const response = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo?alcance=nada", await tokenOf(IDS.mecBio)))
    expect(response.status).toBe(422)
  })

  it("ETag: igual → 304 sin cuerpo; cambia cuando llega un registro, y es distinto por usuario y por alcance", async () => {
    const token = await tokenOf(IDS.mecBio)
    const first = await fetchCatalog(IDS.mecBio)
    const etag = first.response.headers.get("etag")!
    expect(etag).toBe(`"${first.body.version}"`)

    const same = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": etag }))
    expect(same.status).toBe(304)
    expect(await same.text()).toBe("")
    const weak = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": `W/${etag}, "otro"` }))
    expect(weak.status).toBe(304)
    expect((await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": '"viejo"' }))).status).toBe(200)

    expect((await fetchCatalog(IDS.mecBio2)).body.version).not.toBe(first.body.version)
    expect((await fetchCatalog(IDS.mecBio, "?alcance=todos")).body.version).not.toBe(first.body.version)

    const created = await createCorrective(IDS.mecBio)
    const after = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": etag }))
    expect(after.status).toBe(200)
    const body = (await after.json()) as MantCatalog
    expect(body.version).not.toBe(first.body.version)
    expect(body.myRecords).toEqual([expect.objectContaining({ id: created.id, folio: created.folio, kind: "C", equipmentCode: "KA-135", status: "vigente", review: "pendiente", unit: "km", workOrderId: null })])
    expect(body.equipment.find((equipment) => equipment.code === "KA-135")?.readings[0]).toMatchObject({ value: 12_000, source: created.folio })
  })

  it("`myRecords` incluye lo que ejecutó otra persona a su nombre, y `observations` sólo las de sus registros", async () => {
    const created = await createCorrective(IDS.mecBio, { executor: { kind: "otro_mecanico", userId: IDS.mecBio2 } })
    expect((await fetchCatalog(IDS.mecBio2)).body.myRecords.map((record) => record.id)).toEqual([created.id])
    expect((await fetchCatalog(IDS.mecCho)).body.myRecords).toEqual([])

    await observeRecord({ recordId: created.id, text: "Falta el número de orden", viewer: await viewerOf(IDS.supBio) })
    for (const userId of [IDS.mecBio, IDS.mecBio2]) {
      const { observations } = (await fetchCatalog(userId)).body
      expect(observations).toEqual([expect.objectContaining({ recordId: created.id, folio: created.folio, text: "Falta el número de orden", by: "Francisco Amestica", response: null })])
    }
    expect((await fetchCatalog(IDS.mecCho)).body.observations).toEqual([])
  })

  it("un equipo en taller aparece con su estado de taller en el catálogo", async () => {
    const created = await createCorrective(IDS.mecBio, { inWorkshop: true, workshopEntryDate: daysAgo(4), workshopReason: "Espera repuesto", workDate: daysAgo(4) })
    const { body } = await fetchCatalog(IDS.mecBio)
    expect(body.equipment.find((equipment) => equipment.code === "KA-135")?.workshop).toMatchObject({
      recordId: created.id, folio: created.folio, entryDate: daysAgo(4), stale: true,
    })
    // El mecánico de otra faena lo ve en `alcance=todos`, pero sin el detalle del taller.
    const others = (await fetchCatalog(IDS.mecCho, "?alcance=todos")).body
    expect(others.equipment.find((equipment) => equipment.code === "KA-135")?.workshop).toBeNull()
  })
})

describe("concurrencia sobre el mismo identificador", () => {
  it("el mismo registro enviado tres veces a la vez deja una fila y un folio", async () => {
    const token = await tokenOf(IDS.mecBio)
    const filters = { id: crypto.randomUUID(), kind: "filtros" }
    const sticker = { id: crypto.randomUUID(), kind: "sticker" }
    await insertOrphanPhoto(testDb, { id: filters.id, userId: IDS.mecBio, kind: "filtros" })
    await insertOrphanPhoto(testDb, { id: sticker.id, userId: IDS.mecBio, kind: "sticker" })
    const body = preventiveBody([filters, sticker])
    const responses = await Promise.all([1, 2, 3].map(() => registros.POST(jsonRequest("/api/mantencion/sync/registros", token, body))))
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200])
    const folios = new Set((await Promise.all(responses.map(readJson))).map((result) => result.folio))
    expect(folios.size).toBe(1)
    expect(await testDb.select().from(schema.mantRecords)).toHaveLength(1)
    expect((await testDb.select().from(schema.mantFolioCounters))[0]?.last).toBe(1)
  })
})

describe("POST /sync/taller", () => {
  const sigue = (recordId: string, overrides: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(), recordId, kind: "sigue", note: "Esperando repuesto", createdAt: new Date().toISOString(), deviceId: crypto.randomUUID(), ...overrides,
  })
  const salio = (recordId: string, exitDate: string, overrides: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(), recordId, kind: "salio", exitDate, createdAt: new Date().toISOString(), deviceId: crypto.randomUUID(), ...overrides,
  })

  it("«Sigue» y «Salió» son idempotentes por id; tras la salida no se aceptan más; el estado de taller se libera", async () => {
    const created = await createCorrective(IDS.mecBio, { inWorkshop: true, workshopEntryDate: daysAgo(4), workshopReason: "Espera repuesto", workDate: daysAgo(4) })
    const update = sigue(created.id)
    const first = await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, update)
    expect(first).toMatchObject({ status: 200, body: { ok: true, id: update.id, duplicate: false } })
    const again = await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, update)
    expect(again).toMatchObject({ status: 200, body: { ok: true, duplicate: true } })
    expect(again.body.receivedAt).toBe(first.body.receivedAt)
    expect(await testDb.select().from(schema.mantWorkshopUpdates)).toHaveLength(1)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio2, update)).status).toBe(409)

    // Con la novedad de hoy deja de estar «sin actualizar».
    const { body } = await fetchCatalog(IDS.mecBio)
    expect(body.equipment.find((equipment) => equipment.code === "KA-135")?.workshop).toMatchObject({ stale: false })

    const exit = salio(created.id, daysAgo(1))
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, exit)).status).toBe(200)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, exit)).body.duplicate).toBe(true)
    const late = await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, sigue(created.id))
    expect(late.status).toBe(409)
    expect(String(late.body.message)).toContain("ya salió")
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, salio(created.id, daysAgo(0)))).status).toBe(409)
    expect((await fetchCatalog(IDS.mecBio)).body.equipment.find((equipment) => equipment.code === "KA-135")?.workshop).toBeNull()

    const audits = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_workshop_update"))
    expect(audits).toHaveLength(2)
  })

  it("rechaza salida anterior al ingreso o futura, registros inexistentes, anulados o que no dejaron el equipo en taller", async () => {
    const created = await createCorrective(IDS.mecBio, { inWorkshop: true, workshopEntryDate: daysAgo(4), workshopReason: "Espera repuesto", workDate: daysAgo(4) })
    const before = await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, salio(created.id, daysAgo(6)))
    expect(before.status).toBe(422)
    expect(String(before.body.message)).toContain("anterior al ingreso")
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, salio(created.id, daysAgo(-1)))).status).toBe(422)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, sigue(crypto.randomUUID()))).status).toBe(422)

    const notInWorkshop = await createCorrective(IDS.mecBio)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, sigue(notInWorkshop.id))).status).toBe(422)
    const invalid = await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, { ...sigue(created.id), note: "x" })
    expect(invalid.status).toBe(422)

    const { voidRecord } = await import("@/lib/services/mantencion/record-lifecycle")
    await voidRecord({ recordId: created.id, reason: "Registro duplicado", viewer: await viewerOf(IDS.jefe) })
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, sigue(created.id))).status).toBe(422)
    expect(await testDb.select().from(schema.mantWorkshopUpdates)).toHaveLength(0)
  })

  it("alcance: de otra faena no; quien lo registró (aunque sea de otra faena), el global y jefatura sí; otro mecánico de la faena con view_own no", async () => {
    const created = await createCorrective(IDS.mecBio, { inWorkshop: true, workshopEntryDate: daysAgo(2), workshopReason: "Espera repuesto" })
    const outsider = await post(taller, "/api/mantencion/sync/taller", IDS.mecCho, sigue(created.id))
    expect(outsider.status).toBe(422)
    expect(String(outsider.body.message)).toContain("no es de tu faena")

    // mecBio2 sólo tiene view_own y no registró ni ejecutó este trabajo: ya no puede mover su taller.
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio2, sigue(created.id))).status).toBe(422)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.jefe, sigue(created.id))).status).toBe(200)

    // Mecánico de Cholguán que registró un equipo de Biodiversa (fuera de faena): puede seguirlo él mismo.
    const outOfWorksite = await createCorrective(IDS.mecCho, { vehicleId: IDS.machineBio, reading: 1_000, inWorkshop: true, workshopEntryDate: daysAgo(2), workshopReason: "Espera repuesto" })
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecCho, sigue(outOfWorksite.id))).status).toBe(200)
    expect((await post(taller, "/api/mantencion/sync/taller", IDS.mecBio, sigue(outOfWorksite.id))).status).toBe(422)
  })
})

describe("POST /sync/observaciones", () => {
  it("REG-3: el catálogo sólo trae observaciones pendientes de registros vigentes, y no se responde una de un registro anulado", async () => {
    const pending = await createCorrective(IDS.mecBio)
    const answered = await createCorrective(IDS.mecBio, { reading: 12_500, workDate: daysAgo(1) })
    const voided = await createCorrective(IDS.mecBio, { reading: 13_000, workDate: daysAgo(1) })
    for (const record of [pending, answered, voided]) {
      expect((await observeRecord({ recordId: record.id, text: "Falta el número de orden", viewer: await viewerOf(IDS.supBio) })).ok).toBe(true)
    }
    const observationOf = async (recordId: string) => (await testDb.select().from(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.recordId, recordId)))[0]!
    expect((await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio, { observationId: (await observationOf(answered.id)).id, response: "Era la orden 4521" })).status).toBe(200)
    expect((await voidRecord({ recordId: voided.id, reason: "Registro duplicado por error de carga", viewer: await viewerOf(IDS.jefe) })).ok).toBe(true)

    const { observations } = (await fetchCatalog(IDS.mecBio)).body
    expect(observations.map((item) => item.recordId)).toEqual([pending.id])
    const late = await replyObservation({ observationId: (await observationOf(voided.id)).id, response: "Respondo tarde", userId: IDS.mecBio })
    expect(late).toMatchObject({ ok: false, message: expect.stringMatching(/anulado/) })
    expect((await observationOf(voided.id)).response).toBeNull()
  })

  it("el mecánico responde con su credencial; otro, no; repetir lo mismo no falla", async () => {
    const created = await createCorrective(IDS.mecBio)
    await observeRecord({ recordId: created.id, text: "Falta el número de orden", viewer: await viewerOf(IDS.supBio) })
    const [observation] = await testDb.select().from(schema.mantRecordObservations).where(eq(schema.mantRecordObservations.recordId, created.id))
    const reply = { observationId: observation!.id, response: "Era la orden 4521" }

    expect((await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio2, reply)).status).toBe(422)
    expect((await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio, { ...reply, response: "" })).status).toBe(422)
    expect(await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio, reply)).toMatchObject({ status: 200, body: { ok: true } })
    expect((await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio, reply)).status).toBe(200)
    expect((await post(observaciones, "/api/mantencion/sync/observaciones", IDS.mecBio, { ...reply, response: "Otra cosa" })).status).toBe(422)
    // REG-3: contestada, ya no vuelve al teléfono en el catálogo.
    expect((await fetchCatalog(IDS.mecBio)).body.observations).toEqual([])
  })
})

describe("catálogo · hitos de la preventiva (formato 10, UI-PAN-6)", () => {
  async function createPreventive(userId: string, overrides: Record<string, unknown> = {}) {
    const photos = [{ id: crypto.randomUUID(), kind: "filtros" }, { id: crypto.randomUUID(), kind: "sticker" }]
    for (const photo of photos) await insertOrphanPhoto(testDb, { id: photo.id, userId, kind: photo.kind as "filtros" | "sticker" })
    const body = preventiveBody(photos, overrides)
    const result = await post(registros, "/api/mantencion/sync/registros", userId, body)
    expect(result.status).toBe(200)
    return String(body.id)
  }

  it("el equipo trae su hito cubierto y la preventiva reciente su hito; `canAdjustMilestone` sigue al permiso, no a la interfaz", async () => {
    await createPreventive(IDS.mecBio, { milestone: 10_000, reading: 10_300 })
    const { body } = await fetchCatalog(IDS.mecBio)
    const truck = body.equipment.find((equipment) => equipment.code === "KA-135")!
    expect(truck.milestone).toEqual({ covered: 10_000, unresolved: false })
    expect(truck.recentPreventives[0]).toMatchObject({ milestone: 10_000, intervalValue: 10_000 })
    expect(truck).toMatchObject({ nextReading: 20_000, nextIntervalValue: 20_000, state: "al_dia" })
    // El motivo de un salto es de jefatura: no baja al teléfono.
    expect(Object.keys(truck.recentPreventives[0]!)).not.toContain("milestoneReason")
    expect(body.user.canAdjustMilestone).toBe(false)
    const jefe = (await fetchCatalog(IDS.jefe)).body
    expect(jefe.user.canAdjustMilestone).toBe(true)
  })

  it("la huella del catálogo cambia cuando cambia sólo la fila del hito (jefatura confirma o el backfill escribe), sin tocar el registro firmado", async () => {
    const id = await createPreventive(IDS.mecBio, { milestone: 10_000, reading: 10_300 })
    const before = (await fetchCatalog(IDS.mecBio)).body.version
    await testDb.update(schema.mantRecordMilestones).set({ updatedAt: new Date(Date.now() + 60_000).toISOString() }).where(eq(schema.mantRecordMilestones.recordId, id))
    expect((await fetchCatalog(IDS.mecBio)).body.version).not.toBe(before)
  })
})

describe("catálogo · registros anulados para corregir (formato 15, MEC-COR-3, D28)", () => {
  async function createPreventive(userId: string, overrides: Record<string, unknown> = {}) {
    const photos = [{ id: crypto.randomUUID(), kind: "filtros" }, { id: crypto.randomUUID(), kind: "sticker" }]
    for (const photo of photos) await insertOrphanPhoto(testDb, { id: photo.id, userId, kind: photo.kind as "filtros" | "sticker" })
    const body = preventiveBody(photos, overrides)
    const result = await post(registros, "/api/mantencion/sync/registros", userId, body)
    expect(result.status).toBe(200)
    return { id: String(body.id), folio: String(result.body.folio) }
  }

  const reason = "Se registró en el equipo equivocado"
  const voidIt = async (recordId: string, why = reason) => expect((await voidRecord({ recordId, reason: why, viewer: await viewerOf(IDS.jefe) })).ok).toBe(true)
  const seedsOf = async (userId: string) => (await fetchCatalog(userId)).body.correctionSeeds

  it("el registro propio anulado baja con todo lo que declaró (preventiva y correctiva), el motivo y la OT, y sin fotos ni nada de la firma", async () => {
    const orderId = "ot-cor3-1"
    await testDb.insert(schema.mantWorkOrders).values({
      id: orderId, folio: "OT-BIO-0900", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, repair: true, maintenance: false, requestDate: daysAgo(5),
      equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
      requestedByUserId: IDS.jefe, requesterName: "Alexis Morales", repairDescription: "Cambio de manguera de aire", status: "en_ejecucion",
      assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-12-01T12:00:00Z",
      workshopKind: "interno", workshopEntryAt: "2026-12-02T08:00:00Z", estimatedDeliveryDate: "2026-12-30", startedAt: "2026-12-02T08:00:00Z", startedByUserId: IDS.mecBio,
    })
    const corrective = await createCorrective(IDS.mecBio, {
      reading: 12_100, workDate: daysAgo(3), description: "Cambio de manguera de aire y abrazadera",
      jobs: [{ workTypeId: IDS.wtMec, hours: 2.5, noParts: false, parts: [{ quantity: 2, description: "Manguera" }, { quantity: 1.5, description: "Abrazadera" }] }],
    })
    await testDb.update(schema.mantRecords).set({ workOrderId: orderId }).where(eq(schema.mantRecords.id, corrective.id))
    const preventive = await createPreventive(IDS.mecBio, { milestone: 10_000, reading: 12_300, workDate: daysAgo(2) })
    expect(await seedsOf(IDS.mecBio)).toEqual([])
    await voidIt(corrective.id, "Las horas no calzan con la OT")
    await voidIt(preventive.id)

    const seeds = (await seedsOf(IDS.mecBio))!
    // Lo último anulado primero.
    expect(seeds.map((seed) => seed.recordId)).toEqual([preventive.id, corrective.id])
    const [seedP, seedC] = seeds as [typeof seeds[number], typeof seeds[number]]

    expect(seedC).toMatchObject({
      recordId: corrective.id, folio: corrective.folio, kind: "C", vehicleId: IDS.truckBio, workOrderId: orderId, voidReason: "Las horas no calzan con la OT",
      reading: 12_100, workDate: daysAgo(3), preventive: null,
      corrective: {
        jobs: [{ workTypeId: IDS.wtMec, hours: 2.5, noParts: false, parts: [{ quantity: 2, description: "Manguera" }, { quantity: 1.5, description: "Abrazadera" }] }],
        oilChanges: [{ oilId: IDS.oilMotor, liters: null }], executor: { kind: "yo" }, description: "Cambio de manguera de aire y abrazadera",
        inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null,
      },
    })
    expect(seedC.voidedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(seedP).toMatchObject({
      recordId: preventive.id, folio: preventive.folio, kind: "P", vehicleId: IDS.truckBio, workOrderId: null, voidReason: reason, reading: 12_300, workDate: daysAgo(2), corrective: null,
      preventive: {
        scheduleId: IDS.schKm, scheduleVersion: 1, intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null, milestone: 10_000,
        items: [{ itemKey: "k1", value: "R", reason: null }, { itemKey: "k4", value: "R", reason: null }], notes: "Sin novedad",
      },
    })
    // D28: nada de fotos, firma, dispositivo, folio de recepción ni versión de la app: el registro nuevo es otro documento.
    const allowed = ["corrective", "folio", "kind", "preventive", "reading", "recordId", "vehicleId", "voidReason", "voidedAt", "workDate", "workOrderId"]
    expect(Object.keys(seedP).sort()).toEqual(allowed)
    expect(Object.keys(seedC).sort()).toEqual(allowed)
    expect(JSON.stringify(seeds)).not.toMatch(/photo|foto|signedAt|deviceId|appVersion|receivedAt/i)
  })

  it("sólo los propios (firmados o ejecutados a su nombre) y sólo para quien ejecuta OT; los de otra persona o de otra faena no bajan", async () => {
    const own = await createCorrective(IDS.mecBio, { executor: { kind: "otro_mecanico", userId: IDS.mecBio2 } })
    await voidIt(own.id)
    expect((await seedsOf(IDS.mecBio))?.map((seed) => seed.recordId)).toEqual([own.id])
    // También quien ejecutó el trabajo a nombre de quien lo registró (lo mismo que `myRecords`).
    expect((await seedsOf(IDS.mecBio2))?.map((seed) => seed.recordId)).toEqual([own.id])
    expect(await seedsOf(IDS.mecCho)).toEqual([])
    // Quien no ejecuta OT no recibe el campo (como las OT: sin él la app no ofrece nada); quien sí, lo recibe vacío si no firmó nada.
    const { buildCatalog } = await import("@/lib/services/mantencion/catalog")
    const viewer = await viewerOf(IDS.mecBio)
    const withoutExecute = await buildCatalog({ viewer: { ...viewer, permissions: viewer.permissions.filter((permission) => permission !== "mant:ot:execute") }, userName: "Javier Roa" })
    expect(withoutExecute.workOrders).toBeUndefined()
    expect(withoutExecute.correctionSeeds).toBeUndefined()
    expect(await seedsOf(IDS.jefe)).toEqual([])
    const executor = (await seedsOf(IDS.mecBio2))![0]!
    expect(executor.corrective?.executor).toEqual({ kind: "otro_mecanico", userId: IDS.mecBio2 })
  })

  it("dejan de bajar pasados 14 días de la anulación y cuando ya tienen su corrección, vigente o no", async () => {
    const old = await createCorrective(IDS.mecBio, { reading: 12_100, workDate: daysAgo(4) })
    const fresh = await createCorrective(IDS.mecBio, { reading: 12_200, workDate: daysAgo(3) })
    await voidIt(old.id)
    await voidIt(fresh.id)
    expect((await seedsOf(IDS.mecBio))?.map((seed) => seed.recordId).sort()).toEqual([old.id, fresh.id].sort())

    // A los 14 días ya no baja (la ventana cuenta desde la anulación, no desde el trabajo).
    await testDb.update(schema.mantRecordVoids).set({ createdAt: new Date(Date.now() - 15 * 86_400_000).toISOString() }).where(eq(schema.mantRecordVoids.recordId, old.id))
    await testDb.update(schema.mantRecordVoids).set({ createdAt: new Date(Date.now() - 13 * 86_400_000).toISOString() }).where(eq(schema.mantRecordVoids.recordId, fresh.id))
    expect((await seedsOf(IDS.mecBio))?.map((seed) => seed.recordId)).toEqual([fresh.id])

    // Con su corrección firmada deja de ofrecerse.
    const fix = await createCorrective(IDS.mecBio, { reading: 12_250, workDate: daysAgo(1), correctsRecordId: fresh.id })
    expect(await seedsOf(IDS.mecBio)).toEqual([])
    // Si la corrección también se anula, no se ofrece sobre el primero (jefatura la corrige sobre la última, que es la que baja).
    await voidIt(fix.id, "La lectura sigue mal puesta")
    expect((await seedsOf(IDS.mecBio))?.map((seed) => seed.recordId)).toEqual([fix.id])
  })

  it("la huella del catálogo cambia al anular y al corregir (304 antes, 200 después), y dos lecturas seguidas dan lo mismo", async () => {
    const token = await tokenOf(IDS.mecBio)
    const created = await createCorrective(IDS.mecBio)
    const first = await fetchCatalog(IDS.mecBio)
    const etag = first.response.headers.get("etag")!
    expect((await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": etag }))).status).toBe(304)

    await voidIt(created.id)
    const voided = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": etag }))
    expect(voided.status).toBe(200)
    const voidedBody = (await voided.json()) as MantCatalog
    expect(voidedBody.correctionSeeds?.map((seed) => seed.recordId)).toEqual([created.id])

    // Idempotencia: pedirlo otra vez no cambia nada (misma versión, mismos datos).
    const again = await fetchCatalog(IDS.mecBio)
    expect(again.body.version).toBe(voidedBody.version)
    expect(again.body.correctionSeeds).toEqual(voidedBody.correctionSeeds)

    await createCorrective(IDS.mecBio, { reading: 12_050, workDate: daysAgo(1), correctsRecordId: created.id })
    const corrected = await catalogo.GET(getRequest("/api/mantencion/sync/catalogo", token, { "if-none-match": `"${voidedBody.version}"` }))
    expect(corrected.status).toBe(200)
    expect(((await corrected.json()) as MantCatalog).correctionSeeds).toEqual([])
  })

  it("lo que ya se anuló desde antes de que existiera el campo baja igual: la huella toma la fila de la anulación", async () => {
    const created = await createCorrective(IDS.mecBio)
    await voidIt(created.id)
    const before = (await fetchCatalog(IDS.mecBio)).body.version
    // Sólo cambia la fila de la anulación (otro motivo): la huella lo nota.
    await testDb.update(schema.mantRecordVoids).set({ createdAt: sql`now() + interval '1 minute'` }).where(eq(schema.mantRecordVoids.recordId, created.id))
    expect((await fetchCatalog(IDS.mecBio)).body.version).not.toBe(before)
  })
})

describe("catálogo · talleres propios (formato 18, 2026-12-17)", () => {
  const OWN_BIO = "wk-own-bio"
  const OWN_CHO = "wk-own-cho"
  const OWN_LOOSE = "wk-own-suelto"
  const OWN_OFF = "wk-own-off"
  const EXTRA_SITE = "ws-qa-taller"
  const OT_NO_WORKSHOP = "ot-wp-sin-taller"
  const OT_WITH_WORKSHOP = "ot-wp-con-taller"
  const OT_PENDING = "ot-wp-sin-ingreso"
  const OT_IDS = [OT_NO_WORKSHOP, OT_WITH_WORKSHOP, OT_PENDING]

  const workshop = (id: string, name: string, over: Partial<typeof schema.mantWorkshops.$inferInsert> = {}): typeof schema.mantWorkshops.$inferInsert =>
    ({ id, name, nameKey: nameKey(name), kind: "interno", ...over })

  const workOrder = (id: string, folio: string, over: Partial<typeof schema.mantWorkOrders.$inferInsert> = {}): typeof schema.mantWorkOrders.$inferInsert => ({
    id, folio, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, repair: true, maintenance: false, requestDate: daysAgo(5),
    equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" },
    requestedByUserId: IDS.jefe, requesterName: "Alexis Morales", repairDescription: "Cambio de manguera de aire", status: "en_ejecucion",
    assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-12-01T12:00:00Z",
    workshopEntryAt: "2026-12-02T08:00:00Z", estimatedDeliveryDate: "2026-12-30", startedAt: "2026-12-02T08:00:00Z", startedByUserId: IDS.mecBio,
    ...over,
  })

  beforeEach(async () => {
    const now = new Date().toISOString()
    await testDb.insert(schema.worksites).values({ id: EXTRA_SITE, name: "Faena QA talleres", code: "FN-QAT", isActive: true, createdAt: now, updatedAt: now })
    await testDb.insert(schema.mantWorkshops).values([
      // Un taller propio por faena, uno suelto y uno desactivado; Maestranza Melo (externo) viene de las fixtures.
      workshop(OWN_BIO, "Taller Biodiversa", { worksiteId: IDS.wsBio }),
      workshop(OWN_CHO, "Taller Cholguán", { worksiteId: IDS.wsCho }),
      workshop(OWN_LOOSE, "Taller sin faena QA"),
      workshop(OWN_OFF, "Taller propio cerrado", { worksiteId: IDS.wsBio, isActive: false }),
    ])
  })

  afterEach(async () => {
    await testDb.delete(schema.mantWorkOrders).where(inArray(schema.mantWorkOrders.id, OT_IDS))
    await testDb.delete(schema.mantWorkshops).where(inArray(schema.mantWorkshops.id, [OWN_BIO, OWN_CHO, OWN_LOOSE, OWN_OFF]))
    await testDb.delete(schema.worksites).where(eq(schema.worksites.id, EXTRA_SITE))
  })

  it("`workshops` sigue trayendo sólo los externos; los propios viajan en `ownWorkshops`, activos y con su faena", async () => {
    const { body } = await fetchCatalog(IDS.mecBio)
    expect(body.workshops).toEqual([{ id: IDS.workshop, name: "Maestranza Melo" }])
    expect(body.workshops.map((entry) => entry.id)).not.toContain(OWN_BIO)
    // Orden del catálogo (sort_order, nombre). El desactivado no baja; el suelto lleva la faena en null; Cholguán baja aunque el mecánico sea de Biodiversa.
    expect(body.ownWorkshops).toEqual([
      { id: OWN_BIO, name: "Taller Biodiversa", worksiteId: IDS.wsBio, worksiteName: "Biodiversa" },
      { id: OWN_CHO, name: "Taller Cholguán", worksiteId: IDS.wsCho, worksiteName: "Cholguán" },
      { id: OWN_LOOSE, name: "Taller sin faena QA", worksiteId: null, worksiteName: null },
    ])
  })

  it("sin talleres propios `ownWorkshops` baja vacío (no ausente): el catálogo ya es del formato 18", async () => {
    await testDb.delete(schema.mantWorkshops).where(inArray(schema.mantWorkshops.id, [OWN_BIO, OWN_CHO, OWN_LOOSE, OWN_OFF]))
    expect((await fetchCatalog(IDS.mecBio)).body.ownWorkshops).toEqual([])
  })

  it("el formato del catálogo es 18, y entra en la huella: un taller propio nuevo o la faena renombrada cambia la versión", async () => {
    expect(CATALOG_FORMAT).toBe(18)
    const before = (await fetchCatalog(IDS.mecBio)).body.version
    await testDb.insert(schema.mantWorkshops).values(workshop("wk-own-nuevo", "Taller nuevo QA", { worksiteId: EXTRA_SITE }))
    try {
      const withNew = (await fetchCatalog(IDS.mecBio)).body.version
      expect(withNew).not.toBe(before)
      // Renombrar la faena del taller (sólo `worksites.updated_at` cambia) también invalida el catálogo del teléfono.
      await testDb.update(schema.worksites).set({ name: "Faena QA renombrada", updatedAt: sql`now() + interval '1 minute'` }).where(eq(schema.worksites.id, EXTRA_SITE))
      expect((await fetchCatalog(IDS.mecBio)).body.version).not.toBe(withNew)
    } finally {
      await testDb.delete(schema.mantWorkshops).where(eq(schema.mantWorkshops.id, "wk-own-nuevo"))
    }
  })

  it("el taller propio de una faena que cerró deja de bajar al teléfono, y el cierre cambia la versión del catálogo", async () => {
    await testDb.insert(schema.mantWorkshops).values(workshop("wk-own-cierra", "Taller de faena que cierra", { worksiteId: EXTRA_SITE }))
    try {
      const open = (await fetchCatalog(IDS.mecBio)).body
      expect(open.ownWorkshops?.map((entry) => entry.id)).toContain("wk-own-cierra")
      // `setWorksiteActive` sella `updated_at` al cerrar la faena: el teléfono baja el catálogo nuevo.
      await testDb.update(schema.worksites).set({ isActive: false, updatedAt: sql`now() + interval '1 minute'` }).where(eq(schema.worksites.id, EXTRA_SITE))
      const closed = (await fetchCatalog(IDS.mecBio)).body
      expect(closed.version).not.toBe(open.version)
      expect(closed.ownWorkshops?.map((entry) => entry.id)).not.toContain("wk-own-cierra")
      expect(closed.ownWorkshops?.map((entry) => entry.id)).toEqual(expect.arrayContaining([OWN_BIO, OWN_CHO, OWN_LOOSE]))
    } finally {
      await testDb.delete(schema.mantWorkshops).where(eq(schema.mantWorkshops.id, "wk-own-cierra"))
    }
  })

  it("las OT traen su faena de ejecución, y un ingreso propio sin taller baja sin el texto de relleno «Taller interno»", async () => {
    await testDb.insert(schema.mantWorkOrders).values([
      // Ingreso propio SIN taller: la base guarda el texto de relleno de siempre; el teléfono no debe verlo.
      workOrder(OT_NO_WORKSHOP, "OT-BIO-0901", { workshopKind: "interno", workshopId: null, workshopName: "Taller interno" }),
      // Ingreso propio con el taller del catálogo, y la OT se ejecuta en otra faena.
      workOrder(OT_WITH_WORKSHOP, "OT-BIO-0902", { workshopKind: "interno", workshopId: OWN_CHO, workshopName: "Taller Cholguán", executionWorksiteId: IDS.wsCho }),
      // Asignada y sin ingreso todavía: sin entry ni faena de ejecución.
      workOrder(OT_PENDING, "OT-BIO-0903", { status: "asignada", workshopEntryAt: null, estimatedDeliveryDate: null, startedAt: null, startedByUserId: null }),
    ])
    const { body } = await fetchCatalog(IDS.mecBio)
    const byId = new Map((body.workOrders ?? []).map((order) => [order.id, order]))

    const noWorkshop = byId.get(OT_NO_WORKSHOP)!
    expect(noWorkshop.entry).toMatchObject({ workshopKind: "interno", workshopName: null })
    expect(noWorkshop).toMatchObject({ executionWorksiteId: null, executionWorksiteName: null })

    const withWorkshop = byId.get(OT_WITH_WORKSHOP)!
    expect(withWorkshop.entry).toMatchObject({ workshopKind: "interno", workshopName: "Taller Cholguán" })
    expect(withWorkshop).toMatchObject({ executionWorksiteId: IDS.wsCho, executionWorksiteName: "Cholguán" })

    const pending = byId.get(OT_PENDING)!
    expect(pending.entry).toBeNull()
    expect(pending).toMatchObject({ executionWorksiteId: null, executionWorksiteName: null })

    // Ninguna pantalla del teléfono ve el texto de relleno: ni en el ingreso ni en ninguna otra parte del catálogo.
    expect(JSON.stringify(body)).not.toContain("Taller interno")
  })

  it("un ingreso externo conserva su nombre, y el de un propio de un taller del catálogo es el del taller", async () => {
    await testDb.insert(schema.mantWorkOrders).values(workOrder(OT_NO_WORKSHOP, "OT-BIO-0901", { workshopKind: "externo", workshopId: IDS.workshop, workshopName: "Maestranza Melo" }))
    const { body } = await fetchCatalog(IDS.mecBio)
    expect(body.workOrders?.find((order) => order.id === OT_NO_WORKSHOP)?.entry).toMatchObject({ workshopKind: "externo", workshopName: "Maestranza Melo" })
  })
})
