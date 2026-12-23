/**
 * Actividades con fecha o frecuencia propia en la planilla «Actividades», en el
 * Excel de la hoja, en el RE-36, en el avance por eje, en el reporte de gestión
 * y en el cierre mensual.
 *
 * No tienen filas en la grilla de semanas: su plan son las ocurrencias. Esas
 * vistas sólo leían la grilla y las mostraban sin plan («0 / 0»), mientras el
 * indicador sí las contaba. La igualdad con el indicador, actividad por
 * actividad, está en `pdtp-compliance-performance.test.ts`; acá se fijan las
 * cifras de cada caso con números escritos a mano.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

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

const { buildPdtpExport, getPdtpAggregatedSheetViewByProgram, getPdtpSheetViewByProgram } = await import("@/lib/services/pdtp/sheets")
const { buildPdtpOwnDateCells } = await import("@/lib/services/pdtp/own-date-cells")
const { buildPdtpRe36Document } = await import("@/lib/services/pdtp/re36-document")
const { getPdtpComplianceByCategoryForScope } = await import("@/lib/services/pdtp/compliance")
const { getPdtpManagementReport } = await import("@/lib/services/pdtp/management-report")
const { buildPdtpAnnualEvaluationSuggestion } = await import("@/lib/services/pdtp/annual-evaluation")
const { setPdtpActivityOverride } = await import("@/lib/services/pdtp/overrides")
const { pdtpReportActivityStatus } = await import("@/lib/prevention/pdtp")
const { buildPdtpPeriodClosureSnapshot, closePdtpPeriod, getPdtpPeriodClosure, pdtpClosureSnapshotDigest, pdtpPeriodClosureId, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
const { renderPdtpRe36Workbook, re36CellAddress, RE36_LAYOUT } = await import("@/lib/reports/pdtp-re36-workbook")
const { pdtpWorkerSubjectKey } = await import("@/lib/services/pdtp/instrument-links-contract")

const YEAR = 2026
const NOW = "2026-04-10T12:00:00.000Z"
const USER_ID = "user-od"
/** Desde la activación (10-04), y otra que entra el 20-07. */
const NORTE = "ws-od-norte"
const SUR = "ws-od-sur"
const PROGRAM = "pdtp-od-active"
const DRAFT = "pdtp-od-draft"
const SHEET = "general"
const MONTHLY = "od-mensual"
const PEOPLE = "od-personas"
const EVENT = "od-evento"
const ONLY_NORTE = "od-solo-norte"
const DRAFT_MONTHLY = "od-borrador"

const monthlyOn15 = { version: 1, kind: "recurring", startDate: `${YEAR}-01-01`, endDate: `${YEAR}-12-31`, every: 1, unit: "month", dayOfMonth: 15 }
const DRIVERS = Array.from({ length: 10 }, (_, index) => `od-d${String(index + 1).padStart(2, "0")}`)

/** Doce meses en cero salvo los que se indican (1 = enero). */
const months = (values: Record<number, number>) => Array.from({ length: 12 }, (_, index) => values[index + 1] ?? 0)

type InstanceStatus = "pending" | "completed" | "cancelled" | "not_applicable"

async function addInstance(activityId: string, worksiteId: string, scheduledFor: string, status: InstanceStatus = "pending") {
  const id = `inst-${activityId}-${worksiteId}-${scheduledFor}`
  await inMemoryDb.insert(schema.pdtpScheduledInstances).values({
    id, programId: PROGRAM, activityId, worksiteId, scheduledFor, isoWeekYear: YEAR, isoWeek: 1, plannedQuantity: 1, status,
    completedAt: status === "completed" ? `${scheduledFor}T15:00:00.000Z` : null,
    notApplicableReason: status === "not_applicable" ? "La faena estuvo detenida todo el mes." : null,
    cancellationReason: status === "cancelled" ? "Se reemplazó por una revisión externa." : null,
    responsibleSlug: "prevencionista", idempotencyKey: id, createdAt: NOW, updatedAt: NOW,
  })
  return id
}

