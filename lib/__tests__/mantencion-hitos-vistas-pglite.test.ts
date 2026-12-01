import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import ExcelJS from "exceljs"
import path from "node:path"
import type { Session } from "next-auth"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type SyncRecord } from "@/lib/mantencion/contracts"
import { milestonePrintLine, milestoneText } from "@/lib/mantencion/milestone-text"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Los hitos de la preventiva en lo que se ve (UI-PAN-6): hoja de vida, detalle del registro, lista y
 * filtros, Excel de registros y de equipos, y la fila de Planificación del Panel. Se arma con
 * registros reales (ancla, pendiente, salto de jefatura y uno de la app anterior que queda por
 * confirmar) sobre la pauta de los fixtures: 10.000 / 20.000 / 40.000 km, base 10.000.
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
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { toPlanningRow } = await import("@/lib/services/mantencion/looker/planning")
const { listRecords } = await import("@/lib/services/mantencion/records-query")
const { loadRecordDetail } = await import("@/lib/services/mantencion/records-detail")
const { loadLifeRows } = await import("@/lib/services/mantencion/equipment-life")
const { exportRecords } = await import("@/lib/services/mantencion/export-records")
const { exportEquipment } = await import("@/lib/services/mantencion/export-equipment")
const { recordAlertTags } = await import("@/components/mantencion/jefatura/registros/record-alerts")
const { recordVisibility, recordVisibilitySql, viewerFromSession } = await import("@/lib/services/mantencion/access")

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}
async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
    viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
}
const ITEMS: Record<number, string[]> = { 10_000: ["k1", "k4"], 20_000: ["k1", "k2", "k4"], 40_000: ["k1", "k2", "k3", "k4"] }

async function preventive(userId: string, reading: number, service: number, extra: Record<string, unknown>): Promise<SyncRecord> {
  const photos = []
  for (const kind of ["filtros", "sticker"] as const) {
    const id = crypto.randomUUID()
    await insertOrphanPhoto(testDb, { id, userId, kind })
    photos.push({ id, kind })
  }
  return syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading, workDate: daysAgo(1), signedAt: new Date().toISOString(), offlineSince: null,
    deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: true, duplicateConfirmed: true, correctsRecordId: null,
    kind: "P", scheduleId: IDS.schKm, scheduleVersion: 1, intervalValue: service, suggestedIntervalValue: service, manualScheduleReason: null,
    items: ITEMS[service]!.map((itemKey) => ({ itemKey, value: "R", reason: null })), notes: "Sin novedad", photos, ...extra,
  })
}

const ids: Record<"ancla" | "pendiente" | "salto" | "porConfirmar", string> = { ancla: "", pendiente: "", salto: "", porConfirmar: "" }
const REASON = "Se adelantó por la parada del contrato"

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  const mec = await contextOf(IDS.mecBio)
  const jefe = await contextOf(IDS.jefe)
  const send = async (context: typeof mec, key: keyof typeof ids, input: SyncRecord) => {
    const outcome = await createRecord(input, context)
    if (!outcome.body.ok) throw new Error(outcome.body.message)
    ids[key] = input.id
  }
  await send(mec, "ancla", await preventive(IDS.mecBio, 10_200, 10_000, { milestone: 10_000, workDate: daysAgo(40) }))
  await send(mec, "pendiente", await preventive(IDS.mecBio, 20_400, 20_000, { milestone: 20_000, workDate: daysAgo(30) }))
  // Tocaba el 30.000 y jefatura hizo el 40.000 (cubre los dos).
  await send(jefe, "salto", await preventive(IDS.jefe, 38_000, 40_000, { milestone: 40_000, manualScheduleReason: REASON, workDate: daysAgo(20) }))
  // Tras el salto lo pendiente es el 50.000 (servicio de 10.000 km): la app anterior (sin hito) hizo el de 40.000, que no es el pendiente ni el siguiente:
  // queda por confirmar, no se rechaza.
  await send(mec, "porConfirmar", await preventive(IDS.mecBio, 51_000, 40_000, { workDate: daysAgo(10) }))
})

const query = (filters: Record<string, unknown> = {}) => ({ filters, sort: "fecha", dir: "desc", page: 1 }) as never

describe("hoja de vida y detalle del registro", () => {
  it("la hoja de vida trae el hito de cada preventiva y, en el salto, quién lo decidió, cuándo y por qué", async () => {
    const visibility = recordVisibilitySql(recordVisibility(viewerFromSession(await sessionOf(IDS.jefe))))
    const { rows } = await loadLifeRows(IDS.truckBio, visibility)
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get(ids.pendiente)?.milestone).toMatchObject({ basis: "pendiente", covered: 20_000, due: 20_000 })
    const jump = byId.get(ids.salto)?.milestone
    expect(jump).toMatchObject({ basis: "salto", covered: 40_000, due: 30_000, reason: REASON, decidedByName: "Alexis Morales" })
    expect(milestoneText(jump, "km")).toContain("Cubre la de 40.000 km y la de 30.000 km (que tocaba) · decidido por Alexis Morales")
    expect(milestoneText(byId.get(ids.porConfirmar)?.milestone, "km")).toMatch(/^Hito por confirmar: /)
  })

  it("el detalle trae el hito, y las alertas dicen el salto y el hito por confirmar", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const jump = await loadRecordDetail(jefe, ids.salto)
    expect(jump?.milestone).toMatchObject({ basis: "salto", decidedByName: "Alexis Morales", reason: REASON })
    expect(milestonePrintLine(jump?.milestone, "km")).toContain("tocaba 30.000 km · cubrió 40.000 km (salto decidido por Alexis Morales")
    expect(recordAlertTags(jump!).map((tag) => tag.label)).toContain("Salto de hito")
    const review = await loadRecordDetail(jefe, ids.porConfirmar)
    expect(review?.milestone).toMatchObject({ basis: "por_confirmar", covered: null, due: 50_000, reviewCode: "servicio_distinto" })
    expect(recordAlertTags(review!).map((tag) => tag.label)).toContain("Hito por confirmar")
  })
})

