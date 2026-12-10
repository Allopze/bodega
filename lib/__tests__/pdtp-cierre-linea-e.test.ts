/**
 * Cierre de Prevención normativa, línea E (PDTP):
 * - FR-06: «Marcar como declarativa» (política de evidencia) y registrar sin archivo después.
 * - PRG-16: faenas elegidas en el alta del programa.
 * - GOB-04: `listExpertReports` (informes mensuales firmados por faena + anual).
 *
 * FR-10 (carga de planilla con el programa activo) vive en `prevention-pdtp.test.ts`,
 * que ya trae el catálogo 2026 sembrado.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { codeYear } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const YEAR = codeYear()

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpAnnualEvaluations)
  await inMemoryDb.delete(schema.preventionExperts)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteAssignees)
  await inMemoryDb.delete(schema.notifications)
  await inMemoryDb.delete(schema.pdtpReminderDeliveries)
  await inMemoryDb.delete(schema.pdtpScheduledInstances)
  await inMemoryDb.delete(schema.pdtpActivityReminderRules)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.operationalActivityEvents)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: "user-1", name: "U1", email: "u1@test", hashedPassword: "x", isActive: true })
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-a", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-b", name: "Faena B", code: "FB", isActive: true },
    { id: "ws-c", name: "Faena C", code: "FC", isActive: true },
  ])
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values([
    { slug: "prevencionista", displayName: "Prevencionista", kind: "role" },
  ])
})

async function programWithActivity(year: number, extra: Partial<typeof schema.pdtpActivities.$inferInsert> = {}) {
  const { createLegacyPdtpProgramForTests, addPdtpActivity } = await import("@/lib/services/prevention-pdtp")
  const program = await createLegacyPdtpProgramForTests({ year, title: `Programa ${year}`, userId: "user-1" })
  const activity = await addPdtpActivity({
    programId: program.id,
    activity: "Actividad con respaldo externo",
    program: "Guía de ejecución",
    responsibleSlugs: ["prevencionista"],
    responsibleDisplay: "Prevencionista",
    sheetCodes: [],
    scheduleMode: "on_demand",
  }, "user-1")
  if (Object.keys(extra).length > 0) {
    await inMemoryDb.update(schema.pdtpActivities).set(extra).where(eq(schema.pdtpActivities.id, activity.id))
  }
  return { program, activityId: activity.id }
}

async function activate(programId: string) {
  await inMemoryDb.update(schema.pdtpPrograms)
    .set({ status: "active", activatedAt: `${YEAR}-01-01T12:00:00.000Z` })
    .where(eq(schema.pdtpPrograms.id, programId))
}

async function policyOf(activityId: string) {
  const [row] = await inMemoryDb.select({ policy: schema.pdtpActivities.manualEvidencePolicy })
    .from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, activityId))
  return row!.policy
}

describe("FR-06 · Marcar como declarativa", () => {
  it("en un borrador cambia la política directo y deja el control de cambios y el evento", async () => {
    const { markPdtpActivityDeclarative } = await import("@/lib/services/prevention-pdtp")
    const { program, activityId } = await programWithActivity(YEAR)
    expect(await policyOf(activityId)).toBe("file_required")

    const result = await markPdtpActivityDeclarative({ activityId, reason: "El respaldo está en el sistema del mandante", userId: "user-1" })
    expect(result).toMatchObject({ changed: true, programId: program.id, revisionVersion: null })
    expect(await policyOf(activityId)).toBe("declaration_allowed")

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))
    const entry = log.find((row) => row.section.endsWith(":manual_evidence_policy"))
    expect(entry?.after).toMatchObject({ manualEvidencePolicy: "declaration_allowed" })
    expect(entry?.note).toContain("mandante")
    const events = await inMemoryDb.select().from(schema.operationalActivityEvents)
    expect(events.some((event) => event.eventType === "pdtp.activity_marked_declarative")).toBe(true)
  })

  it("en un programa activo no toca lo aprobado: escribe en la revisión en borrador", async () => {
    const { markPdtpActivityDeclarative } = await import("@/lib/services/prevention-pdtp")
    const { program, activityId } = await programWithActivity(YEAR)
    await activate(program.id)

    const result = await markPdtpActivityDeclarative({ activityId, reason: "El respaldo está en el sistema del mandante", userId: "user-1" })
    expect(result.changed).toBe(true)
    expect(result.revisionVersion).toBe(2)
    expect(result.programId).not.toBe(program.id)

    expect(await policyOf(activityId)).toBe("file_required")
    expect(await policyOf(result.activityId)).toBe("declaration_allowed")
    const [revision] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, result.programId))
    expect(revision).toMatchObject({ status: "draft", version: 2 })
    const [active] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id))
    expect(active!.status).toBe("active")
  })

  it("pide un motivo, y una constancia con requisito declarado no admite declararse", async () => {
    const { markPdtpActivityDeclarative } = await import("@/lib/services/prevention-pdtp")
    const { activityId } = await programWithActivity(YEAR)
    await expect(markPdtpActivityDeclarative({ activityId, reason: "corto", userId: "user-1" })).rejects.toThrow(/motivo/i)

    const { activityId: constanciaId } = await programWithActivity(YEAR + 1, { mechanism: "constancia", evidenceRequirement: "Constancia firmada" })
    await expect(markPdtpActivityDeclarative({ activityId: constanciaId, reason: "El respaldo es externo", userId: "user-1" }))
      .rejects.toThrow(/siempre exige un archivo/)
  })

  it("ya declarativa no hace nada; marcada, se registra sin archivo con una observación", async () => {
    const { markPdtpActivityDeclarative, markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { program, activityId } = await programWithActivity(YEAR)
    await markPdtpActivityDeclarative({ activityId, reason: "El respaldo está en el sistema del mandante", userId: "user-1" })
    const again = await markPdtpActivityDeclarative({ activityId, reason: "El respaldo está en el sistema del mandante", userId: "user-1" })
    expect(again.changed).toBe(false)
    await activate(program.id)

    const base = { activityId, worksiteId: "ws-a", year: YEAR, month: 1, week: 1, executedQuantity: 1 }
    // Sin archivo y sin observación: no basta.
    await expect(markPdtpExecution({ ...base, evidenceText: "" }, "user-1", "all", { canActForOthers: true }))
      .rejects.toThrow()
    const row = await markPdtpExecution({ ...base, evidenceText: "Respaldo en el portal del mandante, folio 123" }, "user-1", "all", { canActForOthers: true })
    expect(row).toMatchObject({ status: "submitted", evidenceStatus: "provided" })
  })
})

describe("PRG-16 · faenas elegidas en el alta", () => {
  it("con casillas marcadas la membresía queda en ellas; sin marcar no se toca", async () => {
    const { applyNewProgramWorksites } = await import("@/app/(app)/prevencion/pdtp/nuevo/new-program-worksites")
    const { listPdtpProgramWorksites } = await import("@/lib/services/prevention-pdtp")
    const { program } = await programWithActivity(YEAR)

    const none = new FormData()
    expect(await applyNewProgramWorksites(program.id, none, "user-1", "all")).toBe(0)
    expect(await listPdtpProgramWorksites(program.id)).toHaveLength(0)

    const picked = new FormData()
    picked.append("worksiteId", "ws-a")
    picked.append("worksiteId", "ws-c")
    picked.append("worksiteId", "ws-a")
    expect(await applyNewProgramWorksites(program.id, picked, "user-1", "all")).toBe(2)
    const members = await listPdtpProgramWorksites(program.id)
    expect(members.map((row) => row.worksiteId).sort()).toEqual(["ws-a", "ws-c"])
    const [updated] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id))
    expect(updated!.appliesToAllWorksites).toBe(false)
  })

  it("con alcance parcial la cobertura no se cambia", async () => {
    const { applyNewProgramWorksites } = await import("@/app/(app)/prevencion/pdtp/nuevo/new-program-worksites")
    const { program } = await programWithActivity(YEAR)
    const picked = new FormData()
    picked.append("worksiteId", "ws-a")
    await expect(applyNewProgramWorksites(program.id, picked, "user-1", ["ws-a"])).rejects.toThrow(/alcance global/)
  })
})

describe("PRG-16 · el alta del programa con faenas es todo o nada", () => {
  /** Programa del año anterior, activo: el origen de la copia anual. */
  async function previousYearSource() {
    const { program } = await programWithActivity(YEAR - 1)
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ status: "active", activatedAt: `${YEAR - 1}-01-05T12:00:00.000Z` })
      .where(eq(schema.pdtpPrograms.id, program.id))
    return { kind: "previous_program" as const, programId: program.id }
  }
  const programsOfYear = () => inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.year, YEAR))

  it("las faenas elegidas se aplican en la misma transacción que crea el programa", async () => {
    const { createAnnualPdtpProgram, listPdtpProgramWorksites } = await import("@/lib/services/prevention-pdtp")
    const source = await previousYearSource()
    const result = await createAnnualPdtpProgram({
      year: YEAR, userId: "user-1", source, worksiteIds: ["ws-a", "ws-c", "ws-a"], worksiteScope: "all",
    })
    expect(result.created).toBe(true)
    expect((await listPdtpProgramWorksites(result.programId)).map((row) => row.worksiteId).sort()).toEqual(["ws-a", "ws-c"])
    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, result.programId))
    expect(log.some((entry) => entry.section === "worksites")).toBe(true)
  })

  it("si las faenas no se pueden aplicar, el programa tampoco se crea (antes quedaba a medias)", async () => {
    const { createAnnualPdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const source = await previousYearSource()

    // Alcance parcial: cambiar la cobertura exige alcance global.
    await expect(createAnnualPdtpProgram({ year: YEAR, userId: "user-1", source, worksiteIds: ["ws-a"], worksiteScope: ["ws-a"] }))
      .rejects.toThrow(/alcance global/)
    expect(await programsOfYear()).toHaveLength(0)

    // Una faena que no existe: falla el alta completa, no sólo la membresía.
    await expect(createAnnualPdtpProgram({ year: YEAR, userId: "user-1", source, worksiteIds: ["ws-a", "ws-inexistente"], worksiteScope: "all" }))
      .rejects.toThrow(/no existen o están inactivas/)
    expect(await programsOfYear()).toHaveLength(0)

    // Reintentando con faenas válidas el año sigue libre y el alta funciona.
    const retry = await createAnnualPdtpProgram({ year: YEAR, userId: "user-1", source, worksiteIds: ["ws-b"], worksiteScope: "all" })
    expect(retry.created).toBe(true)
  })

  it("sin faenas elegidas el programa conserva el alcance de su origen", async () => {
    const { createAnnualPdtpProgram, listPdtpProgramWorksites } = await import("@/lib/services/prevention-pdtp")
    const source = await previousYearSource()
    const result = await createAnnualPdtpProgram({ year: YEAR, userId: "user-1", source })
    expect(result.created).toBe(true)
    expect(await listPdtpProgramWorksites(result.programId)).toHaveLength(0)
  })
})

