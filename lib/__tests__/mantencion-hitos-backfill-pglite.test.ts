import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { asc, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema } from "@/lib/mantencion/contracts"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Backfill de los hitos (UI-PAN-6, plan §3) y la confirmación de jefatura, contra Postgres de verdad. Se arman
 * cadenas con la forma que tienen los datos de producción —preventivas ya firmadas SIN fila de hito— sobre la pauta de los
 * fixtures (10.000 / 20.000 / 40.000 km, base 10.000; maquinaria 300 / 600 h) y se prueba lo que el plan promete: sólo se
 * escribe lo que los datos determinan, nada se adivina, la corrida es idempotente y reanudable, y el ensayo no escribe.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { backfillMilestones } = await import("@/lib/services/mantencion/milestones-backfill")
const { confirmRecordMilestone } = await import("@/lib/services/mantencion/milestones-confirm")
const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { listRecords } = await import("@/lib/services/mantencion/records-query")
const { buildReportWorkbook, resolveMode } = await import("../../scripts/backfill-mant-milestones")

async function viewerOf(userId: string) {
  const rbac = (await getUserRbacById(userId, true))!
  return { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}

let seq = 0
interface P { id?: string; vehicleId: string; reading: number; date: string; service: number; version?: number; status?: "vigente" | "anulado"; unit?: "km" | "h"; schedule?: string }

/** Una preventiva ya firmada, SIN fila de hito: así llegan los datos de producción al backfill. */
async function insertPreventive(input: P): Promise<string> {
  seq += 1
  const id = input.id ?? `p-${seq}`
  const worksiteId = input.vehicleId === IDS.truckCho ? IDS.wsCho : input.vehicleId === IDS.truckAra ? IDS.wsAra : IDS.wsBio
  await testDb.insert(schema.mantRecords).values({
    id, folio: `MP-X-${String(seq).padStart(4, "0")}`, kind: "P", vehicleId: input.vehicleId,
    equipmentSnapshot: { code: "KA-X", plate: "X-1", noPlate: false, type: "Camión", brand: "Scania", model: null, year: null, worksite: "Faena", unit: input.unit ?? "km" },
    worksiteId, reading: input.reading, unit: input.unit ?? "km", workDate: input.date, registeredBy: IDS.mecBio, executorKind: "yo", executorUserId: IDS.mecBio,
    executorName: "Javier Roa", signedAt: `${input.date}T12:00:00.000Z`, receivedAt: `${input.date}T12:05:00.000Z`, status: input.status ?? "vigente",
    scheduleId: input.schedule ?? (input.vehicleId === IDS.machineBio ? IDS.schH : IDS.schKm), scheduleVersion: input.version ?? 1, scheduleNameSnapshot: "Pauta",
    intervalValue: input.service, suggestedIntervalValue: input.service, notes: "Sin novedad",
  })
  return id
}

async function declare(vehicleId: string, reading: number, service: number, date: string) {
  await testDb.update(schema.mantEquipmentProfiles).set({
    priorPreventiveDate: date, priorPreventiveReading: reading, priorPreventiveInterval: service, priorPreventiveEvidence: "OT 100", priorPreventiveSource: "Planilla",
  }).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId))
}

const rows = async () => testDb.select().from(schema.mantRecordMilestones).orderBy(asc(schema.mantRecordMilestones.recordId))
const byId = async () => new Map((await rows()).map((row) => [row.recordId, row]))
const profileMilestone = async (vehicleId: string) => (await testDb.select({ m: schema.mantEquipmentProfiles.priorPreventiveMilestone }).from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId)))[0]?.m ?? null

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  for (const table of [schema.mantRecordMilestones, schema.mantRecordPhotos, schema.mantRecordItems, schema.mantRecords, schema.mantFolioCounters, schema.mantEquipmentHistory, schema.auditLog]) await testDb.delete(table)
  await testDb.update(schema.mantEquipmentProfiles).set({
    priorPreventiveDate: null, priorPreventiveReading: null, priorPreventiveInterval: null, priorPreventiveEvidence: null, priorPreventiveSource: null, priorPreventiveMilestone: null,
  })
  seq = 0
})

