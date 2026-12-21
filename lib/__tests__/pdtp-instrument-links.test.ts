/**
 * lib/__tests__/pdtp-instrument-links.test.ts
 *
 * Servicio de vínculos entre actividades del PDTP e instrumentos (cursos,
 * plantillas, planes, tipos documentales), el mismo desde los dos lados de la
 * interfaz.
 *
 * Fija: que agregar o quitar un instrumento no toca a los demás, que repetir no
 * duplica, que una huella vieja no escribe, los permisos y el alcance en ambos
 * sentidos, el lote atómico, el estado por faena, el cierre de período y la
 * materialización de los números heredados al crear el primer binding.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, isNull } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { TRAINING_CATALOG_VERSIONS } from "@/lib/prevention/training-occurrences-catalog"
import { PDTP_2026_CATALOG_ACTIVITIES } from "@/lib/services/pdtp-adapters/catalog-activities-2026"
import { chileDateParts, todayInChile } from "@/lib/utils"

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

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const links = await import("@/lib/services/pdtp/instrument-links")
const linkState = await import("@/lib/services/pdtp/link-state")
const catalog = await import("@/lib/services/pdtp/instrument-catalog")
const bindings = await import("@/lib/services/pdtp/accreditation-bindings")
const contract = await import("@/lib/services/pdtp/instrument-links-contract")

const YEAR = chileDateParts().year
const USER = "user-links-1"
const WS_A = "ws-links-a"
const WS_B = "ws-links-b"
const PROGRAM = "pdtp-links-v1"
const PROGRAM_V2 = "pdtp-links-v2"
const PROGRAM_NEXT_YEAR = "pdtp-links-next"
const OTHER_PROGRAM = "pdtp-links-other"
const CAT_TRAINING = "pdtp-catalog-links-training"
const CAT_INSPECTION = "pdtp-catalog-links-inspection"
const CAT_OTHER = "pdtp-catalog-links-other"
const ACT_TRAINING = "act-links-training"
const ACT_INSPECTION = "act-links-inspection"
const ACT_OTHER = "act-links-other"
const COURSE_A = "course-links-a"
const COURSE_B = "course-links-b"
const COURSE_C = "course-links-c"
const COURSE_OFF = "course-links-off"
const [LEGACY, TARGET] = PDTP_2026_CATALOG_ACTIVITIES.filter((item) => item.status === "active") as [typeof PDTP_2026_CATALOG_ACTIVITIES[number], typeof PDTP_2026_CATALOG_ACTIVITIES[number]]
const CATALOG_VERSION = TRAINING_CATALOG_VERSIONS[TRAINING_CATALOG_VERSIONS.length - 1]!

const ref = (courseId: string) => ({ sourceType: "capacitacion_ocurrencia", sourceId: courseId, eventType: "close" as const })

const MANAGE = ["prevention:pdtp:view", "prevention:pdtp:program:manage", "prevention:training:record", "prevention:training:view", "prevention:inspections:manage"]
const manager = { userId: USER, userEmail: "links@example.test", access: { scope: "all" as const, permissions: MANAGE } }
const scopedToA = { userId: USER, access: { scope: [WS_A], permissions: MANAGE } }
const noManage = { userId: USER, access: { scope: "all" as const, permissions: ["prevention:pdtp:view", "prevention:training:record"] } }
const noTrainingConfig = { userId: USER, access: { scope: "all" as const, permissions: ["prevention:pdtp:view", "prevention:pdtp:program:manage"] } }

async function seedCatalogActivity(id: string, code: string, title: string) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id, code, status: "active", currentRevision: 1, createdAt: now, updatedAt: now })
  await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
    id: `${id}-r1`, catalogActivityId: id, revision: 1, title, description: `Descripción de ${title}`, executionGuidance: "Ejecutar", createdAt: now,
  })
}

async function seedProgram(id: string, input: { year: number; version: number; status: string; memberIds: string[] }) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id, version: input.version, year: input.year, title: `PDTP ${input.year} v${input.version}`, status: input.status,
    elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
    complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    appliesToAllWorksites: false, createdAt: now, updatedAt: now,
  })
  if (input.memberIds.length > 0) {
    await inMemoryDb.insert(schema.pdtpProgramWorksites).values(input.memberIds.map((worksiteId) => ({
      id: `${id}-${worksiteId}`, programId: id, worksiteId, isActive: true, addedAt: now,
    })))
  }
}

async function seedActivity(input: {
  id: string; programId: string; n: number; catalogActivityId: string
  connector: string | null; mode?: "instrument" | "native_event" | "manual" | null; title?: string
}) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpActivities).values({
    id: input.id, programId: input.programId, n: input.n, catalogActivityId: input.catalogActivityId, catalogRevision: 1,
    activity: input.title ?? `Actividad ${input.n}`, program: "Prevención", responsibleSlugs: ["prevencionista"],
    responsibleDisplay: "Prevencionista", scheduleMode: "on_demand", scheduleClassificationStatus: "confirmed",
    mechanism: "enganche", sourceSheetRow: input.n, createdAt: now, updatedAt: now,
  })
  if (input.connector) {
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `${input.id}-cfg`, activityId: input.id, destinationConnectorKey: input.connector,
      accreditationMode: input.mode ?? null, createdAt: now, updatedAt: now,
    })
  }
}

async function seedCourse(id: string, code: string, extra: Partial<typeof schema.preventionTrainingCatalogItems.$inferInsert> = {}) {
  await inMemoryDb.insert(schema.preventionTrainingCatalogItems).values({
    id, code, title: `Curso ${code}`, itemType: "course", audience: "Todos", catalogVersion: CATALOG_VERSION,
    sourceRow: 1, sortOrder: 1, isActive: true, ...extra,
  })
}

async function openLinks(activityId = ACT_TRAINING) {
  return inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks).where(and(
    eq(schema.pdtpActivityInstrumentLinks.activityId, activityId),
    isNull(schema.pdtpActivityInstrumentLinks.validUntil),
  ))
}

async function allLinks() {
  return inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks)
}

async function overview(activityId = ACT_TRAINING, scope: string[] | "all" = "all") {
  const result = await linkState.loadPdtpActivityLinkOverview(activityId, scope)
  if (!result) throw new Error("La actividad no tiene vista general.")
  return result
}

/** Las revisiones del catálogo son inmutables: se siembran una vez y no se borran entre pruebas. */
beforeAll(async () => {
  await seedCatalogActivity(CAT_TRAINING, "PDT-LINKS-CURSOS", "Capacitar a la dotación")
  await seedCatalogActivity(CAT_INSPECTION, "PDT-LINKS-INSPECCION", "Inspeccionar el área")
  await seedCatalogActivity(CAT_OTHER, "PDT-LINKS-OTRA", "Actividad de otra faena")
  await seedCatalogActivity(LEGACY.id, LEGACY.code, "Actividad heredada")
  await seedCatalogActivity(TARGET.id, TARGET.code, "Actividad destino")
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values({ id: USER, name: "Prevención Test", email: "links-prev@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena Alfa", code: "FA", isActive: true },
    { id: WS_B, name: "Faena Beta", code: "FB", isActive: true },
  ])
  await seedProgram(PROGRAM, { year: YEAR, version: 1, status: "active", memberIds: [WS_A, WS_B] })
  await seedProgram(OTHER_PROGRAM, { year: YEAR + 1, version: 1, status: "draft", memberIds: [WS_B] })
  await seedActivity({ id: ACT_TRAINING, programId: PROGRAM, n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument", title: "Capacitar a la dotación" })
  await seedActivity({ id: ACT_INSPECTION, programId: PROGRAM, n: 2, catalogActivityId: CAT_INSPECTION, connector: "inspections", mode: "instrument" })
  await seedActivity({ id: ACT_OTHER, programId: OTHER_PROGRAM, n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
  await seedCourse(COURSE_A, "CUR-001")
  await seedCourse(COURSE_B, "CUR-002")
  await seedCourse(COURSE_C, "CUR-003")
  await seedCourse(COURSE_OFF, "CUR-004", { isActive: false })
})

describe("vínculos entre una actividad y sus instrumentos", () => {
  it("agregar un curso B conserva el curso A", async () => {
    const first = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const second = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B) }, manager)

    expect(first.changed).toBe(true)
    expect(second.changed).toBe(true)
    expect(second.fingerprint).not.toBe(first.fingerprint)
    const open = await openLinks()
    expect(open).toHaveLength(2)
    expect(open.map((row) => row.origin)).toEqual(["manual", "manual"])
    const current = await overview()
    expect(current.links.map((link) => link.instrument.code).sort()).toEqual(["CUR-001", "CUR-002"])
    expect(current.state).toBe("configured")
    // La compatibilidad nace `linked`: no se propaga a otros programas por catálogo.
    const rows = await inMemoryDb.select().from(schema.pdtpAccreditationBindings)
    expect(rows.map((row) => row.applicationScope)).toEqual(["linked", "linked"])
  })

  it("quitar B conserva A y deja B cerrado con la fecha de hoy, sin borrarlo", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const b = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B) }, manager)

    const result = await links.unlinkPdtpInstrument({ linkId: b.linkId!, reason: "Ya no se usa este curso." }, manager)

    expect(result.changed).toBe(true)
    const open = await openLinks()
    expect(open.map((row) => row.id)).toEqual([a.linkId])
    const [closed] = await inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks).where(eq(schema.pdtpActivityInstrumentLinks.id, b.linkId!))
    expect(closed!.validUntil).toBe(todayInChile())
    expect(closed!.endReason).toBe("Ya no se usa este curso.")
    expect(closed!.endedByUserId).toBe(USER)
    expect(await allLinks()).toHaveLength(2)
  })

  it("exige un motivo de al menos 10 caracteres para desvincular y no escribe sin él", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    await expect(links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "corto" }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
    expect(await openLinks()).toHaveLength(1)
  })

  it("quitar el último vínculo no revive los números heredados del curso", async () => {
    const legacy = LEGACY
    const target = TARGET
    await inMemoryDb.update(schema.preventionTrainingCatalogItems)
      .set({ pdtpActivityNumbers: [legacy.legacyNumber] })
      .where(eq(schema.preventionTrainingCatalogItems.id, COURSE_A))
    await seedProgram("pdtp-links-legacy", { year: YEAR + 2, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-legacy", programId: "pdtp-links-legacy", n: 5, catalogActivityId: target.id, connector: "training", mode: "instrument" })

    expect(await bindings.resolvePdtpAccreditationTarget({ ...ref(COURSE_A), legacyActivityNumbers: [legacy.legacyNumber] }))
      .toEqual({ activityNumbers: [legacy.legacyNumber], instrumentBindingIds: [] })

    const linked = await links.linkPdtpInstrument({ activityId: "act-links-legacy", instrument: ref(COURSE_A) }, manager)
    await links.unlinkPdtpInstrument({ linkId: linked.linkId!, reason: "Se quita el único vínculo." }, manager)

    const target2 = await bindings.resolvePdtpAccreditationTarget({ ...ref(COURSE_A), legacyActivityNumbers: [legacy.legacyNumber] })
    expect(target2.activityNumbers).toBeUndefined()
    expect(target2.catalogActivityIds).toEqual([legacy.id])
  })

  it("materializa los números heredados como bindings de catálogo en el primer binding del instrumento", async () => {
    const legacy = LEGACY
    const target = TARGET
    await inMemoryDb.update(schema.preventionTrainingCatalogItems)
      .set({ pdtpActivityNumbers: [legacy.legacyNumber] })
      .where(eq(schema.preventionTrainingCatalogItems.id, COURSE_A))
    await seedProgram("pdtp-links-legacy", { year: YEAR + 2, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-legacy", programId: "pdtp-links-legacy", n: 5, catalogActivityId: target.id, connector: "training", mode: "instrument" })

    await links.linkPdtpInstrument({ activityId: "act-links-legacy", instrument: ref(COURSE_A) }, manager)

    const rows = await inMemoryDb.select().from(schema.pdtpAccreditationBindings).where(eq(schema.pdtpAccreditationBindings.sourceId, COURSE_A))
    const byCatalog = new Map(rows.map((row) => [row.catalogActivityId, row]))
    expect(byCatalog.get(legacy.id)).toMatchObject({ applicationScope: "catalog", isActive: true })
    expect(byCatalog.get(target.id)).toMatchObject({ applicationScope: "linked", isActive: true })
    // Ya no cae a los números: lo que acreditaba por número sigue acreditando por catálogo.
    const resolved = await bindings.resolvePdtpAccreditationTarget({ ...ref(COURSE_A), legacyActivityNumbers: [legacy.legacyNumber] })
    expect(resolved.activityNumbers).toBeUndefined()
    expect(resolved.catalogActivityIds).toEqual([legacy.id])
    expect(resolved.instrumentBindingIds).toHaveLength(2)
  })

  it("reutiliza tal cual el binding de catálogo cuando el vínculo cae en la actividad que ya acreditaba por número", async () => {
    const legacy = LEGACY
    await inMemoryDb.update(schema.preventionTrainingCatalogItems)
      .set({ pdtpActivityNumbers: [legacy.legacyNumber] })
      .where(eq(schema.preventionTrainingCatalogItems.id, COURSE_A))
    await seedProgram("pdtp-links-legacy", { year: YEAR + 2, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-legacy", programId: "pdtp-links-legacy", n: 5, catalogActivityId: legacy.id, connector: "training", mode: "instrument" })

    await links.linkPdtpInstrument({ activityId: "act-links-legacy", instrument: ref(COURSE_A) }, manager)

    const rows = await inMemoryDb.select().from(schema.pdtpAccreditationBindings).where(eq(schema.pdtpAccreditationBindings.sourceId, COURSE_A))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ applicationScope: "catalog", isActive: true })
  })

  it("repetir el mismo vínculo es idempotente: no duplica filas ni auditoría", async () => {
    const first = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const again = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    // Con la huella vieja también: repetir va antes de comparar huellas.
    const staleFingerprint = await links.linkPdtpInstrument({
      activityId: ACT_TRAINING, instrument: ref(COURSE_A), expectedFingerprint: "l0-00000000",
    }, manager)

    expect(again).toEqual({ linkId: first.linkId, changed: false, fingerprint: first.fingerprint })
    expect(staleFingerprint.changed).toBe(false)
    expect(await allLinks()).toHaveLength(1)
    const audits = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "pdtp_activity_instrument_link"))
    expect(audits).toHaveLength(1)
  })

  it("una huella vieja da conflicto y no escribe nada", async () => {
    const before = (await overview()).fingerprint
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), expectedFingerprint: before }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkConflictError)

    expect(await openLinks()).toHaveLength(1)
    const bindingRows = await inMemoryDb.select().from(schema.pdtpAccreditationBindings)
    expect(bindingRows).toHaveLength(1)
  })

  it("la huella vigente deja escribir", async () => {
    const current = (await overview()).fingerprint
    const result = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), expectedFingerprint: current }, manager)
    expect(result.changed).toBe(true)
  })

  it("cambiar el instrumento cierra el vínculo actual y abre el nuevo en una sola operación", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    const result = await links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "El curso B reemplaza al A." }, manager)

    expect(result.changed).toBe(true)
    const open = await openLinks()
    expect(open).toHaveLength(1)
    expect(open[0]!.id).toBe(result.linkId)
    expect(open[0]!.id).not.toBe(a.linkId)
    const [closed] = await inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks).where(eq(schema.pdtpActivityInstrumentLinks.id, a.linkId!))
    expect(closed!.validUntil).toBe(todayInChile())
    // Cambiar por el mismo instrumento no hace nada.
    const same = await links.replacePdtpInstrumentLink({ linkId: result.linkId!, instrument: ref(COURSE_B), reason: "Sin cambios reales." }, manager)
    expect(same.changed).toBe(false)
  })

  it("un cambio sobre un vínculo ya cerrado es un conflicto", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    await links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "Se cierra primero el vínculo." }, manager)
    await expect(links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "Cambio sobre uno cerrado." }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkConflictError)
    expect(await openLinks()).toHaveLength(0)
  })
})