async function addExecution(values: {
  id: string; activityId: string; worksiteId: string; month: number; week: number; status: "approved" | "rejected"
  scheduledInstanceId?: string; subjectKey?: string
}) {
  await inMemoryDb.insert(schema.pdtpExecutions).values({
    year: YEAR, executedQuantity: 1, origin: "integration", sourceType: "capacitacion", sourceId: values.id,
    idempotencyKey: values.id, executedByUserId: USER_ID, createdAt: NOW, updatedAt: NOW, ...values,
  })
}

const attend = (driver: string) => addExecution({
  id: `att-${driver}`, activityId: PEOPLE, worksiteId: NORTE, month: 8, week: 1, status: "approved", subjectKey: pdtpWorkerSubjectKey(driver),
})

beforeAll(async () => {
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "od@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: NORTE, name: "Norte", code: "ODN", isActive: true },
    { id: SUR, name: "Sur", code: "ODS", isActive: true },
  ])
  await inMemoryDb.insert(schema.workerCapabilities).values({ id: "od-cap", code: "conductor", name: "Conductores", isActive: true })
  await inMemoryDb.insert(schema.workerPositions).values({
    id: "od-pos", code: "CONDUCTOR", name: "Conductor", normalizedKey: "conductor", isActive: true, needsReview: false, isSystem: false,
  })
  await inMemoryDb.insert(schema.workerPositionCapabilities).values({ positionId: "od-pos", capabilityId: "od-cap" })
  await inMemoryDb.insert(schema.workers).values(DRIVERS.map((id) => ({
    id, rut: `rut-${id}`, firstName: id, lastName: "Conductor", positionId: "od-pos", worksiteId: NORTE, isActive: true, createdAt: NOW,
  })))

  for (const [id, status, version] of [[PROGRAM, "active", 1], [DRAFT, "draft", 2]] as const) {
    await inMemoryDb.insert(schema.pdtpPrograms).values({
      id, version, year: YEAR, title: `PDTP ${id}`, status, appliesToAllWorksites: true,
      elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
      complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
      activatedAt: status === "active" ? NOW : null, createdAt: NOW, updatedAt: NOW,
    })
    await inMemoryDb.insert(schema.pdtpSheets).values({ id: `${id}-general`, code: SHEET, programId: id, label: "General", area: "General", defaultScopeRoles: [] })
  }
  await inMemoryDb.insert(schema.pdtpProgramWorksites).values([
    { id: "pw-norte", programId: PROGRAM, worksiteId: NORTE, addedAt: "2026-01-02T12:00:00.000Z" },
    { id: "pw-sur", programId: PROGRAM, worksiteId: SUR, addedAt: "2026-07-20T12:00:00.000Z" },
  ])

  const activity = (id: string, programId: string, n: number, scheduleDefinition: unknown, extra: Record<string, unknown> = {}) => ({
    id, programId, n, activity: `Actividad ${id}`, program: "Prevención PDTP", responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed", scheduleDefinition, indicatorMode: "planned_vs_completed",
    evidenceRequirement: "Registro verificable", sourceSheetRow: n, createdAt: NOW, updatedAt: NOW, ...extra,
  }) as typeof schema.pdtpActivities.$inferInsert
  const activities = [
    activity(MONTHLY, PROGRAM, 1, monthlyOn15),
    activity(PEOPLE, PROGRAM, 2, { version: 1, kind: "one_time", date: `${YEAR}-08-31` }, {
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["conductor"], targetValue: 90, targetUnit: "%",
    }),
    activity(EVENT, PROGRAM, 3, { version: 1, kind: "event", triggerConnectorKey: "worker", triggerEventKey: "worker_created", dueValue: 5, dueUnit: "day" }, { scheduleMode: "triggered" }),
    activity(ONLY_NORTE, PROGRAM, 4, { version: 1, kind: "one_time", date: `${YEAR}-10-05` }),
    activity(DRAFT_MONTHLY, DRAFT, 1, monthlyOn15),
  ]
  await inMemoryDb.insert(schema.pdtpActivities).values(activities)
  await inMemoryDb.insert(schema.pdtpSheetActivities).values(activities.map((row, index) => ({
    id: `sa-${row.id}`, sheetId: `${row.programId}-general`, sheetCode: SHEET, activityId: row.id, sheetRow: index + 1, displayOrder: index + 1,
  })))
  await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
    id: "ex-sur", activityId: ONLY_NORTE, worksiteId: SUR, reason: "La faena Sur no tiene esta instalación.", createdAt: NOW,
  })

  // Mensual en Norte: nacen desde la activación. Abril y mayo cumplidas, junio
  // con su registro rechazado, julio cancelada, agosto no aplica, el resto por hacer.
  const april = await addInstance(MONTHLY, NORTE, `${YEAR}-04-15`, "completed")
  await addInstance(MONTHLY, NORTE, `${YEAR}-05-15`, "completed")
  const june = await addInstance(MONTHLY, NORTE, `${YEAR}-06-15`, "completed")
  await addInstance(MONTHLY, NORTE, `${YEAR}-07-15`, "cancelled")
  await addInstance(MONTHLY, NORTE, `${YEAR}-08-15`, "not_applicable")
  for (const month of ["09", "10", "11", "12"]) await addInstance(MONTHLY, NORTE, `${YEAR}-${month}-15`)
  // El trabajo de abril se registró en mayo: cuenta en la fecha que cumplió.
  await addExecution({ id: "ex-april", activityId: MONTHLY, worksiteId: NORTE, month: 5, week: 1, status: "approved", scheduledInstanceId: april })
  await addExecution({ id: "ex-june", activityId: MONTHLY, worksiteId: NORTE, month: 6, week: 3, status: "rejected", scheduledInstanceId: june })
  // Sur entró el 20-07: la ocurrencia del 15-07 es anterior y no se le exige.
  for (const month of ["07", "08", "09", "10", "11", "12"]) await addInstance(MONTHLY, SUR, `${YEAR}-${month}-15`)

  await addInstance(PEOPLE, NORTE, `${YEAR}-08-31`)
  await addInstance(ONLY_NORTE, NORTE, `${YEAR}-10-05`)
  await addExecution({ id: "ex-event", activityId: EVENT, worksiteId: NORTE, month: 6, week: 2, status: "approved" })
  await attend(DRIVERS[0]!)
})

