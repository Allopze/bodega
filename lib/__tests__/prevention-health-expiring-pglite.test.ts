/**
 * PER-12: la «Carpeta de habilitación» lee aptitud y exámenes (tipo, vigencia, estado apto)
 * y los controles de vigilancia, con el permiso de salud y el alcance por faena; y
 * `listHealthRecordsExpiring` alimenta «Exámenes por vencer (30 días)».
 *
 * «El último» registro de cada tipo es el que se cargó más recientemente (no el que vence más
 * tarde), y el alcance y la auditoría miran la faena de CADA registro, no la actual de la persona.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const health = await import("@/lib/services/prevention-health")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const TODAY = "2026-12-10"
const WS_A = "ws-he-a"
const WS_B = "ws-he-b"
const ALL: WorksiteScope = { mode: "all", ids: [] }
const only = (...ids: string[]): WorksiteScope => ({ mode: "some", ids })
const VIEW = ["prevention:health:view_restrictions"]
const NOW = "2026-12-01T10:00:00.000Z"

function record(id: string, workerId: string, worksiteId: string, recordType: string, validUntil: string | null, extra: Partial<typeof schema.preventionHealthRecords.$inferInsert> = {}) {
  return {
    id, workerId, worksiteId, recordType, status: "vigente", fitnessStatus: "apto", validUntil,
    createdByUserId: "u-he", createdAt: NOW, updatedAt: NOW, ...extra,
  } satisfies typeof schema.preventionHealthRecords.$inferInsert
}

beforeAll(async () => {
  await testDb.insert(schema.users).values({ id: "u-he", name: "Prev", email: "he@p.cl", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "HEA", isActive: true },
    { id: WS_B, name: "Faena B", code: "HEB", isActive: true },
  ])
  await testDb.insert(schema.workers).values([
    { id: "wk-he-1", rut: "10000021-1", firstName: "Ana", lastName: "Sol", worksiteId: WS_A },
    { id: "wk-he-2", rut: "10000022-2", firstName: "Beto", lastName: "Luna", worksiteId: WS_A },
    { id: "wk-he-3", rut: "10000023-3", firstName: "Caro", lastName: "Mar", worksiteId: WS_B },
  ])
  await testDb.insert(schema.preventionHealthRecords).values([
    record("phr-1", "wk-he-1", WS_A, "examen_ocupacional", "2026-12-20"), // por vencer
    record("phr-2", "wk-he-2", WS_A, "aptitud", "2026-11-01"), // vencido
    record("phr-3", "wk-he-3", WS_B, "aptitud", "2027-06-30"), // vigente, lejos
    record("phr-4", "wk-he-1", WS_A, "vigilancia", "2026-12-15"), // otro tipo: no cuenta
    record("phr-5", "wk-he-1", WS_A, "aptitud", "2026-12-12", { status: "reemplazado" }), // reemplazado: no cuenta
  ])
})

describe("listHealthRecordsExpiring", () => {
  it("devuelve lo vencido y lo que vence en 30 días, sin lo vigente lejano ni otros tipos", async () => {
    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })
    expect(rows.map((row) => row.id)).toEqual(["phr-2", "phr-1"])
    expect(rows.map((row) => row.validity)).toEqual(["vencido", "por_vencer"])
    // Sin nombre de la persona ni datos clínicos.
    expect(Object.keys(rows[0]!)).not.toContain("restrictionsSummary")
    expect(Object.keys(rows[0]!)).not.toContain("workerName")
  })

  it("respeta el alcance y el permiso", async () => {
    expect(await health.listHealthRecordsExpiring(30, { scope: only(WS_B), permissions: VIEW }, { today: TODAY })).toEqual([])
    expect((await health.listHealthRecordsExpiring(30, { scope: only(WS_A), permissions: VIEW }, { today: TODAY }))).toHaveLength(2)
    expect(await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: ["prevention:training:view"] }, { today: TODAY })).toEqual([])
    expect(await health.listHealthRecordsExpiring(30, { scope: { mode: "none", ids: [] }, permissions: VIEW }, { today: TODAY })).toEqual([])
  })

  it("arma un ítem por faena con sólo el conteo", async () => {
    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })
    const items = health.buildHealthExpiringAttentionItems(rows)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: "Exámenes por vencer (30 días)", worksiteName: "Faena A", tone: "danger", dueDate: "2026-11-01" })
    expect(items[0]!.detail).toContain("2 documentos")
  })
})

describe("getWorkerHealthHabilitation", () => {
  const ctx = { userId: "u-he" }

  it("lee tipo, vigencia y apto, y audita la lectura", async () => {
    const result = await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })
    expect(result?.records).toEqual([
      expect.objectContaining({ id: "phr-1", recordType: "examen_ocupacional", fitnessStatus: "apto", validity: "por_vencer", validUntil: "2026-12-20" }),
    ])
    const audits = await testDb.select().from(schema.preventionSensitiveAccessAudit)
    expect(audits.some((row) => row.entityId === "phr-1" && row.purpose === "carpeta_habilitacion" && row.outcome === "granted")).toBe(true)
  })

  it("sin permiso de salud o fuera de alcance devuelve null", async () => {
    expect(await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: ALL, permissions: [] }, { today: TODAY })).toBeNull()
    expect(await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: only(WS_B), permissions: VIEW }, { today: TODAY })).toBeNull()
    expect(await health.getWorkerHealthHabilitation("wk-he-1", { ctx, scope: { mode: "none", ids: [] }, permissions: VIEW }, { today: TODAY })).toBeNull()
    expect(await health.getWorkerHealthHabilitation("no-existe", { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })).toBeNull()
  })
})

/** Los registros de una persona con su fecha de carga: es lo que decide cuál es «el último». */
async function seedHistory(workerId: string, worksiteId: string, rows: Array<{
  id: string
  recordType?: string
  fitnessStatus?: string
  validUntil: string | null
  createdAt: string
}>) {
  await testDb.insert(schema.preventionHealthRecords).values(rows.map((row) => record(
    row.id, workerId, worksiteId, row.recordType ?? "aptitud", row.validUntil,
    { fitnessStatus: row.fitnessStatus ?? "apto", createdAt: row.createdAt, updatedAt: row.createdAt },
  )))
}