describe("permisos y alcance, en los dos sentidos", () => {
  it("sin permiso de administrar el programa no se puede vincular, desvincular ni cambiar", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B) }, noManage))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)
    await expect(links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "Intento sin permiso alguno." }, noManage))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)
    await expect(links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "Intento sin permiso alguno." }, noManage))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)
    expect(await openLinks()).toHaveLength(1)
  })

  it("exige además el permiso de configuración del destino de la actividad", async () => {
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, noTrainingConfig))
      .rejects.toThrow(/Capacitación/)
    expect(await allLinks()).toHaveLength(0)
  })

  it("un vínculo con faena exige la faena en el alcance y «todas las faenas» exige alcance global", async () => {
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_B }, scopedToA))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: null }, scopedToA))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)

    const allowed = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, scopedToA)
    expect(allowed.changed).toBe(true)
  })

  it("una actividad fuera del alcance no se puede vincular ni se reconoce", async () => {
    await expect(links.linkPdtpInstrument({ activityId: ACT_OTHER, instrument: ref(COURSE_A), worksiteId: WS_A }, scopedToA))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })

  it("rechaza un instrumento que el destino de la actividad no admite", async () => {
    await expect(links.linkPdtpInstrument({ activityId: ACT_INSPECTION, instrument: ref(COURSE_A) }, manager))
      .rejects.toThrow(/Inspecciones/)
    await expect(links.linkPdtpInstrument({ activityId: "no-existe", instrument: ref(COURSE_A) }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })

  it("rechaza una faena que no es miembro del programa y una actividad excluida en la faena", async () => {
    await seedProgram("pdtp-links-solo-a", { year: YEAR + 3, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-solo-a", programId: "pdtp-links-solo-a", n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    await expect(links.linkPdtpInstrument({ activityId: "act-solo-a", instrument: ref(COURSE_A), worksiteId: WS_B }, manager))
      .rejects.toThrow(/no forma parte/)

    await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
      id: "excl-1", activityId: ACT_TRAINING, worksiteId: WS_B, reason: "No opera esta actividad", createdAt: new Date().toISOString(),
    })
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_B }, manager))
      .rejects.toThrow(/excluida/)
  })

  it("rechaza vincular en un programa archivado o a una actividad retirada", async () => {
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "archived" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager))
      .rejects.toThrow(/ya no admite cambios/)
  })
})

