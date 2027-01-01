import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type SyncRecord, type WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * «Registro sin OT» (Pendiente 1, 2026-12-02): lo que llega de una cola de la app anterior sin OT se acepta con aviso y la
 * jefatura lo ve como alerta, en la ficha, en el filtro y la columna de la lista, y primero en «Por revisar». Postgres real
 * (PGlite con todas las migraciones). Las fechas de recepción se fijan a mano: la regla depende de la fecha de corte.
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

const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { listRecords } = await import("@/lib/services/mantencion/records-query")
const { loadRecordDetail } = await import("@/lib/services/mantencion/records-detail")
const { recordAlertTags } = await import("@/components/mantencion/jefatura/registros/record-alerts")
const { viewerFromSession } = await import("@/lib/services/mantencion/access")
const { isWithoutWorkOrderAlert } = await import("@/lib/services/mantencion/records-filters")

const today = todayInChile()

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}
async function syncContextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
    viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
}
async function actorOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}

function createInput(overrides: Record<string, unknown> = {}) {
  return createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today,
    requesterName: "Ana Contrato", repairDescription: "Fuga de aceite en el motor", observations: null,
    annexItems: [], maintenanceItems: [], assignedToUserId: null, ...overrides,
  })
}
/** Ingreso a taller, con odómetro por debajo de las lecturas que se cargan después (EQ-2). */
const entry = (odometer: number): WorkOrderEntryPayload => ({
  workshopKind: "interno", workshopId: null, workshopManagerName: "Don Pedro", operatorDriverId: IDS.driver1, operatorName: null,
  entryAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), odometer, hourmeter: null,
  estimatedDeliveryDate: addDaysToPlainDate(today, 3),
})

/** Correctiva del camión de Biodiversa, con o sin OT. Las lecturas van creciendo con cada una. */
async function correctiveInput(userId: string, reading: number, workOrderId: string | null): Promise<SyncRecord> {
  const photoId = crypto.randomUUID()
  await insertOrphanPhoto(testDb, { id: photoId, userId, kind: "correctiva" })
  return syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading, workDate: daysAgo(1), signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false, correctsRecordId: null,
    kind: "C", oilIds: [IDS.oilMotor], noOilChange: false, executor: { kind: "yo" },
    jobs: [{ workTypeId: IDS.wtMec, hours: 2, noParts: false, parts: [{ quantity: 1, description: "Manguera" }] }],
    description: "Cambio de manguera de aire", inWorkshop: false, workshopEntryDate: null, workshopReason: null, workOrder: null,
    driverIds: [IDS.driver1], photos: [{ id: photoId, kind: "correctiva" }], workOrderId,
  })
}

/** Preventiva de 10.000 km del camión, sin OT (la app anterior no la pedía). */
async function preventiveInput(userId: string, reading: number): Promise<SyncRecord> {
  const photos = []
  for (const kind of ["filtros", "sticker"] as const) {
    const id = crypto.randomUUID()
    await insertOrphanPhoto(testDb, { id, userId, kind })
    photos.push({ id, kind })
  }
  return syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading, workDate: daysAgo(1), signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: true, duplicateConfirmed: true, correctsRecordId: null,
    kind: "P", scheduleId: IDS.schKm, scheduleVersion: 1, intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null,
    items: ["k1", "k4"].map((itemKey) => ({ itemKey, value: "R", reason: null })), notes: "Sin novedad", photos,
  })
}

/** Fechas de recepción fijadas (hora de Chile, UTC-3 en diciembre). */
const RECEIVED = {
  antes: "2026-12-01T23:59:59-03:00",
  corte: "2026-12-02T00:00:00-03:00",
  preventiva: "2026-12-02T09:30:00-03:00",
  conOt: "2026-12-02T10:00:00-03:00",
  anulado: "2026-12-02T11:00:00-03:00",
} as const

type Key = keyof typeof RECEIVED
const ids = {} as Record<Key, string>
/** La OT en taller a la que da el trabajo `ids.conOt`. */
let order = { id: "", folio: "" }

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)

  // La OT: la jefatura la crea y la asigna; el mecánico la ingresa. Registrar contra ella es el camino con OT.
  const created = await createWorkOrder(await actorOf(IDS.jefe), createInput({ assignedToUserId: IDS.mecBio }))
  if (!created.ok) throw new Error(created.message)
  const started = await transitions.startWorkOrder(await actorOf(IDS.mecBio), { workOrderId: created.value.id, entry: entry(12_000) })
  if (!started.ok) throw new Error(started.message)
  const workOrderId = created.value.id
  order = { id: created.value.id, folio: created.value.folio }

  const mec = await syncContextOf(IDS.mecBio)
  const send = async (input: SyncRecord) => {
    const outcome = await createRecord(input, mec)
    if (!outcome.body.ok) throw new Error(`Registro rechazado: ${outcome.body.message}`)
    return input.id
  }
  // Sin OT, como las colas de la app anterior. Todas se guardan: el servidor no rechaza lo que no tiene OT (sólo avisa).
  ids.antes = await send(await correctiveInput(IDS.mecBio, 12_010, null))
  ids.corte = await send(await correctiveInput(IDS.mecBio, 12_020, null))
  ids.preventiva = await send(await preventiveInput(IDS.mecBio, 12_030))
  ids.conOt = await send(await correctiveInput(IDS.mecBio, 12_040, workOrderId))
  ids.anulado = await send(await correctiveInput(IDS.mecBio, 12_050, null))
  // Se fija la recepción: la regla es de la hora en que llegó, no de cuándo corre la prueba.
  for (const key of Object.keys(RECEIVED) as Key[]) {
    await testDb.update(schema.mantRecords).set({ receivedAt: RECEIVED[key] }).where(eq(schema.mantRecords.id, ids[key]))
  }
  await testDb.update(schema.mantRecords).set({ status: "anulado" }).where(eq(schema.mantRecords.id, ids.anulado))
})

