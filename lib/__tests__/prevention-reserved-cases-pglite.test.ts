/**
 * Casos reservados de Ley Karin (Tanda 2, GOB-07) contra la migración real.
 *
 * Lo que se comprueba, por orden de importancia:
 * - quien denuncia NO es miembro y no puede abrir el contenido;
 * - la lista de un miembro y «Mis denuncias» nunca traen el relato;
 * - un no miembro con `view` no ve el caso;
 * - cada etapa lleva fecha, regla de orden y fila de auditoría sin contenido;
 * - la difusión de canales es única por semestre.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

const notified = vi.hoisted(() => [] as Array<{ userIds: string[]; input: Record<string, unknown> }>)
vi.mock("@/lib/services/notification-create", () => ({
  notifyManyUser: vi.fn(async (userIds: string[], input: Record<string, unknown>) => { notified.push({ userIds, input }) }),
}))

await pg.exec("set time zone 'UTC'")
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const previousKey = process.env.PREVENTION_DATA_ENCRYPTION_KEY
const previousVersion = process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
process.env.PREVENTION_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64")
process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = "test-v1"

const service = await import("@/lib/services/prevention-reserved-cases")

afterAll(async () => {
  delete testGlobal.__db
  if (previousKey === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY = previousKey
  if (previousVersion === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = previousVersion
  await pg.close()
})

const NARRATIVE = "Relato reservado: el jefe de turno me gritó delante del equipo."
const INVESTIGATE = "prevention:reserved_case:investigate"
const VIEW = "prevention:reserved_case:view"
const REPORT = "prevention:reserved_case:report"
const ALL_SCOPE: WorksiteScope = { mode: "all", ids: [] }
const ctx = (userId: string) => ({ userId, ip: "10.0.0.1", userAgent: "vitest" })

beforeAll(async () => {
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-investigate", name: INVESTIGATE, module: "prevention" },
    { id: "perm-view", name: VIEW, module: "prevention" },
  ])
})

beforeEach(async () => {
  notified.length = 0
  await inMemoryDb.delete(schema.preventionKarinChannelNotices)
  await inMemoryDb.delete(schema.preventionSensitiveAccessAudit)
  await inMemoryDb.delete(schema.preventionReservedCaseMembers)
  await inMemoryDb.delete(schema.preventionReservedCases)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.userPermissions)
  await inMemoryDb.delete(schema.worksiteUsers)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena Norte", code: "FN", isActive: true },
    { id: "ws-2", name: "Faena Sur", code: "FS", isActive: true },
    { id: "ws-off", name: "Faena cerrada", code: "FC", isActive: false },
  ])
  await inMemoryDb.insert(schema.users).values(
    ["reporter", "inv-1", "inv-2", "inv-sur", "viewer"].map((id) => ({
      id, name: id, email: `${id}@example.test`, hashedPassword: "x",
    })),
  )
  await inMemoryDb.insert(schema.worksiteUsers).values([
    { userId: "reporter", worksiteId: "ws-1" },
    { userId: "inv-1", worksiteId: "ws-1" },
    { userId: "inv-2", worksiteId: "ws-1" },
    { userId: "inv-sur", worksiteId: "ws-2" },
    { userId: "viewer", worksiteId: "ws-1" },
  ])
  await inMemoryDb.insert(schema.userPermissions).values([
    { userId: "inv-1", permissionId: "perm-investigate" },
    { userId: "inv-2", permissionId: "perm-investigate" },
    { userId: "inv-sur", permissionId: "perm-investigate" },
    { userId: "viewer", permissionId: "perm-view" },
  ])
})

const reportInput = { worksiteId: "ws-1", kind: "acoso_laboral", narrative: NARRATIVE, reportedPerson: "Jefe de turno X", witnesses: "Dos compañeros" }

async function report(userId = "reporter", input: Record<string, unknown> = reportInput) {
  return service.reportReservedCase({ input, ctx: ctx(userId), permissions: [REPORT] })
}

async function membersOf(caseId: string) {
  const rows = await inMemoryDb.select().from(schema.preventionReservedCaseMembers)
    .where(eq(schema.preventionReservedCaseMembers.caseId, caseId))
  return rows.map((row) => row.userId).sort()
}

describe("denunciar", () => {
  it("crea el caso con plazos, y los miembros son quienes investigan en esa faena (no quien denuncia)", async () => {
    const created = await report()
    expect(created.code).toMatch(/^RES-\d{4}-[0-9A-Z-_]{8}$/)
    expect(created.noRecipients).toBe(false)
    expect(await membersOf(created.id)).toEqual(["inv-1", "inv-2"])

    const [row] = await inMemoryDb.select().from(schema.preventionReservedCases).where(eq(schema.preventionReservedCases.id, created.id))
    expect(row).toMatchObject({ category: "ley_karin", status: "abierto", channel: "formulario", createdByUserId: "reporter" })
    expect(row?.receivedAt).toBeTruthy()
    expect(row?.derivationDueAt).toBeTruthy()
    expect(row?.investigationDueAt).toBeTruthy()
    // El relato y los nombres no están en claro en ninguna columna.
    expect(JSON.stringify(row)).not.toContain("jefe de turno")
    expect(JSON.stringify(row)).not.toContain("Jefe de turno X")
  })

  it("puede denunciar en una faena fuera de su alcance", async () => {
    // `reporter` sólo está asignado a ws-1; denuncia en ws-2 sin pasar por el alcance.
    const created = await report("reporter", { ...reportInput, worksiteId: "ws-2" })
    expect(await membersOf(created.id)).toEqual(["inv-sur"])
  })

  it("quien investiga y denuncia no queda como miembro de su propia denuncia", async () => {
    const created = await service.reportReservedCase({ input: reportInput, ctx: ctx("inv-1"), permissions: [REPORT, INVESTIGATE] })
    expect(await membersOf(created.id)).toEqual(["inv-2"])
  })

  it("sin nadie designado, el caso se crea igual y lo avisa", async () => {
    await inMemoryDb.delete(schema.userPermissions)
    const created = await report()
    expect(created.noRecipients).toBe(true)
    expect(await membersOf(created.id)).toEqual([])
    expect(notified).toHaveLength(0)
  })

  it("avisa a los miembros sólo con el código: ni relato ni nombres", async () => {
    const created = await report()
    expect(notified).toHaveLength(1)
    expect(notified[0]!.userIds.sort()).toEqual(["inv-1", "inv-2"])
    const text = JSON.stringify(notified[0]!.input)
    expect(text).toContain(created.code)
    expect(text).not.toContain("jefe de turno")
    expect(text).not.toContain("Jefe de turno X")
  })

  it("rechaza una faena inactiva, un relato corto y a quien no tiene permiso", async () => {
    await expect(report("reporter", { ...reportInput, worksiteId: "ws-off" })).rejects.toThrow(/faena activa/)
    await expect(report("reporter", { ...reportInput, narrative: "corto" })).rejects.toThrow()
    await expect(service.reportReservedCase({ input: reportInput, ctx: ctx("viewer"), permissions: [VIEW] })).rejects.toThrow(/permiso/)
  })

  it("deja una fila de auditoría de la creación sin contenido", async () => {
    const created = await report()
    const audit = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.entityId, created.id))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ domain: "reserved_case", action: "create", actorUserId: "reporter", outcome: "granted" })
    expect(JSON.stringify(audit)).not.toContain("jefe de turno")
  })
})

describe("quién ve qué", () => {
  it("quien denuncia no puede abrir el contenido, ni siquiera con permisos de investigador", async () => {
    const created = await report()
    await expect(service.getPreventionReservedCase({
      caseId: created.id, ctx: ctx("reporter"), scope: ALL_SCOPE, permissions: [REPORT], purpose: "revisar mi denuncia",
    })).rejects.toThrow(/no encontrado/i)
    await expect(service.getPreventionReservedCase({
      caseId: created.id, ctx: ctx("reporter"), scope: ALL_SCOPE, permissions: [REPORT, INVESTIGATE, VIEW], purpose: "revisar mi denuncia",
    })).rejects.toThrow(/no encontrado/i)
    const denied = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.outcome, "denied"))
    expect(denied.length).toBe(2)
  })

  it("un miembro abre el contenido con propósito y queda auditado", async () => {
    const created = await report()
    const opened = await service.getPreventionReservedCase<{ relato: string; tipo: string }>({
      caseId: created.id, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE], purpose: "investigación formal",
    })
    expect(opened.payload.relato).toBe(NARRATIVE)
    expect(opened.payload.tipo).toBe("acoso_laboral")
    const granted = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.action, "read_reserved"))
    expect(granted).toHaveLength(1)
    expect(granted[0]).toMatchObject({ actorUserId: "inv-1", outcome: "granted", purpose: "investigación formal" })
  })

  it("la lista de un miembro trae metadatos y jamás el contenido", async () => {
    const created = await report()
    const rows = await service.listReservedCasesForMember({ userId: "inv-1", scope: ALL_SCOPE, permissions: [INVESTIGATE] })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: created.id, code: created.code, worksiteName: "Faena Norte", stage: "recibida" })
    const text = JSON.stringify(rows)
    expect(text).not.toContain("jefe de turno")
    expect(text).not.toContain("Jefe de turno X")
    expect(rows[0]).not.toHaveProperty("encryptedPayload")
    expect(rows[0]).not.toHaveProperty("payload")
  })

  it("un no miembro con `view` no ve el caso, ni en la lista ni en su ficha", async () => {
    const created = await report()
    expect(await service.listReservedCasesForMember({ userId: "viewer", scope: ALL_SCOPE, permissions: [VIEW] })).toEqual([])
    expect(await service.getReservedCaseSummary({ caseId: created.id, userId: "viewer", scope: ALL_SCOPE, permissions: [VIEW] })).toBeNull()
    // Un miembro de otra faena tampoco: es miembro de ninguno.
    expect(await service.listReservedCasesForMember({ userId: "inv-sur", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toEqual([])
  })

  it("un miembro con alcance de otra faena no lo ve", async () => {
    await report()
    const rows = await service.listReservedCasesForMember({ userId: "inv-1", scope: { mode: "some", ids: ["ws-2"] }, permissions: [INVESTIGATE] })
    expect(rows).toEqual([])
  })

  it("«Mis denuncias» sólo trae código, recepción y etapa, y sólo las propias", async () => {
    const mine = await report("reporter")
    await report("viewer")
    const rows = await service.listMyReservedReports("reporter")
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]!).sort()).toEqual(["code", "id", "receivedAt", "stage"])
    expect(rows[0]).toMatchObject({ id: mine.id, stage: "recibida" })
    expect(JSON.stringify(rows)).not.toContain("jefe de turno")
  })
})

describe("registrar una denuncia recibida por otro canal", () => {
  it("guarda la fecha de recepción indicada y calcula los plazos desde ella", async () => {
    const created = await service.registerReceivedReservedCase({
      input: { ...reportInput, channel: "presencial", receivedOn: "2026-03-10" },
      ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE],
    })
    expect(await membersOf(created.id)).toEqual(["inv-1", "inv-2"])
    const [row] = await inMemoryDb.select().from(schema.preventionReservedCases).where(eq(schema.preventionReservedCases.id, created.id))
    expect(row).toMatchObject({ channel: "presencial" })
    expect(new Date(row!.receivedAt!).toISOString()).toBe("2026-03-10T03:00:00.000Z")
    expect(new Date(row!.investigationDueAt!).toISOString()).toBe("2026-04-09T04:00:00.000Z")
  })

  it("no admite fecha futura, ni faena fuera de alcance, ni a quien no investiga", async () => {
    const base = { ...reportInput, channel: "correo" }
    await expect(service.registerReceivedReservedCase({
      input: { ...base, receivedOn: "2999-01-01" }, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE],
    })).rejects.toThrow(/futura/)
    await expect(service.registerReceivedReservedCase({
      input: { ...base, receivedOn: "2026-03-10" }, ctx: ctx("inv-1"), scope: { mode: "some", ids: ["ws-2"] }, permissions: [INVESTIGATE],
    })).rejects.toThrow(/fuera de alcance/)
    await expect(service.registerReceivedReservedCase({
      input: { ...base, receivedOn: "2026-03-10" }, ctx: ctx("reporter"), scope: ALL_SCOPE, permissions: [REPORT],
    })).rejects.toThrow(/investigadora/)
  })
})

describe("etapas del caso", () => {
  async function newCase() {
    return service.registerReceivedReservedCase({
      input: { ...reportInput, channel: "correo", receivedOn: "2026-03-10" },
      ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE],
    })
  }
  const step = (caseId: string, stepName: string, date: string, userId = "inv-1") =>
    service.recordReservedCaseStep({ input: { caseId, step: stepName, date }, ctx: ctx(userId), scope: ALL_SCOPE, permissions: [INVESTIGATE] })
  const summary = (caseId: string) => service.getReservedCaseSummary({ caseId, userId: "inv-1", scope: ALL_SCOPE, permissions: [INVESTIGATE] })

  it("deriva a la IT con fecha, cambia la etapa y deja auditoría sin contenido", async () => {
    const created = await newCase()
    await step(created.id, "derivacion_it", "2026-03-12")
    expect((await summary(created.id))?.stage).toBe("derivada_it")
    const audit = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.action, "update"))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorUserId: "inv-1", outcome: "granted", purpose: "etapa_derivacion_it:2026-03-12" })
    expect(JSON.stringify(audit)).not.toContain("jefe de turno")
    await expect(step(created.id, "derivacion_it", "2026-03-13")).rejects.toThrow(/ya está registrada/)
    await expect(step(created.id, "inicio_investigacion", "2026-03-13")).rejects.toThrow(/derivó/)
  })

  it("investigación interna: informe a la DT y cierre, en ese orden", async () => {
    const created = await newCase()
    await expect(step(created.id, "informe_dt", "2026-04-01")).rejects.toThrow(/inicio de la investigación/)
    await expect(step(created.id, "cierre", "2026-04-01")).rejects.toThrow(/Antes de cerrar/)
    await step(created.id, "inicio_investigacion", "2026-03-11")
    expect((await summary(created.id))?.stage).toBe("investigacion_interna")
    // Tanda 3: la fecha del inicio queda guardada, no sólo el cambio de estado.
    const [started] = await inMemoryDb.select({ at: schema.preventionReservedCases.investigationStartedAt })
      .from(schema.preventionReservedCases).where(eq(schema.preventionReservedCases.id, created.id))
    expect(started?.at).not.toBeNull()
    await expect(step(created.id, "derivacion_it", "2026-03-12")).rejects.toThrow(/investiga internamente/)
    await step(created.id, "informe_dt", "2026-04-01")
    expect((await summary(created.id))?.stage).toBe("informe_dt")
    await step(created.id, "cierre", "2026-04-02")
    const closed = await summary(created.id)
    expect(closed?.stage).toBe("cerrada")
    expect(closed?.status).toBe("cerrado")
    await expect(step(created.id, "medidas_resguardo", "2026-04-03")).rejects.toThrow(/cerrado/)
  })

  it("las medidas de resguardo se registran una vez", async () => {
    const created = await newCase()
    await step(created.id, "medidas_resguardo", "2026-03-11")
    expect((await summary(created.id))?.protectiveMeasuresAt).toBeTruthy()
    await expect(step(created.id, "medidas_resguardo", "2026-03-12")).rejects.toThrow(/ya están registradas/)
  })

  it("no admite fechas futuras ni anteriores a la recepción", async () => {
    const created = await newCase()
    await expect(step(created.id, "derivacion_it", "2999-01-01")).rejects.toThrow(/futura/)
    await expect(step(created.id, "derivacion_it", "2026-03-09")).rejects.toThrow(/anterior a la recepción/)
  })

  it("sólo un investigador del caso registra etapas: otro, aunque investigue, no encuentra el caso", async () => {
    const created = await newCase()
    await expect(step(created.id, "derivacion_it", "2026-03-12", "inv-sur")).rejects.toThrow(/no encontrado/i)
    await expect(service.recordReservedCaseStep({
      input: { caseId: created.id, step: "derivacion_it", date: "2026-03-12" }, ctx: ctx("viewer"), scope: ALL_SCOPE, permissions: [VIEW],
    })).rejects.toThrow(/investigadora/)
    const denied = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.outcome, "denied"))
    expect(denied).toHaveLength(1)
  })
})

describe("difusión semestral de los canales", () => {
  async function upload(userId = "inv-1", name = "difusionA1") {
    const pathValue = `storage/karin-evidence/${name}.pdf`
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: pathValue, domain: "karin", uploadedByUserId: userId, sha256: "a".repeat(64), sizeBytes: 1000,
      mimeType: "application/pdf", createdAt: "2026-03-01T12:00:00.000Z",
    })
    return pathValue
  }
  const record = (input: Record<string, unknown>, userId = "inv-1", permissions: string[] = [INVESTIGATE]) =>
    service.recordKarinChannelNotice({ input, userId, permissions })

  it("registra una fila por semestre y la fecha decide el semestre", async () => {
    const first = await record({ noticedOn: "2026-03-05", medium: "correo", evidencePath: await upload() })
    expect(first.period).toBe("2026-S1")
    await expect(record({ noticedOn: "2026-06-30", medium: "intranet", evidencePath: await upload("inv-1", "difusionB2") }))
      .rejects.toThrow(/2026-S1.*ya está registrada/)
    const second = await record({ noticedOn: "2026-07-01", medium: "intranet", evidencePath: await upload("inv-1", "difusionC3") })
    expect(second.period).toBe("2026-S2")
    expect((await service.listKarinChannelNotices()).map((row) => row.period)).toEqual(["2026-S2", "2026-S1"])
  })

  it("exige permiso, fecha no futura y un respaldo propio sin reutilizar", async () => {
    const evidencePath = await upload()
    await expect(record({ noticedOn: "2026-03-05", medium: "correo", evidencePath }, "viewer", [VIEW])).rejects.toThrow(/permiso/)
    await expect(record({ noticedOn: "2999-03-05", medium: "correo", evidencePath })).rejects.toThrow(/futura/)
    await expect(record({ noticedOn: "2026-03-05", medium: "correo", evidencePath }, "inv-2")).rejects.toThrow(/subido por ti/)
    await expect(record({ noticedOn: "2026-03-05", medium: "correo", evidencePath: "storage/karin-evidence/noexiste.pdf" })).rejects.toThrow(/subido por ti/)
    await record({ noticedOn: "2026-03-05", medium: "correo", evidencePath })
    await expect(record({ noticedOn: "2026-09-05", medium: "correo", evidencePath })).rejects.toThrow(/ya respalda/)
  })

  it("quien gestiona solicitudes de privacidad también puede registrar, y la descarga sólo vale para respaldos registrados", async () => {
    const evidencePath = await upload()
    await record({ noticedOn: "2026-03-05", medium: "reunion", evidencePath }, "inv-1", ["prevention:privacy:manage_requests"])
    expect(await service.isKarinNoticeEvidence(evidencePath)).toBe(true)
    expect(await service.isKarinNoticeEvidence("storage/karin-evidence/otro.pdf")).toBe(false)
    expect(service.canManageKarinNotices([VIEW])).toBe(false)
    expect(service.canManageKarinNotices(["prevention:privacy:manage_requests"])).toBe(true)
  })
})