type SheetView = NonNullable<Awaited<ReturnType<typeof getPdtpSheetViewByProgram>>>
const rowOf = (view: SheetView, activityId: string) => view.activities.find((activity) => activity.id === activityId)!
const sheetOf = async (worksiteId?: string, programId = PROGRAM) => (await getPdtpSheetViewByProgram(programId, SHEET, worksiteId))!

const NORTE_EXIGIBLE = months({ 4: 1, 5: 1, 6: 1, 9: 1, 10: 1, 11: 1, 12: 1 })
const NORTE_DONE = months({ 4: 1, 5: 1 })
const SUR_EXIGIBLE = months({ 8: 1, 9: 1, 10: 1, 11: 1, 12: 1 })

describe("planilla de una faena", () => {
  it("suma las ocurrencias: lo exigible parte en la activación y lo histórico es el plan del año", async () => {
    const row = rowOf(await sheetOf(NORTE), MONTHLY)
    expect(row.effectiveMonthlyPlanned).toEqual(NORTE_EXIGIBLE)
    expect(row.effectiveMonthlyExecuted).toEqual(NORTE_DONE)
    expect([row.effectiveTotalPlanned, row.effectiveTotalExecuted, row.effectiveCountedTotalExecuted]).toEqual([7, 2, 2])
    // Enero a marzo estaban en el plan aunque el programa se activó después; la
    // cancelada y la que no aplica salen de las dos lecturas.
    expect(row.monthlyPlanned).toEqual(months({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 9: 1, 10: 1, 11: 1, 12: 1 }))
    expect(row.monthlyExecuted).toEqual(NORTE_DONE)
  })

  it("lleva cada fecha a su semana, para la vista semanal", async () => {
    const row = rowOf(await sheetOf(NORTE), ONLY_NORTE)
    expect(row.effectiveSchedule).toEqual([expect.objectContaining({ month: 10, week: 1, plannedQuantity: 1 })])
  })

  it("no exige lo anterior a la incorporación de la faena, ni lo que no le aplica", async () => {
    const view = await sheetOf(SUR)
    expect(rowOf(view, MONTHLY).effectiveMonthlyPlanned).toEqual(SUR_EXIGIBLE)
    expect(rowOf(view, MONTHLY).totalPlanned).toBe(12)
    expect(rowOf(view, ONLY_NORTE)?.totalPlanned ?? 0).toBe(0)
  })

  it("una actividad por evento sigue mostrando lo registrado, sin inventarle plan", async () => {
    const row = rowOf(await sheetOf(NORTE), EVENT)
    expect([row.totalPlanned, row.totalExecuted, row.effectiveTotalPlanned, row.effectiveTotalExecuted]).toEqual([0, 1, 0, 1])
    expect(row).not.toHaveProperty("peopleGoal")
  })

  it("sin elegir faena muestra el plan de una faena cualquiera", async () => {
    const row = rowOf(await sheetOf(), MONTHLY)
    expect(row.monthlyPlanned).toEqual(months(Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 1, 1]))))
    expect(row.totalExecuted).toBe(0)
  })

  it("en un borrador, que aún no tiene ocurrencias, muestra el plan completo", async () => {
    for (const worksiteId of [undefined, NORTE]) {
      const row = rowOf(await sheetOf(worksiteId, DRAFT), DRAFT_MONTHLY)
      expect([row.totalPlanned, row.effectiveTotalPlanned, row.totalExecuted]).toEqual([12, 12, 0])
    }
  })
})

