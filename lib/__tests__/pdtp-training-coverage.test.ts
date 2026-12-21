/**
 * lib/__tests__/pdtp-training-coverage.test.ts
 *
 * Capacitación → PDTP: un curso creado en Capacitación se vincula a una
 * actividad por personas distintas («Capacitar al 90 % de los conductores en
 * manejo defensivo») y sus sesiones con asistentes válidos aportan personas.
 *
 * Caso 6: 20 elegibles, dos sesiones de 12 y 8 con 2 repetidos → 18 personas, 90 %,
 * meta cumplida, 2 pendientes; con 17 → 85 %, meta pendiente.
 * Caso 7: anular una asistencia repetida conserva a la persona; anular la única
 * descuenta una vez; anular la sesión revoca todo lo que aportó.
 * Además: una ocurrencia vale una sesión cuando la unidad es la sesión, el curso
 * de usuario no lo toca la siembra anual, y «Ver cálculo» (`calculation.ts`)
 * dice lo mismo que el indicador de cumplimiento (`compliance.ts`).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, like } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en runtime con el driver esperado.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

vi.useFakeTimers({ toFake: ["Date"] })
vi.setSystemTime(new Date("2026-09-15T15:00:00Z"))

afterAll(async () => {
  vi.useRealTimers()
  delete testGlobal.__db
  await pg.close()
})

const {
  annulCourseAttendee,
  annulCourseSessionRecord,
  completeOccurrenceWithCourse,
  createCourseSession,
} = await import("@/lib/services/prevention-courses")
const { createTrainingCourse, listTrainingCourses, setTrainingCourseActive } = await import("@/lib/services/prevention-training-catalog")
const {
  ensurePreventionTrainingCatalogTx,
  ensurePreventionTrainingOccurrencesForWorksiteTx,
} = await import("@/lib/services/prevention-training-occurrences")
const { explainPdtpActivityCalculation } = await import("@/lib/services/pdtp/calculation")
const { getPdtpComplianceIndicators } = await import("@/lib/services/pdtp/compliance")
const { trainingCatalogVersionForYear } = await import("@/lib/prevention/training-occurrences-catalog")
const { pdtpWorkerSubjectKey } = await import("@/lib/services/pdtp/instrument-links-contract")
const { resolvePdtpNominalRoster } = await import("@/lib/services/pdtp/subject-registry")
const { applyPdtpLinkReconciliation, previewPdtpLinkReconciliation, PDTP_RECONCILIATION_MAX_ITEMS } = await import("@/lib/services/pdtp/link-reconciliation")
// Registra el proveedor de Capacitación (importa la reconciliación, por eso va aparte del conector).
await import("@/lib/services/pdtp-adapters/training-native-fact-registration")
const { TRAINING_NATIVE_FACT_LIMIT } = await import("@/lib/services/pdtp-adapters/training-native-fact-provider")

const YEAR = 2026
const USER_ID = "user-tc"
const WS = "ws-tc-a"
const WS_B = "ws-tc-b"
const PROGRAM = `pdtp-tc-${YEAR}`
const A_COV = `${PROGRAM}-cov`
const A_QTY = `${PROGRAM}-qty`
const CAT_COV = "cat-tc-cov"
const CAT_QTY = "cat-tc-qty"
const CAP_ID = "cap-tc-conductor"
const POSITION_ID = "pos-tc-driver"

const ALL: WorksiteScope = { mode: "all", ids: [] }
const only = (...ids: string[]): WorksiteScope => ({ mode: "some", ids })
const PERMS = ["prevention:training:view", "prevention:training:record", "prevention:pdtp:view"]
const access = (scope: WorksiteScope = ALL, permissions: readonly string[] = PERMS) => ({ userId: USER_ID, scope, permissions })

/** 20 conductores de la faena A: d01…d20. */
const DRIVERS = Array.from({ length: 20 }, (_, index) => `d${String(index + 1).padStart(2, "0")}`)
const ids = (from: number, to: number) => DRIVERS.slice(from - 1, to)

const nowIso = () => new Date().toISOString()
const base = {
  durationMinutes: 120,
  modality: "presencial",
  executorType: "empresa",
  facilitatorName: "Ana Prevención",
  facilitatorRut: "11.111.111-1",
  facilitatorTitle: "Prevencionista",
}

beforeAll(async () => {
  const now = nowIso()
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "tc@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena A", code: "TCA", isActive: true },
    { id: WS_B, name: "Faena B", code: "TCB", isActive: true },
  ])
  await inMemoryDb.insert(schema.workerCapabilities).values({ id: CAP_ID, code: "conductor", name: "Conductores", isActive: true })
  await inMemoryDb.insert(schema.workerPositions).values({
    id: POSITION_ID, code: "CONDUCTOR", name: "Conductor", normalizedKey: "conductor", isActive: true, needsReview: false, isSystem: false,
  })
  await inMemoryDb.insert(schema.workerPositionCapabilities).values({ positionId: POSITION_ID, capabilityId: CAP_ID })
  await inMemoryDb.insert(schema.workers).values([
    ...DRIVERS.map((id) => ({
      id, rut: `rut-${id}`, firstName: `Nombre ${id}`, lastName: "Conductor", positionId: POSITION_ID, worksiteId: WS, isActive: true, createdAt: now,
    })),
    { id: "x01", rut: "rut-x01", firstName: "Nombre x01", lastName: "Administrativo", worksiteId: WS, isActive: true, createdAt: now },
    { id: "b01", rut: "rut-b01", firstName: "Nombre b01", lastName: "Otra faena", worksiteId: WS_B, isActive: true, createdAt: now },
  ])
  for (const [id, code] of [[CAT_COV, "PDT-TC-COV"], [CAT_QTY, "PDT-TC-QTY"]] as const) {
    await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id, code, status: "active", currentRevision: 1, createdAt: now, updatedAt: now })
    await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
      id: `${id}-r1`, catalogActivityId: id, revision: 1, title: `Actividad ${code}`, description: "Prueba", executionGuidance: "Prueba", createdAt: now,
    })
  }
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpFulfillmentEventTargets)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpTriggerEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpObligations)
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteParams)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.operationalActivityEvents)
  await inMemoryDb.delete(schema.preventionCourseAttendees)
  await inMemoryDb.delete(schema.preventionCourseSessions)
  await inMemoryDb.delete(schema.preventionTrainingOccurrenceEvidence)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
})

