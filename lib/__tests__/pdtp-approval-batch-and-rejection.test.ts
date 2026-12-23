/**
 * Decisiones del usuario del 2026-12-22 sobre el PDTP, contra Postgres real:
 *
 * - Aprobar varias semanas de una vez: de una sola faena, sólo las que muestran
 *   evidencia, y cada una con las reglas de siempre. Una que falla no arrastra
 *   a las demás.
 * - Rechazar avisa a quien registró: sólo en la campana, sin correo, con el
 *   motivo y el enlace a la pantalla donde esa persona puede corregirlo.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path, { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { seedPdtpEvidenceUpload } from "@/lib/testing/pdtp-evidence-upload-fixture"
import * as schema from "@/db/schema"
import { PDTP_BATCH_APPROVAL_LIMIT } from "@/lib/prevention/pdtp"
import { chileDateParts } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))
const email = vi.hoisted(() => ({ send: vi.fn(async () => undefined), batch: vi.fn(async () => undefined) }))
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: () => "https://chome.test", sendEmail: email.send, sendBatchEmails: email.batch }))

const previousStoragePath = process.env.STORAGE_PATH
const tmpEvidenceRoot = join(tmpdir(), `pdtp-approval-batch-${Date.now()}`)
process.env.STORAGE_PATH = tmpEvidenceRoot
mkdirSync(join(tmpEvidenceRoot, "pdtp-evidence"), { recursive: true })

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
  rmSync(tmpEvidenceRoot, { recursive: true, force: true })
  if (previousStoragePath === undefined) delete process.env.STORAGE_PATH
  else process.env.STORAGE_PATH = previousStoragePath
})

const {
  markPdtpExecution, approvePdtpExecution, approvePdtpExecutions, rejectPdtpExecution, listPendingPdtpExecutions,
} = await import("@/lib/services/pdtp/executions")
const { createPdtpObligation, reportPdtpObligation, listPdtpObligationsPage } = await import("@/lib/services/pdtp/obligations")
const { notifyPdtpExecutionRejected, rejectedPdtpExecutionHref } = await import("@/lib/services/pdtp/rejection-notify")

const { year: YEAR, month: MONTH } = chileDateParts()
const PROGRAM_ID = "pdtp-batch-v1"
const WS = "ws-batch"
const WS_2 = "ws-batch-2"
const ACTS = [1, 2, 3].map((n) => `${PROGRAM_ID}-a-00${n}`)
const ACT_DEMAND = `${PROGRAM_ID}-a-004`
const REGISTRANT = "user-batch-registra"
const REVIEWER = "user-batch-revisa"
const REASON = "La foto no muestra a los asistentes ni la fecha"

async function submit(activityId: string, overrides: Record<string, unknown> = {}) {
  const worksiteId = String(overrides.worksiteId ?? WS)
  const name = `${activityId}-${worksiteId}-${Math.random().toString(36).slice(2)}.pdf`
  writeFileSync(join(tmpEvidenceRoot, "pdtp-evidence", name), "%PDF-1.4 test")
  const evidenceUrl = `storage/pdtp-evidence/${name}`
  await seedPdtpEvidenceUpload(inMemoryDb, { path: evidenceUrl, worksiteId, userId: REGISTRANT })
  await markPdtpExecution({
    activityId, worksiteId, year: YEAR, month: MONTH, week: 1, executedQuantity: 1, evidenceText: "", evidenceUrl, evidencePhotos: [], ...overrides,
  }, REGISTRANT, "all")
  const [row] = await inMemoryDb.select().from(schema.pdtpExecutions)
    .where(and(eq(schema.pdtpExecutions.activityId, activityId), eq(schema.pdtpExecutions.worksiteId, worksiteId)))
  return row!
}

const statusOf = async (id: string) => (await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, id)))[0]?.status
const notices = () => inMemoryDb.select().from(schema.notifications)
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

beforeEach(async () => {
  email.send.mockClear()
  email.batch.mockClear()
  for (const table of [
    schema.notifications, schema.auditLog, schema.operationalActivityEvents, schema.pdtpChangeLog, schema.pdtpExecutions, schema.pdtpObligations,
    schema.pdtpActivities, schema.pdtpPrograms, schema.pdtpEvidenceUploads, schema.worksites, schema.users,
  ]) await inMemoryDb.delete(table)

  await inMemoryDb.insert(schema.users).values([
    { id: REGISTRANT, name: "Rosa Soto", email: "rosa@test", hashedPassword: "x" },
    { id: REVIEWER, name: "Marta Díaz", email: "marta@test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Norte", code: "FN", isActive: true },
    { id: WS_2, name: "Faena Sur", code: "FS", isActive: true },
  ])
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM_ID, version: 1, year: YEAR, title: `PDTP ${YEAR} lote`,
    status: "active", appliesToAllWorksites: true, elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto",
    creationMode: "blank", complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    activatedAt: `${YEAR}-01-01T00:00:00.000Z`, createdAt: now, updatedAt: now,
  })
  const base = {
    programId: PROGRAM_ID, program: "Prevención", responsibleSlugs: [], responsibleDisplay: "Supervisor",
    scheduleClassificationStatus: "confirmed" as const, mechanism: "enganche", createdAt: now, updatedAt: now,
  }
  await inMemoryDb.insert(schema.pdtpActivities).values([
    ...ACTS.map((id, i) => ({ ...base, id, n: i + 1, activity: `Charla ${i + 1}`, scheduleMode: "scheduled" as const, sourceSheetRow: i + 1 })),
    { ...base, id: ACT_DEMAND, n: 4, activity: "Investigar incidente", scheduleMode: "on_demand" as const, manualEvidencePolicy: "declaration_allowed", dueDays: 5, evidenceRequirement: "Informe", sourceSheetRow: 4 },
  ])
})

describe("approvePdtpExecutions", () => {
  it("aprueba varias semanas de una faena, cada una con su propio registro de cambio", async () => {
    const rows = [await submit(ACTS[0]!), await submit(ACTS[1]!)]
    const result = await approvePdtpExecutions(rows.map((row) => row.id), REVIEWER, "all")
    expect(result).toEqual({ approvedIds: rows.map((row) => row.id), failures: [] })
    for (const row of rows) {
      const [saved] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, row.id))
      expect(saved).toMatchObject({ status: "approved", approvedByUserId: REVIEWER })
    }
    const events = await inMemoryDb.select().from(schema.operationalActivityEvents).where(eq(schema.operationalActivityEvents.eventType, "pdtp.execution_approved"))
    expect(events.map((event) => event.entityId).sort()).toEqual(rows.map((row) => row.id).sort())
  })

  it("una que ya no se puede aprobar vuelve con su motivo y las demás quedan aprobadas", async () => {
    const first = await submit(ACTS[0]!)
    const taken = await submit(ACTS[1]!)
    const last = await submit(ACTS[2]!)
    await approvePdtpExecution(taken.id, REVIEWER, "all")
    const result = await approvePdtpExecutions([first.id, taken.id, last.id, first.id], REVIEWER, "all")
    expect(result.approvedIds).toEqual([first.id, last.id])
    expect(result.failures.map((failure) => failure.executionId)).toEqual([taken.id])
    expect(messageOf(result.failures[0]!.error)).toMatch(/ya fue aprobada/i)
  })

  it("si alguien la rechazó mientras tanto, lo dice sin nombres internos de estado", async () => {
    const row = await submit(ACTS[0]!)
    await rejectPdtpExecution(row.id, REVIEWER, REASON, "all")
    const result = await approvePdtpExecutions([row.id], REVIEWER, "all")
    expect(messageOf(result.failures[0]!.error)).toBe("Ya fue rechazada: hay que corregirla y enviarla de nuevo antes de aprobarla.")
    expect(await statusOf(row.id)).toBe("rejected")
  })

  it("no mezcla faenas ni sale del alcance de quien aprueba", async () => {
    const north = await submit(ACTS[0]!)
    const south = await submit(ACTS[1]!, { worksiteId: WS_2 })
    await expect(approvePdtpExecutions([north.id, south.id], REVIEWER, "all")).rejects.toThrow("Elige semanas de una sola faena.")
    await expect(approvePdtpExecutions([south.id], REVIEWER, [WS])).rejects.toThrow(/sin acceso a la faena/)
    // Una ajena entre las propias tampoco deja pasar las propias.
    await expect(approvePdtpExecutions([north.id, south.id], REVIEWER, [WS])).rejects.toThrow(/sin acceso a la faena/)
    expect(await statusOf(north.id)).toBe("submitted")
    expect(await statusOf(south.id)).toBe("submitted")
  })

  it("no aprueba en lote una cantidad 0, ni lo propio", async () => {
    const zero = await submit(ACTS[0]!, { executedQuantity: 0, evidenceUrl: "" })
    const own = await submit(ACTS[1]!)
    const byReviewer = await approvePdtpExecutions([zero.id], REVIEWER, "all")
    expect(byReviewer.approvedIds).toEqual([])
    expect(messageOf(byReviewer.failures[0]!.error)).toMatch(/revísala por separado/)
    const byRegistrant = await approvePdtpExecutions([own.id], REGISTRANT, "all")
    expect(byRegistrant.approvedIds).toEqual([])
    expect(await statusOf(own.id)).toBe("submitted")
  })

  // Se siembran directo: por la pantalla no se puede registrar una semana sin
  // archivo, pero la base sí las tiene (planillas migradas, otros módulos).
  it.each([
    ["una cantidad 0, aunque traiga evidencia", { executedQuantity: 0, evidenceText: "Nadie asistió" }],
    ["lo registrado sin evidencia", { executedQuantity: 1 }],
    ["lo que llegó de otro módulo sin verificar", { executedQuantity: 1, evidenceText: "Capacitación cerrada", origin: "integration", evidenceStatus: "pending" }],
  ])("deja para revisar aparte %s", async (_caso, values) => {
    const now = new Date().toISOString()
    const good = await submit(ACTS[0]!)
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "exec-aparte", activityId: ACTS[1]!, worksiteId: WS, year: YEAR, month: MONTH, week: 1,
      status: "submitted", executedByUserId: REGISTRANT, executedAt: now, createdAt: now, updatedAt: now, ...values,
    })
    const pending = await listPendingPdtpExecutions("all")
    expect(pending.find((row) => row.id === "exec-aparte")?.allowsBatchApproval).toBe(false)
    const result = await approvePdtpExecutions([good.id, "exec-aparte"], REVIEWER, "all")
    expect(result.approvedIds).toEqual([good.id])
    expect(messageOf(result.failures[0]!.error)).toMatch(/revísala por separado/)
    expect(await statusOf("exec-aparte")).toBe("submitted")
  })

  it("pide al menos una y acota cuántas", async () => {
    await expect(approvePdtpExecutions([], REVIEWER, "all")).rejects.toThrow(/al menos una/)
    const many = Array.from({ length: PDTP_BATCH_APPROVAL_LIMIT + 1 }, (_, i) => `x-${i}`)
    await expect(approvePdtpExecutions(many, REVIEWER, "all")).rejects.toThrow(/hasta 100/)
  })

  it("la bandeja marca cuáles admiten el lote, con el mismo criterio", async () => {
    const withFile = await submit(ACTS[0]!)
    const zero = await submit(ACTS[1]!, { executedQuantity: 0, evidenceUrl: "" })
    const pending = await listPendingPdtpExecutions("all")
    expect(Object.fromEntries(pending.map((row) => [row.id, row.allowsBatchApproval]))).toEqual({ [withFile.id]: true, [zero.id]: false })
  })
})

describe("aviso de rechazo a quien registró", () => {
  it("avisa en la campana, sin correo, con el motivo, quién y dónde corregirlo", async () => {
    const row = await submit(ACTS[0]!)
    await rejectPdtpExecution(row.id, REVIEWER, REASON, "all")
    await vi.waitFor(async () => expect(await notices()).toHaveLength(1))
    const [notice] = await notices()
    expect(notice).toMatchObject({ userId: REGISTRANT, type: "pdtp_execution_rejected", entityId: row.id })
    expect(notice!.title).toMatch(/^Rechazaron tu registro de la actividad N°1 \(.+, semana 1\)$/)
    expect(notice!.body).toBe(`Motivo de Marta Díaz: ${REASON}. Charla 1 · Faena Norte. Corrígelo y vuelve a enviarlo.`)
    // Sin permiso para la planilla (esta cuenta no tiene roles), el enlace va a Constancias.
    expect(notice!.entityHref).toBe(`/prevencion/constancias?faena=${WS}&actividad=${ACTS[0]}`)
    expect(email.send).not.toHaveBeenCalled()
    expect(email.batch).not.toHaveBeenCalled()
  })

  it("si se corrige y se rechaza de nuevo, avisa otra vez", async () => {
    const row = await submit(ACTS[0]!)
    await rejectPdtpExecution(row.id, REVIEWER, REASON, "all")
    await vi.waitFor(async () => expect(await notices()).toHaveLength(1))
    await submit(ACTS[0]!)
    await rejectPdtpExecution(row.id, REVIEWER, "Sigue sin verse la fecha en la foto", "all")
    await vi.waitFor(async () => expect(await notices()).toHaveLength(2))
  })

  it("a quien entra a Actividades lo lleva a la semana rechazada", async () => {
    await inMemoryDb.insert(schema.permissions).values({ id: "perm-exec", name: "prevention:pdtp:execute", module: "prevention" }).onConflictDoNothing()
    const [permission] = await inMemoryDb.select().from(schema.permissions).where(eq(schema.permissions.name, "prevention:pdtp:execute"))
    await inMemoryDb.insert(schema.userPermissions).values({ userId: REGISTRANT, permissionId: permission!.id })
    const row = await submit(ACTS[0]!)
    await rejectPdtpExecution(row.id, REVIEWER, REASON, "all")
    await vi.waitFor(async () => expect(await notices()).toHaveLength(1))
    expect((await notices())[0]!.entityHref).toBe(
      `/prevencion/pdtp/actividades?programa=${PROGRAM_ID}&faena=${WS}&vista=semana&anio=${YEAR}&mes=${MONTH}&semana=1&actividad=${ACTS[0]}`,
    )
  })

  it("si el aviso falla, el rechazo queda hecho igual", async () => {
    const row = await submit(ACTS[0]!)
    await pg.exec("ALTER TABLE notifications RENAME TO notifications_caida")
    try {
      await rejectPdtpExecution(row.id, REVIEWER, REASON, "all")
      const [saved] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, row.id))
      expect(saved).toMatchObject({ status: "rejected", rejectionReason: REASON })
      await expect(notifyPdtpExecutionRejected(saved!)).resolves.toBeUndefined()
    } finally {
      await pg.exec("ALTER TABLE notifications_caida RENAME TO notifications")
    }
  })

  it("no avisa lo que llegó de otro módulo, aunque traiga autor", async () => {
    const row = await submit(ACTS[0]!)
    await inMemoryDb.update(schema.pdtpExecutions).set({ origin: "integration" }).where(eq(schema.pdtpExecutions.id, row.id))
    const [integrated] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, row.id))
    expect(integrated!.executedByUserId).toBe(REGISTRANT)
    await notifyPdtpExecutionRejected({ ...integrated!, rejectedByUserId: REVIEWER, rejectedAt: new Date().toISOString(), rejectionReason: REASON })
    expect(await notices()).toEqual([])
  })

  it("no avisa cuando no consta quién la registró, cuando la rechaza la misma persona ni a una cuenta inactiva", async () => {
    const row = await submit(ACTS[0]!)
    const rejected = { ...row, rejectedByUserId: REVIEWER, rejectedAt: new Date().toISOString(), rejectionReason: REASON }
    await notifyPdtpExecutionRejected({ ...rejected, executedByUserId: null })
    await notifyPdtpExecutionRejected({ ...rejected, rejectedByUserId: REGISTRANT })
    await inMemoryDb.update(schema.users).set({ isActive: false }).where(eq(schema.users.id, REGISTRANT))
    await notifyPdtpExecutionRejected(rejected)
    expect(await notices()).toEqual([])
  })

  it("un caso a demanda rechazado vuelve a su bandeja con el motivo a la vista", async () => {
    const { obligation } = await createPdtpObligation({
      activityId: ACT_DEMAND, worksiteId: WS, origin: "manual", clientRequestId: "req-batch-1",
      manualReason: "Incidente informado por la jefatura de terreno", userId: REVIEWER, scope: "all",
    } as Parameters<typeof createPdtpObligation>[0])
    await reportPdtpObligation({
      obligationId: obligation.id, executedQuantity: 1, evidenceText: "Investigación terminada y firmada", userId: REGISTRANT, scope: "all",
    })
    const [execution] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.obligationId, obligation.id))
    const page = async () => (await listPdtpObligationsPage({ scope: "all", limit: 10, offset: 0 })).rows[0]!
    expect((await page()).rejectionReason).toBeNull()

    await rejectPdtpExecution(execution!.id, REVIEWER, REASON, "all")
    await vi.waitFor(async () => expect(await notices()).toHaveLength(1))
    const [notice] = await notices()
    expect(notice!.title).toBe("Rechazaron tu registro de la actividad N°4")
    expect(notice!.entityHref).toBe(`/prevencion/pdtp/obligaciones?${new URLSearchParams({ faena: WS, q: "Investigar incidente" })}`)
    expect((await page()).rejectionReason).toBe(REASON)
  })

  it("quien entra a Actividades llega a la semana rechazada", () => {
    const href = rejectedPdtpExecutionHref({
      execution: { activityId: "a", worksiteId: "w", year: 2026, month: 3, week: 2, obligationId: null },
      programId: "p", activityName: "Charla", canUseSheet: true,
    })
    expect(href).toBe("/prevencion/pdtp/actividades?programa=p&faena=w&vista=semana&anio=2026&mes=3&semana=2&actividad=a")
  })
})