describe("«el último» registro de cada tipo (M2)", () => {
  const ctx = { userId: "u-he" }

  beforeAll(async () => {
    await testDb.insert(schema.workers).values([
      { id: "wk-m2-1", rut: "10000031-1", firstName: "Dora", lastName: "Alba", worksiteId: WS_A },
      { id: "wk-m2-2", rut: "10000032-2", firstName: "Eli", lastName: "Brisa", worksiteId: WS_A },
      { id: "wk-m2-3", rut: "10000033-3", firstName: "Fer", lastName: "Cima", worksiteId: WS_A },
      { id: "wk-m2-4", rut: "10000034-4", firstName: "Gus", lastName: "Dune", worksiteId: WS_A },
      { id: "wk-m2-5", rut: "10000035-5", firstName: "Hana", lastName: "Eco", worksiteId: WS_A },
    ])
  })

  const habilitation = (workerId: string) =>
    health.getWorkerHealthHabilitation(workerId, { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })

  it("un «pendiente» antiguo sin vigencia no tapa al «apto» posterior con fecha", async () => {
    await seedHistory("wk-m2-1", WS_A, [
      { id: "phr-m2-1-old", fitnessStatus: "pendiente", validUntil: null, createdAt: "2026-03-01T10:00:00.000Z" },
      { id: "phr-m2-1-new", fitnessStatus: "apto", validUntil: "2027-03-01", createdAt: "2026-09-01T10:00:00.000Z" },
    ])

    const result = await habilitation("wk-m2-1")

    expect(result?.records).toEqual([
      expect.objectContaining({ id: "phr-m2-1-new", fitnessStatus: "apto", validity: "vigente", validUntil: "2027-03-01" }),
    ])
  })

  it("el que se cargó después manda aunque venza antes que uno anterior", async () => {
    await seedHistory("wk-m2-2", WS_A, [
      { id: "phr-m2-2-old", validUntil: "2028-06-30", createdAt: "2026-02-01T10:00:00.000Z" },
      { id: "phr-m2-2-new", fitnessStatus: "apto_con_restricciones", validUntil: "2027-01-15", createdAt: "2026-08-01T10:00:00.000Z" },
    ])

    const result = await habilitation("wk-m2-2")

    expect(result?.records).toEqual([
      expect.objectContaining({ id: "phr-m2-2-new", fitnessStatus: "apto_con_restricciones", validity: "vigente", validUntil: "2027-01-15" }),
    ])
  })

  it("un registro posterior sin fecha reemplaza al anterior: el último manda, y se clasifica «sin vigencia»", async () => {
    await seedHistory("wk-m2-3", WS_A, [
      { id: "phr-m2-3-old", validUntil: "2027-03-01", createdAt: "2026-03-01T10:00:00.000Z" },
      { id: "phr-m2-3-new", fitnessStatus: "pendiente", validUntil: null, createdAt: "2026-09-01T10:00:00.000Z" },
    ])

    const result = await habilitation("wk-m2-3")

    expect(result?.records).toEqual([
      expect.objectContaining({ id: "phr-m2-3-new", fitnessStatus: "pendiente", validity: "sin_vigencia", validUntil: null }),
    ])
  })

  it("elige el último por tipo y los entrega en un orden fijo", async () => {
    await seedHistory("wk-m2-4", WS_A, [
      { id: "phr-m2-4-exam", recordType: "examen_ocupacional", validUntil: "2027-05-01", createdAt: "2026-09-01T10:00:00.000Z" },
      { id: "phr-m2-4-apt-old", validUntil: "2026-01-01", createdAt: "2026-01-01T10:00:00.000Z" },
      { id: "phr-m2-4-apt-new", validUntil: "2027-04-01", createdAt: "2026-04-01T10:00:00.000Z" },
    ])

    const result = await habilitation("wk-m2-4")

    // Aptitud primero, examen después, sin importar cuál se cargó antes.
    expect(result?.records.map((row) => row.id)).toEqual(["phr-m2-4-apt-new", "phr-m2-4-exam"])
  })

  it("listHealthRecordsExpiring: un registro posterior sin vigencia reemplaza al que vencía pronto", async () => {
    await seedHistory("wk-m2-5", WS_A, [
      { id: "phr-m2-5-old", validUntil: "2026-12-15", createdAt: "2026-03-01T10:00:00.000Z" },
      { id: "phr-m2-5-new", fitnessStatus: "pendiente", validUntil: null, createdAt: "2026-09-01T10:00:00.000Z" },
    ])

    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })

    // Sin el último registro de la persona no hay fecha que vencer: el anterior ya no avisa.
    expect(rows.filter((row) => row.workerId === "wk-m2-5")).toEqual([])
  })

  it("listHealthRecordsExpiring: avisa del último aunque uno anterior venciera más tarde", async () => {
    await testDb.insert(schema.workers).values({ id: "wk-m2-6", rut: "10000036-6", firstName: "Ivo", lastName: "Faro", worksiteId: WS_A })
    await seedHistory("wk-m2-6", WS_A, [
      { id: "phr-m2-6-old", validUntil: "2028-06-30", createdAt: "2026-02-01T10:00:00.000Z" },
      { id: "phr-m2-6-new", validUntil: "2026-12-20", createdAt: "2026-08-01T10:00:00.000Z" },
    ])

    const rows = await health.listHealthRecordsExpiring(30, { scope: ALL, permissions: VIEW }, { today: TODAY })

    expect(rows.filter((row) => row.workerId === "wk-m2-6")).toEqual([
      expect.objectContaining({ id: "phr-m2-6-new", validity: "por_vencer", validUntil: "2026-12-20" }),
    ])
  })
})

