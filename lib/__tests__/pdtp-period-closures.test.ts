/**
 * Cierre mensual por faena (`lib/services/pdtp/period-closures.ts`) contra
 * Postgres real (PGlite).
 *
 * Lo que se prueba, en orden de importancia:
 *  · la foto: que el snapshot embeba RE-36, indicadores, desvíos y objetivos,
 *    y que su digest sea un sha256 completo;
 *  · el bloqueo: que un mes cerrado rechace toda escritura manual sobre sus
 *    celdas, y que reabrir las devuelva;
 *  · la excepción deliberada: que la acreditación por integración siga
 *    pasando y que eso quede visible como `driftedSinceClose`.
 *
 * Import dinámico dentro de cada `it()`: un import estático del barrel
 * resuelve `@/db` antes de que `globalThis.__db` quede asignado más abajo
 * (mismo patrón que `pdtp-deviations.test.ts`).
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { seedPdtpEvidenceUpload } from "@/lib/testing/pdtp-evidence-upload-fixture"
import * as schema from "@/db/schema"

// PREV-B02: registrar "Se hizo" exige un archivo real en disco. Las pruebas
// de este archivo que registran ejecuciones adjuntan éste.
process.env.STORAGE_PATH = path.join(tmpdir(), `pdtp-period-closures-${Date.now()}`)
mkdirSync(path.join(process.env.STORAGE_PATH, "pdtp-evidence"), { recursive: true })
writeFileSync(path.join(process.env.STORAGE_PATH, "pdtp-evidence", "acta-cierre.pdf"), "%PDF-1.4")
const EVIDENCE_URL = "storage/pdtp-evidence/acta-cierre.pdf"

// Un Cloudreve en memoria para el archivado del RE-36 congelado (al final).
const fakeCloudreve = vi.hoisted(() => ({ files: new Map<string, Buffer>() }))
vi.mock("@/lib/services/cloudreve/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/cloudreve/client")>()),
  ensureCloudreveCollections: async () => undefined,
  putCloudreveKey: async (key: string, buffer: Buffer) => { fakeCloudreve.files.set(key, buffer) },
  statCloudreveKey: async (key: string) => (fakeCloudreve.files.has(key) ? { size: fakeCloudreve.files.get(key)!.length } : null),
}))
vi.mock("@/lib/services/cloudreve/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/cloudreve/settings")>()),
  readCloudreveConfig: async () => ({ baseUrl: "https://cloudreve.test", username: "u", password: "p", sstPath: "storage/sst-documents", hasCredentials: true }),
}))

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  vi.useRealTimers()
  delete testGlobal.__db
  await pg.close()
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpExecutionDeviations)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpActivityScheduleOverrides)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  await inMemoryDb.delete(schema.pdtpSheetActivities)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpReviewRequests)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.pdtpEvidenceUploads)
  await inMemoryDb.delete(schema.preventionExperts)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values([
    { id: "user-1", name: "Cierra", email: "u1@test", hashedPassword: "x", isActive: true },
    { id: "user-2", name: "Aprueba", email: "u2@test", hashedPassword: "x", isActive: true },
  ])
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values([
    { slug: "prevencionista", displayName: "Prevencionista", kind: "role" },
  ])
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena 1", code: "F1", isActive: true },
    { id: "ws-2", name: "Faena 2", code: "F2", isActive: true },
  ])
})

/**
 * El año del programa es el año en curso: cerrar exige que el mes ya haya
 * ocurrido, así que un año futuro (como los 2060 de otros tests) no sirve acá.
 */
const YEAR = new Date().getFullYear()
/** Enero: un mes ya terminado mientras el reloj esté fijo en junio (abajo). */
const MONTH = 1
/**
 * PREV-I02: el mes en curso tampoco se cierra. El reloj se fija a mediados de
 * junio del año en curso para que enero sea siempre un mes terminado, también
 * cuando la suite corre en enero. Sólo se simula `Date`: los timers reales
 * siguen corriendo para PGlite.
 */
const CURRENT_MONTH = 6
vi.setSystemTime(new Date(`${YEAR}-06-15T15:00:00.000Z`))

