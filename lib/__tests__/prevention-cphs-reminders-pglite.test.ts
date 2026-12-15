/**
 * PV-10 (F58, F47): recordatorio a los 3 y a los 7 días de una sesión convocada sin acta y de una reunión extraordinaria sin
 * decidir. A quien convoca el comité (`cphs_manage`, local primero), con la misma `dedupeKey` por umbral: el cron diario no
 * repite. Dueños reales y envío real a la tabla `notifications` (sin SMTP en pruebas).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, like } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
const { runPreventionCphsReminders, selectPendingReminderThreshold } = await import("@/lib/services/prevention-cphs-reminders")
afterAll(async () => { delete testGlobal.__db; await pg.close() })

const MANAGE = "prevention:cphs:manage"
const NOW = new Date().toISOString()
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

const ownKeys = async (userId: string) => (await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, userId)))
  .map((row) => row.dedupeKey ?? "").filter((key) => /^cphs-(minutes|suggestion)-due:/.test(key)).sort()

async function meeting(id: string, scheduledFor: string, status = "scheduled", committeeId = "c-rm-a") {
  await inMemoryDb.insert(schema.preventionCommitteeMeetings).values({
    id, code: `CPHS-2026-${id.slice(-3).padStart(4, "0")}`, committeeId, meetingType: "ordinary", scheduledFor,
    agenda: "Revisión de los accidentes del mes", status, createdByUserId: "u-local",
  } as never)
}
async function suggestion(id: string, createdAt: string, opts: { resolved?: string; dismissed?: boolean; committeeId?: string; worksiteId?: string } = {}) {
  await inMemoryDb.insert(schema.preventionCommitteeMeetingSuggestions).values({
    id, committeeId: opts.committeeId ?? "c-rm-a", worksiteId: opts.worksiteId ?? "ws-rm-a", reason: "accidente_grave", sourceRef: `incident:${id}`, createdAt,
    resolvedMeetingId: opts.resolved ?? null,
    ...(opts.dismissed ? { dismissedAt: NOW, dismissedByUserId: "u-local", dismissReason: "Ya se trató en la sesión ordinaria" } : {}),
  })
}

beforeEach(async () => {
  await pg.exec("TRUNCATE TABLE users, worksites, roles, permissions CASCADE")
  await inMemoryDb.insert(schema.worksites).values(["ws-rm-a", "ws-rm-b"].map((id) => ({ id, name: id, code: id.toUpperCase(), isActive: true })))
  await inMemoryDb.insert(schema.users).values(["u-local", "u-global"].map((id) => ({ id, name: id, email: `${id}@rm.test`, hashedPassword: "x", isActive: true })))
  await inMemoryDb.insert(schema.permissions).values({ id: "perm-manage", name: MANAGE, module: "prevention" })
  await inMemoryDb.insert(schema.roles).values([
    { id: "role-rm-local", name: "rm_local", label: "Convoca el comité", isGlobal: false },
    { id: "role-rm-global", name: "rm_global", label: "Convoca el comité (todas)", isGlobal: true },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([{ roleId: "role-rm-local", permissionId: "perm-manage" }, { roleId: "role-rm-global", permissionId: "perm-manage" }])
  await inMemoryDb.insert(schema.userRoles).values([{ userId: "u-local", roleId: "role-rm-local" }, { userId: "u-global", roleId: "role-rm-global" }])
  await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "u-local", worksiteId: "ws-rm-a" })
  await inMemoryDb.insert(schema.preventionCommittees).values([
    { id: "c-rm-a", worksiteId: "ws-rm-a", name: "CPHS A", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-local" },
    { id: "c-rm-b", worksiteId: "ws-rm-b", name: "CPHS B", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-local" },
  ])
})

describe("umbral de los recordatorios", () => {
  it("avisa a los 3 y a los 7 días y no antes; cada umbral manda el más alto cruzado", () => {
    expect([0, 1, 2].map(selectPendingReminderThreshold)).toEqual([null, null, null])
    expect([3, 4, 6].map(selectPendingReminderThreshold)).toEqual([3, 3, 3])
    expect([7, 12, 90].map(selectPendingReminderThreshold)).toEqual([7, 7, 7])
  })
})

describe("recordatorio de la sesión sin acta y de la reunión por decidir (PV-10)", () => {
  it("a los 3 y 7 días avisa a quien convoca el comité en la faena, y no antes ni de lo ya resuelto", async () => {
    await meeting("mt-rm-002", daysAgo(2))
    await meeting("mt-rm-004", daysAgo(4))
    await meeting("mt-rm-009", daysAgo(9))
    await meeting("mt-rm-010", daysAgo(10), "closed")
    await meeting("mt-rm-011", daysAgo(10), "cancelled")
    await meeting("mt-rm-012", new Date(Date.now() + 86_400_000).toISOString())
    await suggestion("sg-rm-5", daysAgo(5))
    await suggestion("sg-rm-1", daysAgo(1))
    await suggestion("sg-rm-res", daysAgo(9), { resolved: "mt-rm-012" })
    await suggestion("sg-rm-dis", daysAgo(9), { dismissed: true })

    const result = await runPreventionCphsReminders()
    expect(result).toMatchObject({ minutesReminders: 2, suggestionReminders: 1, errors: 0 })

    // Local primero: quien convoca en la faena; el global sólo si no hubiera nadie local.
    expect(await ownKeys("u-local")).toEqual(["cphs-minutes-due:mt-rm-004:3", "cphs-minutes-due:mt-rm-009:7", "cphs-suggestion-due:sg-rm-5:3"])
    expect(await ownKeys("u-global")).toEqual([])

    const [late] = await inMemoryDb.select().from(schema.notifications).where(like(schema.notifications.dedupeKey, "cphs-minutes-due:mt-rm-009:%"))
    expect(late).toMatchObject({
      type: "system_alert", entityType: "prevention_committee_meeting", entityId: "mt-rm-009", entityHref: "/prevencion/cphs/c-rm-a#sesiones",
      title: expect.stringMatching(/^Falta cerrar el acta de la sesión CPHS-2026-0009 del \d{2}-\d{2}-\d{4}$/),
    })
    expect(late!.body).toMatch(/cancela la convocatoria si no se realizó/)
    const [pending] = await inMemoryDb.select().from(schema.notifications).where(like(schema.notifications.dedupeKey, "cphs-suggestion-due:sg-rm-5:%"))
    expect(pending).toMatchObject({ entityHref: "/prevencion/cphs/c-rm-a#reuniones-pendientes", title: "Reunión extraordinaria sin decidir: Accidente grave" })
  })

  it("el cron diario no repite el mismo umbral y sí avisa cuando se cruza el siguiente", async () => {
    await meeting("mt-rm-004", daysAgo(4))
    await runPreventionCphsReminders()
    await runPreventionCphsReminders()
    expect(await ownKeys("u-local")).toEqual(["cphs-minutes-due:mt-rm-004:3"])

    // Pasan los días: la misma sesión cruza los 7.
    await inMemoryDb.update(schema.preventionCommitteeMeetings).set({ scheduledFor: daysAgo(8) }).where(eq(schema.preventionCommitteeMeetings.id, "mt-rm-004"))
    const result = await runPreventionCphsReminders()
    expect(result.minutesReminders).toBe(1)
    expect(await ownKeys("u-local")).toEqual(["cphs-minutes-due:mt-rm-004:3", "cphs-minutes-due:mt-rm-004:7"])
  })

  it("sin titular local en la faena, sube al global", async () => {
    await meeting("mt-rm-020", daysAgo(5), "scheduled", "c-rm-b")
    await suggestion("sg-rm-b", daysAgo(5), { committeeId: "c-rm-b", worksiteId: "ws-rm-b" })
    await runPreventionCphsReminders()
    expect(await ownKeys("u-local")).toEqual([])
    expect(await ownKeys("u-global")).toEqual(["cphs-minutes-due:mt-rm-020:3", "cphs-suggestion-due:sg-rm-b:3"])
  })

  it("un comité disuelto o vencido no recuerda nada", async () => {
    await inMemoryDb.update(schema.preventionCommittees).set({ status: "dissolved" }).where(eq(schema.preventionCommittees.id, "c-rm-a"))
    await meeting("mt-rm-030", daysAgo(9))
    await suggestion("sg-rm-30", daysAgo(9))
    const result = await runPreventionCphsReminders()
    expect(result).toMatchObject({ minutesReminders: 0, suggestionReminders: 0 })
    expect(await ownKeys("u-local")).toEqual([])
  })
})

describe("registro del acta en la DT con un vencimiento que no se puede leer", () => {
  // Regresión: una elección de dev con vencimiento "demo-1" colgó el servidor
  // dentro de esta corrida ("demo-1" ordena después de "2026-…" y el conteo de
  // días hábiles no terminaba). Ahora la elección se omite, queda en el log y
  // las demás siguen: la corrida no cuenta error ni cuelga.
  it("omite la elección, lo deja en el log y no avisa ni cuenta error", async () => {
    await inMemoryDb.insert(schema.preventionCommitteeElections).values({
      id: "cphse-demo", committeeId: "c-rm-a", heldOn: "demo-1", dtRegistrationDueOn: "demo-1", createdByUserId: "u-local",
    })
    const result = await runPreventionCphsReminders()
    expect(result).toMatchObject({ dtRegistrationWarnings: 0, errors: 0 })
    const warnings = vi.mocked((await import("@/lib/logger")).logger.warn).mock.calls.map(([message]) => String(message))
    expect(warnings.some((message) => message.includes("cphse-demo") && message.includes("demo-1"))).toBe(true)
  })

  it("una elección con vencimiento válido y vencido sigue avisando junto a la ilegible", async () => {
    await inMemoryDb.insert(schema.preventionCommitteeElections).values([
      { id: "cphse-demo", committeeId: "c-rm-a", heldOn: "demo-1", dtRegistrationDueOn: "demo-1", createdByUserId: "u-local" },
      { id: "cphse-vencida", committeeId: "c-rm-b", heldOn: "2026-01-12", dtRegistrationDueOn: "2026-02-02", createdByUserId: "u-local" },
    ])
    const result = await runPreventionCphsReminders()
    expect(result).toMatchObject({ dtRegistrationWarnings: 1, errors: 0 })
  })
})