describe("backfill: sólo escribe lo que los datos determinan", () => {
  it("la primera calza con el hito más cercano, las siguientes siguen la cadena y lo ambiguo queda por confirmar sin propagar la duda", async () => {
    const r1 = await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    const r2 = await insertPreventive({ vehicleId: IDS.truckBio, reading: 20_800, date: "2026-07-01", service: 20_000 })
    // Tocaba el 30.000 (servicio de 10.000 km); el checklist guardado es el de 40.000 y la lectura calza con el 40.000: un salto que nadie decidió.
    const r3 = await insertPreventive({ vehicleId: IDS.truckBio, reading: 38_000, date: "2026-08-01", service: 40_000 })
    const r4 = await insertPreventive({ vehicleId: IDS.truckBio, reading: 41_000, date: "2026-09-01", service: 10_000 })
    const report = await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    const found = await byId()
    expect(found.get(r1)).toMatchObject({ basis: "migrada", covered: 10_000, due: 10_000 })
    expect(found.get(r2)).toMatchObject({ basis: "migrada", covered: 20_000, due: 20_000 })
    expect(found.get(r3)).toMatchObject({ basis: "por_confirmar", covered: null, due: 30_000, reviewCode: "salto_sin_decision" })
    expect(found.get(r4)).toMatchObject({ basis: "por_confirmar", covered: null, reviewCode: "cadena_interrumpida" })
    expect(report).toMatchObject({ modo: "aplicado", equipos: 1, sinFila: 0 })
    expect(report.preventivas).toMatchObject({ total: 4, escritas: 4, porBase: { migrada: 2, por_confirmar: 2 }, porRevision: { salto_sin_decision: 1, cadena_interrumpida: 1 } })
  })

  it("una lectura a más de dos bases del hito, un servicio distinto y una versión de pauta perdida van a revisión de jefatura (decisión 5B)", async () => {
    const first = await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_100, date: "2026-06-01", service: 10_000 })
    // Tocaba el 20.000 (servicio de 20.000 km) y se hizo a los 45.000: 25.000 de atraso, más de dos bases (20.000).
    const far = await insertPreventive({ vehicleId: IDS.truckBio, reading: 45_000, date: "2026-07-01", service: 20_000 })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    expect((await byId()).get(far)).toMatchObject({ basis: "por_confirmar", reviewCode: "lectura_lejos_del_hito", due: 20_000 })
    expect((await byId()).get(first)).toMatchObject({ basis: "migrada", covered: 10_000 })

    await testDb.delete(schema.mantRecordMilestones)
    await testDb.delete(schema.mantRecords)
    const lost = await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_100, date: "2026-06-01", service: 10_000, version: 99 })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    expect((await byId()).get(lost)).toMatchObject({ basis: "por_confirmar", reviewCode: "pauta_sin_version" })
  })

  it("el servicio que no calza con ningún hito cercano a la lectura de la primera es «servicio_no_calza»", async () => {
    const id = await insertPreventive({ vehicleId: IDS.truckBio, reading: 15_000, date: "2026-06-01", service: 40_000 })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    expect((await byId()).get(id)).toMatchObject({ basis: "por_confirmar", reviewCode: "servicio_no_calza" })
  })

  it("la declarada que calza se fija sola (con su rastro); la que no calza queda por confirmar y no arrastra a las siguientes", async () => {
    await declare(IDS.truckCho, 19_800, 20_000, "2026-03-01")
    await declare(IDS.truckAra, 25_500, 20_000, "2026-03-01")
    const cho = await insertPreventive({ vehicleId: IDS.truckCho, reading: 31_000, date: "2026-08-01", service: 10_000 })
    const ara = await insertPreventive({ vehicleId: IDS.truckAra, reading: 31_000, date: "2026-08-01", service: 10_000 })
    const report = await backfillMilestones({ dryRun: false })
    expect(await profileMilestone(IDS.truckCho)).toBe(20_000)
    expect(await profileMilestone(IDS.truckAra)).toBeNull()
    expect((await byId()).get(cho)).toMatchObject({ basis: "migrada", covered: 30_000, due: 30_000 })
    expect((await byId()).get(ara)).toMatchObject({ basis: "por_confirmar", reviewCode: "cadena_interrumpida" })
    expect(report.declaradas).toMatchObject({ total: 2, conHito: 1, fijadasAhora: 1, porConfirmar: 1 })
    const history = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, IDS.truckCho))
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ action: "update", userId: null })
    expect(history[0]?.summary).toContain("Hito de la preventiva declarada fijado por la migración de hitos: 20.000")
  })

  it("la maquinaria en horas: el hito más cercano con el servicio de 300 h", async () => {
    const id = await insertPreventive({ vehicleId: IDS.machineBio, reading: 910, date: "2026-06-01", service: 300, unit: "h" })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.machineBio] })
    expect((await byId()).get(id)).toMatchObject({ basis: "migrada", covered: 900 })
  })

  it("una anulada no cuenta en la cadena ni recibe fila, y un registro de otra unidad queda como historia", async () => {
    const voided = await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_100, date: "2026-05-01", service: 10_000, status: "anulado" })
    const otherUnit = await insertPreventive({ vehicleId: IDS.truckBio, reading: 900, date: "2026-05-15", service: 300, unit: "h" })
    const live = await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    const found = await byId()
    expect(found.has(voided)).toBe(false)
    expect(found.has(otherUnit)).toBe(false)
    expect(found.get(live)).toMatchObject({ basis: "migrada", covered: 10_000 })
  })
})

