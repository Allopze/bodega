/**
 * lib/__tests__/pdtp-activity-creation-texto.test.ts
 *
 * Crear una actividad sin código, descripción ni guía; corregir su texto en un
 * programa en borrador sin tocar a los demás; y el aviso de actividades sin
 * fechas, que debe mirar también la programación del creador.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
// Simulan lo que en producción hace otra sesión o un fallo a mitad del guardado.
// La secuencia no se deshace con el rollback, así que cuenta los intentos.
await pg.exec(`
  CREATE SEQUENCE test_intentos;
  CREATE FUNCTION test_choque() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF nextval('test_intentos') <= TG_ARGV[0]::int THEN
      RAISE EXCEPTION 'choque simulado' USING ERRCODE = '23505', CONSTRAINT = TG_ARGV[1];
    END IF;
    RETURN NEW;
  END $$;
`)

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const { createPublishedCatalogActivityAndAddToProgram, PdtpCatalogCodeConflictError, pdtpCatalogCodeFromTitle } =
  await import("@/lib/services/pdtp/activity-creation")
const { updatePdtpActivity } = await import("@/lib/services/pdtp/activities")
const { createCatalogActivityRevision, loadAdoptedCatalogTitles } = await import("@/lib/services/pdtp/catalog-activities")
const { applyPdtpSchedulePresetToActivities } = await import("@/lib/services/pdtp/schedule-batch")
const { materializePdtpScheduledInstances } = await import("@/lib/services/pdtp/scheduled-instances")
const { loadPdtpActivityCalculationSources } = await import("@/lib/services/pdtp/compliance")
const { getPdtpMinimumContentReview, getPdtpUnplannedScheduledWarnings } = await import("@/lib/services/pdtp/lifecycle")
const { computePdtpProgramContentDigest } = await import("@/lib/services/pdtp/content-digest")
const { pdtpActivityDisplayTitleSql } = await import("@/lib/services/pdtp/activity-title-sql")

const USER_ID = "user-txt"
const PROGRAM_A = "pdtp-txt-a"
const PROGRAM_B = "pdtp-txt-b"
const YEAR = 2091
const ACTOR = { userId: USER_ID }
const TITLE = "Capacitar en conducción segura"
const TEXT = { title: "Capacitar en conducción invernal", description: "Capacitar a quienes conducen", executionGuidance: "Sesión con lista de asistencia" }
const ONE_TIME = { version: 1 as const, kind: "one_time" as const, date: `${YEAR}-09-30` }
const MONTHLY = { version: 1 as const, kind: "recurring" as const, startDate: `${YEAR}-01-01`, endDate: `${YEAR}-12-31`, every: 1, unit: "month" as const }
const RECURRENCE = { frequency: "monthly" as const, interval: 1, weekOfMonth: 1, plannedQuantity: 1 }

const CONFIG = {
  destinationConnectorKey: "training",
  completionPolicy: "manual_confirmed" as const,
  evidencePolicy: { required: false, acceptedKinds: [] },
}

function execution(year = YEAR) {
  return {
    responsibleSlug: "prevencionista",
    audienceRoles: [],
    scheduleMode: "scheduled" as const,
    recurrenceRule: RECURRENCE,
    scheduleDefinition: { ...MONTHLY, startDate: `${year}-01-01`, endDate: `${year}-12-31` },
    executionConfig: CONFIG,
    notes: "",
  }
}

function create(definition: { code?: string; title: string; description?: string; executionGuidance?: string }, programId = PROGRAM_A) {
  return createPublishedCatalogActivityAndAddToProgram({ programId, definition, execution: execution() }, ACTOR)
}

/** La misma actividad de catálogo incorporada a otro programa, como la deja el producto. */
async function incorporate(programId: string, catalogActivityId: string) {
  const { addCatalogActivityToProgram } = await import("@/lib/services/pdtp/activity-creation")
  return addCatalogActivityToProgram({ programId, catalogActivityId, execution: execution(YEAR + 1) }, ACTOR)
}

async function loadActivity(id: string) {
  const [row] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, id))
  return row!
}