const query = (filters: Record<string, unknown> = {}, sort = "fecha") => ({ filters, sort, dir: "desc", page: 1 }) as never

describe("Registro sin OT: quién lo tiene", () => {
  it("sólo una preventiva o correctiva vigente, sin OT y recibida desde la fecha de corte lo tiene", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const flagged = async (key: Key) => (await loadRecordDetail(jefe, ids[key]))?.sinOrdenTrabajo
    expect(await flagged("corte")).toBe(true)
    expect(await flagged("preventiva")).toBe(true)
    // Un minuto antes del corte es un registro de antes de la regla.
    expect(await flagged("antes")).toBe(false)
    // Con OT, aunque sea después del corte, no.
    expect(await flagged("conOt")).toBe(false)
    // Anulado: ya no cuenta, no se le pide revisión.
    expect(await flagged("anulado")).toBe(false)
  })

  it("la fecha de corte se compara en la hora de recepción (medianoche de Chile = 03:00 UTC)", () => {
    const base = { kind: "C", status: "vigente", workOrderId: null }
    expect(isWithoutWorkOrderAlert({ ...base, receivedAt: "2026-12-02 02:59:59.999+00" })).toBe(false)
    expect(isWithoutWorkOrderAlert({ ...base, receivedAt: "2026-12-02 03:00:00+00" })).toBe(true)
    expect(isWithoutWorkOrderAlert({ ...base, kind: "X", receivedAt: "2026-12-03 10:00:00+00" })).toBe(false)
  })
})

describe("Registro sin OT: lo que ve jefatura", () => {
  it("el filtro «Registro sin OT» trae sólo los marcados, y la columna de la lista los marca igual", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const filtered = await listRecords(jefe, query({ alert: "sin_ot" }))
    expect(filtered.rows.map((row) => row.id).sort()).toEqual([ids.corte, ids.preventiva].sort())
    const { rows } = await listRecords(jefe, query())
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get(ids.corte)?.alerts.withoutWorkOrder).toBe(true)
    expect(byId.get(ids.preventiva)?.alerts.withoutWorkOrder).toBe(true)
    expect(byId.get(ids.antes)?.alerts.withoutWorkOrder).toBe(false)
    expect(byId.get(ids.conOt)?.alerts.withoutWorkOrder).toBe(false)
  })

  it("la lista dice a qué OT daba el trabajo una correctiva y si sigue «En taller» (F63, D30); sin OT, nada", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const { rows } = await listRecords(jefe, query())
    const byId = new Map(rows.map((row) => [row.id, row]))
    // La OT sigue «En taller»: el registro no dejó el equipo en taller, la orden lo retiene.
    expect(byId.get(ids.conOt)?.workOrder).toEqual({ folio: order.folio, inWorkshop: true })
    expect(byId.get(ids.conOt)?.workshop).toBeNull()
    // Sin OT, una preventiva y un registro anulado: ni rastro de orden.
    for (const key of ["antes", "corte", "preventiva", "anulado"] as const) expect(byId.get(ids[key])?.workOrder, key).toBeNull()
  })

  it("la ficha dice qué pasó y qué hacer; un registro con OT no trae el aviso", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const detail = await loadRecordDetail(jefe, ids.corte)
    const tag = recordAlertTags(detail!).find((item) => item.key === "workOrder")
    expect(tag).toMatchObject({ label: "Registro sin OT", title: "Registro sin orden de trabajo" })
    expect(tag!.action).toContain("«Observar»")
    const withOt = await loadRecordDetail(jefe, ids.conOt)
    expect(recordAlertTags(withOt!).map((item) => item.key)).not.toContain("workOrder")
  })

  it("«Por revisar» ordena primero los marcados", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const { rows } = await listRecords(jefe, query({ review: "pendiente" }, "alerta"))
    expect(rows.slice(0, 2).map((row) => row.id).sort()).toEqual([ids.corte, ids.preventiva].sort())
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining([ids.antes, ids.conOt]))
  })

  it("el alcance por faena manda: el supervisor de Biodiversa lo ve; un mecánico de otra faena no lo ve", async () => {
    const supervisor = viewerFromSession(await sessionOf(IDS.supBio))
    expect((await listRecords(supervisor, query({ alert: "sin_ot" }))).rows.map((row) => row.id)).toEqual(expect.arrayContaining([ids.corte]))
    expect(await loadRecordDetail(supervisor, ids.corte)).not.toBeNull()

    const otherFaena = viewerFromSession(await sessionOf(IDS.mecCho))
    expect((await listRecords(otherFaena, query({ alert: "sin_ot" }))).total).toBe(0)
    expect(await loadRecordDetail(otherFaena, ids.corte)).toBeNull()
  })
})
