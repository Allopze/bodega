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
// Simula que el procesamiento posterior al commit falla (el motor no responde): lo pendiente en el libro lo reintenta el reconciliador.
const failures = vi.hoisted(() => ({ emit: false, revoke: false }))
vi.mock("@/lib/services/pdtp/fulfillment", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/pdtp/fulfillment")>()
  return {
    ...actual,
    recordPdtpFulfillmentEvent: vi.fn(async (...args: Parameters<typeof actual.recordPdtpFulfillmentEvent>) =>
      failures.emit ? null : actual.recordPdtpFulfillmentEvent(...args)),
    recordPdtpFulfillmentRevocation: vi.fn(async (...args: Parameters<typeof actual.recordPdtpFulfillmentRevocation>) =>
      failures.revoke ? undefined : actual.recordPdtpFulfillmentRevocation(...args)),
  }
})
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
const { reconcilePdtpFulfillmentEvents } = await import("@/lib/services/pdtp/fulfillment")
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

/** Adelanta el reloj simulado: el libro ordena por instante, y con el reloj fijo un hecho y su revocación empatarían. */
const tick = (ms = 60_000) => { vi.setSystemTime(Date.now() + ms) }

beforeEach(async () => {
  vi.setSystemTime(new Date("2026-09-15T15:00:00Z"))
  failures.emit = false
  failures.revoke = false
  await inMemoryDb.delete(schema.sstResponses)
  await inMemoryDb.delete(schema.sstEvaluations)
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
      const outside = calc.records.find((record) => record.reason?.includes("no está en la población que mide esta actividad"))
      expect(outside?.status).toBe("rejected")
    } finally {
      await inMemoryDb.update(schema.workers).set({ isActive: true }).where(eq(schema.workers.id, "d01"))
    }
  })

  it("distingue por qué no hay números: faltan datos, no aplica, sin registros todavía y vencida", async () => {
    await seedProgram()
    // Vencida: junio ya pasó, hay padrón y nadie registrado.
    const overdue = await explain()
    expect(overdue).toMatchObject({ numerator: 0, denominator: 20, threshold: 18, emptyReason: "overdue", met: false, records: [] })
    expect(overdue.summary).toBe("0 de 20 conductores capacitados · Meta: 18 (90 %) · Todavía no hay registros en el período")
    // Sin registros todavía: aún no llega el mes planificado; la población existe, así que no faltan datos.
    const early = await explain({ month: 3 })
    expect(early).toMatchObject({ emptyReason: null, denominator: 20, formal: { planned: 0, executed: 0 } })
    expect(early.summary).toBe("0 de 20 conductores capacitados · Meta: 18 (90 %) · Todavía no hay registros en el período")
    // Faltan datos: la capacidad configurada no clasifica a nadie en la faena.
    await inMemoryDb.update(schema.pdtpActivities).set({ subjectCapabilityCodes: ["sin_clasificar"] }).where(eq(schema.pdtpActivities.id, A_COV))
    const missing = await explain()
    expect(missing).toMatchObject({ emptyReason: "missing_data", denominator: null, threshold: null, met: null, realPercent: null })
    expect(missing.summary).toBe("Nadie en la faena tiene las capacidades configuradas: asígnala a los cargos para definir la población.")
    // Una fuente que sólo cuenta (extintores, GES, equipos) no identifica personas: tampoco hay a quién medir, y se dice distinto.
    await inMemoryDb.update(schema.pdtpActivities).set({ subjectSource: "extintores", subjectCapabilityCodes: null }).where(eq(schema.pdtpActivities.id, A_COV))
    expect((await explain()).summary).toBe("La población de esta actividad no identifica personas: no se puede medir por personas distintas.")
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

/* ── «Ver cálculo»: cero que se explica y registro que dice de dónde viene ── */

describe("«Ver cálculo»: explicaciones claras", () => {
  it("un programa que todavía no está activo se dice, y no es «faltan datos» ni «vencida»", async () => {
    await seedProgram()
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    const calc = await explain()
    // Un programa que no está activo no se evalúa: sin veredicto de meta (ni «no alcanzada»).
    expect(calc).toMatchObject({ numerator: 0, denominator: 20, threshold: 18, emptyReason: null, met: null })
    expect(calc.summary).toBe("0 de 20 conductores capacitados · Meta: 18 (90 %) · El programa todavía no está activo")
    // Cerrado: otra frase.
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "closed" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    expect((await explain()).summary).toBe("0 de 20 conductores capacitados · Meta: 18 (90 %) · El programa ya no está activo")
  })

  it("varias faenas: las que no tienen a nadie con la capacidad no vuelven mudo el resultado; se nombran", async () => {
    await seedProgram()
    const calc = await explainPdtpActivityCalculation({ activityId: A_COV, month: 6 }, access())
    expect(calc).toMatchObject({ worksiteId: null, numerator: 0, denominator: 20, threshold: 18, emptyReason: "overdue" })
    expect(calc.summary).toBe("0 de 20 conductores capacitados · Meta: 18 (90 %) · Todavía no hay registros en el período · Sin conductores en 1 faena")
    expect(calc.pendingSubjectCount).toBe(20)
    // Si NINGUNA faena tiene población, sí falta el padrón, y la causa es la real.
    await inMemoryDb.insert(schema.workerCapabilities).values({ id: "cap-tc-sin-nadie", code: "operador", name: "Operadores", isActive: true }).onConflictDoNothing()
    await inMemoryDb.update(schema.pdtpActivities).set({ subjectCapabilityCodes: ["operador"] }).where(eq(schema.pdtpActivities.id, A_COV))
    const none = await explainPdtpActivityCalculation({ activityId: A_COV, month: 6 }, access())
    expect(none).toMatchObject({ emptyReason: "missing_data", denominator: null, worksiteId: null, pendingSubjectCount: 0 })
    expect(none.summary).toBe("Nadie en las 2 faenas tiene la capacidad «Operadores»: asígnala a los cargos para definir la población.")
  })

  it("una capacidad con nombre de acción se cita en vez de conjugarla", async () => {
    await seedProgram()
    await inMemoryDb.insert(schema.workerCapabilities).values({ id: "cap-tc-verbo", code: "conduce_vehiculos", name: "Conduce vehículos", isActive: true }).onConflictDoNothing()
    await inMemoryDb.insert(schema.workerPositionCapabilities).values({ positionId: POSITION_ID, capabilityId: "cap-tc-verbo" }).onConflictDoNothing()
    await inMemoryDb.update(schema.pdtpActivities).set({ subjectCapabilityCodes: ["conduce_vehiculos"], targetValue: null }).where(eq(schema.pdtpActivities.id, A_COV))
    const calc = await explain()
    expect(calc.summary).toBe("0 de 20 personas con «Conduce vehículos» capacitadas · Meta: 20 · Todavía no hay registros en el período")
  })

  it("un registro que cuenta nombra el curso, la sesión y el vínculo con su vigencia, sin datos de personas", async () => {
    await seedScenario(ids(1, 12), [...ids(11, 12), ...ids(13, 18)])
    const calc = await explain()
    const accepted = calc.records.find((record) => record.status === "accepted")!
    expect(accepted.reason).toMatch(/^Primera evidencia válida de esta persona: sesión «Manejo defensivo» del \d\d-\d\d-2026 \(curso CUR-001\), acreditada por el vínculo operativo vigente desde el 01-01-2026\.$/)
    const first = calc.records.filter((record) => record.status === "accepted" && record.label.includes("10-03-2026"))[0]!
    expect(first.reason).toContain("sesión «Manejo defensivo» del 10-03-2026 (curso CUR-001)")
    const duplicate = calc.records.find((record) => record.status === "duplicate")!
    expect(duplicate.reason).toBe("Repetido: esta persona ya cuenta con la evidencia del 10-03-2026; esta no suma de nuevo.")
    // Sin nombres en los motivos, aunque quien consulta pueda ver personas.
    expect(calc.records.every((record) => !/Nombre d\d\d/.test(record.reason ?? ""))).toBe(true)
  })

  it("con el vínculo ya cerrado se dice hasta cuándo rigió", async () => {
    await seedScenario(ids(1, 3), ids(4, 5))
    await inMemoryDb.update(schema.pdtpActivityInstrumentLinks)
      .set({ validUntil: "2026-07-01", endedAt: nowIso(), endReason: "Cambio de instrumento de prueba" })
    expect((await explain()).records[0]!.reason).toContain("acreditada por el vínculo operativo vigente desde el 01-01-2026 hasta el 01-07-2026.")
  })

  it("en una actividad por unidad: la sesión por vínculo, la inspección por catálogo y la carga manual se distinguen", async () => {
    await seedProgram({ coverage: false, quantity: true })
    const course = await newCourse()
    await linkCourse(course.id, A_QTY, CAT_QTY)
    await addSession(course.id, ids(1, 3), "2026-06-02")
    const now = nowIso()
    await inMemoryDb.insert(schema.preventionInspectionTemplates).values({
      id: "tpl-tc", code: "extintores_tc", versionLabel: "01", name: "Extintores de camioneta", kind: "inspection",
      definitionSnapshot: { sections: [] }, contentHash: "e".repeat(64), status: "approved", authorUserId: USER_ID, approvedByUserId: USER_ID, approvedAt: now,
    })
    await inMemoryDb.insert(schema.preventionInspectionRuns).values({
      id: "run-tc", code: "INS-0042", templateId: "tpl-tc", worksiteId: WS, status: "completed", executedByUserId: USER_ID, executedAt: "2026-06-09T15:00:00.000Z", createdByUserId: USER_ID,
    })
    await inMemoryDb.insert(schema.pdtpExecutions).values([
      {
        id: "exec-tc-insp", activityId: A_QTY, worksiteId: WS, year: YEAR, month: 6, week: 2, executedQuantity: 1, status: "approved", origin: "integration",
        sourceType: "inspeccion", sourceId: "run-tc", sourceMetadataJson: {}, executedByUserId: USER_ID, executedAt: "2026-06-09T15:00:00.000Z", createdAt: now, updatedAt: now,
      },
      {
        id: "exec-tc-manual", activityId: A_QTY, worksiteId: WS, year: YEAR, month: 6, week: 3, executedQuantity: 1, status: "approved", origin: "manual",
        executedByUserId: USER_ID, createdAt: now, updatedAt: now,
      },
    ])
    const calc = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 6 }, access())
    const reasons = calc.records.filter((record) => record.status === "accepted").map((record) => record.reason)
    expect(reasons).toContain("Cuenta: sesión «Manejo defensivo» del 02-06-2026 (curso CUR-001), acreditada por el vínculo operativo vigente desde el 01-01-2026.")
    expect(reasons).toContain("Cuenta: inspección INS-0042 (plantilla «Extintores de camioneta»), acreditada por la compatibilidad de catálogo de la actividad.")
    expect(reasons).toContain("Carga manual aprobada.")
    expect(reasons.some((reason) => /otro módulo/.test(reason ?? ""))).toBe(false)
  })

  it("registros que cuentan pero nada planificado en el período: el titular no dice «0 de 0», dice los registros", async () => {
    await seedProgram({ coverage: false, quantity: true })
    const course = await newCourse()
    await linkCourse(course.id, A_QTY, CAT_QTY)
    // La planificación de la actividad es de junio; las sesiones son de marzo y se evalúa hasta marzo.
    await addSession(course.id, ids(1, 2), "2026-03-10")
    await addSession(course.id, ids(3, 4), "2026-03-11")
    await addSession(course.id, ids(5, 6), "2026-03-12")
    const single = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 3 }, access())
    expect(single.records.filter((record) => record.status === "accepted")).toHaveLength(3)
    expect(single).toMatchObject({ numerator: 0, denominator: null, realPercent: null, emptyReason: null })
    expect(single.summary).toBe("3 registros cuentan · Sin ejecuciones planificadas en el período")
    // En varias faenas (una sin registros) dice lo mismo, no «0 de 0 en 2 faenas».
    const many = await explainPdtpActivityCalculation({ activityId: A_QTY, month: 3 }, access())
    expect(many).toMatchObject({ worksiteId: null, denominator: null, emptyReason: null })
    expect(many.summary).toBe("3 registros cuentan · Sin ejecuciones planificadas en el período")
    // Un solo registro, en singular; y los que no cuentan también se dicen.
    await inMemoryDb.update(schema.pdtpExecutions).set({ status: "draft" })
      .where(and(eq(schema.pdtpExecutions.activityId, A_QTY), like(schema.pdtpExecutions.sourceId, "sesion:%")))
    const none = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 3 }, access())
    expect(none.summary).toBe("3 registros sin contar · Sin ejecuciones planificadas en el período")
    expect(none.emptyReason).toBeNull()
  })

  it("sin registros ni planificación, el titular dice qué falta y no «0 de 0»; con plazo sin casos, lo equivalente", async () => {
    await seedProgram({ coverage: false, quantity: true })
    const empty = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 3 }, access())
    expect(empty).toMatchObject({ denominator: null, emptyReason: "no_cases" })
    expect(empty.summary).toBe("Sin ejecuciones planificadas en el período")

    const now = nowIso()
    const A_PLAZO = `${PROGRAM}-plazo`
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: A_PLAZO, programId: PROGRAM, n: 13, activity: "Cerrar a tiempo las investigaciones", program: "Prevención PDTP",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
      indicatorMode: "closed_on_time", evidenceRequirement: "Registro verificable", sourceSheetRow: 13, createdAt: now, updatedAt: now,
    })
    const noCases = await explainPdtpActivityCalculation({ activityId: A_PLAZO, worksiteId: WS, month: 6 }, access())
    expect(noCases.summary).toBe("Sin casos con plazo en el período")
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "exec-tc-plazo", activityId: A_PLAZO, worksiteId: WS, year: YEAR, month: 5, week: 2, executedQuantity: 1, status: "approved", origin: "manual",
      executedByUserId: USER_ID, createdAt: now, updatedAt: now,
    })
    const withRecord = await explainPdtpActivityCalculation({ activityId: A_PLAZO, worksiteId: WS, month: 6 }, access())
    expect(withRecord).toMatchObject({ denominator: null, emptyReason: null })
    expect(withRecord.summary).toBe("1 registro cuenta · Sin casos con plazo en el período")
  })

  it("los demás modos también dicen que el programa no está activo cuando no hay registros", async () => {
    await seedProgram({ coverage: false, quantity: true })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    const calc = await explainPdtpActivityCalculation({ activityId: A_QTY, worksiteId: WS, month: 6 }, access())
    expect(calc.summary).toBe("0 de 2 realizadas · El programa todavía no está activo")
    expect(calc.emptyReason).toBe("no_cases")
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
    expect(preview.native.counts).toMatchObject({ eligible: 3, closed_period: 0, already_counted: 0, out_of_scope: 0 })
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
    expect(preview.native.counts).toMatchObject({ eligible: 2, closed_period: 3, already_counted: 0, out_of_scope: 0 })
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

  it("curso ya vinculado a A con sesiones acreditadas: al vincularlo también a B, B ofrece las asistencias y las acredita sin reescribir las de A", async () => {
    await seedProgram()
    const now = nowIso()
    const CAT_B = "cat-tc-cov-b"
    const A_B = `${PROGRAM}-cov-b`
    await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id: CAT_B, code: "PDT-TC-COV-B", status: "active", currentRevision: 1, createdAt: now, updatedAt: now }).onConflictDoNothing()
    await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
      id: `${CAT_B}-r1`, catalogActivityId: CAT_B, revision: 1, title: "Actividad B", description: "Prueba", executionGuidance: "Prueba", createdAt: now,
    }).onConflictDoNothing()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: A_B, programId: PROGRAM, n: 12, activity: "Capacitar al 90 % de los conductores en conducción en ripio", program: "Prevención PDTP",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", subjectSource: "trabajadores_capacidad", subjectCapabilityCodes: ["conductor"],
      targetValue: 90, targetUnit: "%", evidenceRequirement: "Registro verificable", sourceSheetRow: 12,
      catalogActivityId: CAT_B, catalogRevision: 1, createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `cfg-${A_B}`, activityId: A_B, destinationConnectorKey: "training", accreditationMode: "instrument", createdAt: now, updatedAt: now,
    })

    // El curso ya estaba vinculado a A cuando se dictó la sesión: las 3 asistencias están acreditadas en A.
    const course = await newCourse()
    await linkCourse(course.id, A_COV, CAT_COV)
    const session = await addSession(course.id, ids(1, 3), "2026-03-10")
    const before = await coverageExecutions()
    expect(before).toHaveLength(3)
    const ledgerBefore = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.eventType, "completed"))
    const attendanceRowsBefore = ledgerBefore.filter((event) => event.sourceId.startsWith("asistencia:"))
    expect(attendanceRowsBefore).toHaveLength(3)

    // Después se vincula el mismo curso a B: las sesiones pasadas tienen fila en el libro, pero con el vínculo de A.
    tick()
    const bindingB = await linkCourse(course.id, A_B, CAT_B)
    const linkB = linkIdOf(bindingB)
    const preview = await previewPdtpLinkReconciliation({ linkId: linkB }, manager)
    expect(preview.native.counts).toMatchObject({ eligible: 3, closed_period: 0, already_counted: 0, out_of_scope: 0 })
    expect(preview.eligibleTotal).toBe(3)
    expect(preview.native.eligibleFactKeys.sort()).toEqual([1, 2, 3].map((n) => `asistencia:${session.id}:d0${n}`).sort())
    expect(preview.native.sample.every((row) => row.origin === "Asistencia en sesión del 10-03-2026")).toBe(true)

    const result = await applyPdtpLinkReconciliation({ linkId: linkB, nativeFactKeys: preview.native.eligibleFactKeys, reason: REASON }, manager)
    expect(result).toMatchObject({ applied: { ledger: 0, native: 3 }, alreadyCounted: 0, skipped: [] })
    const inB = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_B))
    expect(inB).toHaveLength(3)
    // Con la fecha y el sujeto propios de cada asistencia, autoaprobadas como en la emisión normal.
    expect(inB.every((row) => row.status === "approved" && row.sourceType === "capacitacion_sesion" && row.month === 3 && row.subjectKey?.startsWith("worker:"))).toBe(true)
    expect(inB.map((row) => row.subjectKey).sort()).toEqual(["d01", "d02", "d03"].map((id) => pdtpWorkerSubjectKey(id)))
    expect(inB[0]!.idempotencyKey).toMatch(new RegExp(`^pdtp-accredit:${A_B}:${WS}:capacitacion_sesion:asistencia:${session.id}:d0\\d$`))

    // Lo de A no se tocó: mismas ejecuciones y las mismas filas del libro, con su vínculo original.
    expect(await coverageExecutions()).toEqual(before)
    const ledgerAfter = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.eventType, "completed"))
    expect(ledgerAfter.filter((event) => event.sourceId.startsWith("asistencia:"))).toEqual(attendanceRowsBefore)
    const calc = await explainPdtpActivityCalculation({ activityId: A_B, worksiteId: WS, month: 6 }, access())
    expect(calc).toMatchObject({ numerator: 3, denominator: 20 })

    // Repetir no duplica: ya cuentan en B.
    tick()
    const again = await previewPdtpLinkReconciliation({ linkId: linkB }, manager)
    expect(again.native.counts).toMatchObject({ eligible: 0, already_counted: 3 })
    const repeated = await applyPdtpLinkReconciliation({ linkId: linkB, nativeFactKeys: preview.native.eligibleFactKeys, reason: REASON }, manager)
    expect(repeated).toMatchObject({ applied: { ledger: 0, native: 0 }, alreadyCounted: 3, skipped: [] })
    expect(await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_B))).toHaveLength(3)
    expect(await coverageExecutions()).toEqual(before)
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
    expect(preview.native.counts).toMatchObject({ eligible: 0, closed_period: 0, already_counted: 0, out_of_scope: 0 })
  })
})