describe("vigencia y períodos cerrados", () => {
  it("rechaza una fecha de inicio dentro de un mes con cierre de período vigente", async () => {
    const today = todayInChile()
    const [year, month] = today.split("-").map(Number) as [number, number]
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: "closure-1", programId: PROGRAM, worksiteId: WS_A, year, month, status: "closed",
      snapshotJson: {}, digest: "a".repeat(64), closedByUserId: USER, closedAt: new Date().toISOString(),
      closeReason: "Cierre mensual de prueba", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })

    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager))
      .rejects.toThrow(/cerrado/)
    // Otra faena del mismo programa no está cerrada.
    const open = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_B }, manager)
    expect(open.changed).toBe(true)
    expect(await allLinks()).toHaveLength(1)
  })

  it("acepta una fecha futura y rechaza una que no es fecha", async () => {
    const future = `${YEAR + 1}-02-01`
    const result = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: future }, manager)
    expect(result.changed).toBe(true)
    expect((await openLinks())[0]!.validFrom).toBe(future)
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), validFrom: "2026-02-30" }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })
})

describe("estado de la actividad por faena", () => {
  it("la faena A queda configurada y la B pendiente de vinculación", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager)

    const current = await overview()
    const byName = new Map(current.byWorksite.map((entry) => [entry.worksiteName, entry]))
    expect(byName.get("Faena Alfa")).toMatchObject({ state: "configured", worksiteId: WS_A })
    expect(byName.get("Faena Beta")).toMatchObject({ state: "pending_link", worksiteId: WS_B })
    expect(byName.get("Faena Beta")!.nextAction).toMatchObject({ kind: "link", connectorKey: "training" })
    expect(current.state).toBe("pending_link")
    expect(current.links).toHaveLength(1)
    expect(current.links[0]).toMatchObject({ worksiteId: WS_A, worksiteName: "Faena Alfa", activityN: 1 })
  })

  it("un vínculo a todas las faenas cubre a todas", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const current = await overview()
    expect(current.byWorksite.map((entry) => entry.state)).toEqual(["configured", "configured"])
  })

  it("un instrumento todavía no vigente se reserva y deja la actividad pendiente de habilitación", async () => {
    const result = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_OFF) }, manager)
    expect(result.changed).toBe(true)

    const current = await overview()
    expect(current.state).toBe("pending_enablement")
    expect(current.reason).toMatch(/todavía no está vigente/)
    expect(current.byWorksite[0]!.nextAction).toMatchObject({ kind: "enable" })

    // Al sumar uno vigente, la actividad queda configurada.
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    expect((await overview()).state).toBe("configured")
  })

  it("una actividad sin vínculos y en modo instrumento está pendiente de vinculación", async () => {
    const current = await overview()
    expect(current.state).toBe("pending_link")
    expect(current.fingerprint).toBe(contract.pdtpLinkSetFingerprint([]))
  })

  it("consultar sólo muestra las faenas del alcance y la huella cubre todos los vínculos", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), worksiteId: WS_B }, manager)

    const full = await overview(ACT_TRAINING, "all")
    const scoped = await overview(ACT_TRAINING, [WS_A])

    expect(scoped.byWorksite.map((entry) => entry.worksiteId)).toEqual([WS_A])
    expect(scoped.links.map((link) => link.worksiteId)).toEqual([WS_A])
    expect(full.links).toHaveLength(2)
    expect(scoped.fingerprint).toBe(full.fingerprint)
    expect(await linkState.loadPdtpActivityLinkOverview(ACT_OTHER, [WS_A])).toBeNull()
  })

  it("lista las actividades de un programa y los vínculos desde el instrumento", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    const program = await linkState.loadPdtpProgramLinkOverview(PROGRAM, "all")
    expect(program.map((item) => item.n)).toEqual([1, 2])
    expect(program[1]!.state).toBe("pending_link")

    const side = await links.listPdtpLinksForInstrument(ref(COURSE_A), "all", { permissions: MANAGE })
    expect(side.links).toHaveLength(1)
    expect(side.links[0]!.instrument).toMatchObject({ code: "CUR-001", activeLinkCount: 1, href: expect.stringContaining("curso=") })
    expect(side.catalogBindings).toEqual([])
    const sideOfOther = await links.listPdtpLinksForInstrument(ref(COURSE_B), "all")
    expect(sideOfOther.links).toEqual([])
  })
})