describe("planilla de todas las faenas", () => {
  it("suma las faenas y desglosa cada una", async () => {
    const view = (await getPdtpAggregatedSheetViewByProgram(PROGRAM, SHEET, [NORTE, SUR], { year: YEAR, month: 9, week: 3 }))!
    const row = view.activities.find((activity) => activity.id === MONTHLY)!
    expect(row.effectiveMonthlyPlanned).toEqual(NORTE_EXIGIBLE.map((value, index) => value + SUR_EXIGIBLE[index]!))
    expect(row.effectiveMonthlyExecuted).toEqual(NORTE_DONE)
    const byWorksite = Object.fromEntries(row.worksiteSummaries!.map((summary) => [summary.worksiteId, summary]))
    expect(byWorksite[NORTE]).toMatchObject({ planned: 7, executed: 2, historicalPlanned: 10, historicalExecuted: 2 })
    expect(byWorksite[SUR]).toMatchObject({ planned: 5, executed: 0, historicalPlanned: 12, historicalExecuted: 0 })
  })
})

describe("meta de personas con una fecha límite", () => {
  it("con una persona de diez no está ejecutada; con nueve se cumple", async () => {
    const before = rowOf(await sheetOf(NORTE), PEOPLE)
    expect([before.effectiveTotalPlanned, before.effectiveTotalExecuted]).toEqual([1, 0])
    expect(before.peopleGoal).toEqual({ counted: 1, needed: 9 })

    for (const driver of DRIVERS.slice(1, 9)) await attend(driver)
    try {
      const after = rowOf(await sheetOf(NORTE), PEOPLE)
      expect(after.effectiveMonthlyExecuted).toEqual(months({ 8: 1 }))
      expect(after.peopleGoal).toEqual({ counted: 9, needed: 9 })
    } finally {
      for (const driver of DRIVERS.slice(1, 9)) await inMemoryDb.delete(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, `att-${driver}`))
    }
  })
})

