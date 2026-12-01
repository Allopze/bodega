import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, asc, eq, sql } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type SyncRecord } from "@/lib/mantencion/contracts"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Registro de una preventiva con la regla de los hitos (UI-PAN-6): la pendiente se hace siempre, el
 * servidor decide con la cadena del equipo y no con la lectura redondeada, y el salto es una decisión
 * de jefatura con motivo y auditoría. Pauta de los fixtures: 10.000 / 20.000 / 40.000 km, base 10.000.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { voidRecord } = await import("@/lib/services/mantencion/record-lifecycle")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { getUserRbacById } = await import("@/lib/auth/rbac")
type Outcome = Awaited<ReturnType<typeof createRecord>>

async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
    viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
}

async function photosFor(userId: string) {
  const photos = []
  for (const kind of ["filtros", "sticker"] as const) {
    const id = crypto.randomUUID()
    await insertOrphanPhoto(testDb, { id, userId, kind })
    photos.push({ id, kind })
  }
  return photos
}

/** Los ítems de cada servicio de la pauta de los fixtures (k2 desde 20.000, k3 sólo en 40.000). */
const ITEMS: Record<number, string[]> = { 10_000: ["k1", "k4"], 20_000: ["k1", "k2", "k4"], 40_000: ["k1", "k2", "k3", "k4"] }

async function preventive(userId: string, reading: number, service: number, extra: Record<string, unknown> = {}): Promise<SyncRecord> {
  return syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading, workDate: daysAgo(1), signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: true, duplicateConfirmed: true, correctsRecordId: null,
    kind: "P", scheduleId: IDS.schKm, scheduleVersion: 1, intervalValue: service, suggestedIntervalValue: service, manualScheduleReason: null,
    items: ITEMS[service]!.map((itemKey) => ({ itemKey, value: "R", reason: null })),
    notes: "Sin novedad",
    photos: await photosFor(userId),
    ...extra,
  })
}

function success(outcome: Outcome) {
  if (!outcome.body.ok) throw new Error(`Se esperaba éxito: ${outcome.body.message}`)
  return outcome.body
}
function failure(outcome: Outcome) {
  if (outcome.body.ok) throw new Error("Se esperaba un rechazo")
  return outcome.body
}
async function milestoneOf(recordId: string) {
  const [row] = await testDb.select().from(schema.mantRecordMilestones).where(eq(schema.mantRecordMilestones.recordId, recordId))
  return row
}
async function nextOf(vehicleId = IDS.truckBio) {
  const [row] = await loadFleet({ scope: "all", vehicleIds: [vehicleId] })
  return row?.status
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  for (const table of [
    schema.mantRecordObservations, schema.mantRecordVoids, schema.mantWorkshopUpdates, schema.mantRecordPhotos,
    schema.mantRecords, schema.mantFolioCounters, schema.auditLog,
  ]) await testDb.delete(table)
})

/** Deja el camión con la primera (ancla de 10.000) y la de 20.000 hechas: el pendiente pasa a ser 30.000. */
async function twoDone(ctx: Awaited<ReturnType<typeof contextOf>>) {
  const first = await preventive(IDS.mecBio, 10_200, 10_000, { milestone: 10_000, workDate: daysAgo(30) })
  success(await createRecord(first, ctx))
  const second = await preventive(IDS.mecBio, 20_300, 20_000, { milestone: 20_000, workDate: daysAgo(15) })
  success(await createRecord(second, ctx))
  return { first, second }
}