describe("alcance y auditoría por la faena del registro (B1)", () => {
  const ctx = { userId: "u-he" }
  const WORKER = "wk-b1-moved"

  beforeAll(async () => {
    // Una persona trasladada de la faena A a la B: sus registros viejos son de A, los nuevos de B.
    await testDb.insert(schema.workers).values([
      { id: WORKER, rut: "10000041-1", firstName: "Joaquín", lastName: "Trasladado", worksiteId: WS_B },
      { id: "wk-b1-controls", rut: "10000042-2", firstName: "Karen", lastName: "Control", worksiteId: WS_A },
      { id: "wk-b1-clean", rut: "10000043-3", firstName: "Luz", lastName: "Sinregistros", worksiteId: WS_B },
    ])
    await seedHistory(WORKER, WS_A, [
      { id: "phr-b1-exam", recordType: "examen_ocupacional", validUntil: "2026-12-25", createdAt: "2026-02-01T10:00:00.000Z" },
    ])
    await seedHistory(WORKER, WS_B, [
      { id: "phr-b1-apt", validUntil: "2027-10-01", createdAt: "2026-10-01T10:00:00.000Z" },
    ])
    await testDb.insert(schema.preventionSurveillancePrograms).values({
      id: "prog-b1-a", code: "PV-B1-A", name: "Vigilancia de ruido", protocol: "PREXOR", worksiteId: WS_A,
      periodicityMonths: 12, legalBasis: "DS 594 art. 70", createdByUserId: "u-he",
    })
    await testDb.insert(schema.preventionSurveillanceEnrollments).values([
      { id: "enr-b1-moved", programId: "prog-b1-a", workerId: WORKER, enrolledOn: "2026-06-01", dueOn: "2026-12-28", status: "pending" },
      { id: "enr-b1-only", programId: "prog-b1-a", workerId: "wk-b1-controls", enrolledOn: "2026-06-01", dueOn: "2026-12-29", status: "summoned" },
    ])
  })

  /** Lo que la auditoría sensible dejó sobre la persona, ordenado y limpio para la comparación. */
  async function auditsOf(workerId: string) {
    const rows = await testDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.subjectWorkerId, workerId))
    return rows
      .map((row) => ({ entityId: row.entityId, worksiteId: row.worksiteId, action: row.action, purpose: row.purpose, outcome: row.outcome }))
      .sort((a, b) => a.entityId.localeCompare(b.entityId))
  }
  const forgetAudits = (workerId: string) =>
    testDb.delete(schema.preventionSensitiveAccessAudit).where(eq(schema.preventionSensitiveAccessAudit.subjectWorkerId, workerId))
  const granted = (entityId: string, worksiteId: string, action = "read_restrictions") =>
    ({ entityId, worksiteId, action, purpose: "carpeta_habilitacion", outcome: "granted" })

  it("con alcance sólo sobre la faena nueva no lee los registros de la anterior, y audita la faena del registro", async () => {
    await forgetAudits(WORKER)

    const result = await health.getWorkerHealthHabilitation(WORKER, { ctx, scope: only(WS_B), permissions: VIEW }, { today: TODAY })

    expect(result?.records.map((row) => row.id)).toEqual(["phr-b1-apt"])
    // El control es de un programa de la faena A: tampoco se ve desde B.
    expect(result?.surveillance).toEqual([])
    expect(await auditsOf(WORKER)).toEqual([granted("phr-b1-apt", WS_B)])
  })

  it("con alcance sobre la faena anterior lee lo que ahí se registró, aunque la persona ya esté en otra", async () => {
    await forgetAudits(WORKER)

    const result = await health.getWorkerHealthHabilitation(WORKER, { ctx, scope: only(WS_A), permissions: VIEW }, { today: TODAY })

    expect(result?.records.map((row) => row.id)).toEqual(["phr-b1-exam"])
    expect(result?.surveillance.map((row) => row.id)).toEqual(["enr-b1-moved"])
    // La fila de auditoría lleva la faena del registro (A), no la actual de la persona (B).
    expect(await auditsOf(WORKER)).toEqual([granted("enr-b1-moved", WS_A), granted("phr-b1-exam", WS_A)])
  })

  it("con todas las faenas lee cada registro y audita cada uno con su propia faena", async () => {
    await forgetAudits(WORKER)

    const result = await health.getWorkerHealthHabilitation(WORKER, { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })

    expect(result?.records.map((row) => row.id)).toEqual(["phr-b1-apt", "phr-b1-exam"])
    expect(await auditsOf(WORKER)).toEqual([
      granted("enr-b1-moved", WS_A),
      granted("phr-b1-apt", WS_B),
      granted("phr-b1-exam", WS_A),
    ])
  })

  it("la salida en un archivo se audita como «export», no como una lectura de restricciones", async () => {
    await forgetAudits(WORKER)

    await health.getWorkerHealthHabilitation(WORKER, { ctx, scope: ALL, permissions: VIEW }, { today: TODAY, auditAction: "export" })

    expect(await auditsOf(WORKER)).toEqual([
      granted("enr-b1-moved", WS_A, "export"),
      granted("phr-b1-apt", WS_B, "export"),
      granted("phr-b1-exam", WS_A, "export"),
    ])
  })

  it("audita también cuando sólo hay controles de vigilancia y ningún registro", async () => {
    await forgetAudits("wk-b1-controls")

    const result = await health.getWorkerHealthHabilitation("wk-b1-controls", { ctx, scope: ALL, permissions: VIEW }, { today: TODAY })

    expect(result?.records).toEqual([])
    expect(result?.surveillance).toEqual([{ id: "enr-b1-only", dueOn: "2026-12-29", status: "summoned", validity: "por_vencer" }])
    expect(await auditsOf("wk-b1-controls")).toEqual([granted("enr-b1-only", WS_A)])
  })

  it("sin nada visible y con la persona fuera del alcance es «sin acceso», y no audita nada", async () => {
    await forgetAudits("wk-b1-controls")

    // Sólo hay controles en la faena A, la sesión ve B, y la faena actual de la persona (A) tampoco está en B.
    expect(await health.getWorkerHealthHabilitation("wk-b1-controls", { ctx, scope: only(WS_B), permissions: VIEW }, { today: TODAY })).toBeNull()
    expect(await auditsOf("wk-b1-controls")).toEqual([])
  })

  it("una persona de la faena visible sin registros es una carpeta vacía (no «sin acceso») y sin filas que auditar", async () => {
    const result = await health.getWorkerHealthHabilitation("wk-b1-clean", { ctx, scope: only(WS_B), permissions: VIEW }, { today: TODAY })

    expect(result).toEqual({ records: [], surveillance: [] })
    expect(await auditsOf("wk-b1-clean")).toEqual([])
  })
})