describe("Excel", () => {
  it("la hoja trae plan, ejecutado y porcentaje de estas actividades", async () => {
    const report = await buildPdtpExport({ programId: PROGRAM, year: YEAR, sheetCode: SHEET, worksiteId: NORTE, scope: "all" })
    const row = report.rows.find((cells) => cells[0] === 1)!
    const value = (header: string) => row[report.headers.indexOf(header)]
    expect([value("Plan anual histórico"), value("Ejecutado anual histórico"), value("% histórico")]).toEqual([10, 2, 20])
    expect([value("Plan anual exigible"), value("Ejecutado anual exigible"), value("% exigible")]).toEqual([7, 2, 29])
  })

  it("el RE-36 dibuja P y E en su semana sin tocar las celdas que firma el cierre", async () => {
    const document = await buildPdtpRe36Document({ programId: PROGRAM, worksiteId: NORTE, scope: "all" })
    const sheet = document.sheets.find((candidate) => candidate.code === SHEET)!
    const row = sheet.rows.find((candidate) => candidate.activityId === MONTHLY)!
    expect(row.cells.every((cell) => cell.p === null)).toBe(true)
    const drawn = row.ownDateCells!.flatMap((cell, index) => cell.p === null && cell.e === null ? [] : [[Math.floor(index / 4) + 1, cell.p, cell.e]])
    expect(drawn).toEqual([[4, 1, 1], [5, 1, 1], [6, 1, null], [9, 1, null], [10, 1, null], [11, 1, null], [12, 1, null]])
    expect(sheet.rows.find((candidate) => candidate.activityId === EVENT)).not.toHaveProperty("ownDateCells")
    // La asistencia de una persona no es la meta cumplida.
    const people = sheet.rows.find((candidate) => candidate.activityId === PEOPLE)!.ownDateCells!
    expect(people.filter((cell) => cell.p !== null || cell.e !== null)).toEqual([expect.objectContaining({ p: 1, e: null })])

    const week = row.ownDateCells!.findIndex((cell) => cell.p !== null) % 4 + 1
    const excelRow = RE36_LAYOUT.firstDataRow + sheet.rows.indexOf(row)
    const worksheet = renderPdtpRe36Workbook(document).worksheets.find((candidate) => candidate.getCell(re36CellAddress(4, week, "P", excelRow)).value === 1)
    expect(worksheet?.getCell(re36CellAddress(4, week, "E", excelRow)).value).toBe(1)
  })

  it("un cierre firmado antes de este cambio no aparece «con cambios»", async () => {
    const snapshot = await buildPdtpPeriodClosureSnapshot({ programId: PROGRAM, worksiteId: NORTE, year: YEAR, month: 6, scope: "all" })
    const rows = snapshot.re36.sheets.flatMap((sheet) => sheet.rows)
    expect(rows.some((row) => row.ownDateCells)).toBe(true)
    const signedBefore = structuredClone(snapshot)
    for (const row of signedBefore.re36.sheets.flatMap((sheet) => sheet.rows)) delete row.ownDateCells
    expect(pdtpClosureSnapshotDigest(snapshot)).toBe(pdtpClosureSnapshotDigest(signedBefore))
  })
})

describe("avance por eje", () => {
  it("suma las fechas propias de cada faena, sin las metas de personas", async () => {
    const eje = { category: "Sin objetivo asignado", unassigned: true }
    expect(await getPdtpComplianceByCategoryForScope(PROGRAM, [NORTE])).toEqual([{ ...eje, planned: 8, executed: 2, percent: 0.25 }])
    // Sur entró en julio y no tiene la actividad excluida: sólo sus cinco mensuales.
    expect(await getPdtpComplianceByCategoryForScope(PROGRAM, [SUR])).toEqual([{ ...eje, planned: 5, executed: 0, percent: 0 }])
    expect(await getPdtpComplianceByCategoryForScope(PROGRAM, [NORTE, SUR])).toEqual([{ ...eje, planned: 13, executed: 2, percent: 0.15 }])
  })
})

describe("meta por faena", () => {
  it("no se fija sobre una actividad con fechas propias: se sumaría a ellas", async () => {
    await expect(setPdtpActivityOverride({
      activityId: MONTHLY, worksiteId: NORTE, year: YEAR, month: 10, week: 3, plannedQuantity: 3, reason: "La faena tiene tres botiquines.",
    }, USER_ID, "all")).rejects.toThrow(/sus propias fechas.*Declarar desvío/)
    expect(await inMemoryDb.select().from(schema.pdtpActivityScheduleOverrides)).toEqual([])
    expect(rowOf(await sheetOf(NORTE), MONTHLY).effectiveMonthlyPlanned).toEqual(NORTE_EXIGIBLE)
  })
})