describe("lista de registros y filtros", () => {
  it("«Hito por confirmar» trae sólo el que está por confirmar; «Salto de hito o intervalo a mano» trae el salto", async () => {
    const jefe = viewerFromSession(await sessionOf(IDS.jefe))
    const toReview = await listRecords(jefe, query({ alert: "hito" }))
    expect(toReview.rows.map((row) => row.id)).toEqual([ids.porConfirmar])
    expect(toReview.rows[0]?.alerts).toMatchObject({ milestoneToConfirm: true })
    const jumps = await listRecords(jefe, query({ alert: "pauta" }))
    expect(jumps.rows.map((row) => row.id)).toEqual([ids.salto])
    expect(jumps.rows[0]?.alerts).toMatchObject({ manualSchedule: true, milestoneToConfirm: false })
  })
})

describe("Excel", () => {
  it("el libro de registros trae lo que tocaba, lo que cubrió y la base del hito, y quién decidió el salto", async () => {
    const outcome = await exportRecords({ session: await sessionOf(IDS.jefe), filters: {} })
    if (!outcome.ok) throw new Error(outcome.message)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(outcome.data.base64, "base64") as never)
    const sheet = workbook.getWorksheet("Registros")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    const column = (name: string) => headers.indexOf(name) + 1
    expect(headers).toEqual(expect.arrayContaining(["Hito que tocaba", "Hito que cubrió", "Base del hito", "Salto decidido por", "Salto decidido el"]))
    const rows = new Map<string, ExcelJS.Row>()
    sheet.eachRow((row, number) => { if (number > 1) rows.set(String(row.getCell(column("Folio")).value), row) })
    const folioOf = async (id: string) => (await testDb.select({ folio: schema.mantRecords.folio }).from(schema.mantRecords).where(eq(schema.mantRecords.id, id)))[0]!.folio!
    const jump = rows.get(await folioOf(ids.salto))!
    expect(jump.getCell(column("Hito que tocaba")).value).toBe(30_000)
    expect(jump.getCell(column("Hito que cubrió")).value).toBe(40_000)
    expect(jump.getCell(column("Base del hito")).value).toBe("Salto decidido por jefatura")
    expect(jump.getCell(column("Salto decidido por")).value).toBe("Alexis Morales")
    expect(jump.getCell(column("Intervalo elegido a mano")).value).toBe("Sí")
    expect(jump.getCell(column("Motivo del intervalo a mano")).value).toBe(REASON)
    const plain = rows.get(await folioOf(ids.pendiente))!
    expect(plain.getCell(column("Intervalo elegido a mano")).value).toBe("No")
    const review = rows.get(await folioOf(ids.porConfirmar))!
    expect(review.getCell(column("Base del hito")).value).toBe("Por confirmar")
    expect(review.getCell(column("Hito que cubrió")).value ?? "").toBe("")
  })

  it("el libro de equipos avisa «Hito por confirmar» del equipo cuya cadena no está resuelta", async () => {
    const result = await exportEquipment(await sessionOf(IDS.jefe), { includeRetired: false, vehicleIds: [IDS.truckBio], filters: [] } as never)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(result.base64, "base64") as never)
    const sheet = workbook.getWorksheet("Equipos")!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    expect(sheet.getRow(2).getCell(headers.indexOf("Hito por confirmar") + 1).value).toBe("Sí")
  })
})

describe("fila de Planificación", () => {
  beforeEach(() => undefined)

  it("el equipo con el hito por confirmar no tiene «Tocaba a los» ni diferencia, pero sí estado y próxima (regla vieja, marcada)", async () => {
    const [row] = await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio] })
    const planned = toPlanningRow(row!, { from: daysAgo(100), to: daysAgo(0) })
    expect(planned).toMatchObject({ programmed: null, delta: null, milestoneToConfirm: true, milestoneBasis: "por_confirmar" })
    expect(planned.next).not.toBeNull()
    expect(row?.milestone).toMatchObject({ unresolved: true, covered: 40_000 })
  })

  it("con la última mantención confirmada, el salto se mide contra lo que tocaba y se marca", async () => {
    // Jefatura confirma el hito por confirmar (el 80.000, que es de 40.000 km): la cadena queda resuelta y la próxima es el 90.000.
    await testDb.update(schema.mantRecordMilestones).set({ basis: "confirmada", covered: 80_000, due: 50_000, reviewCode: null, reason: "Revisado con el mecánico", decidedBy: IDS.jefe, decidedAt: new Date().toISOString() })
      .where(eq(schema.mantRecordMilestones.recordId, ids.porConfirmar))
    const [row] = await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio] })
    expect(row?.milestone).toMatchObject({ unresolved: false, covered: 80_000 })
    expect(row?.status).toMatchObject({ nextReading: 90_000, milestoneUnresolved: false })
    const planned = toPlanningRow(row!, { from: daysAgo(100), to: daysAgo(0) })
    expect(planned).toMatchObject({ programmed: 50_000, covered: 80_000, delta: -1_000, milestoneToConfirm: false, milestoneBasis: "confirmada" })
  })
})