async function displayTitle(id: string) {
  const [row] = await inMemoryDb.select({ title: pdtpActivityDisplayTitleSql }).from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, id))
  return row!.title
}

async function revisions(catalogActivityId: string) {
  return inMemoryDb.select().from(schema.pdtpCatalogActivityRevisions)
    .where(eq(schema.pdtpCatalogActivityRevisions.catalogActivityId, catalogActivityId))
}

async function seedProgram(id: string, year: number) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id, version: 1, year, title: `PDTP ${id}`, status: "draft", elaboratedByName: "Test",
    elaboratedByTitle: "Test", creationMode: "blank", createdAt: now, updatedAt: now,
  })
  await inMemoryDb.insert(schema.pdtpSheets).values({
    id: `${id}-pdtp_general`, code: "pdtp_general", programId: id, label: "Vista general", area: "prevencion", defaultScopeRoles: [],
  })
}

beforeEach(async () => {
  await pg.exec(`
    DROP TRIGGER IF EXISTS test_choque_catalogo ON pdtp_catalog_activities;
    DROP TRIGGER IF EXISTS test_choque_cambios ON pdtp_change_log;
    ALTER SEQUENCE test_intentos RESTART;
    TRUNCATE pdtp_programs, pdtp_catalog_activities, pdtp_sheets, pdtp_responsible_catalog, audit_log, users CASCADE;
  `)
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Jefa", email: "txt@example.test", hashedPassword: "x", isActive: true })
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values({
    slug: "prevencionista", displayName: "Prevencionista", roleName: "prevencionista_faena", kind: "rbac_role",
  })
  await seedProgram(PROGRAM_A, YEAR)
  await seedProgram(PROGRAM_B, YEAR + 1)
})