async function createActiveProgram(cell = { month: MONTH, week: 1, plannedQuantity: 4 }) {
  const { createLegacyPdtpProgramForTests, addPdtpActivity } = await import("@/lib/services/prevention-pdtp")
  const program = await createLegacyPdtpProgramForTests({ year: YEAR, title: `Programa ${YEAR}`, userId: "user-1" })
  const activity = await addPdtpActivity({
    programId: program.id,
    activity: "Charla de seguridad",
    program: "Guía de ejecución",
    responsibleSlugs: ["prevencionista"],
    responsibleDisplay: "Prevencionista",
    sheetCodes: [],
    scheduleMode: "on_demand",
  }, "user-1")
  await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
    id: `${activity.id}-s-${YEAR}-${String(cell.month).padStart(2, "0")}-${cell.week}`,
    activityId: activity.id,
    year: YEAR,
    month: cell.month,
    week: cell.week,
    plannedQuantity: cell.plannedQuantity,
    sourceColumn: "test",
  })
  const [sheet] = await inMemoryDb.select().from(schema.pdtpSheets).where(eq(schema.pdtpSheets.programId, program.id))
  await inMemoryDb.insert(schema.pdtpSheetActivities).values({
    id: `membership-${activity.id}`, sheetId: sheet!.id, sheetCode: "pdtp_general",
    activityId: activity.id, sheetRow: 1, displayOrder: 1,
  })
  // Activado a comienzos de año: todos los meses del año quedan exigibles.
  await inMemoryDb.update(schema.pdtpPrograms)
    .set({ status: "active", activatedAt: `${YEAR}-01-01T00:00:00.000Z` })
    .where(eq(schema.pdtpPrograms.id, program.id))
  const [activated] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id))
  return { program: activated!, activity }
}

const REASON = "Mes revisado con la jefatura de faena y conciliado con las evidencias."

/**
 * Un envío `submitted` escrito directo en la base, sin pasar por
 * `markPdtpExecution`: estas pruebas miden el cierre, no la carga.
 */
async function insertSubmittedExecution(activityId: string, worksiteId: string, id = `exec-${worksiteId}`) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpExecutions).values({
    id, activityId, worksiteId, year: YEAR, month: MONTH, week: 1,
    executedQuantity: 1, status: "submitted", createdAt: now, updatedAt: now,
  })
  return { id }
}

// PREV-M02-B (0334): el archivo de prueba compartido figura como subido por
// user-1 para ws-1, que es quien lo vincula primero en estas pruebas.
beforeEach(async () => {
  await seedPdtpEvidenceUpload(inMemoryDb, { path: EVIDENCE_URL, worksiteId: "ws-1", userId: "user-1" })
})

describe("closePdtpPeriod: la foto congelada", () => {
  it("crea el snapshot con re36, indicadores, desvíos y objetivos, y un digest de 64 caracteres", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { recordPdtpDeviation } = await import("@/lib/services/pdtp/deviations")
    const { program, activity } = await createActiveProgram()

    await recordPdtpDeviation({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      kind: "not_performed", reason: "No se alcanzó a dictar la charla por lluvia en la faena.",
    }, "user-1", "all")

    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    expect(closure.status).toBe("closed")
    expect(closure.version).toBe(1)
    expect(closure.digest).toMatch(/^[a-f0-9]{64}$/)
    expect(closure.id).toBe(`pdtp-close-${program.id}-ws-1-${YEAR}-01`)

    const snapshot = closure.snapshotJson as Record<string, unknown>
    expect(snapshot.schemaVersion).toBe(2)
    expect(snapshot.cutoff).toMatchObject({ year: YEAR, month: MONTH })
    expect(snapshot.re36).toBeTruthy()
    expect(snapshot.indicators).toBeTruthy()
    expect(snapshot.managementReport).toBeTruthy()
    expect(Array.isArray(snapshot.deviations)).toBe(true)
    expect((snapshot.deviations as unknown[]).length).toBe(1)
    expect(Array.isArray(snapshot.objectives)).toBe(true)
    expect(snapshot.programVersion).toMatchObject({ version: program.version })
  })

  it("deja una entrada de control de cambios y una de auditoría con acción 'close'", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    const changeLog = await inMemoryDb.select().from(schema.pdtpChangeLog)
    expect(changeLog.some((entry) => entry.section === `closure:${YEAR}-01`)).toBe(true)
    const audit = await inMemoryDb.select().from(schema.auditLog)
    expect(audit.some((entry) => entry.action === "close" && entry.entityType === "pdtp_period_closure")).toBe(true)
  })

  it("cerrar dos veces incrementa `version` y reemplaza el snapshot", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { program, activity } = await createActiveProgram()

    const first = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    expect(first.version).toBe(1)

    // Reabrir, cargar ejecución aprobada y volver a cerrar: la foto cambia.
    await reopenPdtpPeriod({ closureId: first.id, reason: "Faltaba cargar la evidencia de la charla dictada." }, "user-1", "all")
    const execution = await markPdtpExecution({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1, executedQuantity: 4, evidenceUrl: EVIDENCE_URL,
    }, "user-1", "all")
    await approvePdtpExecution(execution.id, "user-2", "all")

    const second = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    expect(second.id).toBe(first.id)
    expect(second.version).toBe(2)
    expect(second.status).toBe("closed")
    expect(second.digest).not.toBe(first.digest)
    // La reapertura anterior deja de describir el estado vigente.
    expect(second.reopenedByUserId).toBeNull()
    expect(second.reopenReason).toBeNull()

    const rows = await inMemoryDb.select().from(schema.pdtpPeriodClosures)
    expect(rows).toHaveLength(1)
  })

  it("el snapshot es reproducible: cerrar dos veces sin cambios da el mismo digest", async () => {
    const { closePdtpPeriod, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    const first = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    await reopenPdtpPeriod({ closureId: first.id, reason: "Se revisa de nuevo sin cambiar ningún dato." }, "user-1", "all")
    const second = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    expect(second.digest).toBe(first.digest)
  })
})