/* ── Siembra del programa ────────────────────────────────────────────── */

async function seedProgram(options: { coverage?: boolean; quantity?: boolean } = {}) {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM, version: 1, year: YEAR, title: `PDTP ${YEAR}`, status: "active", appliesToAllWorksites: true,
    elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
    complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    activatedAt: `${YEAR}-01-02T12:00:00.000Z`, createdAt: now, updatedAt: now,
  })
  if (options.coverage !== false) {
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: A_COV, programId: PROGRAM, n: 10, activity: "Capacitar al 90 % de los conductores en manejo defensivo", program: "Prevención PDTP",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", subjectSource: "trabajadores_capacidad", subjectCapabilityCodes: ["conductor"],
      targetValue: 90, targetUnit: "%", evidenceRequirement: "Registro verificable", sourceSheetRow: 10,
      catalogActivityId: CAT_COV, catalogRevision: 1, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `cfg-${A_COV}`, activityId: A_COV, destinationConnectorKey: "training", accreditationMode: "instrument", createdAt: now, updatedAt: now,
    })
    // Planificada en junio: el aporte formal sólo existe en los meses planificados.
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
      id: `sch-${A_COV}`, activityId: A_COV, year: YEAR, month: 6, week: 1, plannedQuantity: 1, sourceColumn: "test",
    })
  }
  if (options.quantity) {
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: A_QTY, programId: PROGRAM, n: 11, activity: "Realizar sesiones de capacitación", program: "Prevención PDTP",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
      indicatorMode: "planned_vs_completed", evidenceRequirement: "Registro verificable", sourceSheetRow: 11,
      catalogActivityId: CAT_QTY, catalogRevision: 1, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `cfg-${A_QTY}`, activityId: A_QTY, destinationConnectorKey: "training", accreditationMode: "instrument", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
      id: `sch-${A_QTY}`, activityId: A_QTY, year: YEAR, month: 6, week: 1, plannedQuantity: 2, sourceColumn: "test",
    })
  }
}

/** Vincula el curso (instrumento) a la actividad: compatibilidad `linked` + vínculo abierto. */
async function linkCourse(courseId: string, activityId: string, catalogActivityId: string, options: { worksiteId?: string | null } = {}) {
  const now = nowIso()
  const bindingId = `binding-${courseId}-${catalogActivityId}`
  await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
    id: bindingId, sourceType: "capacitacion_ocurrencia", sourceId: courseId, eventType: "close", catalogActivityId,
    isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.pdtpActivityInstrumentLinks).values({
    id: `link-${bindingId}`, programId: PROGRAM, activityId, bindingId, worksiteId: options.worksiteId ?? null,
    validFrom: `${YEAR}-01-01`, origin: "manual", createdAt: now,
  })
  return bindingId
}

async function newCourse(title = "Manejo defensivo") {
  return createTrainingCourse({ title, audience: "Conductores", year: YEAR, active: true }, access())
}

function addSession(courseId: string | null, workerIds: readonly string[], startsOn: string, extra: Record<string, unknown> = {}) {
  return createCourseSession({
    ...base, worksiteId: WS, kind: "especifica", title: "Manejo defensivo", startsOn,
    ...(courseId ? { trainingCatalogItemId: courseId } : {}),
    attendees: workerIds.map((workerId) => ({ workerId, evaluationResult: "aprobado" })),
    ...extra,
  }, access())
}

/** El escenario del plan: curso vinculado, 20 elegibles, dos sesiones. */
async function seedScenario(first: readonly string[], second: readonly string[]) {
  await seedProgram()
  const course = await newCourse()
  await linkCourse(course.id, A_COV, CAT_COV)
  const s1 = await addSession(course.id, first, "2026-03-10")
  const s2 = await addSession(course.id, second, "2026-05-12")
  return { course, s1: s1.id, s2: s2.id }
}

const explain = (overrides: Record<string, unknown> = {}, who = access()) =>
  explainPdtpActivityCalculation({ activityId: A_COV, worksiteId: WS, month: 6, ...overrides }, who)

async function coverageExecutions() {
  return inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_COV))
}

/* ── Curso de usuario y siembra anual ────────────────────────────────── */