describe("reporte de gestión", () => {
  const reportOf = async (worksiteId: string, filters = {}) => {
    const report = (await getPdtpManagementReport({ programId: PROGRAM, worksiteId, scope: "all", filters }))!
    return Object.fromEntries(report.activities.map((row) => [row.activityNumber, row]))
  }

  it("mide las fechas propias de la faena y respeta los meses pedidos", async () => {
    const year = await reportOf(NORTE)
    expect(year[1]).toMatchObject({ planned: 7, executed: 2, percent: 0.29, meetsTarget: false })
    expect(year[4]).toMatchObject({ planned: 1, executed: 0, percent: 0 })
    const half = await reportOf(NORTE, { monthFrom: 1, monthTo: 6 })
    expect(half[1]).toMatchObject({ planned: 3, executed: 2 })
    expect(half[4]).toMatchObject({ planned: 0, executed: 0, percent: null })
  })

  it("no exige a una faena lo que no le aplica ni lo anterior a su ingreso", async () => {
    const report = await reportOf(SUR)
    expect(report[1]).toMatchObject({ planned: 5, executed: 0 })
    expect(report[4]).toMatchObject({ planned: 0, executed: 0, percent: null })
  })

  it("sin nada planificado en los meses pedidos no es una desviación, ni sale al filtrar por ella", async () => {
    const statusOf = async (worksiteId: string, filters = {}) =>
      Object.fromEntries(Object.entries(await reportOf(worksiteId, filters)).map(([n, row]) => [n, pdtpReportActivityStatus(row)]))
    // La meta de personas es de agosto y la de Norte, de octubre.
    expect(await statusOf(NORTE, { monthTo: 6 })).toEqual({ 1: "deviates", 2: "no_plan", 4: "no_plan" })
    expect(await statusOf(NORTE, { monthTo: 6, status: "deviates" })).toEqual({ 1: "deviates" })
    // En Sur la 4 está excluida y la 2 no tiene fecha: no se le piden.
    expect(await statusOf(SUR, { status: "deviates" })).toEqual({ 1: "deviates" })
    expect(await statusOf(SUR, { status: "meets" })).toEqual({})
  })

  it("la evaluación anual no da por incumplida una actividad que la faena no tenía que hacer", async () => {
    const suggestion = (await buildPdtpAnnualEvaluationSuggestion(PROGRAM, "all"))!
    expect(Object.fromEntries(suggestion.indicators.worksites.map((row) => [row.worksiteId, [row.meetingTarget, row.activities]])))
      .toEqual({ [NORTE]: [0, 3], [SUR]: [0, 1] })
  })

  it("una meta de personas se cuenta cuando se cumple, y dice cuántas van", async () => {
    expect((await reportOf(NORTE))[2]).toMatchObject({ planned: 1, executed: 0, peopleGoal: { counted: 1, needed: 9 } })
    // Fuera de los meses pedidos no hay meta que explicar.
    expect((await reportOf(NORTE, { monthTo: 6 }))[2]).not.toHaveProperty("peopleGoal")
    for (const driver of DRIVERS.slice(1, 9)) await attend(driver)
    try {
      expect((await reportOf(NORTE))[2]).toMatchObject({ planned: 1, executed: 1, percent: 1, meetsTarget: true, peopleGoal: { counted: 9, needed: 9 } })
    } finally {
      for (const driver of DRIVERS.slice(1, 9)) await inMemoryDb.delete(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, `att-${driver}`))
    }
  })
})