describe("lote", () => {
  const rows = () => [
    { activityId: ACT_TRAINING, instrument: ref(COURSE_A) },
    { activityId: ACT_TRAINING, instrument: ref(COURSE_B) },
  ]

  it("la vista previa informa cada fila y no escribe", async () => {
    const preview = await links.previewPdtpLinkBatch(rows(), manager)

    expect(preview.map((row) => row.status)).toEqual(["ready", "ready"])
    expect(preview[0]).toMatchObject({ activityLabel: expect.stringContaining("N°1"), instrumentLabel: expect.stringContaining("CUR-001") })
    expect(preview[0]!.fingerprint).toBe(contract.pdtpLinkSetFingerprint([]))
    expect(await allLinks()).toHaveLength(0)
  })

  it("la vista previa no revela actividades fuera del alcance", async () => {
    const preview = await links.previewPdtpLinkBatch([{ activityId: ACT_OTHER, instrument: ref(COURSE_A) }], scopedToA)

    expect(preview[0]).toMatchObject({ status: "not_found", activityLabel: null, fingerprint: null })
    expect(JSON.stringify(preview)).not.toContain("Actividad 1")
  })

  it("informa por fila lo incompatible, lo prohibido y lo ya vinculado", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_C) }, manager)
    const preview = await links.previewPdtpLinkBatch([
      { activityId: ACT_INSPECTION, instrument: ref(COURSE_A) },
      { activityId: ACT_TRAINING, instrument: ref(COURSE_C) },
      { activityId: ACT_TRAINING, instrument: ref("no-existe") },
    ], manager)
    expect(preview.map((row) => row.status)).toEqual(["incompatible", "already_linked", "not_found"])

    const forbidden = await links.previewPdtpLinkBatch(rows(), noManage)
    expect(forbidden.map((row) => row.status)).toEqual(["forbidden", "forbidden"])
  })

  it("confirma de forma atómica y las filas ya vinculadas no cuentan como error", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_C) }, manager)
    const preview = await links.previewPdtpLinkBatch([...rows(), { activityId: ACT_TRAINING, instrument: ref(COURSE_C) }], manager)

    const result = await links.applyPdtpLinkBatch({
      rows: preview.map((row) => ({ activityId: row.activityId, instrument: row.instrument, worksiteId: row.worksiteId, expectedFingerprint: row.fingerprint })),
      reason: "Carga inicial de cursos del programa.",
    }, manager)

    expect(result).toEqual({ ok: true, applied: 2, unchanged: 1 })
    const open = await openLinks()
    expect(open).toHaveLength(3)
    expect(open.filter((row) => row.origin === "batch")).toHaveLength(2)
  })

  it("dos filas iguales en el mismo lote no duplican", async () => {
    const result = await links.applyPdtpLinkBatch({
      rows: [
        { activityId: ACT_TRAINING, instrument: ref(COURSE_A), expectedFingerprint: null },
        { activityId: ACT_TRAINING, instrument: ref(COURSE_A), expectedFingerprint: null },
      ],
      reason: "Fila repetida a propósito.",
    }, manager)
    expect(result).toEqual({ ok: true, applied: 1, unchanged: 1 })
    expect(await openLinks()).toHaveLength(1)
  })

  it("si una fila falla no se escribe ninguna", async () => {
    const result = await links.applyPdtpLinkBatch({
      rows: [
        { activityId: ACT_TRAINING, instrument: ref(COURSE_A), expectedFingerprint: null },
        { activityId: ACT_INSPECTION, instrument: ref(COURSE_B), expectedFingerprint: null },
      ],
      reason: "Lote con una fila inválida.",
    }, manager)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rows.map((row) => row.status)).toEqual(["ready", "incompatible"])
    expect(await allLinks()).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpAccreditationBindings)).toHaveLength(0)
  })

  it("un conflicto entre la vista previa y la confirmación se detecta antes de escribir", async () => {
    const preview = await links.previewPdtpLinkBatch(rows(), manager)
    // Otra persona cambia la actividad entre la vista previa y la confirmación.
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_C) }, manager)

    const result = await links.applyPdtpLinkBatch({
      rows: preview.map((row) => ({ activityId: row.activityId, instrument: row.instrument, worksiteId: row.worksiteId, expectedFingerprint: row.fingerprint })),
      reason: "Confirmación con vista previa vieja.",
    }, manager)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.rows.map((row) => row.status)).toEqual(["conflict", "conflict"])
      expect(result.rows[0]!.fingerprint).not.toBe(preview[0]!.fingerprint)
    }
    expect(await openLinks()).toHaveLength(1)
  })

  it("revalida el permiso al confirmar y exige motivo y tamaño razonable", async () => {
    const result = await links.applyPdtpLinkBatch({
      rows: rows().map((row) => ({ ...row, expectedFingerprint: null })),
      reason: "Sin permiso de administrar.",
    }, noManage)
    expect(result.ok).toBe(false)
    expect(await allLinks()).toHaveLength(0)

    await expect(links.applyPdtpLinkBatch({ rows: rows().map((row) => ({ ...row, expectedFingerprint: null })), reason: "corto" }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
    await expect(links.previewPdtpLinkBatch([], manager)).rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })
})