describe("curso creado en Capacitación", () => {
  it("nace como ítem de usuario con código CUR-### dentro de la versión del año y con auditoría", async () => {
    const first = await newCourse("Manejo defensivo")
    const second = await newCourse("Conducción en ripio")
    expect([first.code, second.code]).toEqual(["CUR-001", "CUR-002"])

    const [row] = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(eq(schema.preventionTrainingCatalogItems.id, first.id))
    expect(row).toMatchObject({
      origin: "user", createdByUserId: USER_ID, itemType: "course", isActive: true, scheduleJson: [], pdtpActivityNumbers: [],
      catalogVersion: trainingCatalogVersionForYear(YEAR), audience: "Conductores",
    })
    const audit = await inMemoryDb.select().from(schema.auditLog).where(and(
      eq(schema.auditLog.entityType, "prevention_training_course"), eq(schema.auditLog.entityId, first.id),
    ))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ action: "create", userId: USER_ID, entityCode: "CUR-001" })
  })

  it("rechaza un nombre repetido en el año, un año sin catálogo y a quien no puede registrar", async () => {
    await newCourse("Manejo defensivo")
    await expect(newCourse("  manejo DEFENSIVO ")).rejects.toThrow(/Ya existe un curso con ese nombre/)
    await expect(createTrainingCourse({ title: "Otro curso", audience: "Todos", year: 2031, active: true }, access())).rejects.toThrow(/catálogo de capacitación/)
    await expect(createTrainingCourse({ title: "Otro curso", audience: "Todos", year: YEAR, active: true }, access(ALL, ["prevention:training:view"]))).rejects.toThrow(/fuera de alcance/)
    await expect(createTrainingCourse({ title: "Otro curso", audience: "Todos", year: YEAR, active: true }, access({ mode: "none", ids: [] }))).rejects.toThrow(/fuera de alcance/)
    await expect(createTrainingCourse({ title: "ab", audience: "Todos", year: YEAR, active: true }, access())).rejects.toThrow()
  })

  it("la siembra anual no toca un curso de usuario ni le agrega ocurrencias", async () => {
    const course = await newCourse("Manejo defensivo")
    await setTrainingCourseActive({ id: course.id, active: false }, access())
    const before = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(eq(schema.preventionTrainingCatalogItems.id, course.id))

    await ensurePreventionTrainingCatalogTx(inMemoryDb as never, YEAR)
    await ensurePreventionTrainingOccurrencesForWorksiteTx(inMemoryDb as never, WS, YEAR)
    await ensurePreventionTrainingCatalogTx(inMemoryDb as never, YEAR)

    const after = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(eq(schema.preventionTrainingCatalogItems.id, course.id))
    expect(after).toEqual(before)
    expect(after[0]).toMatchObject({ origin: "user", isActive: false, code: "CUR-001" })
    const occurrences = await inMemoryDb.select().from(schema.preventionTrainingOccurrences).where(eq(schema.preventionTrainingOccurrences.catalogItemId, course.id))
    expect(occurrences).toEqual([])
    // El catálogo predefinido sí se sembró, con origen `catalog`.
    const seeded = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(like(schema.preventionTrainingCatalogItems.code, "CAP-%"))
    expect(seeded.length).toBeGreaterThan(5)
    expect(new Set(seeded.map((row) => row.origin))).toEqual(new Set(["catalog"]))
  })

  it("activa y desactiva sólo cursos de usuario, con auditoría; el programa anual no se toca", async () => {
    const course = await newCourse()
    expect(await setTrainingCourseActive({ id: course.id, active: false }, access())).toEqual({ changed: true })
    expect(await setTrainingCourseActive({ id: course.id, active: false }, access())).toEqual({ changed: false })
    await expect(addSession(course.id, ids(1, 2), "2026-03-10")).rejects.toThrow(/inactivo/)
    expect(await setTrainingCourseActive({ id: course.id, active: true }, access())).toEqual({ changed: true })

    await ensurePreventionTrainingCatalogTx(inMemoryDb as never, YEAR)
    const [cap] = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(eq(schema.preventionTrainingCatalogItems.code, "CAP-01"))
    await expect(setTrainingCourseActive({ id: cap!.id, active: false }, access())).rejects.toThrow(/programa anual/)
    const audit = await inMemoryDb.select().from(schema.auditLog).where(and(
      eq(schema.auditLog.entityType, "prevention_training_course"), eq(schema.auditLog.entityId, course.id), eq(schema.auditLog.action, "update"),
    ))
    expect(audit).toHaveLength(2)
  })

  it("lista con conteo de sesiones y de vínculos abiertos, paginada y con búsqueda", async () => {
    await seedProgram()
    const course = await newCourse("Manejo defensivo")
    await newCourse("Conducción en ripio")
    await linkCourse(course.id, A_COV, CAT_COV)
    await addSession(course.id, ids(1, 3), "2026-03-10")
    await addSession(course.id, ids(4, 5), "2026-03-11")
    const annulled = await addSession(course.id, ids(6, 7), "2026-03-12")
    await annulCourseSessionRecord({ sessionId: annulled.id, reason: "Se registró por error la nómina" }, access())

    const page = await listTrainingCourses({ year: YEAR, pageSize: 1 }, access())
    expect(page.items).toHaveLength(1)
    expect(page.hasMore).toBe(true)
    const all = await listTrainingCourses({ year: YEAR, pageSize: 50 }, access())
    const row = all.items.find((item) => item.id === course.id)!
    expect(row).toMatchObject({ code: "CUR-001", origin: "user", isActive: true, sessionCount: 2, linkCount: 1 })
    // Los creados en la plataforma van primero y el programa anual sigue listado.
    expect(all.items.slice(0, 2).every((item) => item.origin === "user")).toBe(true)
    const found = await listTrainingCourses({ year: YEAR, query: "ripio" }, access())
    expect(found.items.map((item) => item.code)).toEqual(["CUR-002"])
    await expect(listTrainingCourses({ year: YEAR }, access(ALL, []))).rejects.toThrow(/fuera de alcance/)
  })
})

/* ── Caso 6: 90 % de los conductores ─────────────────────────────────── */