/* ── Correcciones de la revisión: doble conteo, N°63 y durabilidad ───── */

describe("hechos de sesión: sólo por vínculos operativos, N°63 por persona y durabilidad", () => {
  const CAT_63 = "cat-tc-n63"
  const A_63 = `${PROGRAM}-n63`
  const REASON = "La persona no estuvo en la sala"
  const eppSession = (courseId: string | null, workerIds: readonly string[], startsOn: string, extra: Record<string, unknown> = {}) =>
    addSession(courseId, workerIds, startsOn, { kind: "epp_art13", durationMinutes: 90, ...extra })

  /** La N°63 histórica: actividad sin modo de acreditación explícito, acreditada por número. */
  async function seedN63() {
    const now = nowIso()
    await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id: CAT_63, code: "PDT-TC-N63", status: "active", currentRevision: 1, createdAt: now, updatedAt: now }).onConflictDoNothing()
    await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
      id: `${CAT_63}-r1`, catalogActivityId: CAT_63, revision: 1, title: "Capacitar sobre uso de EPP", description: "Prueba", executionGuidance: "Prueba", createdAt: now,
    }).onConflictDoNothing()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: A_63, programId: PROGRAM, n: 63, activity: "Capacitar sobre uso, reposición y eliminación de EPP", program: "Prevención PDTP",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "on_demand", scheduleClassificationStatus: "confirmed",
      evidenceRequirement: "Registro verificable", sourceSheetRow: 63, catalogActivityId: CAT_63, catalogRevision: 1, createdAt: now, updatedAt: now,
    })
  }
  const n63Executions = () => inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_63))
  const n63Of = async (workerId: string) => (await n63Executions()).filter((row) => row.sourceId?.startsWith(`epp-persona:${workerId}:`))

  async function seedEppActa(workerId: string, fechaEvaluacion: string) {
    const id = `acta-${workerId}`
    const now = nowIso()
    await inMemoryDb.insert(schema.sstEvaluations).values({
      id, worksiteId: WS, workerId, createdBy: USER_ID, definicionCode: "trabajador_nuevo", definicionVersion: "02", tipo: "nuevo",
      fechaEvaluacion, estado: "cerrado", createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.sstResponses).values({ id: `resp-${id}`, evaluationId: id, seccionId: "induccion_capacitacion", itemId: "capacitacion_epp", estado: "cumple" })
  }

  it("un curso con números heredados vinculado a una actividad: la sesión de EPP no suma de más en la N°63 y sí acredita la actividad vinculada", async () => {
    await seedProgram({ coverage: false, quantity: true })
    await seedN63()
    const course = await newCourse()
    const now = nowIso()
    // Lo que deja la materialización de los números heredados del ítem: un binding de catálogo hacia la N°63.
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "binding-tc-n63", sourceType: "capacitacion_ocurrencia", sourceId: course.id, eventType: "close", catalogActivityId: CAT_63,
      isActive: true, applicationScope: "catalog", createdAt: now, updatedAt: now,
    })
    await linkCourse(course.id, A_QTY, CAT_QTY)

    const session = await eppSession(course.id, ids(1, 3), "2026-06-02")

    // La N°63 sigue contando sólo por su camino de EPP: una ejecución por persona (3), ninguna de unidad de sesión.
    const n63 = await n63Executions()
    expect(n63).toHaveLength(3)
    expect(n63.every((row) => row.sourceType === "capacitacion" && row.sourceId?.startsWith("epp-persona:"))).toBe(true)
    expect(n63.some((row) => row.sourceType === "capacitacion_sesion")).toBe(false)
    // La actividad vinculada sí acredita su unidad de sesión.
    const [unit] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, A_QTY))
    expect(unit).toMatchObject({ sourceType: "capacitacion_sesion", sourceId: `sesion:${session.id}`, status: "approved" })
    // Y los hechos de sesión no llevan catálogo ni números: sólo los vínculos operativos.
    const events = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.sourceType, "capacitacion_sesion"))
    expect(events.length).toBeGreaterThan(0)
    expect(events.every((event) => (event.activityNumbers as number[]).length === 0 && (event.instrumentBindingIds as string[]).length === 2)).toBe(true)
  })

  it("anular la asistencia de EPP revoca la N°63 de quien no tiene otra evidencia; conserva la de quien tiene otra sesión o el acta de ingreso", async () => {
    await seedProgram({ coverage: false })
    await seedN63()
    const first = await eppSession(null, ids(1, 3), "2026-03-10")
    await eppSession(null, ids(2, 2), "2026-04-14") // d02 tiene otra sesión válida del año
    await seedEppActa("d03", "2026-02-10") // d03 tiene el acta de ingreso conforme del año
    expect(await n63Executions()).toHaveLength(3)

    await annulCourseAttendee({ sessionId: first.id, workerId: "d01", reason: REASON }, access())
    await annulCourseAttendee({ sessionId: first.id, workerId: "d02", reason: REASON }, access())
    await annulCourseAttendee({ sessionId: first.id, workerId: "d03", reason: REASON }, access())

    const [d01] = await n63Of("d01")
    expect(d01!.status).toBe("draft")
    expect(d01!.sourceMetadataJson).toMatchObject({ revocationReason: REASON })
    expect((await n63Of("d02"))[0]!.status).not.toBe("draft")
    expect((await n63Of("d03"))[0]!.status).not.toBe("draft")
  })

  it("un acta que no es conforme en capacitación de EPP, o de otro año, no sostiene la N°63", async () => {
    await seedProgram({ coverage: false })
    await seedN63()
    const first = await eppSession(null, ids(1, 2), "2026-03-10")
    await seedEppActa("d01", "2025-11-10") // otro año
    await seedEppActa("d02", "2026-02-10")
    await inMemoryDb.update(schema.sstResponses).set({ estado: "no_cumple" }).where(eq(schema.sstResponses.evaluationId, "acta-d02"))
    await annulCourseAttendee({ sessionId: first.id, workerId: "d01", reason: REASON }, access())
    await annulCourseAttendee({ sessionId: first.id, workerId: "d02", reason: REASON }, access())
    expect((await n63Of("d01"))[0]!.status).toBe("draft")
    expect((await n63Of("d02"))[0]!.status).toBe("draft")
  })

  it("anular la sesión de EPP revoca la N°63 de quien se queda sin evidencia y deja la de quien la conserva", async () => {
    await seedProgram({ coverage: false })
    await seedN63()
    const first = await eppSession(null, ids(1, 4), "2026-03-10")
    await eppSession(null, ids(2, 2), "2026-04-14") // d02: otra sesión
    await seedEppActa("d03", "2026-02-10") // d03: acta
    expect(await annulCourseSessionRecord({ sessionId: first.id, reason: "La sesión se registró por error" }, access())).toEqual({ changed: true })
    expect((await n63Of("d01"))[0]!.status).toBe("draft")
    expect((await n63Of("d04"))[0]!.status).toBe("draft")
    expect((await n63Of("d02"))[0]!.status).not.toBe("draft")
    expect((await n63Of("d03"))[0]!.status).not.toBe("draft")
  })

  it("anular una asistencia que no contaba (reprobada) o de una sesión que no es de EPP no toca la N°63", async () => {
    await seedProgram({ coverage: false })
    await seedN63()
    const eppRow = await createCourseSession({
      ...base, worksiteId: WS, kind: "epp_art13", title: "EPP", startsOn: "2026-03-10", durationMinutes: 90,
      attendees: [{ workerId: "d01", evaluationResult: "aprobado" }, { workerId: "d02", evaluationResult: "reprobado" }],
    }, access())
    const other = await addSession(null, ids(1, 1), "2026-03-12") // especifica: no es EPP
    expect((await n63Executions()).map((row) => row.sourceId)).toEqual([expect.stringMatching(/^epp-persona:d01:/)])
    await annulCourseAttendee({ sessionId: other.id, workerId: "d01", reason: REASON }, access())
    expect((await n63Of("d01"))[0]!.status).not.toBe("draft")
    await annulCourseAttendee({ sessionId: eppRow.id, workerId: "d02", reason: REASON }, access())
    expect(await n63Of("d02")).toEqual([])
    expect((await n63Of("d01"))[0]!.status).not.toBe("draft")
  })

  it("si el procesamiento posterior al commit falla, el hecho queda pendiente en el libro y un reproceso lo acredita", async () => {
    await seedProgram()
    const course = await newCourse()
    await linkCourse(course.id, A_COV, CAT_COV)
    failures.emit = true
    const session = await addSession(course.id, ids(1, 3), "2026-03-10")
    failures.emit = false

    // El motor no corrió, pero la sesión y lo pendiente quedaron juntos.
    expect(await coverageExecutions()).toHaveLength(0)
    const pending = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.eventType, "completed"))
    expect(pending.filter((event) => event.status === "pending").map((event) => event.sourceId).sort()).toEqual([
      `asistencia:${session.id}:d01`, `asistencia:${session.id}:d02`, `asistencia:${session.id}:d03`, `sesion:${session.id}`,
    ])
    expect(pending.find((event) => event.sourceId.endsWith(":d02"))).toMatchObject({
      sourceType: "capacitacion_sesion", subjectKey: pdtpWorkerSubjectKey("d02"), activityNumbers: [], autoApproveByUserId: USER_ID,
    })

    // El reconciliador diario los toma.
    const result = await reconcilePdtpFulfillmentEvents()
    expect(result.errored).toBe(0)
    const rows = await coverageExecutions()
    expect(rows).toHaveLength(3)
    expect(rows.every((row) => row.status === "approved")).toBe(true)
    expect((await explain()).numerator).toBe(3)
  })

  it("si el procesamiento de una anulación falla, la revocación queda pendiente en el libro y un reproceso la aplica", async () => {
    const { s1 } = await seedScenario(ids(1, 3), ids(4, 5))
    expect((await coverageExecutions()).filter((row) => row.status === "approved")).toHaveLength(5)

    tick()
    failures.revoke = true
    await annulCourseAttendee({ sessionId: s1, workerId: "d01", reason: REASON }, access())
    await annulCourseSessionRecord({ sessionId: s1, reason: "La sesión se registró por error" }, access())
    failures.revoke = false

    // El motor no revocó: la ejecución sigue aprobada, pero la revocación quedó anotada.
    expect((await coverageExecutions()).filter((row) => row.status === "approved")).toHaveLength(5)
    const revoked = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.eventType, "revoked"))
    expect(revoked.filter((event) => event.status === "pending").map((event) => event.sourceId).sort()).toEqual([
      `asistencia:${s1}:d01`, `asistencia:${s1}:d02`, `asistencia:${s1}:d03`, `sesion:${s1}`,
    ])

    tick()
    await reconcilePdtpFulfillmentEvents()
    const executions = await coverageExecutions()
    expect(executions.filter((row) => row.status === "approved")).toHaveLength(2)
    expect(executions.filter((row) => row.status === "draft")).toHaveLength(3)
    expect((await explain()).numerator).toBe(2)
  })

  it("la revocación de la N°63 también queda pendiente y se reaplica", async () => {
    await seedProgram({ coverage: false })
    await seedN63()
    const first = await eppSession(null, ids(1, 2), "2026-03-10")
    tick()
    failures.revoke = true
    await annulCourseAttendee({ sessionId: first.id, workerId: "d01", reason: REASON }, access())
    failures.revoke = false
    expect((await n63Of("d01"))[0]!.status).not.toBe("draft")
    const [pending] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(and(
      eq(schema.pdtpFulfillmentEvents.eventType, "revoked"), eq(schema.pdtpFulfillmentEvents.sourceType, "capacitacion"),
    ))
    expect(pending).toMatchObject({ status: "pending", sourceId: expect.stringMatching(/^epp-persona:d01:/) })
    tick()
    await reconcilePdtpFulfillmentEvents()
    expect((await n63Of("d01"))[0]!.status).toBe("draft")
    expect((await n63Of("d02"))[0]!.status).not.toBe("draft")
  })

  it("sin vínculos ni ledger previo, anular no deja revocaciones de lo que nunca se emitió", async () => {
    await seedProgram()
    const course = await newCourse()
    const session = await addSession(course.id, ids(1, 3), "2026-03-10") // curso sin vínculo: nada en el libro
    await annulCourseAttendee({ sessionId: session.id, workerId: "d01", reason: REASON }, access())
    await annulCourseSessionRecord({ sessionId: session.id, reason: "La sesión se registró por error" }, access())
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)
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