describe("crear una actividad sólo con el título", () => {
  it("genera el código, usa el título como descripción y la descripción como guía", async () => {
    const result = await create({ title: TITLE, code: "  ", description: "", executionGuidance: " " })
    expect(result.code).toBe("PDT-CAPACITAR-EN-CONDUCCION-SEGURA")
    expect(await loadActivity(result.annualActivityId)).toMatchObject({ activity: TITLE, program: TITLE })

    const second = await create({ title: "Otra actividad", description: "Descripción propia" })
    expect(await loadActivity(second.annualActivityId)).toMatchObject({ activity: "Descripción propia", program: "Descripción propia" })

    const long = await create({ title: "Descripción larga", description: "a".repeat(4000) })
    expect((await loadActivity(long.annualActivityId)).program).toHaveLength(2000)
  })

  it("dos altas con el mismo título reciben códigos distintos", async () => {
    const codes = [
      (await create({ title: TITLE })).code,
      (await create({ title: TITLE })).code,
      (await create({ title: TITLE })).code,
    ]
    expect(codes).toEqual([
      "PDT-CAPACITAR-EN-CONDUCCION-SEGURA",
      "PDT-CAPACITAR-EN-CONDUCCION-SEGURA-2",
      "PDT-CAPACITAR-EN-CONDUCCION-SEGURA-3",
    ])
  })

  it("cualquier título da un código que el catálogo acepta", async () => {
    const format = /^PDT-[A-Z0-9][A-Z0-9-]{2,116}[A-Z0-9]$/
    for (const title of ["EPP", "¿¡!?", "123", "A - b", "ñandú", "x".repeat(80), "½".repeat(80)]) {
      expect(pdtpCatalogCodeFromTitle(title), title).toMatch(format)
    }
    expect((await create({ title: "¿¡!?" })).code).toBe("PDT-ACTIVIDAD")
    expect((await create({ title: "***" })).code).toBe("PDT-ACTIVIDAD-2")
  })

  it("un código escrito se respeta y repetirlo sigue dando conflicto", async () => {
    const result = await create({ code: "PDT-TXT-PROPIO", title: TITLE, description: "Descripción", executionGuidance: "Guía" })
    expect(result.code).toBe("PDT-TXT-PROPIO")
    expect(await loadActivity(result.annualActivityId)).toMatchObject({ activity: "Descripción", program: "Guía" })
    await expect(create({ code: "PDT-TXT-PROPIO", title: "Otra" })).rejects.toBeInstanceOf(PdtpCatalogCodeConflictError)
  })

  async function armCollision(times: number, constraint = "pdtp_catalog_activities_code_unique") {
    await pg.exec(`CREATE TRIGGER test_choque_catalogo BEFORE INSERT ON pdtp_catalog_activities
      FOR EACH ROW EXECUTE FUNCTION test_choque('${times}', '${constraint}')`)
  }
  const attempts = async () => Number((await pg.query<{ last_value: number }>("SELECT last_value FROM test_intentos")).rows[0]!.last_value)

  it("ante un choque concurrente del código generado repite la transacción entera", async () => {
    await armCollision(2)
    await expect(create({ title: TITLE })).resolves.toMatchObject({ code: "PDT-CAPACITAR-EN-CONDUCCION-SEGURA" })
    expect(await attempts()).toBe(3)
    expect(await inMemoryDb.select().from(schema.pdtpActivities)).toHaveLength(1)
  })

  it("los reintentos son acotados y el mensaje no habla de un código que nadie escribió", async () => {
    await armCollision(100)
    await expect(create({ title: TITLE })).rejects.toThrow(/Vuelve a guardar/)
    expect(await attempts()).toBe(5)
    expect(await inMemoryDb.select().from(schema.pdtpCatalogActivities)).toHaveLength(0)
  })

  it("no reintenta por otra restricción ni la disfraza de código repetido", async () => {
    await armCollision(100, "pdtp_activities_program_n_unique")
    const error = await create({ title: TITLE }).catch((caught: unknown) => caught)
    expect(error).not.toBeInstanceOf(PdtpCatalogCodeConflictError)
    expect(String((error as Error).message)).not.toMatch(/Vuelve a guardar/)
    expect(await attempts()).toBe(1)
  })

  it("dentro de una transacción ajena no reintenta: falla y no queda nada", async () => {
    await armCollision(1)
    await expect(inMemoryDb.transaction((tx) => createPublishedCatalogActivityAndAddToProgram(
      { programId: PROGRAM_A, definition: { title: TITLE }, execution: execution() }, ACTOR, tx as never,
    ))).rejects.toThrow(/Vuelve a guardar/)
    expect(await attempts()).toBe(1)
    expect(await inMemoryDb.select().from(schema.pdtpCatalogActivities)).toHaveLength(0)
  })
})