describe("caso 6: capacitar al 90 % de los conductores", () => {
  it("20 elegibles, sesiones de 12 y 8 con 2 repetidos: 18 personas, 90 %, meta cumplida, 2 pendientes", async () => {
    await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 18)])

    // Una ejecución por persona y sesión: 20 asistencias, 18 personas distintas.
    const rows = await coverageExecutions()
    expect(rows).toHaveLength(20)
    expect(new Set(rows.map((row) => row.subjectKey)).size).toBe(18)
    expect(rows.every((row) => row.status === "approved" && row.origin === "integration" && row.sourceType === "capacitacion_sesion")).toBe(true)

    const calc = await explain()
    expect(calc).toMatchObject({
      activityId: A_COV, worksiteId: WS, year: YEAR, counting: "distinct_subjects", indicatorMode: "coverage",
      numerator: 18, denominator: 20, threshold: 18, realPercent: 90, targetPercent: 90, met: true,
      periodStart: "2026-01-01", periodEnd: "2026-06-30", pendingSubjectCount: 2, emptyReason: null,
    })
    expect(calc.summary).toBe("18 de 20 conductores capacitados · Meta alcanzada · 2 pendientes")
    expect(calc.formal).toEqual({ planned: 20, executed: 20 })
    expect(calc.pendingSubjects?.map((subject) => subject.subjectKey).sort()).toEqual([pdtpWorkerSubjectKey("d19"), pdtpWorkerSubjectKey("d20")])
    expect(calc.records.filter((record) => record.status === "accepted")).toHaveLength(18)
    expect(calc.records.filter((record) => record.status === "duplicate")).toHaveLength(2)
    expect(calc.records.find((record) => record.status === "duplicate")?.reason).toMatch(/Repetido/)
    expect(calc.records.find((record) => record.status === "accepted")?.subjectLabel).toMatch(/Nombre d\d\d/)
    expect(calc.records.every((record) => record.href?.startsWith("/prevencion/capacitacion?vista=cursos&curso="))).toBe(true)
  })

  it("con 17 personas son 85 %: la meta queda pendiente y no aporta al cumplimiento formal", async () => {
    await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 17)])
    const calc = await explain()
    expect(calc).toMatchObject({ numerator: 17, denominator: 20, threshold: 18, realPercent: 85, met: false, pendingSubjectCount: 3 })
    expect(calc.summary).toBe("17 de 20 conductores capacitados · Meta pendiente · 3 pendientes")
    expect(calc.formal).toEqual({ planned: 20, executed: 0 })
  })

  it("sin permiso para ver a las personas, el cálculo trae el conteo y no los nombres", async () => {
    await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 18)])
    const calc = await explain({}, access(ALL, ["prevention:pdtp:view"]))
    expect(calc.pendingSubjects).toBeNull()
    expect(calc.pendingSubjectCount).toBe(2)
    expect(calc.records.every((record) => record.subjectLabel === null && record.href === null)).toBe(true)
    expect(calc.summary).toContain("2 pendientes")
  })

  it("respeta el alcance: una faena fuera del alcance o sin permiso para ver el PDTP no se explica", async () => {
    await seedScenario(ids(1, 12), ids(13, 18))
    await expect(explain({}, access(only(WS_B)))).rejects.toThrow(/fuera de tu alcance/)
    await expect(explain({}, access(ALL, ["prevention:training:view"]))).rejects.toThrow(/fuera de tu alcance/)
    await expect(explainPdtpActivityCalculation({ activityId: "no-existe", worksiteId: WS }, access())).rejects.toThrow(/fuera de tu alcance/)
    // Sin indicar faena se explican las del alcance.
    const scoped = await explainPdtpActivityCalculation({ activityId: A_COV, month: 6 }, access(only(WS)))
    expect(scoped.worksiteId).toBe(WS)
    expect(scoped.numerator).toBe(18)
  })

  it("«Ver cálculo» y el indicador de cumplimiento dicen lo mismo (paridad), con y sin meta cumplida", async () => {
    for (const [second, executed] of [[ids(13, 18), 20], [ids(13, 17), 0]] as const) {
      await beforeEachReset()
      await seedScenario(ids(1, 12), [...ids(11, 12), ...second])
      const indicators = await getPdtpComplianceIndicators(PROGRAM, WS)
      const june = indicators!.monthly[5]!
      expect(june).toMatchObject({ planned: 20, executed })
      // Los meses sin planificación no aportan nada, aunque ya haya personas.
      expect(indicators!.monthly[2]).toMatchObject({ planned: 0, executed: 0 })
      const calc = await explain()
      const upToJune = indicators!.monthly.slice(0, 6).reduce((total, month) => ({ planned: total.planned + month.planned, executed: total.executed + month.executed }), { planned: 0, executed: 0 })
      expect(calc.formal).toEqual(upToJune)
    }
  })

  it("las personas que ya no están en el padrón no cuentan ni en el numerador ni en el denominador", async () => {
    await seedScenario(ids(1, 12), ids(13, 18))
    await inMemoryDb.update(schema.workers).set({ isActive: false }).where(eq(schema.workers.id, "d01"))
    try {
      const calc = await explain()
      expect(calc).toMatchObject({ numerator: 17, denominator: 19, threshold: 18, met: false })
      const outside = calc.records.find((record) => record.reason?.startsWith("Fuera de la población"))
      expect(outside?.status).toBe("rejected")
    } finally {
      await inMemoryDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, "d01"))
    }
  })

  it("distingue por qué no hay números: faltan datos, no aplica, sin casos y vencida", async () => {
    await seedProgram()
    // Vencida: junio ya pasó, hay padrón y nadie registrado.
    expect(await explain()).toMatchObject({ numerator: 0, denominator: 20, emptyReason: "overdue", met: false, records: [] })
    // Sin casos: aún no llega el mes planificado.
    expect(await explain({ month: 3 })).toMatchObject({ emptyReason: "no_cases", formal: { planned: 0, executed: 0 } })
    // Faltan datos: la capacidad no clasifica a nadie.
    await inMemoryDb.update(schema.pdtpActivities).set({ subjectCapabilityCodes: ["sin_clasificar"] }).where(eq(schema.pdtpActivities.id, A_COV))
    const missing = await explain()
    expect(missing).toMatchObject({ emptyReason: "missing_data", denominator: null, threshold: null, met: null, realPercent: null })
    expect(missing.summary).toMatch(/Sin población definida/)
    // No aplica: la actividad está excluida de la faena.
    await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
      id: "excl-tc", activityId: A_COV, worksiteId: WS, reason: "La faena no tiene conductores", createdAt: nowIso(),
    })
    expect(await explain()).toMatchObject({ emptyReason: "not_applicable", numerator: 0, formal: null })
  })

  it("una asistencia que no cuenta se explica: reprobó, no asistió o está fuera de la nómina de la faena", async () => {
    await seedProgram()
    const course = await newCourse()
    await linkCourse(course.id, A_COV, CAT_COV)
    await createCourseSession({
      ...base, worksiteId: WS, kind: "especifica", title: "Manejo defensivo", startsOn: "2026-03-10", trainingCatalogItemId: course.id,
      attendees: [
        { workerId: "d01", evaluationResult: "aprobado" },
        { workerId: "d02", evaluationResult: "reprobado" },
        { workerId: "d03", attended: false },
      ],
    }, access())
    const calc = await explain()
    expect(calc.numerator).toBe(1)
    const byReason = (pattern: RegExp) => calc.records.find((record) => pattern.test(record.reason ?? ""))
    expect(byReason(/Reprobó/)).toMatchObject({ status: "rejected" })
    expect(byReason(/No asistió/)).toMatchObject({ status: "rejected" })
    expect(calc.records.filter((record) => record.status === "accepted")).toHaveLength(1)
  })
})