describe("cierre mensual", () => {
  const JUNE = { programId: PROGRAM, worksiteId: NORTE, year: YEAR, month: 6 }
  const closureId = pdtpPeriodClosureId(PROGRAM, NORTE, YEAR, 6)
  const setMayStatus = (status: "pending" | "completed") => inMemoryDb.update(schema.pdtpScheduledInstances)
    .set({ status, completedAt: status === "completed" ? `${YEAR}-05-15T15:00:00.000Z` : null })
    .where(eq(schema.pdtpScheduledInstances.id, `inst-${MONTHLY}-${NORTE}-${YEAR}-05-15`))

  it("un cierre nuevo cuenta las fechas propias en el reporte y en los objetivos, hasta el mes del corte", async () => {
    const snapshot = await buildPdtpPeriodClosureSnapshot({ ...JUNE, scope: "all" })
    expect(snapshot.schemaVersion).toBe(2)
    expect(snapshot.managementReport.activities.find((row) => row.activityNumber === 1)).toMatchObject({ planned: 3, executed: 2 })
    // La meta de personas y la de octubre son posteriores a junio.
    expect(snapshot.objectives).toEqual([{ code: "sin-objetivo", name: "Sin objetivo declarado", planned: 3, executed: 2, percent: 0.67 }])
  })

  it("un mes firmado con la regla anterior se recalcula con ella: no aparece «con cambios»", async () => {
    const signed = await buildPdtpPeriodClosureSnapshot({ ...JUNE, scope: "all", schemaVersion: 1 })
    expect(signed.managementReport.activities.find((row) => row.activityNumber === 1)).toMatchObject({ planned: 0, executed: 0, percent: null })
    expect(signed.objectives).toEqual([expect.objectContaining({ planned: 0, executed: 0, percent: null })])
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      ...JUNE, id: closureId, status: "closed", version: 1, snapshotJson: signed, digest: pdtpClosureSnapshotDigest(signed),
      closedByUserId: USER_ID, closedAt: NOW, closeReason: "Mes firmado antes del cambio.", createdAt: NOW, updatedAt: NOW,
    })
    expect(await getPdtpPeriodClosure(closureId, "all")).toMatchObject({ driftedSinceClose: false, snapshotJson: { schemaVersion: 1 } })

    // Un cambio de verdad en una fecha se sigue avisando.
    await setMayStatus("pending")
    try {
      expect((await getPdtpPeriodClosure(closureId, "all"))!.driftedSinceClose).toBe(true)
    } finally {
      await setMayStatus("completed")
    }
  })

  it("al reabrir y cerrar de nuevo, el mes pasa a la regla actual", async () => {
    await reopenPdtpPeriod({ closureId, reason: "Se corrige un registro del mes." }, USER_ID, "all")
    const closed = await closePdtpPeriod({ ...JUNE, reason: "Mes corregido y cerrado otra vez." }, USER_ID, "all")
    expect(closed).toMatchObject({ version: 2, snapshotJson: { schemaVersion: 2 } })
    expect((await getPdtpPeriodClosure(closureId, "all"))!.driftedSinceClose).toBe(false)
  })

  it("las personas que se suman después del mes no marcan el cierre «con cambios»", async () => {
    const august = { ...JUNE, month: 8, scope: "all" as const }
    const before = await buildPdtpPeriodClosureSnapshot(august)
    await addExecution({ id: "att-late", activityId: PEOPLE, worksiteId: NORTE, month: 9, week: 1, status: "approved", subjectKey: pdtpWorkerSubjectKey(DRIVERS[1]!) })
    try {
      expect(pdtpClosureSnapshotDigest(await buildPdtpPeriodClosureSnapshot(august))).toBe(pdtpClosureSnapshotDigest(before))
    } finally {
      await inMemoryDb.delete(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, "att-late"))
    }
  })
})

describe("reglas de vigencia", () => {
  const program = { id: PROGRAM, year: YEAR, periodStart: null, periodEnd: null, status: "active", activatedAt: NOW } as Parameters<typeof buildPdtpOwnDateCells>[0]["program"]
  const activity = { id: MONTHLY, status: "active", retiredEffectiveFrom: null, indicatorMode: "planned_vs_completed", scheduleDefinition: monthlyOn15 } as Parameters<typeof buildPdtpOwnDateCells>[0]["activity"]
  const instances = ["04", "05", "06", "07"].map((month) => ({ scheduledFor: `${YEAR}-${month}-15`, status: "pending", plannedQuantity: 1, linkedExecutionStatus: null }))
  const plan = (cells: Array<{ month: number }>) => cells.map((cell) => cell.month).sort((a, b) => a - b)

  it("una versión reemplazada exige hasta el día en que se activó la siguiente", () => {
    const cells = buildPdtpOwnDateCells({ program, activity, worksiteId: NORTE, instances, activationCutoff: NOW, successorActivatedAt: "2026-06-15T12:00:00.000Z" })
    expect(plan(cells.effective)).toEqual([4, 5])
  })

  it("una actividad retirada no proyecta fechas desde su retiro", () => {
    const retired = { ...activity, status: "retired", retiredEffectiveFrom: `${YEAR}-07-01` }
    const cancelled = instances.map((instance) => instance.scheduledFor >= `${YEAR}-07-01` ? { ...instance, status: "cancelled" } : instance)
    const cells = buildPdtpOwnDateCells({ program, activity: retired, worksiteId: NORTE, instances: cancelled, activationCutoff: NOW, successorActivatedAt: null })
    expect(plan(cells.full)).toEqual([1, 2, 3, 4, 5, 6])
    expect(plan(cells.effective)).toEqual([4, 5, 6])
  })
})