describe("corregir el texto en un programa en borrador", () => {
  async function seedShared() {
    const created = await create({ title: TITLE, description: "Descripción original", executionGuidance: "Guía original" })
    const other = await incorporate(PROGRAM_B, created.catalogActivityId)
    return { id: created.annualActivityId, catalogId: created.catalogActivityId, otherId: other.annualActivityId }
  }

  it("publica una revisión que sólo adopta este programa; el otro conserva texto, título y huella", async () => {
    const { id, catalogId, otherId } = await seedShared()
    const before = await loadActivity(otherId)
    const digestBefore = await computePdtpProgramContentDigest(PROGRAM_B)

    // El formulario reenvía además el texto viejo: manda `text`.
    const updated = await updatePdtpActivity({ activityId: id, text: TEXT, activity: "Descripción original", program: "Guía original" }, USER_ID)

    expect(updated).toMatchObject({ catalogRevision: 2, activity: TEXT.description, program: TEXT.executionGuidance })
    expect(await loadActivity(id)).toMatchObject({ catalogRevision: 2, activity: TEXT.description, program: TEXT.executionGuidance })
    expect(await displayTitle(id)).toBe(TEXT.title)
    expect(await revisions(catalogId)).toHaveLength(2)

    expect(await loadActivity(otherId)).toEqual(before)
    expect(await displayTitle(otherId)).toBe(TITLE)
    expect(await computePdtpProgramContentDigest(PROGRAM_B)).toEqual(digestBefore)

    const audits = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "pdtp_catalog_activity"))
    expect(audits.filter((row) => row.action === "update")).toHaveLength(1)
  })

  it("corregir un campo no publica los textos propios del programa en los otros", async () => {
    const { id, catalogId } = await seedShared()
    await inMemoryDb.update(schema.pdtpActivities)
      .set({ activity: "Descripción propia de este año", program: "Guía propia de este año" })
      .where(eq(schema.pdtpActivities.id, id))

    await updatePdtpActivity({ activityId: id, text: { title: TEXT.title, description: "Descripción propia de este año", executionGuidance: "Guía propia de este año" } }, USER_ID)

    const latest = (await revisions(catalogId)).find((revision) => revision.revision === 2)
    expect(latest).toMatchObject({ title: TEXT.title, description: "Descripción original", executionGuidance: "Guía original" })
    expect(await loadActivity(id)).toMatchObject({ catalogRevision: 2, activity: "Descripción propia de este año", program: "Guía propia de este año" })
  })

  it("entrega el título adoptado por cada actividad de catálogo del programa", async () => {
    const { id, otherId, catalogId } = await seedShared()
    await createCatalogActivityRevision({ catalogActivityId: catalogId, ...TEXT, changeNote: "Cambio desde Administración" })
    expect(await loadAdoptedCatalogTitles(PROGRAM_A)).toEqual({ [id]: TITLE })
    expect(await loadAdoptedCatalogTitles(PROGRAM_B)).toEqual({ [otherId]: TITLE })
    await inMemoryDb.update(schema.pdtpActivities).set({ catalogActivityId: null, catalogRevision: null }).where(eq(schema.pdtpActivities.id, id))
    expect(await loadAdoptedCatalogTitles(PROGRAM_A)).toEqual({})
  })

  // Sin otra tabla en el `from`, Drizzle quita el nombre de la tabla a las columnas y la subconsulta
  // comparaba la actividad de catálogo consigo misma: con dos en la misma revisión, Postgres la rechazaba.
  it("nombra cada actividad con su propio título aunque varias estén en la misma revisión", async () => {
    const first = await create({ title: TITLE })
    const second = await create({ title: "Inspeccionar extintores" })
    expect(await displayTitle(first.annualActivityId)).toBe(TITLE)
    expect(await displayTitle(second.annualActivityId)).toBe("Inspeccionar extintores")
    const { activities } = await getPdtpMinimumContentReview(PROGRAM_A)
    expect(activities.map((activity) => activity.title).sort()).toEqual([TITLE, "Inspeccionar extintores"].sort())
  })

  it("si falla otra parte del guardado, tampoco queda la revisión", async () => {
    const { id, catalogId } = await seedShared()
    const before = await loadActivity(id)
    await pg.exec(`ALTER SEQUENCE test_intentos RESTART; CREATE TRIGGER test_choque_cambios BEFORE INSERT ON pdtp_change_log
      FOR EACH ROW EXECUTE FUNCTION test_choque('100', 'otra')`)

    await expect(updatePdtpActivity({ activityId: id, text: TEXT, notes: "Nota" }, USER_ID)).rejects.toThrow()

    expect(await revisions(catalogId)).toHaveLength(1)
    expect(await loadActivity(id)).toEqual(before)
    const [catalog] = await inMemoryDb.select().from(schema.pdtpCatalogActivities).where(eq(schema.pdtpCatalogActivities.id, catalogId))
    expect(catalog!.currentRevision).toBe(1)
  })

  it("sin cambios no crea revisión, y el resto del guardado se aplica", async () => {
    const { id, catalogId } = await seedShared()
    await updatePdtpActivity({ activityId: id, notes: "Nota", text: { title: TITLE, description: " Descripción original ", executionGuidance: "Guía original" } }, USER_ID)
    expect(await revisions(catalogId)).toHaveLength(1)
    expect(await loadActivity(id)).toMatchObject({ notes: "Nota", catalogRevision: 1 })
  })

  it("no pisa una revisión más nueva que otra persona publicó", async () => {
    const { id, catalogId } = await seedShared()
    await createCatalogActivityRevision({ catalogActivityId: catalogId, ...TEXT, title: "Texto de otra persona", changeNote: "Cambio desde Administración" })
    await expect(updatePdtpActivity({ activityId: id, text: TEXT }, USER_ID)).rejects.toThrow(/Elige «Usar el texto nuevo»/)
    expect(await revisions(catalogId)).toHaveLength(2)
    expect(await loadActivity(id)).toMatchObject({ catalogRevision: 1, activity: "Descripción original" })
  })

  it("se rechaza fuera de borrador y en una actividad sin catálogo", async () => {
    const { id, catalogId } = await seedShared()
    await inMemoryDb.update(schema.pdtpActivities).set({ catalogActivityId: null, catalogRevision: null }).where(eq(schema.pdtpActivities.id, id))
    await expect(updatePdtpActivity({ activityId: id, text: TEXT }, USER_ID)).rejects.toThrow(/no viene del catálogo/)

    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "in_review" }).where(eq(schema.pdtpPrograms.id, PROGRAM_A))
    await expect(updatePdtpActivity({ activityId: id, text: TEXT }, USER_ID)).rejects.toThrow(/bloqueado/)
    expect(await revisions(catalogId)).toHaveLength(1)
  })
})