describe("búsqueda de actividades y de instrumentos", () => {
  it("lista primero las actividades compatibles y explica por qué una no lo es", async () => {
    const page = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A) }, manager)

    // Compatibles primero (el programa más reciente antes) y la incompatible al final.
    expect(page.items.map((item) => item.activityId)).toEqual([ACT_OTHER, ACT_TRAINING, ACT_INSPECTION])
    const incompatible = page.items.find((item) => item.activityId === ACT_INSPECTION)!
    expect(incompatible.compatible).toBe(false)
    expect(incompatible.incompatibleReason).toMatch(/Inspecciones/)
    const compatible = page.items.find((item) => item.activityId === ACT_TRAINING)!
    expect(compatible).toMatchObject({ compatible: true, state: "pending_link", alreadyLinked: false, connectorLabel: "Capacitación" })
    expect(compatible.worksites?.map((worksite) => worksite.id).sort()).toEqual([WS_A, WS_B])
    expect(page.hasMore).toBe(false)
  })

  it("marca las ya vinculadas y filtra por texto, año y estado", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    const linked = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), programId: PROGRAM }, manager)
    expect(linked.items.find((item) => item.activityId === ACT_TRAINING)).toMatchObject({ alreadyLinked: true, state: "configured" })

    expect((await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), query: "dotación" }, manager)).items.map((item) => item.activityId))
      .toContain(ACT_TRAINING)
    expect((await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), query: "PDT-LINKS-INSPECCION" }, manager)).items.map((item) => item.activityId))
      .toEqual([ACT_INSPECTION])
    expect((await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), year: YEAR + 1 }, manager)).items.map((item) => item.activityId))
      .toEqual([ACT_OTHER])
    const pending = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), state: "pending_link" }, manager)
    expect(pending.items.every((item) => item.state === "pending_link")).toBe(true)
    expect(pending.items.map((item) => item.activityId)).not.toContain(ACT_TRAINING)
  })

  it("respeta el alcance y pagina en SQL", async () => {
    const scoped = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A) }, scopedToA)
    expect(scoped.items.map((item) => item.activityId).sort()).toEqual([ACT_INSPECTION, ACT_TRAINING].sort())
    const none = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), worksiteId: WS_B }, scopedToA)
    expect(none.items).toEqual([])

    const first = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), pageSize: 1 }, manager)
    const second = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), pageSize: 1, page: 2 }, manager)
    expect(first.items).toHaveLength(1)
    expect(first.hasMore).toBe(true)
    expect(second.items).toHaveLength(1)
    expect(second.items[0]!.activityId).not.toBe(first.items[0]!.activityId)
  })

  it("filtra por faena: sólo programas donde opera y sin las actividades excluidas ahí", async () => {
    const inA = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    expect(inA.items.map((item) => item.activityId).sort()).toEqual([ACT_INSPECTION, ACT_TRAINING].sort())
    const inB = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), worksiteId: WS_B }, manager)
    expect(inB.items.map((item) => item.activityId).sort()).toEqual([ACT_INSPECTION, ACT_OTHER, ACT_TRAINING].sort())

    await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
      id: "excl-search", activityId: ACT_TRAINING, worksiteId: WS_A, reason: "No opera esta actividad", createdAt: new Date().toISOString(),
    })
    const withoutExcluded = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    expect(withoutExcluded.items.map((item) => item.activityId)).toEqual([ACT_INSPECTION])
  })

  it("busca cursos con su estado, sus vínculos y el enlace según permisos", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const access = { scope: "all" as const, permissions: ["prevention:training:view"] }

    const page = await catalog.searchPdtpInstruments({ connectorKey: "training" }, access)
    const byCode = new Map(page.items.map((item) => [item.code, item]))
    expect(byCode.get("CUR-001")).toMatchObject({
      kindLabel: "Curso", status: "usable", statusLabel: "Activo", activeLinkCount: 1,
      href: `/prevencion/capacitacion?vista=cursos&curso=${COURSE_A}`,
      ref: { sourceType: "capacitacion_ocurrencia", sourceId: COURSE_A, eventType: "close" },
    })
    expect(byCode.get("CUR-004")).toMatchObject({ status: "inactive", enablementHint: expect.stringContaining("Activa el curso") })
    // Los activos van antes que los inactivos.
    expect(page.items[page.items.length - 1]!.code).toBe("CUR-004")

    const filtered = await catalog.searchPdtpInstruments({ connectorKey: "training", query: "cur-002" }, { scope: "all", permissions: [] })
    expect(filtered.items.map((item) => item.code)).toEqual(["CUR-002"])
    expect(filtered.items[0]!.href).toBeNull()
    const paged = await catalog.searchPdtpInstruments({ connectorKey: "training", pageSize: 3 }, access)
    expect(paged).toMatchObject({ hasMore: true, page: 1 })
    expect(paged.items).toHaveLength(3)
    await expect(catalog.searchPdtpInstruments({ connectorKey: "no-existe" }, access)).rejects.toThrow()
  })

  it("describe instrumentos en lote y omite los que ya no existen", async () => {
    const described = await catalog.describePdtpInstruments([ref(COURSE_A), ref(COURSE_B), ref("fantasma")])
    expect([...described.keys()].sort()).toEqual([contract.pdtpInstrumentKey(ref(COURSE_A)), contract.pdtpInstrumentKey(ref(COURSE_B))].sort())
  })
})