describe("hito de la preventiva al registrar", () => {
  it("la primera preventiva del equipo es el ancla: el hito elegido, sin pendiente contra qué compararlo", async () => {
    const ctx = await contextOf(IDS.mecBio)
    const input = await preventive(IDS.mecBio, 10_200, 10_000, { milestone: 10_000 })
    success(await createRecord(input, ctx))
    expect(await milestoneOf(input.id)).toMatchObject({ basis: "ancla", covered: 10_000, due: 10_000, reviewCode: null })
    expect(await nextOf()).toMatchObject({ nextReading: 20_000, nextIntervalValue: 20_000 })
  })

  it("el atraso mayor que medio intervalo no cambia el hito: sigue siendo la pendiente (la regla vieja sugería el siguiente)", async () => {
    const ctx = await contextOf(IDS.mecBio)
    const { second } = await twoDone(ctx)
    // Pendiente 30.000 (servicio 10.000), hecha a los 36.500: 6.500 de atraso, más de medio intervalo (5.000).
    const late = await preventive(IDS.mecBio, 36_500, 10_000, { milestone: 30_000, dueMilestone: 30_000, workDate: daysAgo(3) })
    success(await createRecord(late, ctx))
    expect(await milestoneOf(late.id)).toMatchObject({ basis: "pendiente", covered: 30_000, due: 30_000 })
    const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, late.id))
    expect(row).toMatchObject({ intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null })
    // La próxima es el 40.000 (no el 50.000 que daría redondear 36.500 al 40.000 y sumarle la base).
    expect(await nextOf()).toMatchObject({ nextReading: 40_000, nextIntervalValue: 40_000 })
    expect(second.reading).toBe(20_300)
  })

  it("un mecánico sin permiso no puede hacer el hito siguiente al pendiente ni uno más lejano: 422 que manda a jefatura", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    const jump = failure(await createRecord(await preventive(IDS.mecBio, 38_000, 40_000, { milestone: 40_000, manualScheduleReason: "Se adelantó por el contrato" }), ctx))
    expect(jump).toMatchObject({ code: "rejected", field: "milestone" })
    expect(jump.message).toContain("jefatura")
    expect(jump.message).toContain("30.000")
    const ahead = failure(await createRecord(await preventive(IDS.mecBio, 38_000, 10_000, { milestone: 50_000 }), ctx))
    expect(ahead).toMatchObject({ code: "rejected", field: "milestone" })
    expect(await testDb.select().from(schema.mantRecordMilestones)).toHaveLength(2)
  })

  it("jefatura puede saltar con motivo: queda el hito que tocaba, el que cubrió, quién y la auditoría con su motivo", async () => {
    const ctx = await contextOf(IDS.jefe)
    await twoDone(await contextOf(IDS.mecBio))
    const short = failure(await createRecord(await preventive(IDS.jefe, 38_000, 40_000, { milestone: 40_000, manualScheduleReason: "corto" }), ctx))
    expect(short).toMatchObject({ code: "rejected", field: "manualScheduleReason" })

    const reason = "Se adelantó por la parada del contrato"
    const input = await preventive(IDS.jefe, 38_000, 40_000, { milestone: 40_000, manualScheduleReason: reason })
    success(await createRecord(input, ctx))
    expect(await milestoneOf(input.id)).toMatchObject({ basis: "salto", covered: 40_000, due: 30_000, reason, decidedBy: IDS.jefe })
    const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, input.id))
    expect(row).toMatchObject({ intervalValue: 40_000, suggestedIntervalValue: 10_000, manualScheduleReason: reason })
    const audits = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_record_milestone"))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ action: "create", entityId: input.id, userId: IDS.jefe, reason })
    expect(JSON.parse(String(audits[0]?.newState))).toMatchObject({ due: 30_000, covered: 40_000, skipped: [30_000], decidedBy: IDS.jefe })
    expect(await nextOf()).toMatchObject({ nextReading: 50_000 })
  })

  it("un rechazo no deja rastro: ni fila de hito ni auditoría del salto (todo va en la misma transacción)", async () => {
    const ctx = await contextOf(IDS.jefe)
    await twoDone(await contextOf(IDS.mecBio))
    const input = await preventive(IDS.jefe, 38_000, 40_000, { milestone: 40_000, manualScheduleReason: "Se adelantó por la parada" })
    const withGhost = syncRecordSchema.parse({ ...input, photos: [input.photos[0], { id: crypto.randomUUID(), kind: "sticker" }] })
    expect((await createRecord(withGhost, ctx)).status).toBe(409)
    expect(await milestoneOf(input.id)).toBeUndefined()
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_record_milestone"))).toHaveLength(0)
  })

  it("el hito y el intervalo tienen que corresponderse", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    const wrong = failure(await createRecord(await preventive(IDS.mecBio, 31_000, 20_000, { milestone: 30_000 }), ctx))
    expect(wrong).toMatchObject({ code: "rejected", field: "milestone" })
  })

  it("idempotencia: tres envíos del mismo registro dejan una sola fila de hito", async () => {
    const ctx = await contextOf(IDS.mecBio)
    const input = await preventive(IDS.mecBio, 10_200, 10_000, { milestone: 10_000 })
    success(await createRecord(input, ctx))
    success(await createRecord(input, ctx))
    success(await createRecord(input, ctx))
    expect(await testDb.select().from(schema.mantRecordMilestones)).toHaveLength(1)
  })

  it("anular la última y registrar de nuevo toma el mismo hito (el máximo se calcula sobre las vigentes)", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    const wrong = await preventive(IDS.mecBio, 30_400, 10_000, { milestone: 30_000, workDate: daysAgo(5) })
    const created = success(await createRecord(wrong, ctx))
    expect(created.folio).toBeTruthy()
    expect(await nextOf()).toMatchObject({ nextReading: 40_000 })
    const jefe = await contextOf(IDS.jefe)
    expect((await voidRecord({ recordId: wrong.id, reason: "Error de digitación", viewer: jefe.viewer })).ok).toBe(true)
    expect(await nextOf()).toMatchObject({ nextReading: 30_000 })
    const again = await preventive(IDS.mecBio, 30_500, 10_000, { milestone: 30_000, workDate: daysAgo(4) })
    success(await createRecord(again, ctx))
    expect(await milestoneOf(again.id)).toMatchObject({ basis: "pendiente", covered: 30_000, due: 30_000 })
  })

  it("un registro con fecha anterior (llegó de una cola atrasada) mide su pendiente sobre los registros que lo preceden", async () => {
    const ctx = await contextOf(IDS.mecBio)
    success(await createRecord(await preventive(IDS.mecBio, 10_200, 10_000, { milestone: 10_000, workDate: daysAgo(30) }), ctx))
    success(await createRecord(await preventive(IDS.mecBio, 20_300, 20_000, { milestone: 20_000, workDate: daysAgo(10) }), ctx))
    // Entre las dos: lo que tocaba entonces era el 20.000, aunque hoy ya esté cubierto.
    const between = await preventive(IDS.mecBio, 15_500, 20_000, { milestone: 20_000, workDate: daysAgo(20) })
    success(await createRecord(between, ctx))
    expect(await milestoneOf(between.id)).toMatchObject({ basis: "pendiente", covered: 20_000, due: 20_000 })
    expect(await nextOf()).toMatchObject({ nextReading: 30_000 })
  })
})