/* ── Padrón nominal y meta ───────────────────────────────────────────── */

describe("padrón nominal y meta de la cobertura por personas", () => {
  it("resuelve quiénes son: por capacidad y por dotación; las fuentes de conteo no tienen padrón nominal", async () => {
    const byCapability = await resolvePdtpNominalRoster({ subjectSource: "trabajadores_capacidad", capabilityCodes: ["conductor"], worksiteId: WS, asOf: "2026-06-30" })
    expect(byCapability.status).toBe("resolved")
    expect(byCapability.members).toHaveLength(20)
    expect(byCapability.members[0]).toEqual({ subjectKey: pdtpWorkerSubjectKey(byCapability.members[0]!.workerId), workerId: expect.any(String), label: expect.stringMatching(/^Nombre d\d\d Conductor$/) })
    const byHeadcount = await resolvePdtpNominalRoster({ subjectSource: "dotacion", worksiteId: WS })
    expect(byHeadcount.members).toHaveLength(21)
    expect(byHeadcount.members.some((member) => member.workerId === "b01")).toBe(false)
    expect(await resolvePdtpNominalRoster({ subjectSource: "dotacion", worksiteId: "ws-vacia" })).toEqual({ status: "pending_classification", members: [] })
    expect(await resolvePdtpNominalRoster({ subjectSource: "extintores", worksiteId: WS })).toEqual({ status: "not_nominal", members: [] })
    expect(await resolvePdtpNominalRoster({ subjectSource: "trabajadores_capacidad", capabilityCodes: [], worksiteId: WS })).toMatchObject({ status: "not_configured", members: [] })
  })

  it("la meta de la faena manda sobre la de la actividad; sin ninguna se exige toda la población", async () => {
    await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 17)]) // 17 personas
    expect((await explain()).met).toBe(false) // meta de la actividad: 90 % = 18 personas
    await inMemoryDb.insert(schema.pdtpActivityWorksiteParams).values({ id: "par-tc", activityId: A_COV, worksiteId: WS, targetCoveragePercent: 80 })
    expect(await explain()).toMatchObject({ targetPercent: 80, threshold: 16, met: true })
    expect((await getPdtpComplianceIndicators(PROGRAM, WS))!.monthly[5]).toMatchObject({ planned: 20, executed: 20 })

    await inMemoryDb.delete(schema.pdtpActivityWorksiteParams)
    await inMemoryDb.update(schema.pdtpActivities).set({ targetValue: null }).where(eq(schema.pdtpActivities.id, A_COV))
    expect(await explain()).toMatchObject({ targetPercent: null, threshold: 20, met: false })
  })

  it("un registro sin persona no cuenta: la cobertura por personas no suma cantidades", async () => {
    await seedScenario(ids(1, 12), ids(13, 14)) // 14 personas
    const now = nowIso()
    // Una carga manual aprobada de 20 en la semana planificada, sin persona.
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "exec-tc-manual", activityId: A_COV, worksiteId: WS, year: YEAR, month: 6, week: 1, executedQuantity: 20,
      status: "approved", executedByUserId: USER_ID, createdAt: now, updatedAt: now,
    })
    expect(await explain()).toMatchObject({ numerator: 14, met: false })
    expect((await getPdtpComplianceIndicators(PROGRAM, WS))!.monthly[5]).toMatchObject({ planned: 20, executed: 0 })
  })

  it("el acumulado es del año: una persona capacitada en marzo sigue contando en junio y no antes de su sesión", async () => {
    await seedScenario(ids(1, 17), ids(18, 18))
    // Diecisiete personas en marzo y la persona 18 en mayo.
    expect(await explain({ month: 6 })).toMatchObject({ numerator: 18, met: true })
    expect(await explain({ month: 2 })).toMatchObject({ numerator: 0, met: false, periodEnd: "2026-02-28" })
    expect(await explain({ month: 3 })).toMatchObject({ numerator: 17, met: false, periodEnd: "2026-03-31" })
    expect(await explain({ month: 5 })).toMatchObject({ numerator: 18, met: true })
  })
})

/* ── Caso 7: anulaciones ─────────────────────────────────────────────── */