describe("backfill: idempotencia, ensayo y reanudación", () => {
  async function scenario() {
    await declare(IDS.truckCho, 19_800, 20_000, "2026-03-01")
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 20_800, date: "2026-07-01", service: 20_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 38_000, date: "2026-08-01", service: 40_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 41_000, date: "2026-09-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.truckCho, reading: 31_000, date: "2026-08-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.machineBio, reading: 910, date: "2026-06-01", service: 300, unit: "h" })
  }
  const snapshotOfTables = async () => ({
    milestones: await rows(),
    profiles: await testDb.select({ v: schema.mantEquipmentProfiles.vehicleId, m: schema.mantEquipmentProfiles.priorPreventiveMilestone }).from(schema.mantEquipmentProfiles).orderBy(asc(schema.mantEquipmentProfiles.vehicleId)),
    history: await testDb.select().from(schema.mantEquipmentHistory).orderBy(asc(schema.mantEquipmentHistory.id)),
  })

  it("dos corridas seguidas dejan cero diferencias (el contenido completo de las tres tablas) y la segunda no escribe nada", async () => {
    await scenario()
    await backfillMilestones({ dryRun: false })
    const first = await snapshotOfTables()
    const second = await backfillMilestones({ dryRun: false })
    expect(await snapshotOfTables()).toEqual(first)
    expect(second.preventivas.escritas).toBe(0)
    expect(second.declaradas.fijadasAhora).toBe(0)
  })

  it("el ensayo no escribe nada, pero cuenta lo mismo que escribiría y dice qué estados cambian", async () => {
    await scenario()
    const dry = await backfillMilestones({ dryRun: true, detail: true })
    expect(await rows()).toEqual([])
    expect(await profileMilestone(IDS.truckCho)).toBeNull()
    expect(await testDb.select().from(schema.mantEquipmentHistory)).toEqual([])
    expect(dry).toMatchObject({ modo: "ensayo (sin escribir)", sinFila: 6 })
    expect(dry.equiposDetalle?.map((item) => item.code).sort()).toEqual(["KA-135", "KA-200", "MQ-01"])
    const applied = await backfillMilestones({ dryRun: false })
    expect(applied.preventivas).toEqual(dry.preventivas)
    expect(applied.declaradas).toEqual(dry.declaradas)
    expect(applied.estados).toEqual(dry.estados)
    expect(applied.sinFila).toBe(0)
  })

  it("el estado de antes y de después de cada equipo: lo que se mostraba con la regla vieja y lo que sale con los hitos", async () => {
    await scenario()
    const dry = await backfillMilestones({ dryRun: true, detail: true })
    const cho = dry.equiposDetalle!.find((item) => item.code === "KA-200")!
    // Declarada 20.000 + una de 10.000 a los 31.000: lo pendiente era el 30.000 y se hizo; la próxima es el 40.000.
    expect(cho.after).toMatchObject({ next: 40_000, unresolved: false })
    const bio = dry.equiposDetalle!.find((item) => item.code === "KA-135")!
    expect(bio.after.unresolved).toBe(true)
  })

  it("reanudación: jefatura confirma el hito dudoso y la corrida siguiente resuelve las que seguían, sin tocar las confirmadas", async () => {
    await scenario()
    await backfillMilestones({ dryRun: false })
    const doubtful = [...(await byId()).values()].find((row) => row.reviewCode === "salto_sin_decision")!
    const jefe = await viewerOf(IDS.jefe)
    const done = await confirmRecordMilestone({ recordId: doubtful.recordId, covered: 40_000, reason: "Lo revisé con el mecánico y la factura", viewer: jefe })
    expect(done).toMatchObject({ ok: true })
    const found = await byId()
    expect(found.get(doubtful.recordId)).toMatchObject({ basis: "confirmada", covered: 40_000, due: 30_000, reason: "Lo revisé con el mecánico y la factura", decidedBy: IDS.jefe, reviewCode: null })
    // La que seguía (10.000 a los 41.000): ahora lo pendiente es el 50.000 (servicio de 10.000) y la lectura queda a 9.000: se resuelve sola.
    const next = [...found.values()].find((row) => row.covered === 50_000)
    expect(next).toMatchObject({ basis: "migrada", due: 50_000 })
    const audits = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_record_milestone"))
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ action: "update", entityId: doubtful.recordId, userId: IDS.jefe, reason: "Lo revisé con el mecánico y la factura" })
    // Otra corrida del backfill no reescribe ni la confirmada ni la migrada.
    const before = await rows()
    await backfillMilestones({ dryRun: false })
    expect(await rows()).toEqual(before)
  })

  it("un registro que llega durante la corrida (mismo candado) no genera filas duplicadas ni hitos fuera de orden", async () => {
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 20_800, date: "2026-07-01", service: 20_000 })
    const photos = []
    for (const kind of ["filtros", "sticker"] as const) {
      const id = crypto.randomUUID()
      await insertOrphanPhoto(testDb, { id, userId: IDS.mecBio, kind })
      photos.push({ id, kind })
    }
    const arriving = syncRecordSchema.parse({
      id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading: 31_000, workDate: daysAgo(1), signedAt: new Date().toISOString(), offlineSince: null,
      deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: true, duplicateConfirmed: true, correctsRecordId: null, kind: "P",
      scheduleId: IDS.schKm, scheduleVersion: 1, intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null,
      items: [{ itemKey: "k1", value: "R", reason: null }, { itemKey: "k4", value: "R", reason: null }], notes: "Sin novedad", photos,
    })
    const [, outcome] = await Promise.all([backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] }), createRecord(arriving, { ...(await contextOf()), deviceId: "d", credentialId: "c" })])
    expect(outcome.body.ok).toBe(true)
    // Ya con el backfill hecho, una pasada más lo resuelve todo sin duplicar ni reordenar.
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    const all = await rows()
    expect(new Set(all.map((row) => row.recordId)).size).toBe(all.length)
    expect(all).toHaveLength(3)
    const covered = all.filter((row) => row.covered !== null).map((row) => row.covered as number).sort((a, b) => a - b)
    expect(covered).toEqual([10_000, 20_000, 30_000])
  })

  async function contextOf() {
    const viewer = await viewerOf(IDS.mecBio)
    return { userName: "Javier Roa", viewer }
  }
})