describe("payload de un teléfono con la versión anterior de la app (sin hito)", () => {
  it("el servicio del pendiente es la pendiente; nunca se rechaza", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    const legacy = await preventive(IDS.mecBio, 31_000, 10_000)
    success(await createRecord(legacy, ctx))
    expect(await milestoneOf(legacy.id)).toMatchObject({ basis: "pendiente", covered: 30_000, due: 30_000 })
  })

  it("un servicio que no es el pendiente queda por confirmar, sin rechazar, y la cadena queda interrumpida para los siguientes", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    // Tocaba el 30.000 (servicio 10.000); la app vieja hizo el de 40.000: salto que nadie decidió.
    const odd = await preventive(IDS.mecBio, 38_000, 40_000)
    success(await createRecord(odd, ctx))
    expect(await milestoneOf(odd.id)).toMatchObject({ basis: "por_confirmar", covered: null, due: 30_000, reviewCode: "salto_sin_decision" })
    const next = await preventive(IDS.mecBio, 51_000, 10_000, { milestone: 50_000, workDate: daysAgo(0) })
    success(await createRecord(next, ctx))
    expect(await milestoneOf(next.id)).toMatchObject({ basis: "por_confirmar", reviewCode: "cadena_interrumpida" })
    // El estado sigue con la regla vieja, marcado «por confirmar» (decisión 4A del usuario).
    const status = await nextOf()
    expect(status).toMatchObject({ milestoneUnresolved: true })
    expect(status?.nextReading).toBeGreaterThan(0)
    const fleet = (await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio] }))[0]
    expect(fleet?.milestone).toMatchObject({ unresolved: true, toConfirm: 2 })
  })

  it("la primera preventiva sin hito toma el hito más cercano a la lectura con ese servicio (ancla)", async () => {
    const ctx = await contextOf(IDS.mecBio)
    const input = await preventive(IDS.mecBio, 20_400, 20_000)
    success(await createRecord(input, ctx))
    expect(await milestoneOf(input.id)).toMatchObject({ basis: "ancla", covered: 20_000 })
  })
})

describe("la lista de registros del equipo no pierde las filas hijas", () => {
  it("cada preventiva vigente tiene su fila de hito", async () => {
    const ctx = await contextOf(IDS.mecBio)
    await twoDone(ctx)
    const rows = await testDb.select({ id: schema.mantRecords.id }).from(schema.mantRecords)
      .leftJoin(schema.mantRecordMilestones, eq(schema.mantRecordMilestones.recordId, schema.mantRecords.id))
      .where(and(eq(schema.mantRecords.kind, "P"), sql`${schema.mantRecordMilestones.recordId} is null`))
      .orderBy(asc(schema.mantRecords.id))
    expect(rows).toEqual([])
  })
})