describe("caso 7: anular asistencias y sesiones", () => {
  const REASON = "La persona no estuvo en la sala"

  it("anular una asistencia repetida conserva a la persona; anular la única descuenta una vez", async () => {
    const { s1 } = await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 18)])
    expect((await explain()).numerator).toBe(18)

    // d11 asistió a las dos sesiones: anular la primera deja la segunda.
    expect(await annulCourseAttendee({ sessionId: s1, workerId: "d11", reason: REASON }, access())).toEqual({ changed: true })
    const afterRepeated = await explain()
    expect(afterRepeated).toMatchObject({ numerator: 18, met: true, pendingSubjectCount: 2 })
    const revoked = afterRepeated.records.filter((record) => record.status === "revoked")
    expect(revoked).toHaveLength(1)
    expect(revoked[0]!.reason).toContain(REASON)
    // Sólo se revocó ese hecho: 19 asistencias siguen aprobadas.
    const executions = await coverageExecutions()
    expect(executions.filter((row) => row.status === "approved")).toHaveLength(19)
    expect(executions.find((row) => row.sourceId?.endsWith(`${s1}:d11`))).toMatchObject({ status: "draft" })

    // d01 sólo asistió a la primera: anularla la descuenta, una sola vez.
    await annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access())
    const afterUnique = await explain()
    expect(afterUnique).toMatchObject({ numerator: 17, met: false, realPercent: 85, pendingSubjectCount: 3 })
    expect(afterUnique.formal).toEqual({ planned: 20, executed: 0 })
    // Repetir la anulación no descuenta de nuevo.
    expect(await annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access())).toEqual({ changed: false })
    expect((await explain()).numerator).toBe(17)
  })

  it("la fila de la asistencia anulada se conserva, con su motivo y la auditoría del estado anterior", async () => {
    const { s1 } = await seedScenario(ids(1, 3), ids(4, 5))
    await annulCourseAttendee({ sessionId: s1, workerId: "d02", reason: REASON }, access())
    const [attendee] = await inMemoryDb.select().from(schema.preventionCourseAttendees).where(and(
      eq(schema.preventionCourseAttendees.sessionId, s1), eq(schema.preventionCourseAttendees.workerId, "d02"),
    ))
    expect(attendee).toMatchObject({ attended: false, minutes: null })
    expect(attendee!.evaluationNote).toBe(`Asistencia anulada: ${REASON}`)
    const audit = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, attendee!.id))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ action: "cancel", entityType: "prevention_course_attendance", reason: REASON })
    expect(JSON.parse(String(audit[0]!.oldState))).toMatchObject({ attended: true, minutes: 120, workerId: "d02" })
  })

  it("exige motivo de 10 caracteres, permiso y alcance, y una sesión cerrada", async () => {
    const { s1 } = await seedScenario(ids(1, 3), ids(4, 5))
    await expect(annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: "corto" }, access())).rejects.toThrow()
    await expect(annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access(only(WS_B)))).rejects.toThrow(/fuera de alcance/)
    await expect(annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access(ALL, ["prevention:training:view"]))).rejects.toThrow(/fuera de alcance/)
    await expect(annulCourseAttendee({ sessionId: s1, workerId: "d20", reason: REASON }, access())).rejects.toThrow(/fuera de alcance/)
    await annulCourseSessionRecord({ sessionId: s1, reason: "La sesión se duplicó por error" }, access())
    await expect(annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access())).rejects.toThrow(/sesión cerrada/)
    expect((await inMemoryDb.select().from(schema.preventionCourseAttendees).where(eq(schema.preventionCourseAttendees.workerId, "d01")))[0]!.attended).toBe(true)
  })

  it("anular la sesión revoca lo que aportó: sólo siguen contando las personas de la otra sesión", async () => {
    const { s2 } = await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 18)])
    expect(await annulCourseSessionRecord({ sessionId: s2, reason: "La sesión se registró por error" }, access())).toEqual({ changed: true })
    const calc = await explain()
    expect(calc).toMatchObject({ numerator: 12, met: false, pendingSubjectCount: 8 })
    expect(calc.records.filter((record) => record.status === "revoked")).toHaveLength(8)
    expect(calc.records.filter((record) => record.status === "revoked").every((record) => /sesión se anuló|Anulado/.test(record.reason ?? ""))).toBe(true)
    const executions = await coverageExecutions()
    expect(executions.filter((row) => row.status === "approved")).toHaveLength(12)
    const [session] = await inMemoryDb.select().from(schema.preventionCourseSessions).where(eq(schema.preventionCourseSessions.id, s2))
    expect(session!.status).toBe("anulada")
    // Repetirlo no cambia nada.
    expect(await annulCourseSessionRecord({ sessionId: s2, reason: "La sesión se registró por error" }, access())).toEqual({ changed: false })
  })
})

/* ── La unidad de las actividades que cuentan sesiones ───────────────── */