describe("un mes ya cerrado no se cierra de nuevo sin reabrirlo", () => {
  async function input() {
    const { program } = await createActiveProgram()
    return { programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON }
  }

  it("el segundo cierre se rechaza y la versión, la firma y el aviso quedan intactos", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const data = await input()
    const first = await closePdtpPeriod(data, "user-1", "all")
    const sentAt = new Date().toISOString()
    await inMemoryDb.update(schema.pdtpPeriodClosures).set({ distributedAt: sentAt, deliveredToCphsAt: sentAt })
    const before = await inMemoryDb.select().from(schema.pdtpPeriodClosures)

    await expect(closePdtpPeriod(data, "user-1", "all")).rejects.toThrow(/ya está cerrado/i)

    expect(await inMemoryDb.select().from(schema.pdtpPeriodClosures)).toEqual(before)
    expect(before[0]).toMatchObject({ id: first.id, version: 1 })
  })

  it("dos primeros cierres a la vez: pasa uno solo", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const data = await input()

    const results = await Promise.allSettled([closePdtpPeriod(data, "user-1", "all"), closePdtpPeriod(data, "user-1", "all")])

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"])
    expect(await inMemoryDb.select({ version: schema.pdtpPeriodClosures.version }).from(schema.pdtpPeriodClosures)).toEqual([{ version: 1 }])
  })

  it("el diálogo lo dice antes de pulsar, con el camino a Cierres; reabierto vuelve a poder cerrarse", async () => {
    const { closePdtpPeriod, reopenPdtpPeriod, getPdtpPeriodCloseBlockers, isPdtpPeriodAlreadyClosed } = await import("@/lib/services/pdtp/period-closures")
    const data = await input()
    const closure = await closePdtpPeriod(data, "user-1", "all")

    const blockers = await getPdtpPeriodCloseBlockers(data)
    expect(isPdtpPeriodAlreadyClosed(blockers)).toBe(true)
    expect(blockers).toEqual([{
      key: "already_closed",
      message: expect.stringMatching(new RegExp(`^[A-Z][a-z]+ ${YEAR} ya está cerrado\\. Para corregirlo, reábrelo desde Cierres\\.$`)),
      href: `/prevencion/pdtp/${data.programId}/cierres`,
      actionLabel: "Ver cierres",
    }])

    await reopenPdtpPeriod({ closureId: closure.id, reason: "Se corrige un registro del mes." }, "user-1", "all")
    expect(await getPdtpPeriodCloseBlockers(data)).toEqual([])
  })
})