describe("confirmación de jefatura", () => {
  async function doubtful() {
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 20_800, date: "2026-07-01", service: 20_000 })
    const id = await insertPreventive({ vehicleId: IDS.truckBio, reading: 38_000, date: "2026-08-01", service: 40_000 })
    await backfillMilestones({ dryRun: false, vehicleIds: [IDS.truckBio] })
    return id
  }

  it("sólo con mant:schedules:manage, con motivo de 10 caracteres y un hito que sea del servicio que se hizo", async () => {
    const id = await doubtful()
    const mec = await viewerOf(IDS.mecBio)
    const jefe = await viewerOf(IDS.jefe)
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: mec })).toMatchObject({ ok: false, message: expect.stringContaining("permiso") })
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "corto", viewer: jefe })).toMatchObject({ ok: false, field: "reason" })
    // El checklist guardado es el de 40.000: el hito tiene que ser de ese servicio (30.000 es de 10.000 km).
    expect(await confirmRecordMilestone({ recordId: id, covered: 30_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: false, field: "covered", message: expect.stringContaining("no corresponde al servicio") })
    expect(await confirmRecordMilestone({ recordId: id, covered: 45_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: false, field: "covered" })
    expect((await byId()).get(id)).toMatchObject({ basis: "por_confirmar" })
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_record_milestone"))).toEqual([])
  })

  it("el alcance manda además del permiso: quien tiene mant:schedules:manage pero está acotado a otra faena no la confirma ni la ve en la bandeja", async () => {
    const id = await doubtful()
    // Un rol acotado al que se le delegó el permiso: mira registros de SU faena (Cholguán), no los de Biodiversa.
    const scoped = { userId: IDS.mecCho, email: null, permissions: ["mant:schedules:manage", "mant:records:view_worksite"], worksiteIds: [IDS.wsCho], isGlobal: false }
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: scoped })).toEqual({ ok: false, message: "No encontramos ese registro." })
    expect((await byId()).get(id)).toMatchObject({ basis: "por_confirmar" })
    expect(await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_record_milestone"))).toEqual([])
    const tray = await listRecords(scoped, { filters: { alert: "hito" }, sort: "fecha", dir: "desc", page: 1 })
    expect(tray.rows).toEqual([])
    // La misma bandeja, con el alcance de la faena del registro, sí la trae y sí la puede confirmar.
    const own = { ...scoped, worksiteIds: [IDS.wsBio] }
    expect((await listRecords(own, { filters: { alert: "hito" }, sort: "fecha", dir: "desc", page: 1 })).rows.map((row) => row.id)).toEqual([id])
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: own })).toMatchObject({ ok: true })
  })

  it("no se confirma dos veces, ni una anulada, ni una que ya tiene su hito", async () => {
    const id = await doubtful()
    const jefe = await viewerOf(IDS.jefe)
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: true })
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: false, message: expect.stringContaining("ya está fijado") })
    const [pending] = (await rows()).filter((row) => row.basis === "migrada")
    expect(await confirmRecordMilestone({ recordId: pending!.recordId, covered: 10_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: false })
    await testDb.update(schema.mantRecords).set({ status: "anulado" }).where(eq(schema.mantRecords.id, id))
    expect(await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: jefe })).toMatchObject({ ok: false, message: expect.stringContaining("anulado") })
  })

  it("al confirmar cambia la próxima mantención del equipo y su estado deja de estar marcado", async () => {
    const id = await doubtful()
    const before = (await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio] }))[0]
    expect(before?.status.milestoneUnresolved).toBe(true)
    await confirmRecordMilestone({ recordId: id, covered: 40_000, reason: "Lo revisé con el mecánico", viewer: await viewerOf(IDS.jefe) })
    const after = (await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio] }))[0]
    expect(after?.status).toMatchObject({ milestoneUnresolved: false, nextReading: 50_000, milestone: 40_000 })
  })
})