describe("sesiones y ocurrencias como unidad", () => {
  async function unitExecutions() {
    return inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_QTY))
  }

  it("una sesión de un curso vinculado vale una unidad y una persona no suma cantidad a la actividad por unidad", async () => {
    await seedProgram({ coverage: false, quantity: true })
    const course = await newCourse()
    await linkCourse(course.id, A_QTY, CAT_QTY)
    const first = await addSession(course.id, ids(1, 10), "2026-06-02")
    const second = await addSession(course.id, ids(11, 12), "2026-06-09")

    const units = await unitExecutions()
    // Dos sesiones, dos unidades: las 12 asistencias no suman cantidad (llevan persona y la actividad cuenta sesiones).
    expect(units).toHaveLength(2)
    expect(units.map((row) => row.sourceId).sort()).toEqual([`sesion:${first.id}`, `sesion:${second.id}`].sort())
    expect(units.every((row) => row.subjectKey === null && row.executedQuantity === 1 && row.status === "approved")).toBe(true)
    const calc = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 6 }, access())
    expect(calc).toMatchObject({ counting: "quantity", indicatorMode: "planned_vs_completed", numerator: 2, denominator: 2, formal: { planned: 2, executed: 2 } })
    expect(calc.summary).toBe("2 de 2 realizadas")
  })

  it("una ocurrencia sigue valiendo una sesión: la sesión que nace de ella no suma una segunda unidad", async () => {
    await seedProgram({ coverage: false, quantity: true })
    await ensurePreventionTrainingCatalogTx(inMemoryDb as never, YEAR)
    await ensurePreventionTrainingOccurrencesForWorksiteTx(inMemoryDb as never, WS, YEAR)
    const [cap] = await inMemoryDb.select().from(schema.preventionTrainingCatalogItems).where(eq(schema.preventionTrainingCatalogItems.code, "CAP-02"))
    await linkCourse(cap!.id, A_QTY, CAT_QTY)
    const [occurrence] = await inMemoryDb.select().from(schema.preventionTrainingOccurrences).where(eq(schema.preventionTrainingOccurrences.catalogItemId, cap!.id))
    await inMemoryDb.insert(schema.preventionTrainingOccurrenceEvidence).values({
      id: "ev-tc", occurrenceId: occurrence!.id, fileName: "acta.pdf", storagePath: "storage/prevention-training-evidence/tc.pdf",
      mimeType: "application/pdf", fileSizeBytes: 10, sha256: "c".repeat(64), state: "active", uploadedByUserId: USER_ID,
    })

    const result = await completeOccurrenceWithCourse({
      ...base, startsOn: "2026-06-02", occurrenceId: occurrence!.id, expectedVersion: occurrence!.version,
      attendees: ids(1, 4).map((workerId) => ({ workerId })),
    }, access())
    expect(result.status).toBe("completed")

    // La sesión hereda el curso de la ocurrencia.
    const [session] = await inMemoryDb.select().from(schema.preventionCourseSessions).where(eq(schema.preventionCourseSessions.id, result.sessionId))
    expect(session).toMatchObject({ trainingOccurrenceId: occurrence!.id, trainingCatalogItemId: cap!.id, status: "cerrada" })

    const units = await unitExecutions()
    expect(units).toHaveLength(1)
    expect(units[0]).toMatchObject({ sourceType: "capacitacion_ocurrencia", sourceId: occurrence!.id, executedQuantity: 1 })
    expect(units.some((row) => row.sourceId?.startsWith("sesion:"))).toBe(false)
  })

  it("rechaza un curso inexistente, inactivo o distinto del de la ocurrencia", async () => {
    await expect(addSession("ptci-no-existe", ids(1, 2), "2026-03-10")).rejects.toThrow(/no existe o está inactivo/)
    await ensurePreventionTrainingCatalogTx(inMemoryDb as never, YEAR)
    await ensurePreventionTrainingOccurrencesForWorksiteTx(inMemoryDb as never, WS, YEAR)
    const [occurrence] = await inMemoryDb.select().from(schema.preventionTrainingOccurrences).limit(1)
    const course = await newCourse()
    await expect(addSession(course.id, ids(1, 2), "2026-03-10", { trainingOccurrenceId: occurrence!.id })).rejects.toThrow(/no corresponde/)
    // Una sesión sin curso sigue siendo válida y no aporta al PDTP por esta vía.
    await expect(addSession(null, ids(1, 2), "2026-03-10")).resolves.toBeTruthy()
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)
  })

  it("sin vínculo, el curso no emite nada; con él, no toca el camino de EPP", async () => {
    await seedProgram()
    const course = await newCourse()
    await addSession(course.id, ids(1, 3), "2026-03-10")
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)
    await linkCourse(course.id, A_COV, CAT_COV)
    const eppSession = await addSession(course.id, ids(1, 2), "2026-03-12", { kind: "epp_art13", durationMinutes: 90 })
    const events = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    // La sesión de EPP sigue acreditando la N°63 por su camino (sourceType `capacitacion`) y, aparte, sus asistencias como del curso.
    expect(events.filter((event) => event.sourceType === "capacitacion_sesion").map((event) => event.sourceId).sort())
      .toEqual([`asistencia:${eppSession.id}:d01`, `asistencia:${eppSession.id}:d02`, `sesion:${eppSession.id}`])
    expect(events.filter((event) => event.sourceType === "capacitacion").length).toBeGreaterThan(0)
  })
})

/* ── Reconciliación: el curso se vincula después de las sesiones ─────── */