describe("closePdtpPeriod: validaciones", () => {
  it("no cierra un mes futuro", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR + 1, month: 12, reason: REASON,
    }, "user-1", "all")).rejects.toThrow()
  })

  // PREV-I02: la comparación era `month > current.month`, y el mes vigente se
  // congelaba antes de terminar — contra su propio comentario.
  it("no cierra el mes en curso: todavía no termina", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram({ month: CURRENT_MONTH, week: 1, plannedQuantity: 2 })

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: CURRENT_MONTH, reason: REASON,
    }, "user-1", "all")).rejects.toThrow(/aún no termina/i)
    expect(await inMemoryDb.select().from(schema.pdtpPeriodClosures)).toEqual([])
  })

  // PREV-I02: un envío `submitted` de un mes cerrado ya no se puede aprobar ni
  // rechazar hasta reabrir; la foto además lo congelaba como no ejecutado.
  it("no cierra un mes con envíos pendientes de aprobación y dice cuántos son", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    await insertSubmittedExecution(activity.id, "ws-1")

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")).rejects.toThrow(/1 envío pendiente de aprobación/i)
    expect(await inMemoryDb.select().from(schema.pdtpPeriodClosures)).toEqual([])
  })

  // PREV-C07: un "No aplica" en revisión todavía cuenta en el denominador; si
  // el mes se congela así, aprobarlo después ya no cambiaría la foto.
  it("no cierra un mes con 'no aplica' en revisión y dice cuántos son", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { recordPdtpDeviation, reviewPdtpNotApplicable } = await import("@/lib/services/pdtp/deviations")
    const { program, activity } = await createActiveProgram()
    const deviation = await recordPdtpDeviation({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      kind: "not_applicable", reason: "La faena estuvo detenida toda la semana por mantención.",
    }, "user-1", "all")

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")).rejects.toThrow(/1 desvío \("no aplica" o reprogramación\) en revisión/i)

    await reviewPdtpNotApplicable({ deviationId: deviation.id, decision: "approve" }, "user-2", "all")
    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")).resolves.toMatchObject({ status: "closed" })
  })

  it("los envíos pendientes de otra faena no impiden cerrar esta", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    await insertSubmittedExecution(activity.id, "ws-2")

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")).resolves.toMatchObject({ status: "closed" })
  })

  it("no cierra un mes anterior a la activación del programa", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram({ month: 6, week: 1, plannedQuantity: 2 })
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ activatedAt: `${YEAR}-06-01T00:00:00.000Z` })
      .where(eq(schema.pdtpPrograms.id, program.id))

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: 1, reason: REASON,
    }, "user-1", "all")).rejects.toThrow(/no estaba activo/i)
  })

  it("una faena fuera del alcance del usuario falla", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-2", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", ["ws-1"])).rejects.toThrow()
  })

  it("exige un motivo de al menos 10 caracteres", async () => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    await expect(closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: "corto",
    }, "user-1", "all")).rejects.toThrow()
  })
})

