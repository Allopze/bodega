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
import { todayInChile } from "@/lib/utils"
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
const PRIVACY = "prevention:privacy:manage_requests"
const ALL_SCOPE: WorksiteScope = { mode: "all", ids: [] }
const ctx = (userId: string) => ({ userId, ip: "10.0.0.1", userAgent: "vitest" })

beforeAll(async () => {
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-investigate", name: INVESTIGATE, module: "prevention" },
    { id: "perm-view", name: VIEW, module: "prevention" },
    { id: "perm-privacy", name: PRIVACY, module: "prevention" },
  ])
})

beforeEach(async () => {
  notified.length = 0
  await inMemoryDb.delete(schema.auditLog)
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
    ["reporter", "inv-1", "inv-2", "inv-sur", "viewer", "privacy", "late"].map((id) => ({
      id, name: id, email: `${id}@example.test`, hashedPassword: "x",
    })),
  )
  await inMemoryDb.insert(schema.worksiteUsers).values([
    { userId: "reporter", worksiteId: "ws-1" },
    { userId: "inv-1", worksiteId: "ws-1" },
    { userId: "inv-2", worksiteId: "ws-1" },
    { userId: "inv-sur", worksiteId: "ws-2" },
    { userId: "viewer", worksiteId: "ws-1" },
    { userId: "privacy", worksiteId: "ws-1" },
    { userId: "late", worksiteId: "ws-1" },
  ])
  await inMemoryDb.insert(schema.userPermissions).values([
    { userId: "inv-1", permissionId: "perm-investigate" },
    { userId: "inv-2", permissionId: "perm-investigate" },
    { userId: "inv-sur", permissionId: "perm-investigate" },
    { userId: "viewer", permissionId: "perm-view" },
    { userId: "privacy", permissionId: "perm-privacy" },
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
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.permissionId, "perm-investigate"))
    const created = await report()
    expect(created.noRecipients).toBe(true)
    expect(await membersOf(created.id)).toEqual([])
    // A2: nadie investiga, pero quien gestiona privacidad recibe el aviso (sin datos del caso).
    expect(notified).toHaveLength(1)
    expect(notified[0]!.userIds).toEqual(["privacy"])
    const text = JSON.stringify(notified[0]!.input)
    expect(text).toContain(created.code)
    expect(text).not.toContain("jefe de turno")
    expect(text).not.toContain("Faena Norte")
  })

  it("avisa a los miembros sólo con el código: ni relato ni nombres", async () => {
    const created = await report()
    expect(notified).toHaveLength(1)
    expect(notified[0]!.userIds.sort()).toEqual(["inv-1", "inv-2"])
    const text = JSON.stringify(notified[0]!.input)
    expect(text).toContain(created.code)
    expect(text).toContain("Plazo para derivar a la Inspección del Trabajo")
    expect(text).not.toContain("jefe de turno")
    expect(text).not.toContain("Jefe de turno X")
  })

  it("AR-9: Legal (ver + investigar) queda como miembro, ve el caso y recibe el aviso con código y plazo; quien sólo ve, no", async () => {
    // Legal/RRHH sin permiso nuevo: los `view` + `investigate` que ya existen, concedidos aquí a un usuario.
    await inMemoryDb.insert(schema.users).values({ id: "legal", name: "legal", email: "legal@example.test", hashedPassword: "x" })
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "legal", worksiteId: "ws-1" })
    await inMemoryDb.insert(schema.userPermissions).values([
      { userId: "legal", permissionId: "perm-investigate" },
      { userId: "legal", permissionId: "perm-view" },
    ])
    const created = await report()
    const members = await membersOf(created.id)
    expect(members).toContain("legal")
    expect(members).not.toContain("viewer")

    const rows = await service.listReservedCasesForMember({ userId: "legal", scope: ALL_SCOPE, permissions: [VIEW, INVESTIGATE] })
    expect(rows.map((row) => row.id)).toEqual([created.id])

    expect(notified).toHaveLength(1)
    expect(notified[0]!.userIds).toContain("legal")
    expect(notified[0]!.userIds).not.toContain("viewer")
    const text = JSON.stringify(notified[0]!.input)
    expect(text).toContain(created.code)
    expect(text).toContain("Plazo para derivar a la Inspección del Trabajo")
    expect(text).not.toContain("jefe de turno")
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
    expect(audit[0]).toMatchObject({ domain: "reserved_case", action: "create", actorUserId: null, ip: null, userAgent: null, outcome: "granted" })
    // A1: ni el denunciante ni su IP quedan en la auditoría que lee quien audita la privacidad.
    expect(JSON.stringify(audit)).not.toContain("reporter")
    expect(JSON.stringify(audit)).not.toContain("jefe de turno")
    // Sigue en el caso, para «Mis denuncias».
    expect(await service.listMyReservedReports("reporter")).toHaveLength(1)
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
    expect(Object.keys(rows[0]!).sort()).toEqual(["code", "dtIntakeNumber", "id", "milestones", "receivedAt", "stage"])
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
  const step = (caseId: string, stepName: string, date: string, userId = "inv-1", extra: Record<string, unknown> = {}) =>
    service.recordReservedCaseStep({
      input: { caseId, step: stepName, date, note: "Se adoptaron las medidas acordadas con el comité.", ...extra },
      ctx: ctx(userId), scope: ALL_SCOPE, permissions: [INVESTIGATE],
    })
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

  it("GK-1: la nota es obligatoria en medidas, informe y cierre; va cifrada y sólo se abre con el acceso auditado", async () => {
    const created = await newCase()
    const sinNota = (stepName: string) => service.recordReservedCaseStep({
      input: { caseId: created.id, step: stepName, date: "2026-03-11" }, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE],
    })
    await expect(sinNota("medidas_resguardo")).rejects.toThrow()
    await expect(sinNota("cierre")).rejects.toThrow()
    await sinNota("derivacion_it") // opcional aquí
    await step(created.id, "medidas_resguardo", "2026-03-11", "inv-1", { note: "Separación de espacios entre las partes." })
    const [record] = await inMemoryDb.select().from(schema.preventionReservedCaseStepRecords)
      .where(eq(schema.preventionReservedCaseStepRecords.step, "medidas_resguardo"))
    expect(record?.noteEncrypted).toBeTruthy()
    expect(JSON.stringify(record)).not.toContain("Separación")
    const opened = await service.getPreventionReservedCase({
      caseId: created.id, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE], purpose: "Revisión", includeStepNotes: true,
    })
    expect(opened.stepNotes?.find((n) => n.step === "medidas_resguardo")?.note).toBe("Separación de espacios entre las partes.")
    const sin = await service.getPreventionReservedCase({
      caseId: created.id, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE], purpose: "Revisión",
    })
    expect(sin).not.toHaveProperty("stepNotes")
    // quien no es miembro no obtiene ni el caso ni las notas
    await expect(service.getPreventionReservedCase({
      caseId: created.id, ctx: ctx("viewer"), scope: ALL_SCOPE, permissions: [VIEW], purpose: "Curiosidad", includeStepNotes: true,
    })).rejects.toThrow(/fuera de alcance/)
  })

  it("GK-2: «Mis denuncias» trae fechas y n.º de ingreso a la DT, sin notas", async () => {
    const mine = await report("reporter")
    await step(mine.id, "derivacion_it", todayInChile(), "inv-1", { dtIntakeNumber: "DT-2026-777", note: "secreto del caso" })
    const [row] = await service.listMyReservedReports("reporter")
    expect(row).toMatchObject({ stage: "derivada_it", dtIntakeNumber: "DT-2026-777" })
    expect(row!.milestones.map((m) => m.label)).toContain("Derivada a la Inspección del Trabajo")
    expect(JSON.stringify(row)).not.toContain("secreto")
  })

  it("GK-2: el n.º de ingreso a la DT sólo admite un folio, no un nombre ni un dato del caso", async () => {
    const created = await newCase()
    await expect(step(created.id, "derivacion_it", "2026-03-12", "inv-1", { dtIntakeNumber: "Juan Pérez" })).rejects.toThrow(/número del acuse/)
    await expect(step(created.id, "derivacion_it", "2026-03-12", "inv-1", { dtIntakeNumber: "acoso" })).rejects.toThrow(/número del acuse/)
    await step(created.id, "derivacion_it", "2026-03-12", "inv-1", { dtIntakeNumber: "2026/12-0345.A" })
    const [saved] = await inMemoryDb.select().from(schema.preventionReservedCaseStepRecords)
      .where(eq(schema.preventionReservedCaseStepRecords.step, "derivacion_it"))
    expect(saved?.dtIntakeNumber).toBe("2026/12-0345.A")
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

describe("casos sin investigador (A2) y retiro de miembros (M3)", () => {
  async function orphanCase() {
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, "inv-1"))
    await inMemoryDb.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, "inv-2"))
    const created = await report()
    expect(await membersOf(created.id)).toEqual([])
    // Después RRHH le da `investigate` a alguien.
    await inMemoryDb.insert(schema.userPermissions).values({ userId: "late", permissionId: "perm-investigate" })
    return created
  }
  const lateArgs = { ctx: ctx("late"), scope: ALL_SCOPE, permissions: [INVESTIGATE] }

  it("quien investiga en la faena ve el caso huérfano (sin contenido) y lo asume con auditoría", async () => {
    const created = await orphanCase()
    const orphans = await service.listOrphanReservedCases({ userId: "late", scope: ALL_SCOPE, permissions: [INVESTIGATE] })
    expect(orphans.map((row) => row.id)).toEqual([created.id])
    expect(JSON.stringify(orphans)).not.toContain("jefe de turno")
    expect(await service.listReservedCasesForMember({ userId: "late", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(0)

    await service.assumeReservedCase({ caseId: created.id, ...lateArgs })
    expect(await membersOf(created.id)).toEqual(["late"])
    expect(await service.listOrphanReservedCases({ userId: "late", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(0)
    expect(await service.listReservedCasesForMember({ userId: "late", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(1)
    const audit = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.purpose, "asumir_caso"))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorUserId: "late", entityId: created.id, outcome: "granted" })
  })

  it("no se asume un caso que ya tiene miembros, ni fuera de la faena, ni sin permiso", async () => {
    const withMembers = await report()
    await expect(service.assumeReservedCase({ caseId: withMembers.id, ...lateArgs })).rejects.toThrow(/ya tiene investigadores/)
    const orphan = await orphanCase()
    await expect(service.assumeReservedCase({ caseId: orphan.id, ctx: ctx("late"), scope: { mode: "some", ids: ["ws-2"] }, permissions: [INVESTIGATE] }))
      .rejects.toThrow(/fuera de alcance/)
    await expect(service.assumeReservedCase({ caseId: orphan.id, ctx: ctx("viewer"), scope: ALL_SCOPE, permissions: [VIEW] }))
      .rejects.toThrow(/asignación investigadora/)
  })

  it("quien denunció no puede asumir su propia denuncia", async () => {
    const created = await orphanCase()
    await inMemoryDb.insert(schema.userPermissions).values({ userId: "reporter", permissionId: "perm-investigate" })
    const mine = { ctx: ctx("reporter"), scope: ALL_SCOPE, permissions: [INVESTIGATE] }
    expect(await service.listOrphanReservedCases({ userId: "reporter", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(0)
    await expect(service.assumeReservedCase({ caseId: created.id, ...mine })).rejects.toThrow(/No puedes asumir/)
  })

  it("«Retirar del caso» exige permiso, motivo y deja la fila; quien fue retirado pierde el acceso y no vuelve", async () => {
    const created = await report()
    expect(await membersOf(created.id)).toEqual(["inv-1", "inv-2"])
    const privacy = { ctx: ctx("privacy"), scope: ALL_SCOPE, permissions: [PRIVACY] }
    const input = { caseId: created.id, userId: "inv-1", reason: "Es la persona denunciada" }

    await expect(service.removeReservedCaseMember({ input, ctx: ctx("inv-2"), scope: ALL_SCOPE, permissions: [INVESTIGATE] }))
      .rejects.toThrow(/permiso/)
    await expect(service.removeReservedCaseMember({ input: { ...input, reason: "no" }, ...privacy })).rejects.toThrow()
    await expect(service.removeReservedCaseMember({ input, ctx: ctx("privacy"), scope: { mode: "some", ids: ["ws-2"] }, permissions: [PRIVACY] }))
      .rejects.toThrow(/fuera de alcance/)

    const result = await service.removeReservedCaseMember({ input, ...privacy })
    expect(result.orphan).toBe(false)
    const [row] = await inMemoryDb.select().from(schema.preventionReservedCaseMembers).where(eq(schema.preventionReservedCaseMembers.userId, "inv-1"))
    expect(row).toMatchObject({ removedByUserId: "privacy", removalReason: "Es la persona denunciada" })
    expect(row?.removedAt).toBeTruthy()

    // Pierde el acceso de inmediato: lista, ficha, contenido y etapas.
    const inv1 = { ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE] }
    expect(await service.listReservedCasesForMember({ userId: "inv-1", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(0)
    expect(await service.getReservedCaseSummary({ caseId: created.id, userId: "inv-1", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toBeNull()
    await expect(service.getPreventionReservedCase({ caseId: created.id, purpose: "revisar la denuncia", ...inv1 })).rejects.toThrow(/fuera de alcance/)
    await expect(service.recordReservedCaseStep({ input: { caseId: created.id, step: "derivacion_it", date: "2026-01-01" }, ...inv1 }))
      .rejects.toThrow(/no encontrado|fuera de alcance/i)
    // No puede volver: el caso tiene a inv-2, y aunque quedara huérfano, «Asumir» se lo niega.
    await expect(service.assumeReservedCase({ caseId: created.id, ...inv1 })).rejects.toThrow(/ya tiene investigadores/)
    // La fila del retirado se conserva (historial); el acceso lo decide `removed_at`.
    expect(await membersOf(created.id)).toEqual(["inv-1", "inv-2"])
    const audit = await inMemoryDb.select().from(schema.preventionSensitiveAccessAudit)
      .where(eq(schema.preventionSensitiveAccessAudit.purpose, "retiro_miembro:inv-1"))
    expect(audit).toHaveLength(1)
    expect(JSON.stringify(audit)).not.toContain("denunciada")
  })

  it("si el retiro deja el caso sin miembros, avisa a privacidad, y el retirado no puede reasumirlo", async () => {
    const created = await report()
    const privacy = { ctx: ctx("privacy"), scope: ALL_SCOPE, permissions: [PRIVACY] }
    await service.removeReservedCaseMember({ input: { caseId: created.id, userId: "inv-1", reason: "Conflicto de interés" }, ...privacy })
    notified.length = 0
    const result = await service.removeReservedCaseMember({ input: { caseId: created.id, userId: "inv-2", reason: "Conflicto de interés" }, ...privacy })
    expect(result.orphan).toBe(true)
    expect(notified).toHaveLength(1)
    expect(notified[0]!.userIds).toEqual(["privacy"])
    // inv-1 sigue con `investigate` en la faena, pero fue retirado: no ve el caso huérfano ni lo asume.
    expect(await service.listOrphanReservedCases({ userId: "inv-1", scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toHaveLength(0)
    await expect(service.assumeReservedCase({ caseId: created.id, ctx: ctx("inv-1"), scope: ALL_SCOPE, permissions: [INVESTIGATE] }))
      .rejects.toThrow(/No puedes asumir/)
    // Otra persona sí puede.
    await expect(service.assumeReservedCase({ caseId: created.id, ...lateArgs })).resolves.toMatchObject({ id: created.id })
  })

  it("la lista de designados es sólo para quien gestiona privacidad", async () => {
    const created = await report()
    expect(await service.listReservedCaseAssignments({ scope: ALL_SCOPE, permissions: [INVESTIGATE] })).toEqual([])
    const rows = await service.listReservedCaseAssignments({ scope: ALL_SCOPE, permissions: [PRIVACY] })
    expect(rows.map((row) => row.id)).toEqual([created.id])
    expect(rows[0]!.members.map((member) => member.userId).sort()).toEqual(["inv-1", "inv-2"])
    expect(JSON.stringify(rows)).not.toContain("jefe de turno")
  })

  it("la difusión de canales deja auditoría general (M3)", async () => {
    const pathValue = "storage/karin-evidence/audit1.pdf"
    await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
      path: pathValue, domain: "karin", uploadedByUserId: "inv-1", sha256: "b".repeat(64), sizeBytes: 1000,
      mimeType: "application/pdf", createdAt: "2026-03-01T12:00:00.000Z",
    })
    const created = await service.recordKarinChannelNotice({
      input: { noticedOn: "2026-03-05", medium: "correo", evidencePath: pathValue }, userId: "inv-1", permissions: [INVESTIGATE],
    })
    const rows = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, created.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ entityType: "prevention_karin_channel_notice", action: "create", userId: "inv-1" })
  })
})