describe("aviso de actividades sin fechas", () => {
  async function setSchedule(id: string, scheduleDefinition: unknown) {
    await inMemoryDb.delete(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, id))
    await inMemoryDb.update(schema.pdtpActivities).set({ scheduleDefinition: scheduleDefinition as never }).where(eq(schema.pdtpActivities.id, id))
  }

  it("no acusa a una fecha única ni a una mensual del creador", async () => {
    const monthly = await create({ title: "Mensual" })
    const single = await create({ title: "Fecha única" })
    await setSchedule(monthly.annualActivityId, MONTHLY)
    await setSchedule(single.annualActivityId, ONE_TIME)
    expect(await getPdtpUnplannedScheduledWarnings(PROGRAM_A)).toEqual([])
  })

  it("con definición moderna mandan sus fechas: unas celdas sobrantes no callan el aviso", async () => {
    const { annualActivityId } = await create({ title: "Celdas sobrantes" })
    await setSchedule(annualActivityId, { version: 1, kind: "one_time", date: `${YEAR + 5}-01-01` })
    await insertCell(annualActivityId)
    expect(await getPdtpUnplannedScheduledWarnings(PROGRAM_A)).toHaveLength(1)
    await setSchedule(annualActivityId, { version: 1, kind: "legacy_grid" })
    await insertCell(annualActivityId)
    expect(await getPdtpUnplannedScheduledWarnings(PROGRAM_A)).toEqual([])
  })

  it.each([
    ["sin definición", null],
    ["grilla antigua sin celdas", { version: 1, kind: "legacy_grid" }],
    ["fecha fuera del período", { version: 1, kind: "one_time", date: `${YEAR + 5}-01-01` }],
    ["cantidad cero", { ...MONTHLY, plannedQuantity: 0 }],
    ["definición ilegible", { version: 1, kind: "one_time", date: "mañana" }],
    ["definición vacía", {}],
  ])("sigue avisando: %s", async (_label, definition) => {
    const { annualActivityId } = await create({ title: "Sin fechas" })
    await setSchedule(annualActivityId, definition)
    expect(await getPdtpUnplannedScheduledWarnings(PROGRAM_A)).toEqual([expect.stringMatching(/1 actividad periódica no tiene ninguna semana planificada/)])
  })
})

async function insertCell(activityId: string, month = 1) {
  await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
    id: `${activityId}-s-${YEAR}-${month}-1`, activityId, year: YEAR, month, week: 1, plannedQuantity: 1, sourceColumn: "manual",
  })
}

async function cellsOf(activityId: string) {
  return inMemoryDb.select().from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, activityId))
}