describe("GOB-04 · listExpertReports", () => {
  /** Programa 2025 activado a inicios de 2025 y faenas que ya existían: todo el año 2025 es exigible. */
  async function activateFromJanuary2025(programId: string) {
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: "2025-01-01T12:00:00.000Z" })
      .where(eq(schema.pdtpPrograms.id, programId))
    await inMemoryDb.update(schema.worksites).set({ createdAt: "2024-01-01T12:00:00.000Z" })
  }

  async function closure(programId: string, worksiteId: string, year: number, month: number, expertId: string | null) {
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: `closure-${worksiteId}-${year}-${month}`, programId, worksiteId, year, month,
      status: "closed", version: 1, snapshotJson: {}, digest: "a".repeat(64),
      closedByUserId: "user-1", closedAt: now, closeReason: "Cierre mensual de prueba",
      expertId, expertSignedAt: expertId ? now : null,
      createdAt: now, updatedAt: now,
    })
  }

  it("cuenta «N de M faenas firmadas» por mes y distingue cerrado sin firma, sin cerrar y futuro", async () => {
    const { listExpertReports } = await import("@/lib/services/prevention-department")
    const { program } = await programWithActivity(2025)
    await activateFromJanuary2025(program.id)
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.preventionExperts).values({
      id: "expert-1", fullName: "Experta Uno", category: "profesional", contractKind: "planta",
      validFrom: "2025-01-01", createdByUserId: "user-1", createdAt: now, updatedAt: now,
    })
    await closure(program.id, "ws-a", 2025, 1, "expert-1")
    await closure(program.id, "ws-b", 2025, 1, "expert-1")
    await closure(program.id, "ws-c", 2025, 1, null)
    await closure(program.id, "ws-a", 2025, 2, "expert-1")

    const reports = await listExpertReports(2025, "all")
    expect(reports.programId).toBe(program.id)
    expect(reports.months).toHaveLength(12)
    const january = reports.months[0]!
    expect(january).toMatchObject({ month: 1, signed: 2, total: 3 })
    expect(january.worksites.map((row) => `${row.worksiteId}:${row.state}`).sort())
      .toEqual(["ws-a:signed", "ws-b:signed", "ws-c:unsigned"])
    expect(january.worksites.find((row) => row.worksiteId === "ws-a")?.expertName).toBe("Experta Uno")
    expect(reports.months[1]).toMatchObject({ signed: 1, total: 3 })
    // 2025 ya terminó: lo no cerrado figura como pendiente.
    expect(reports.months[2]!.worksites.every((row) => row.state === "pending")).toBe(true)
    expect(reports.annual.signedAt).toBeNull()

    // Alcance parcial: sólo cuenta las faenas de quien consulta.
    const partial = await listExpertReports(2025, ["ws-a", "ws-b"])
    expect(partial.months[0]).toMatchObject({ signed: 2, total: 2 })
  })

  it("un año futuro no exige nada todavía, y sin programa vigente los meses vienen vacíos", async () => {
    const { listExpertReports } = await import("@/lib/services/prevention-department")
    const { program } = await programWithActivity(2090)
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: "2090-01-01T12:00:00.000Z" })
      .where(eq(schema.pdtpPrograms.id, program.id))
    const future = await listExpertReports(2090, "all")
    expect(future.months[5]!.worksites.every((row) => row.state === "upcoming")).toBe(true)

    const none = await listExpertReports(2089, "all")
    expect(none).toMatchObject({ programId: null, months: [] })
  })

  it("la fila anual sale de la evaluación anual firmada del año", async () => {
    const { listExpertReports } = await import("@/lib/services/prevention-department")
    const { program } = await programWithActivity(2025)
    await activateFromJanuary2025(program.id)
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.preventionExperts).values({
      id: "expert-2", fullName: "Experto Dos", category: "profesional", contractKind: "planta",
      validFrom: "2025-01-01", createdByUserId: "user-1", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpAnnualEvaluations).values({
      id: "eval-2025", programId: program.id, year: 2025,
      conclusions: "El programa se cumplió en lo esencial durante el año.",
      expertId: "expert-2", signedByUserId: "user-1", signedAt: now, createdByUserId: "user-1",
    })
    const reports = await listExpertReports(2025, "all")
    expect(reports.annual).toMatchObject({ evaluationId: "eval-2025", programId: program.id, expertName: "Experto Dos" })
    expect(reports.annual.signedAt).not.toBeNull()
  })

  it("los meses anteriores a la activación del programa salen «No aplica», no «pendiente», y no cuentan en «N de M»", async () => {
    const { listExpertReports } = await import("@/lib/services/prevention-department")
    const { program } = await programWithActivity(2025)
    // Activado a mediados de abril: enero a marzo no se le exigían a nadie.
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: "2025-04-15T12:00:00.000Z" })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await inMemoryDb.update(schema.worksites).set({ createdAt: "2024-01-01T12:00:00.000Z" })
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.preventionExperts).values({
      id: "expert-3", fullName: "Experta Tres", category: "profesional", contractKind: "planta",
      validFrom: "2025-01-01", createdByUserId: "user-1", createdAt: now, updatedAt: now,
    })
    // Un cierre de febrero, aunque no se exigiera, se ve: manda el cierre.
    await closure(program.id, "ws-a", 2025, 2, "expert-3")

    const reports = await listExpertReports(2025, "all")
    expect(reports.months[0]!.worksites.every((row) => row.state === "not_applicable")).toBe(true)
    expect(reports.months[0]).toMatchObject({ signed: 0, total: 0 })
    expect(reports.months[1]!.worksites.map((row) => `${row.worksiteId}:${row.state}`).sort())
      .toEqual(["ws-a:signed", "ws-b:not_applicable", "ws-c:not_applicable"])
    expect(reports.months[1]).toMatchObject({ signed: 1, total: 1 })
    // Desde el mes de activación sí se exige: 2025 ya terminó, así que lo no cerrado está pendiente.
    expect(reports.months[3]!.worksites.every((row) => row.state === "pending")).toBe(true)
    expect(reports.months[3]).toMatchObject({ signed: 0, total: 3 })
  })

  it("una faena incorporada a mitad de año no debe los meses anteriores a su incorporación", async () => {
    const { listExpertReports } = await import("@/lib/services/prevention-department")
    const { program } = await programWithActivity(2025)
    await activateFromJanuary2025(program.id)
    await inMemoryDb.insert(schema.pdtpProgramWorksites).values([
      { id: "pw-a", programId: program.id, worksiteId: "ws-a", isActive: true, addedByUserId: "user-1", addedAt: "2025-01-01T12:00:00.000Z" },
      { id: "pw-b", programId: program.id, worksiteId: "ws-b", isActive: true, addedByUserId: "user-1", addedAt: "2025-07-10T12:00:00.000Z" },
    ])
    const reports = await listExpertReports(2025, "all")
    const state = (month: number, worksiteId: string) => reports.months[month - 1]!.worksites.find((row) => row.worksiteId === worksiteId)!.state
    expect(state(3, "ws-a")).toBe("pending")
    expect(state(3, "ws-b")).toBe("not_applicable")
    expect(state(6, "ws-b")).toBe("not_applicable")
    expect(state(7, "ws-b")).toBe("pending")
    expect(reports.months[2]).toMatchObject({ signed: 0, total: 1 })
    expect(reports.months[7]).toMatchObject({ signed: 0, total: 2 })
  })

  it("si un mes y una faena trajeran varios cierres, queda el más reciente (no el más antiguo)", async () => {
    const { latestClosureByCell } = await import("@/lib/services/prevention-department")
    const row = (id: string, updatedAt: string, version: number, worksiteId = "ws-a") => ({ id, month: 3, worksiteId, updatedAt, version })
    const older = row("viejo", "2025-04-01T10:00:00.000Z", 1)
    const newer = row("nuevo", "2025-05-01T10:00:00.000Z", 2)
    // El listado llega del más reciente al más antiguo: el último en insertarse no puede ganar.
    expect(latestClosureByCell([newer, older]).get("3:ws-a")?.id).toBe("nuevo")
    expect(latestClosureByCell([older, newer]).get("3:ws-a")?.id).toBe("nuevo")
    // Mismo instante: la versión mayor.
    const sameInstant = row("v3", "2025-05-01T10:00:00.000Z", 3)
    expect(latestClosureByCell([sameInstant, newer]).get("3:ws-a")?.id).toBe("v3")
    // Postgres devuelve `+00` y no `Z`: se compara por instante, no por texto.
    expect(latestClosureByCell([row("pg", "2025-05-01 11:00:00+00", 1), newer]).get("3:ws-a")?.id).toBe("pg")
    // Otra faena no se mezcla.
    expect(latestClosureByCell([newer, row("otra", "2020-01-01T00:00:00.000Z", 1, "ws-b")]).size).toBe(2)
  })
})