describe("copia de vínculos entre programas", () => {
  async function copy(mode: "revision" | "annual_copy", toProgramId: string, activityIdMap: Map<string, string>, programStart: string) {
    return inMemoryDb.transaction((tx) => links.copyPdtpInstrumentLinksTx(tx as never, {
      fromProgramId: PROGRAM, toProgramId, mode, activityIdMap, programStart, actorUserId: USER,
    }))
  }

  it("la revisión v+1 arrastra los vínculos abiertos con su misma vigencia y origen revision", async () => {
    await seedProgram(PROGRAM_V2, { year: YEAR, version: 2, status: "draft", memberIds: [WS_A, WS_B] })
    await seedActivity({ id: "act-links-training-v2", programId: PROGRAM_V2, n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A, validFrom: `${YEAR}-01-15` }, manager)
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B) }, manager)

    const result = await copy("revision", PROGRAM_V2, new Map([[ACT_TRAINING, "act-links-training-v2"]]), `${YEAR}-01-01`)

    expect(result).toEqual({ copied: 2, skipped: [] })
    const copied = await openLinks("act-links-training-v2")
    expect(copied.map((row) => row.origin)).toEqual(["revision", "revision"])
    expect(copied.find((row) => row.worksiteId === WS_A)!.validFrom).toBe(`${YEAR}-01-15`)
    expect(copied.every((row) => row.programId === PROGRAM_V2)).toBe(true)
    // Idempotente.
    expect((await copy("revision", PROGRAM_V2, new Map([[ACT_TRAINING, "act-links-training-v2"]]), `${YEAR}-01-01`)).copied).toBe(0)
  })

  it("la copia anual revalida y empieza en el inicio del programa nuevo; omite lo que ya no vale", async () => {
    await seedProgram(PROGRAM_NEXT_YEAR, { year: YEAR + 5, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-training-next", programId: PROGRAM_NEXT_YEAR, n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), worksiteId: WS_B }, manager)
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_C) }, manager)

    const result = await copy("annual_copy", PROGRAM_NEXT_YEAR, new Map([[ACT_TRAINING, "act-links-training-next"]]), `${YEAR + 5}-01-01`)

    expect(result.copied).toBe(2)
    expect(result.skipped).toEqual([{ activityN: 1, reason: "La faena ya no forma parte del programa nuevo." }])
    const copied = await openLinks("act-links-training-next")
    expect(copied.map((row) => row.origin)).toEqual(["copy", "copy"])
    expect(copied.every((row) => row.validFrom === `${YEAR + 5}-01-01`)).toBe(true)
    // Una compatibilidad desactivada tampoco se arrastra.
    await inMemoryDb.update(schema.pdtpAccreditationBindings).set({ isActive: false })
      .where(eq(schema.pdtpAccreditationBindings.sourceId, COURSE_C))
    await seedProgram("pdtp-links-next-2", { year: YEAR + 6, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-training-next-2", programId: "pdtp-links-next-2", n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    const second = await copy("annual_copy", "pdtp-links-next-2", new Map([[ACT_TRAINING, "act-links-training-next-2"]]), `${YEAR + 6}-01-01`)
    expect(second.skipped.map((item) => item.reason)).toContain("La compatibilidad del instrumento ya no está activa.")
  })
})