describe("una actividad con calendario propio no lleva además celdas", () => {
  const WS_ID = "ws-txt"
  const ON_DEMAND = { version: 1 as const, kind: "on_demand" as const, dueValue: 5, dueUnit: "day" as const }
  const QUARTERLY_RULE = { ...RECURRENCE, interval: 3 }
  const months = (...planned: number[]) => Array.from({ length: 12 }, (_, index) => planned.includes(index + 1) ? 1 : 0)

  beforeEach(async () => {
    await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena", code: "TX", isActive: true }).onConflictDoNothing()
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true }).where(eq(schema.pdtpPrograms.id, PROGRAM_A))
  })

  async function createWith(overrides: Record<string, unknown>) {
    const result = await createPublishedCatalogActivityAndAddToProgram({
      programId: PROGRAM_A, definition: { title: TITLE }, execution: { ...execution(), ...overrides } as never,
    }, ACTOR)
    return result.annualActivityId
  }

  /** Lo planificado por mes que ve el indicador, con las ocurrencias ya materializadas. */
  async function planned(activityId: string) {
    await materializePdtpScheduledInstances({ programId: PROGRAM_A })
    const sources = await loadPdtpActivityCalculationSources(PROGRAM_A, [WS_ID], activityId)
    return sources.get(WS_ID)!.plannedByMonth
  }

  it("fecha límite editada de nuevo: sigue exigiéndose sólo en su mes", async () => {
    const id = await createWith({ scheduleDefinition: ONE_TIME })
    await updatePdtpActivity({ activityId: id, scheduleMode: "scheduled", recurrenceRule: QUARTERLY_RULE, scheduleDefinition: ONE_TIME }, USER_ID)
    expect(await planned(id)).toEqual(months(9))
    expect(await cellsOf(id)).toEqual([])
  })

  it("a demanda que pasa a fecha límite", async () => {
    const id = await createWith({ scheduleMode: "on_demand", recurrenceRule: null, scheduleDefinition: ON_DEMAND })
    await updatePdtpActivity({ activityId: id, scheduleMode: "scheduled", recurrenceRule: RECURRENCE, scheduleDefinition: ONE_TIME }, USER_ID)
    expect(await planned(id)).toEqual(months(9))
  })

  it("mensual que pasa a cada 3 meses planifica 4, no 6", async () => {
    const id = await createWith({})
    await updatePdtpActivity({ activityId: id, recurrenceRule: QUARTERLY_RULE, scheduleDefinition: { ...MONTHLY, every: 3 } }, USER_ID)
    expect(await planned(id)).toEqual(months(1, 4, 7, 10))
  })

  it("las celdas sobrantes se limpian al guardar y la matriz semanal se rechaza", async () => {
    const id = await createWith({ scheduleDefinition: ONE_TIME })
    await insertCell(id, 2)
    await expect(updatePdtpActivity({ activityId: id, scheduleOverrides: [{ month: 3, week: 1, plannedQuantity: 1 }] }, USER_ID))
      .rejects.toThrow(/matriz semanal no se usa/)
    expect(await cellsOf(id)).toHaveLength(1)
    await updatePdtpActivity({ activityId: id, notes: "Nota" }, USER_ID)
    expect(await cellsOf(id)).toEqual([])
    expect(await planned(id)).toEqual(months(9))
  })

  it("el patrón en lote la salta con su motivo y sí planifica la de grilla", async () => {
    const modern = await createWith({ scheduleDefinition: ONE_TIME })
    const grid = await createWith({})
    await inMemoryDb.update(schema.pdtpActivities).set({ scheduleDefinition: null, recurrenceRule: null }).where(eq(schema.pdtpActivities.id, grid))

    for (const mode of ["fill_empty", "replace"] as const) {
      const result = await applyPdtpSchedulePresetToActivities({ programId: PROGRAM_A, activityIds: [modern, grid], preset: "weekly", params: {}, mode }, USER_ID)
      expect(result.skippedConflicts).toEqual([expect.objectContaining({ activityId: modern, reason: "has_own_calendar" })])
    }
    expect(await cellsOf(modern)).toEqual([])
    expect((await cellsOf(grid)).length).toBeGreaterThan(0)
  })
})