describe("mes cerrado: bloqueo de escrituras", () => {
  async function closedProgram() {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const created = await createActiveProgram()
    const closure = await closePdtpPeriod({
      programId: created.program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    return { ...created, closure }
  }

  it("rechaza `markPdtpExecution` en el mes cerrado", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { activity } = await closedProgram()

    await expect(markPdtpExecution({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1, executedQuantity: 1,
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  // Cerrar con envíos pendientes ya no se permite (PREV-I02), pero el guard
  // de escritura sigue siendo la defensa: un envío que se cuele en carrera con
  // el cierre, o uno anterior a esta regla, tampoco se aprueba en mes cerrado.
  it("rechaza `approvePdtpExecution` de un envío pendiente en el mes cerrado", async () => {
    const { approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()

    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    const execution = await insertSubmittedExecution(activity.id, "ws-1")

    await expect(approvePdtpExecution(execution.id, "user-2", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza `rejectPdtpExecution` en el mes cerrado", async () => {
    const { rejectPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()

    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    const execution = await insertSubmittedExecution(activity.id, "ws-1")

    await expect(rejectPdtpExecution(execution.id, "user-2", "No corresponde", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza `recordPdtpDeviation` en el mes cerrado", async () => {
    const { recordPdtpDeviation } = await import("@/lib/services/pdtp/deviations")
    const { activity } = await closedProgram()

    await expect(recordPdtpDeviation({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      kind: "not_performed", reason: "No se alcanzó a dictar la charla por lluvia en la faena.",
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza un `reprogrammed` cuyo DESTINO cae en un mes cerrado, aunque el origen esté abierto", async () => {
    const { recordPdtpDeviation } = await import("@/lib/services/pdtp/deviations")
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram({ month: 2, week: 1, plannedQuantity: 3 })

    // Se cierra ENERO (destino); febrero (origen) queda abierto.
    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: 1, reason: REASON,
    }, "user-1", "all")

    await expect(recordPdtpDeviation({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: 2, week: 1,
      kind: "reprogrammed", reason: "Se mueve la charla a la semana de enero por disponibilidad.",
      targetMonth: 1, targetWeek: 2,
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza `withdrawPdtpDeviation` en el mes cerrado", async () => {
    const { recordPdtpDeviation, withdrawPdtpDeviation } = await import("@/lib/services/pdtp/deviations")
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()

    const deviation = await recordPdtpDeviation({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      kind: "not_performed", reason: "No se alcanzó a dictar la charla por lluvia en la faena.",
    }, "user-1", "all")
    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    await expect(withdrawPdtpDeviation({
      deviationId: deviation.id, reason: "Se retira porque la charla sí se dictó ese día.",
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza `setPdtpActivityOverride` en el mes cerrado", async () => {
    const { setPdtpActivityOverride } = await import("@/lib/services/pdtp/overrides")
    const { activity } = await closedProgram()

    await expect(setPdtpActivityOverride({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      plannedQuantity: 9, reason: "Ajuste de meta por dotación de la faena.",
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  it("rechaza `deletePdtpActivityOverride` en el mes cerrado", async () => {
    // Borrar un override devuelve la meta al valor global del catálogo: cambia
    // el planificado del mes igual que crearlo. Sin este guard, el bloqueo del
    // cierre se podía saltar por la puerta de atrás.
    const { setPdtpActivityOverride, deletePdtpActivityOverride } = await import("@/lib/services/pdtp/overrides")
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()

    await setPdtpActivityOverride({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      plannedQuantity: 9, reason: "Ajuste de meta por dotación de la faena.",
    }, "user-1", "all")
    await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    await expect(deletePdtpActivityOverride({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      reason: "Se revierte la meta especial de la faena.",
    }, "user-1", "all")).rejects.toThrow(/cerrado/i)
  })

  it("`deletePdtpActivityOverride` sigue funcionando en un mes abierto", async () => {
    const { setPdtpActivityOverride, deletePdtpActivityOverride } = await import("@/lib/services/pdtp/overrides")
    const { activity } = await createActiveProgram()

    await setPdtpActivityOverride({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      plannedQuantity: 9, reason: "Ajuste de meta por dotación de la faena.",
    }, "user-1", "all")
    // M-06: volver al catálogo desde una meta mayor es una reducción y queda
    // en revisión; lo que importa acá es que el mes abierto no la bloquea.
    await expect(deletePdtpActivityOverride({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      reason: "Se revierte la meta especial de la faena.",
    }, "user-1", "all")).resolves.toMatchObject({ status: expect.stringMatching(/applied|pending_review/) })
  })

  it("no bloquea otra faena ni otro mes", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { activity } = await closedProgram()

    // Otra faena, mismo mes. PREV-M02-B: el archivo, subido para esa faena.
    await seedPdtpEvidenceUpload(inMemoryDb, { path: EVIDENCE_URL, worksiteId: "ws-2", userId: "user-1" })
    await expect(markPdtpExecution({
      activityId: activity.id, worksiteId: "ws-2", year: YEAR, month: MONTH, week: 1, executedQuantity: 1, evidenceUrl: EVIDENCE_URL,
    }, "user-1", "all")).resolves.toBeTruthy()
  })
})

describe("reopenPdtpPeriod", () => {
  it("exige un motivo de al menos 10 caracteres", async () => {
    const { closePdtpPeriod, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()
    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    await expect(reopenPdtpPeriod({ closureId: closure.id, reason: "corto" }, "user-1", "all")).rejects.toThrow()
  })

  it("vuelve a permitir escrituras y conserva el snapshot", async () => {
    const { closePdtpPeriod, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const { program, activity } = await createActiveProgram()

    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    const reopened = await reopenPdtpPeriod({
      closureId: closure.id, reason: "Faltaba cargar la evidencia de la charla dictada el día 12.",
    }, "user-1", "all")

    expect(reopened.status).toBe("reopened")
    expect(reopened.reopenedByUserId).toBe("user-1")
    // La foto que ya se distribuyó no se borra al reabrir.
    expect(reopened.digest).toBe(closure.digest)
    expect(reopened.snapshotJson).toBeTruthy()

    await expect(markPdtpExecution({
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1, executedQuantity: 2, evidenceUrl: EVIDENCE_URL,
    }, "user-1", "all")).resolves.toBeTruthy()
  })

  it("no reabre dos veces", async () => {
    const { closePdtpPeriod, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()
    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    await reopenPdtpPeriod({ closureId: closure.id, reason: "Se reabre para corregir la evidencia." }, "user-1", "all")

    await expect(reopenPdtpPeriod({
      closureId: closure.id, reason: "Se reabre otra vez para corregir la evidencia.",
    }, "user-1", "all")).rejects.toThrow(/ya está reabierto/i)
  })
})

describe("acreditación por integración y `driftedSinceClose`", () => {
  it("la acreditación por integración sigue pasando en un mes cerrado y el cierre queda marcado como desviado", async () => {
    const { closePdtpPeriod, getPdtpPeriodClosure } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()

    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    expect((await getPdtpPeriodClosure(closure.id, "all"))!.driftedSinceClose).toBe(false)

    // Una ejecución `origin: 'integration'` escrita directamente: es lo que
    // `accreditPdtpFromEvent` deja en la tabla, y el punto es que el cierre NO
    // la impide (un hecho de otro módulo no puede fallar por esto).
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: `exec-integration-${activity.id}`,
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      executedQuantity: 4, status: "approved", origin: "integration",
      approvedByUserId: "user-2", approvedAt: now, executedAt: now, createdAt: now, updatedAt: now,
    })

    const afterDrift = await getPdtpPeriodClosure(closure.id, "all")
    expect(afterDrift!.driftedSinceClose).toBe(true)
    // La foto congelada no cambió: sigue siendo lo que se distribuyó.
    expect(afterDrift!.digest).toBe(closure.digest)
  })

  it("el reporte D6 lista los cierres vigentes que quedaron desviados, sin escribir nada", async () => {
    const { closePdtpPeriod, reportPdtpPeriodClosureDrift } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")
    expect((await reportPdtpPeriodClosureDrift()).drifted).toEqual([])

    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: `exec-d6-${activity.id}`,
      activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: MONTH, week: 1,
      executedQuantity: 4, status: "approved", origin: "integration",
      approvedByUserId: "user-2", approvedAt: now, executedAt: now, createdAt: now, updatedAt: now,
    })
    const before = await inMemoryDb.select().from(schema.pdtpPeriodClosures)

    const report = await reportPdtpPeriodClosureDrift()
    expect(report.checked).toBeGreaterThanOrEqual(1)
    expect(report.drifted).toContainEqual(expect.objectContaining({
      closureId: closure.id, programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH,
    }))
    expect(await inMemoryDb.select().from(schema.pdtpPeriodClosures)).toEqual(before)
  })
})

describe("W1-N02 — la foto del cierre no depende del día en que se recalcula", () => {
  it("pasar de mes no marca como desviado un cierre sin cambios reales", async () => {
    const { closePdtpPeriod, getPdtpPeriodClosure } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    // Plan en julio: el "cumplimiento a la fecha" de junio y el de julio
    // difieren, así que si la foto lo midiera contra hoy, cambiaría.
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
      id: `${activity.id}-s-jul`, activityId: activity.id, year: YEAR, month: 7, week: 1, plannedQuantity: 2, sourceColumn: "manual",
    })
    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    vi.setSystemTime(new Date(`${YEAR}-07-20T15:00:00.000Z`))
    try {
      expect((await getPdtpPeriodClosure(closure.id, "all"))!.driftedSinceClose).toBe(false)
    } finally {
      vi.setSystemTime(new Date(`${YEAR}-06-15T15:00:00.000Z`))
    }
  })

  it("aprobar trabajo de un mes posterior no marca como desviado el cierre anterior", async () => {
    const { closePdtpPeriod, getPdtpPeriodClosure } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
      id: `${activity.id}-s-may`, activityId: activity.id, year: YEAR, month: 5, week: 1, plannedQuantity: 1, sourceColumn: "manual",
    })
    const closure = await closePdtpPeriod({
      programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON,
    }, "user-1", "all")

    // Trabajo de mayo, aprobado después del cierre de enero.
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: `exec-may-${activity.id}`, activityId: activity.id, worksiteId: "ws-1", year: YEAR, month: 5, week: 1,
      executedQuantity: 1, status: "approved", origin: "manual", evidenceUrl: EVIDENCE_URL,
      executedByUserId: "user-1", approvedByUserId: "user-2", approvedAt: now, executedAt: now, createdAt: now, updatedAt: now,
    })
    expect((await getPdtpPeriodClosure(closure.id, "all"))!.driftedSinceClose).toBe(false)
  })
})

describe("listPdtpPeriodClosures", () => {
  it("lista los cierres del programa con faena y autor, acotado al alcance", async () => {
    const { closePdtpPeriod, listPdtpPeriodClosures } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    await closePdtpPeriod({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON }, "user-1", "all")
    await closePdtpPeriod({ programId: program.id, worksiteId: "ws-2", year: YEAR, month: MONTH, reason: REASON }, "user-1", "all")

    const all = await listPdtpPeriodClosures(program.id, "all")
    expect(all).toHaveLength(2)
    expect(all[0]!.closedByName).toBe("Cierra")
    expect(all.map((row) => row.worksiteName).sort()).toEqual(["Faena 1", "Faena 2"])

    const scoped = await listPdtpPeriodClosures(program.id, ["ws-1"])
    expect(scoped).toHaveLength(1)
    expect(scoped[0]!.worksiteId).toBe("ws-1")
  })
})

describe("archivado del RE-36 congelado en Cloudreve", () => {
  it("cada versión del cierre es su propia copia; la reemplazada no se imprime con su nombre", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const storage = mkdtempSync(path.join(tmpdir(), "pdtp-closure-archive-"))
    const previous = { storage: process.env.STORAGE_PATH, flag: process.env.GENERATED_DOCS_ARCHIVE_ENABLED }
    process.env.STORAGE_PATH = storage
    process.env.GENERATED_DOCS_ARCHIVE_ENABLED = "true"
    fakeCloudreve.files.clear()
    try {
      const { closePdtpPeriod, reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
      const { drainGeneratedDocuments } = await import("@/lib/services/generated-documents/drain")
      await inMemoryDb.delete(schema.generatedDocumentArchives)
      await inMemoryDb.insert(schema.systemSettings).values({ key: "storage.generated_docs.enabled", value: "true" })
        .onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: "true" } })
      const { program } = await createActiveProgram()

      const first = await closePdtpPeriod({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON }, "user-1", "all")
      await reopenPdtpPeriod({ closureId: first.id, reason: "Faltaba cargar la evidencia de la charla dictada." }, "user-1", "all")
      await closePdtpPeriod({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON }, "user-1", "all")

      const queued = await inMemoryDb.select().from(schema.generatedDocumentArchives)
      expect(queued.map((row) => [row.kind, row.milestone, row.revision, row.documentYear]).sort()).toEqual([
        ["pdtp_cierre", "cierre", 1, YEAR],
        ["pdtp_cierre", "cierre", 2, YEAR],
      ])

      const summary = await drainGeneratedDocuments()
      expect(summary).toMatchObject({ processed: 2, uploaded: 1, superseded: 1 })
      const key = `Documentos generados/Faena 1/RE-36-PDTP-${YEAR}-01-F1-cierre-v2.xlsx`
      expect([...fakeCloudreve.files.keys()]).toEqual([key])
      // Un .xlsx es un ZIP: el libro se armó de verdad desde la foto.
      expect(fakeCloudreve.files.get(key)!.subarray(0, 2).toString("latin1")).toBe("PK")
    } finally {
      await inMemoryDb.delete(schema.systemSettings)
      // Asignar `undefined` a process.env deja el texto "undefined": se borra.
      if (previous.storage === undefined) delete process.env.STORAGE_PATH
      else process.env.STORAGE_PATH = previous.storage
      if (previous.flag === undefined) delete process.env.GENERATED_DOCS_ARCHIVE_ENABLED
      else process.env.GENERATED_DOCS_ARCHIVE_ENABLED = previous.flag
      rmSync(storage, { recursive: true, force: true })
    }
  })
})


/* PRG-06 (art. 52 N°15 DS 44): el cierre mensual es el informe mensual de avance
 * y lo firma el experto en prevención vigente. */
describe("closePdtpPeriod: firma del experto en prevención", () => {
  async function registerExpert(userId: string | null, validFrom = `${YEAR}-01-01`) {
    await inMemoryDb.insert(schema.preventionExperts).values({
      id: "exp-1", userId, fullName: "Experta Vigente", category: "profesional", contractKind: "planta",
      weeklyHours: 44, validFrom, isActive: true, createdByUserId: "user-1",
    })
  }
  const close = async (programId: string, userId = "user-1") => {
    const { closePdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    return closePdtpPeriod({ programId, worksiteId: "ws-1", year: YEAR, month: MONTH, reason: REASON }, userId, "all")
  }

  it("si quien cierra es el experto vigente, el informe queda firmado al cerrar", async () => {
    const { program } = await createActiveProgram()
    await registerExpert("user-1")

    const closure = await close(program.id)

    expect(closure.expertId).toBe("exp-1")
    expect(closure.expertSignedAt).toBeTruthy()
  })

  it("si lo cierra otra persona, queda pendiente de la firma del experto; sólo el experto la pone", async () => {
    const { signPdtpPeriodClosureAsExpert } = await import("@/lib/services/pdtp/period-closures")
    const { pdtpClosureSignatureState } = await import("@/lib/services/pdtp/period-closure-notice")
    const { program } = await createActiveProgram()
    await registerExpert("user-2")

    const closure = await close(program.id, "user-1")
    expect(closure.expertId).toBe("exp-1")
    expect(closure.expertSignedAt).toBeNull()
    expect(pdtpClosureSignatureState(closure).label).toBe("Pendiente de firma del experto")

    // Quien cerró no es el experto: no puede firmar por él.
    await expect(signPdtpPeriodClosureAsExpert({ closureId: closure.id }, "user-1", "all")).rejects.toThrow(/Experta Vigente/)

    const signed = await signPdtpPeriodClosureAsExpert({ closureId: closure.id }, "user-2", "all")
    expect(signed.expertSignedAt).toBeTruthy()
    // Idempotente: firmar de nuevo devuelve la misma firma.
    const again = await signPdtpPeriodClosureAsExpert({ closureId: closure.id }, "user-2", "all")
    expect(again.expertSignedAt).toBe(signed.expertSignedAt)
  })

  it("sin experto registrado se cierra igual, sin firma, y el estado lo dice", async () => {
    const { pdtpClosureSignatureState } = await import("@/lib/services/pdtp/period-closure-notice")
    const { signPdtpPeriodClosureAsExpert } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    const closure = await close(program.id)

    expect(closure.status).toBe("closed")
    expect(closure.expertId).toBeNull()
    expect(pdtpClosureSignatureState(closure).kind).toBe("no_expert")
    await expect(signPdtpPeriodClosureAsExpert({ closureId: closure.id }, "user-1", "all")).rejects.toThrow(/Departamento de Prevención/)
  })

  it("cerrar de nuevo (foto nueva) repite la firma: el informe nuevo no hereda la anterior", async () => {
    const { reopenPdtpPeriod } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()
    await registerExpert("user-1")
    const first = await close(program.id)
    expect(first.expertSignedAt).toBeTruthy()

    await reopenPdtpPeriod({ closureId: first.id, reason: "Faltaba cargar la evidencia del mes." }, "user-1", "all")
    await inMemoryDb.update(schema.preventionExperts).set({ userId: "user-2" })
    const second = await close(program.id, "user-1")

    expect(second.version).toBe(2)
    expect(second.expertSignedAt).toBeNull()
    expect(second.deliveredToCphsAt).toBeNull()
  })
})

describe("getPdtpPeriodCloseBlockers: lo que impide cerrar, a la vista antes de pulsar (PRG-13)", () => {
  it("lista los envíos sin aprobar con la acción para resolverlos", async () => {
    const { getPdtpPeriodCloseBlockers } = await import("@/lib/services/pdtp/period-closures")
    const { program, activity } = await createActiveProgram()
    await insertSubmittedExecution(activity.id, "ws-1")

    const blockers = await getPdtpPeriodCloseBlockers({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH })

    expect(blockers).toHaveLength(1)
    expect(blockers[0]).toMatchObject({ key: "submissions", actionLabel: "Ir a aprobar" })
    expect(blockers[0]!.message).toMatch(/1 envío sin aprobar/)
    expect(blockers[0]!.href).toContain(`programId=${program.id}`)
  })

  it("sin pendientes no hay bloqueos, y el mes en curso se rechaza por no haber terminado", async () => {
    const { getPdtpPeriodCloseBlockers } = await import("@/lib/services/pdtp/period-closures")
    const { program } = await createActiveProgram()

    expect(await getPdtpPeriodCloseBlockers({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: MONTH })).toEqual([])
    const current = await getPdtpPeriodCloseBlockers({ programId: program.id, worksiteId: "ws-1", year: YEAR, month: CURRENT_MONTH })
    expect(current.map((blocker) => blocker.key)).toContain("not_ended")
  })
})