describe("script del backfill", () => {
  it("el modo por defecto es el ensayo: sólo escribe con --apply (o la variable), y la variable de ensayo manda sobre todo", () => {
    expect(resolveMode([], {})).toEqual({ dryRun: true })
    expect(resolveMode(["--report", "x.xlsx"], {})).toEqual({ dryRun: true })
    expect(resolveMode(["--apply"], {})).toEqual({ dryRun: false })
    expect(resolveMode([], { MILESTONES_BACKFILL_APPLY: "true" })).toEqual({ dryRun: false })
    expect(resolveMode(["--apply"], { MILESTONES_BACKFILL_DRY_RUN: "true" })).toEqual({ dryRun: true })
  })

  it("el informe del ensayo es un libro de Excel con resumen, por confirmar, antes y después y la distribución del atraso", async () => {
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 10_300, date: "2026-06-01", service: 10_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 20_800, date: "2026-07-01", service: 20_000 })
    await insertPreventive({ vehicleId: IDS.truckBio, reading: 38_000, date: "2026-08-01", service: 40_000 })
    const report = await backfillMilestones({ dryRun: true, detail: true })
    const workbook = await buildReportWorkbook(report)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Resumen", "Por confirmar", "Antes y después", "Distribución del atraso"])
    const review = workbook.getWorksheet("Por confirmar")!
    expect(review.rowCount).toBe(2)
    expect(String(review.getRow(2).getCell(7).value)).toContain("sin decisión de jefatura")
    expect(workbook.getWorksheet("Distribución del atraso")!.rowCount).toBe(3)
    expect(workbook.getWorksheet("Antes y después")!.rowCount).toBe(2)
  })
})