describe("reconciliación de un curso vinculado después de dictar sesiones", () => {
  const manager = {
    userId: USER_ID,
    userEmail: "tc@example.test",
    access: { scope: "all" as const, permissions: [...PERMS, "prevention:pdtp:program:manage"] },
  }
  const REASON = "Se vinculó el curso después de dictar las sesiones"
  const linkIdOf = (bindingId: string) => `link-${bindingId}`

  /** Cierra el mes de la faena: ni con permiso se toca. */
  async function closeMonth(month: number) {
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: `closure-tc-${month}`, programId: PROGRAM, worksiteId: WS, year: YEAR, month, status: "closed",
      snapshotJson: {}, digest: "d".repeat(64), closedByUserId: USER_ID, closedAt: nowIso(), closeReason: "Cierre mensual de prueba",
      createdAt: nowIso(), updatedAt: nowIso(),
    })
  }

  it("el proveedor está alineado con el tope de la reconciliación", () => {
    expect(TRAINING_NATIVE_FACT_LIMIT).toBe(PDTP_RECONCILIATION_MAX_ITEMS + 1)
  })

  it("sesión con 3 asistentes de un curso sin vínculo: al vincular, la vista previa trae 3 asistencias, aplicar acredita 3 personas y repetir no duplica", async () => {
    await seedProgram()
    const course = await newCourse()
    await addSession(course.id, ids(1, 3), "2026-03-10")
    // Sin vínculo el conector no escribe nada: no hay nada que reencolar.
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)
    expect(await coverageExecutions()).toHaveLength(0)

    const bindingId = await linkCourse(course.id, A_COV, CAT_COV)
    const linkId = linkIdOf(bindingId)
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.available).toBe(true)
    // La unidad de la sesión no cuenta en una cobertura por personas: no se ofrece.
    expect(preview.native.counts).toEqual({ eligible: 3, closed_period: 0, already_counted: 0, out_of_scope: 0 })
    expect(preview.eligibleTotal).toBe(3)
    expect(preview.canApply).toBe(true)
    // Sin datos personales en lo que se muestra.
    expect(preview.native.sample.map((row) => row.origin)).toEqual(Array(3).fill("Asistencia en sesión del 10-03-2026"))
    expect(JSON.stringify(preview)).not.toMatch(/Nombre d\d\d/)

    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: REASON }, manager)
    expect(result).toMatchObject({ applied: { ledger: 0, native: 3 }, alreadyCounted: 0, skipped: [], before: { executions: 0 }, after: { executions: 3 } })
    const rows = await coverageExecutions()
    expect(rows).toHaveLength(3)
    expect(rows.every((row) => row.status === "approved" && row.sourceType === "capacitacion_sesion" && row.subjectKey?.startsWith("worker:"))).toBe(true)
    expect((await explain()).numerator).toBe(3)

    // Repetir no duplica ni acredita dos veces: los hechos ya están en el libro con el vínculo,
    // así que dejan de ser candidatos y se omiten (nada nuevo se escribe).
    const again = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: REASON }, manager)
    expect(again.applied).toEqual({ ledger: 0, native: 0 })
    expect(again.skipped).toHaveLength(3)
    expect(again.after.executions).toBe(3)
    expect(await coverageExecutions()).toHaveLength(3)
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(3)
    const afterPreview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(afterPreview.eligibleTotal).toBe(0)
    expect((await explain()).numerator).toBe(3)
  })

  it("una sesión en un mes con cierre vigente queda en período cerrado y no se toca; la de un mes abierto sí se cuenta", async () => {
    await seedProgram()
    const course = await newCourse()
    await addSession(course.id, ids(1, 3), "2026-03-10")
    await addSession(course.id, ids(4, 5), "2026-05-12")
    await closeMonth(3)
    const bindingId = await linkCourse(course.id, A_COV, CAT_COV)
    const linkId = linkIdOf(bindingId)

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.counts).toEqual({ eligible: 2, closed_period: 3, already_counted: 0, out_of_scope: 0 })
    // Se pide todo, incluso lo cerrado: lo cerrado se omite con su motivo.
    const closedKeys = preview.native.sample.filter((row) => row.status === "closed_period").map((row) => row.key)
    expect(closedKeys).toHaveLength(3)
    const result = await applyPdtpLinkReconciliation({
      linkId, nativeFactKeys: [...preview.native.eligibleFactKeys, ...closedKeys], reason: REASON,
    }, manager)
    expect(result.applied.native).toBe(2)
    expect(result.skipped).toHaveLength(3)
    expect(result.skipped.every((skip) => skip.kind === "native" && /cerrado/.test(skip.reason))).toBe(true)
    expect(await coverageExecutions()).toHaveLength(2)
    expect((await explain()).numerator).toBe(2)
  })

  it("no lista asistencias anuladas, reprobadas ni ausentes, ni a quien dejó la faena", async () => {
    await seedProgram()
    const course = await newCourse()
    const session = await createCourseSession({
      ...base, worksiteId: WS, kind: "especifica", title: "Manejo defensivo", startsOn: "2026-03-10", trainingCatalogItemId: course.id,
      attendees: [
        { workerId: "d01", evaluationResult: "aprobado" },
        { workerId: "d02", evaluationResult: "reprobado" },
        { workerId: "d03", attended: false },
        { workerId: "d04", evaluationResult: "aprobado" },
        { workerId: "d05", evaluationResult: "aprobado" },
      ],
    }, access())
    await annulCourseAttendee({ sessionId: session.id, workerId: "d04", reason: "La persona no estuvo en la sala" }, access())
    await inMemoryDb.update(schema.workers).set({ worksiteId: WS_B }).where(eq(schema.workers.id, "d05"))
    try {
      const bindingId = await linkCourse(course.id, A_COV, CAT_COV)
      const preview = await previewPdtpLinkReconciliation({ linkId: linkIdOf(bindingId) }, manager)
      expect(preview.native.eligibleFactKeys).toEqual([`asistencia:${session.id}:d01`])
    } finally {
      await inMemoryDb.update(schema.workers).set({ worksiteId: WS }).where(eq(schema.workers.id, "d05"))
    }
  })

  it("una actividad por unidad recibe la unidad de la sesión (no las asistencias) con la clave de la emisión normal", async () => {
    await seedProgram({ coverage: false, quantity: true })
    const course = await newCourse()
    const session = await addSession(course.id, ids(1, 3), "2026-06-02")
    const bindingId = await linkCourse(course.id, A_QTY, CAT_QTY)
    const linkId = linkIdOf(bindingId)

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.eligibleFactKeys).toEqual([`sesion:${session.id}`])
    expect(preview.native.sample[0]!.origin).toBe("Sesión del 02-06-2026")
    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: REASON }, manager)
    expect(result.applied.native).toBe(1)
    const [unit] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_QTY))
    expect(unit).toMatchObject({
      sourceType: "capacitacion_sesion", sourceId: `sesion:${session.id}`, subjectKey: null, executedQuantity: 1, status: "approved",
      idempotencyKey: `pdtp-accredit:${A_QTY}:${WS}:capacitacion_sesion:sesion:${session.id}`,
    })
  })

  it("lo que ya se emitió al cerrar la sesión (curso vinculado antes) no se ofrece de nuevo", async () => {
    await seedProgram()
    const course = await newCourse()
    const bindingId = await linkCourse(course.id, A_COV, CAT_COV)
    await addSession(course.id, ids(1, 3), "2026-03-10")
    expect(await coverageExecutions()).toHaveLength(3)
    const preview = await previewPdtpLinkReconciliation({ linkId: linkIdOf(bindingId) }, manager)
    expect(preview.eligibleTotal).toBe(0)
    expect(preview.native.counts).toEqual({ eligible: 0, closed_period: 0, already_counted: 0, out_of_scope: 0 })
  })
})

/** Entre iteraciones de un mismo `it`: vuelve al estado limpio de `beforeEach`. */
async function beforeEachReset() {
  await inMemoryDb.delete(schema.pdtpFulfillmentEventTargets)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.preventionCourseAttendees)
  await inMemoryDb.delete(schema.preventionCourseSessions)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
}
