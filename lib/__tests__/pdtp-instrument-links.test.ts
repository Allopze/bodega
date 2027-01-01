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
import { and, eq, isNull, sql } from "drizzle-orm"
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
const CAT_EMERGENCY = "pdtp-catalog-links-emergency"
const CAT_MANUAL = "pdtp-catalog-links-manual"
const CAT_EVENT = "pdtp-catalog-links-event"
const PLAN_A = "plan-links-a"
const PLAN_B = "plan-links-b"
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

const MANAGE = ["prevention:pdtp:view", "prevention:pdtp:program:manage", "prevention:training:record", "prevention:training:view", "prevention:inspections:manage", "prevention:emergency:manage", "prevention:emergency:view", "prevention:docs:manage"]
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
  await seedCatalogActivity(CAT_EMERGENCY, "PDT-LINKS-EMERGENCIA", "Simulacro del plan de emergencia")
  await seedCatalogActivity(CAT_MANUAL, "PDT-LINKS-MANUAL", "Actividad con constancia")
  await seedCatalogActivity(CAT_EVENT, "PDT-LINKS-EVENTO", "Actividad con evento propio")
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
  await inMemoryDb.delete(schema.preventionEmergencyPlans)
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
  const stamp = new Date().toISOString()
  await inMemoryDb.insert(schema.preventionEmergencyPlans).values([
    { id: PLAN_A, worksiteId: WS_A, code: "PE-LINKS-A", title: "Plan de emergencia Alfa", status: "approved", approvedByUserId: USER, approvedAt: stamp, createdByUserId: USER },
    { id: PLAN_B, worksiteId: WS_B, code: "PE-LINKS-B", title: "Plan de emergencia Beta", status: "draft", createdByUserId: USER },
  ])
})

const planRef = (planId: string) => ({ sourceType: "emergencia", sourceId: planId, eventType: "complete_drill" as const })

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

  it("cambiar el instrumento en un programa que todavía no empieza rige desde su inicio y deja el historial", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_OTHER, instrument: ref(COURSE_A) }, manager)
    const start = `${YEAR + 1}-01-01`
    expect((await openLinks(ACT_OTHER))[0]!.validFrom).toBe(start)

    const result = await links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "El curso B reemplaza al A en el programa nuevo." }, manager)

    expect(result.changed).toBe(true)
    const rows = await inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks).where(eq(schema.pdtpActivityInstrumentLinks.activityId, ACT_OTHER))
    expect(rows).toHaveLength(2)
    const old = rows.find((row) => row.id === a.linkId)!
    const next = rows.find((row) => row.id === result.linkId)!
    // El anterior nunca llegó a regir: vigencia vacía. El nuevo empieza el mismo día en que se cierra el anterior.
    expect(old).toMatchObject({ validFrom: start, validUntil: start, endReason: "El curso B reemplaza al A en el programa nuevo." })
    expect(next).toMatchObject({ validFrom: start, validUntil: null, origin: "manual" })
    expect((await openLinks(ACT_OTHER)).map((row) => row.id)).toEqual([result.linkId])
  })

  it("cambiar un vínculo que empieza más adelante no solapa: el nuevo rige desde el inicio del anterior", async () => {
    const later = `${YEAR + 1}-03-01`
    const a = await links.linkPdtpInstrument({ activityId: ACT_OTHER, instrument: ref(COURSE_A), validFrom: later }, manager)

    const result = await links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "Cambio antes de que el vínculo rija." }, manager)

    const rows = await inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks).where(eq(schema.pdtpActivityInstrumentLinks.activityId, ACT_OTHER))
    expect(rows.find((row) => row.id === a.linkId)).toMatchObject({ validFrom: later, validUntil: later })
    expect(rows.find((row) => row.id === result.linkId)).toMatchObject({ validFrom: later, validUntil: null })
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

  it("acepta una fecha futura dentro del período y rechaza una que no es fecha", async () => {
    const future = `${YEAR}-12-31`
    const result = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: future }, manager)
    expect(result.changed).toBe(true)
    expect((await openLinks())[0]!.validFrom).toBe(future)
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), validFrom: `${YEAR}-02-30` }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })

  it("exige que la fecha de inicio esté dentro del período del programa", async () => {
    // Sin período declarado rige el año del programa.
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR - 1}-12-31` }, manager))
      .rejects.toThrow(/dentro del período del programa/)
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR + 1}-01-01` }, manager))
      .rejects.toThrow(/dentro del período del programa/)

    // Con período declarado, el declarado.
    await inMemoryDb.update(schema.pdtpPrograms).set({ periodStart: `${YEAR}-03-01`, periodEnd: `${YEAR}-10-31` }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR}-02-28` }, manager))
      .rejects.toThrow(/01-03-\d{4} al 31-10-\d{4}|dentro del período/)
    await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR}-11-01` }, manager))
      .rejects.toThrow(/dentro del período del programa/)
    expect(await allLinks()).toHaveLength(0)
    const inside = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR}-03-01` }, manager)
    expect(inside.changed).toBe(true)
  })

  it("sin fecha, un programa que todavía no empieza rige desde su inicio y uno que ya terminó pide una fecha", async () => {
    const next = await links.linkPdtpInstrument({ activityId: ACT_OTHER, instrument: ref(COURSE_A) }, manager)
    expect(next.changed).toBe(true)
    expect((await openLinks(ACT_OTHER))[0]!.validFrom).toBe(`${YEAR + 1}-01-01`)

    await seedProgram("pdtp-links-ended", { year: YEAR - 1, version: 1, status: "draft", memberIds: [WS_A] })
    await seedActivity({ id: "act-links-ended", programId: "pdtp-links-ended", n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    await expect(links.linkPdtpInstrument({ activityId: "act-links-ended", instrument: ref(COURSE_A) }, manager))
      .rejects.toThrow(/ya terminó/)
    const explicit = await links.linkPdtpInstrument({ activityId: "act-links-ended", instrument: ref(COURSE_A), validFrom: `${YEAR - 1}-06-15` }, manager)
    expect(explicit.changed).toBe(true)
  })

  it("rechaza un inicio si hay un mes cerrado entre esa fecha y hoy, no sólo en el mes de inicio", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(Date.UTC(YEAR, 8, 15, 15, 0, 0)) })
    try {
      await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
        id: "closure-between", programId: PROGRAM, worksiteId: WS_A, year: YEAR, month: 6, status: "closed",
        snapshotJson: {}, digest: "b".repeat(64), closedByUserId: USER, closedAt: new Date().toISOString(),
        closeReason: "Cierre de junio de prueba", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      })
      // Inicio en mayo, hoy 15 de septiembre: junio quedó cerrado entre ambos.
      await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A, validFrom: `${YEAR}-05-20` }, manager))
        .rejects.toThrow(/junio de \d{4} está cerrado para esta faena/)
      // Sin faena (todas), cualquier cierre del programa cuenta.
      await expect(links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: `${YEAR}-05-20` }, manager))
        .rejects.toThrow(/junio/)
      expect(await allLinks()).toHaveLength(0)
      // Otra faena sin cierres, y una fecha posterior al cierre, sí pueden.
      expect((await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_B, validFrom: `${YEAR}-05-20` }, manager)).changed).toBe(true)
      expect((await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), worksiteId: WS_A, validFrom: `${YEAR}-07-01` }, manager)).changed).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("no cierra un vínculo (desvincular o cambiar) dentro de un mes cerrado de su alcance", async () => {
    const inA = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    const inB = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), worksiteId: WS_B }, manager)
    const everywhere = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_C) }, manager)
    const [year, month] = todayInChile().split("-").map(Number) as [number, number]
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: "closure-unlink", programId: PROGRAM, worksiteId: WS_A, year, month, status: "closed",
      snapshotJson: {}, digest: "c".repeat(64), closedByUserId: USER, closedAt: new Date().toISOString(),
      closeReason: "Cierre del mes en curso", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })

    await expect(links.unlinkPdtpInstrument({ linkId: inA.linkId!, reason: "Ya no se usa en la faena." }, manager))
      .rejects.toThrow(/está cerrado para esta faena: desvincular/)
    await expect(links.unlinkPdtpInstrument({ linkId: everywhere.linkId!, reason: "Ya no se usa en ninguna faena." }, manager))
      .rejects.toThrow(/cerrado/)
    await expect(links.replacePdtpInstrumentLink({ linkId: inA.linkId!, instrument: ref(COURSE_OFF), reason: "Cambio en un mes cerrado." }, manager))
      .rejects.toThrow(/cerrado/)
    expect(await openLinks()).toHaveLength(3)
    // La faena sin cierres puede desvincular.
    expect((await links.unlinkPdtpInstrument({ linkId: inB.linkId!, reason: "Ya no se usa en esa faena." }, manager)).changed).toBe(true)
  })

  it("desvincular en un programa archivado o cerrado se rechaza: su historia no se reescribe", async () => {
    const a = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "archived" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await expect(links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "Se intenta en un programa archivado." }, manager))
      .rejects.toThrow(/archivado: su historia no se reescribe/)
    await expect(links.replacePdtpInstrumentLink({ linkId: a.linkId!, instrument: ref(COURSE_B), reason: "Se intenta en un programa archivado." }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)

    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "closed" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await expect(links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "Se intenta en un programa cerrado." }, manager))
      .rejects.toThrow(/cerrado: su historia no se reescribe/)
    expect(await openLinks()).toHaveLength(1)

    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "archived", yearClosedAt: new Date().toISOString() }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await expect(links.unlinkPdtpInstrument({ linkId: a.linkId!, reason: "Se intenta con el año cerrado." }, manager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
    expect(await openLinks()).toHaveLength(1)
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
    // El motivo agregado no contradice el vínculo que ya existe.
    expect(current.reason).toBe("Vinculada en 1 de 2 faenas: falta en 1.")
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

  it("una actividad sin destino operativo es incompatible y nunca se muestra «Configurada» con un motivo de falta", async () => {
    await seedActivity({ id: "act-links-sin-destino", programId: PROGRAM, n: 6, catalogActivityId: CAT_MANUAL, connector: null, mode: null, title: "Actividad sin destino" })

    const page = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), programId: PROGRAM }, manager)
    const candidate = page.items.find((item) => item.activityId === "act-links-sin-destino")!
    expect(candidate).toMatchObject({ compatible: false, state: "invalid", incompatibleReason: expect.stringContaining("destino operativo") })
    expect(page.items.filter((item) => !item.compatible && item.incompatibleReason?.includes("destino operativo")).every((item) => item.state !== "configured")).toBe(true)

    // El filtro por estado usa el estado que se muestra.
    const configured = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), programId: PROGRAM, state: "configured" }, manager)
    expect(configured.items.map((item) => item.activityId)).not.toContain("act-links-sin-destino")
    const invalid = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), programId: PROGRAM, state: "invalid" }, manager)
    expect(invalid.items.map((item) => item.activityId)).toEqual(["act-links-sin-destino"])
    // Sin destino, el servidor tampoco la vincula.
    await expect(links.linkPdtpInstrument({ activityId: "act-links-sin-destino", instrument: ref(COURSE_A) }, manager)).rejects.toThrow(/destino operativo/)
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

  it.each([
    ["2026 sigue operativo", [[2026, "active"], [2027, "draft"]]],
    ["2027 ya opera y 2026 está en cierre", [[2026, "active"], [2027, "active"]]],
  ] as const)("en enero encuentra los cursos del catálogo anterior: %s", async (_name, programs) => {
    await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
    await inMemoryDb.delete(schema.pdtpActivities)
    await inMemoryDb.delete(schema.pdtpProgramWorksites)
    await inMemoryDb.delete(schema.pdtpPrograms)
    for (const [year, status] of programs) await seedProgram(`pdtp-enero-${year}`, { year, version: 1, status, memberIds: [WS_A] })
    await seedCourse("course-enero", "CUR-900", { title: "Curso de enero", catalogVersion: "programa-capacitacion-2026-v1" })
    vi.useFakeTimers({ now: new Date("2027-01-10T15:00:00Z"), toFake: ["Date"] })
    try {
      const page = await catalog.searchPdtpInstruments({ connectorKey: "training", query: "Curso de enero" }, { scope: "all", permissions: [] })
      expect(page.items).toMatchObject([{ code: "CUR-900", versionLabel: "Catálogo 2026" }])
    } finally {
      vi.useRealTimers()
    }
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

describe("planes de emergencia: una sola faena y alcance", () => {
  const emergencyManager = manager
  const scopedManager = { userId: USER, access: { scope: [WS_A], permissions: MANAGE } }

  async function seedEmergencyActivity() {
    await seedActivity({ id: "act-links-emergency", programId: PROGRAM, n: 7, catalogActivityId: CAT_EMERGENCY, connector: "emergencies", mode: "instrument", title: "Simulacro del plan" })
    return "act-links-emergency"
  }

  it("quien no tiene la faena del plan en su alcance no lo ve al describirlo ni al consultar sus vínculos", async () => {
    const activityId = await seedEmergencyActivity()
    await links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_B), worksiteId: WS_B }, emergencyManager)
    // El mismo plan como vínculo general de catálogo (la compatibilidad que creó el vínculo se promueve).
    await inMemoryDb.update(schema.pdtpAccreditationBindings).set({ applicationScope: "catalog" })
      .where(eq(schema.pdtpAccreditationBindings.sourceId, PLAN_B))
    const scoped = { scope: [WS_A], permissions: MANAGE }

    const visibleToScoped = await catalog.describePdtpInstruments([planRef(PLAN_A), planRef(PLAN_B)], scoped)
    expect([...visibleToScoped.keys()]).toEqual([contract.pdtpInstrumentKey(planRef(PLAN_A))])
    expect(await catalog.describePdtpInstrument(planRef(PLAN_B), scoped)).toBeNull()
    expect(await catalog.describePdtpInstrument(planRef(PLAN_B), { scope: "all", permissions: MANAGE })).toMatchObject({ code: "PE-LINKS-B", worksiteNames: ["Faena Beta"] })
    // Sin alcance ninguno tampoco.
    expect((await catalog.describePdtpInstruments([planRef(PLAN_A)], { scope: [], permissions: MANAGE })).size).toBe(0)

    const sideScoped = await links.listPdtpLinksForInstrument(planRef(PLAN_B), [WS_A], { permissions: MANAGE })
    expect(sideScoped).toEqual({ links: [], catalogBindings: [] })
    expect(JSON.stringify(sideScoped)).not.toContain("PE-LINKS-B")
    const sideAll = await links.listPdtpLinksForInstrument(planRef(PLAN_B), "all", { permissions: MANAGE })
    expect(sideAll.links).toHaveLength(1)
    expect(sideAll.catalogBindings).toHaveLength(1)
  })

  it("el estado se deriva con el dato real y no muestra un plan fuera del alcance como «inexistente»", async () => {
    const activityId = await seedEmergencyActivity()
    // Un vínculo a «todas las faenas» sobre un plan de la faena B (por ejemplo, de una carga anterior).
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "plan-b-linked", sourceType: "emergencia", sourceId: PLAN_B, eventType: "complete_drill", catalogActivityId: CAT_EMERGENCY,
      isActive: true, applicationScope: "linked", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })
    await inMemoryDb.insert(schema.pdtpActivityInstrumentLinks).values({
      id: "link-plan-b-all", programId: PROGRAM, activityId, bindingId: "plan-b-linked", worksiteId: null,
      validFrom: `${YEAR}-01-01`, origin: "legacy_migration", createdAt: new Date().toISOString(),
    })

    const full = await linkState.loadPdtpActivityLinkOverview(activityId, "all", { permissions: MANAGE })
    expect(full!.state).toBe("pending_enablement")
    expect(full!.links.map((link) => link.instrument.code)).toEqual(["PE-LINKS-B"])

    const scoped = await linkState.loadPdtpActivityLinkOverview(activityId, [WS_A], { permissions: MANAGE })
    // El mismo estado (el plan existe; sólo está en borrador), sin nombre ni código del plan ajeno.
    expect(scoped!.state).toBe("pending_enablement")
    expect(scoped!.links).toEqual([])
    expect(JSON.stringify(scoped)).not.toContain("PE-LINKS-B")
    expect(JSON.stringify(scoped)).not.toContain("Plan de emergencia Beta")
    expect(JSON.stringify(scoped)).not.toContain("Faena Beta")
    expect(scoped!.reason).toContain("otra faena")
  })

  it("sin faena elegida el vínculo queda en la faena del plan, y repetirlo es idempotente", async () => {
    const activityId = await seedEmergencyActivity()

    const first = await links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_A) }, emergencyManager)
    const again = await links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_A), worksiteId: null }, emergencyManager)
    const explicit = await links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_A), worksiteId: WS_A }, emergencyManager)

    expect(first.changed).toBe(true)
    expect(again).toMatchObject({ linkId: first.linkId, changed: false })
    expect(explicit).toMatchObject({ linkId: first.linkId, changed: false })
    const open = await openLinks(activityId)
    expect(open).toHaveLength(1)
    expect(open[0]!.worksiteId).toBe(WS_A)
  })

  it("rechaza vincular un plan a otra faena que la suya", async () => {
    const activityId = await seedEmergencyActivity()

    await expect(links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_A), worksiteId: WS_B }, emergencyManager))
      .rejects.toThrow(/pertenece a una sola faena \(Faena Alfa\)/)
    expect(await openLinks(activityId)).toHaveLength(0)
    const preview = await links.previewPdtpLinkBatch([{ activityId, instrument: planRef(PLAN_A), worksiteId: WS_B }], emergencyManager)
    expect(preview[0]).toMatchObject({ status: "incompatible" })
  })

  it("un plan fuera del alcance de quien vincula no se puede vincular ni se nombra", async () => {
    const activityId = await seedEmergencyActivity()

    await expect(links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_B), worksiteId: WS_B }, scopedManager))
      .rejects.toBeInstanceOf(contract.PdtpLinkForbiddenError)
    await expect(links.linkPdtpInstrument({ activityId, instrument: planRef(PLAN_B) }, scopedManager))
      .rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
    const preview = await links.previewPdtpLinkBatch([{ activityId, instrument: planRef(PLAN_B) }], scopedManager)
    expect(preview[0]).toMatchObject({ status: "not_found", instrumentLabel: null })
    expect(JSON.stringify(preview)).not.toContain("PE-LINKS-B")
    expect(await openLinks(activityId)).toHaveLength(0)
  })

  it("los otros adaptadores son corporativos: cursos, plantillas y tipos no dependen del alcance", async () => {
    const scoped = { scope: [WS_A], permissions: MANAGE }
    expect((await catalog.describePdtpInstruments([ref(COURSE_A)], scoped)).size).toBe(1)
    expect((await catalog.describePdtpInstruments([ref(COURSE_A)], { scope: [], permissions: MANAGE })).size).toBe(1)
  })
})

describe("modos de acreditación sin instrumento", () => {
  async function seedModeActivities() {
    await seedActivity({ id: "act-links-manual", programId: PROGRAM, n: 8, catalogActivityId: CAT_MANUAL, connector: "training", mode: "manual", title: "Actividad con constancia" })
    await seedActivity({ id: "act-links-event", programId: PROGRAM, n: 9, catalogActivityId: CAT_EVENT, connector: "documentation", mode: "native_event", title: "Actividad con evento propio" })
    await inMemoryDb.update(schema.pdtpActivityExecutionConfigs)
      .set({ completionEventKey: "documentation:document_published" })
      .where(eq(schema.pdtpActivityExecutionConfigs.activityId, "act-links-event"))
  }

  it("no se puede vincular un instrumento a una actividad manual ni a una con evento del sistema", async () => {
    await seedModeActivities()
    await expect(links.linkPdtpInstrument({ activityId: "act-links-manual", instrument: ref(COURSE_A) }, manager))
      .rejects.toThrow(/se acredita con una constancia.*cambia su forma de acreditar/)
    await expect(links.linkPdtpInstrument({ activityId: "act-links-event", instrument: { sourceType: "documento", sourceId: "tipo-x", eventType: "publish" } }, manager))
      .rejects.toThrow(/se acredita con un evento del sistema.*cambia su forma de acreditar/)
    expect(await allLinks()).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpAccreditationBindings)).toHaveLength(0)
  })

  it("el lote las informa como incompatibles y la búsqueda las marca con su motivo", async () => {
    await seedModeActivities()
    const preview = await links.previewPdtpLinkBatch([{ activityId: "act-links-manual", instrument: ref(COURSE_A) }], manager)
    expect(preview[0]).toMatchObject({ status: "incompatible", message: expect.stringContaining("constancia") })

    const page = await links.searchPdtpActivitiesForInstrument({ instrument: ref(COURSE_A), programId: PROGRAM }, manager)
    const manual = page.items.find((item) => item.activityId === "act-links-manual")!
    expect(manual).toMatchObject({ compatible: false, state: "manual", incompatibleReason: expect.stringContaining("constancia") })
    // Aunque el destino sea el mismo que admite el curso (Capacitación), no es compatible y va después de las compatibles.
    expect(page.items.findIndex((item) => item.activityId === "act-links-manual")).toBeGreaterThan(page.items.findIndex((item) => item.activityId === ACT_TRAINING))
    expect(page.items.find((item) => item.activityId === "act-links-event")).toMatchObject({ compatible: false })
  })

  it("la copia no arrastra vínculos a una actividad que ya no se acredita con instrumento", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    await seedProgram("pdtp-links-v2-modes", { year: YEAR, version: 2, status: "draft", memberIds: [WS_A, WS_B] })
    await seedActivity({ id: "act-links-training-v2-manual", programId: "pdtp-links-v2-modes", n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "manual" })

    const result = await inMemoryDb.transaction((tx) => links.copyPdtpInstrumentLinksTx(tx as never, {
      fromProgramId: PROGRAM, toProgramId: "pdtp-links-v2-modes", mode: "revision",
      activityIdMap: new Map([[ACT_TRAINING, "act-links-training-v2-manual"]]), programStart: `${YEAR}-01-01`, actorUserId: USER,
    }))

    expect(result).toEqual({ copied: 0, skipped: [{ activityN: 1, reason: "La actividad del programa nuevo se acredita sin instrumento." }] })
  })
})

describe("selector de catálogo y vínculos concurrentes", () => {
  it("reemplazar el catálogo retiene el bloqueo del instrumento hasta el final de la transacción", async () => {
    await inMemoryDb.transaction(async (tx) => {
      await bindings.replacePdtpAccreditationBindings({ sourceType: "capacitacion_ocurrencia", sourceId: COURSE_A, eventType: "close", catalogActivityIds: [] }, tx as never)
      const held = await tx.execute(sql`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND granted AND pid = pg_backend_pid()`)
      const rows = (held as unknown as { rows: Array<{ n: number }> }).rows
      expect(rows[0]!.n).toBeGreaterThan(0)
    })
  })

  it("un selector y un vínculo sobre el mismo instrumento no dejan un vínculo abierto sobre un binding apagado", async () => {
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "race-catalog", sourceType: "capacitacion_ocurrencia", sourceId: COURSE_A, eventType: "close", catalogActivityId: CAT_TRAINING,
      isActive: true, applicationScope: "catalog", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })

    await Promise.all([
      links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager),
      // Sin cliente: abre su propia transacción, como un selector que llega sin la suya.
      bindings.replacePdtpAccreditationBindings({ sourceType: "capacitacion_ocurrencia", sourceId: COURSE_A, eventType: "close", catalogActivityIds: [] }),
    ])

    const [binding] = await inMemoryDb.select().from(schema.pdtpAccreditationBindings).where(eq(schema.pdtpAccreditationBindings.id, "race-catalog"))
    const open = await openLinks()
    expect(open).toHaveLength(1)
    expect(open[0]!.bindingId).toBe("race-catalog")
    expect(binding).toMatchObject({ isActive: true, applicationScope: "linked" })
  })

  it("llamado sin transacción, el reemplazo abre la suya y aplica la diferencia completa", async () => {
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "solo-catalog", sourceType: "capacitacion_ocurrencia", sourceId: COURSE_B, eventType: "close", catalogActivityId: CAT_TRAINING,
      isActive: true, applicationScope: "catalog", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    })
    await bindings.replacePdtpAccreditationBindings({ sourceType: "capacitacion_ocurrencia", sourceId: COURSE_B, eventType: "close", catalogActivityIds: [CAT_INSPECTION] })
    const rows = await inMemoryDb.select().from(schema.pdtpAccreditationBindings).where(eq(schema.pdtpAccreditationBindings.sourceId, COURSE_B))
    expect(Object.fromEntries(rows.map((row) => [row.catalogActivityId, row.isActive]))).toEqual({ [CAT_TRAINING]: false, [CAT_INSPECTION]: true })
  })
})

describe("diagnóstico de la compuerta en el estado de las actividades históricas", () => {
  async function seedHistoric() {
    await seedActivity({ id: "act-links-hist", programId: PROGRAM, n: 10, catalogActivityId: CAT_MANUAL, connector: "training", mode: null, title: "Actividad histórica" })
    await seedActivity({ id: "act-links-hist-sin-destino", programId: PROGRAM, n: 11, catalogActivityId: CAT_EVENT, connector: null, mode: null, title: "Histórica sin destino" })
  }

  it("sin problemas pasados, una actividad histórica sigue «Configurada» (comportamiento anterior)", async () => {
    await seedHistoric()
    expect((await overview("act-links-hist")).state).toBe("configured")
    expect((await overview("act-links-hist-sin-destino")).state).toBe("configured")
    expect((await linkState.loadPdtpActivityLinkOverview("act-links-hist", "all", { coverageIssues: [] }))!.state).toBe("configured")
  })

  it("con los problemas de la compuerta, el estado dice lo mismo que «Problemas» y los modos explícitos no cambian", async () => {
    await seedHistoric()
    const coverageIssues = [
      { activityId: "act-links-hist-sin-destino", status: "destination_not_configured" as const, reason: "Sin destino operativo configurado." },
      { activityId: "act-links-hist", status: "config_required" as const, reason: "Su número no está declarado en ninguna plantilla, curso o plan." },
      // Una actividad con modo explícito: el diagnóstico de la compuerta no la toca.
      { activityId: ACT_TRAINING, status: "executor_required" as const, reason: "Falta asignar un rol ejecutor." },
    ]

    const noDestination = await linkState.loadPdtpActivityLinkOverview("act-links-hist-sin-destino", "all", { coverageIssues })
    expect(noDestination).toMatchObject({ state: "invalid", reason: "Sin destino operativo configurado." })
    const notDeclared = await linkState.loadPdtpActivityLinkOverview("act-links-hist", "all", { coverageIssues })
    expect(notDeclared).toMatchObject({ state: "pending_link", reason: "Su número no está declarado en ninguna plantilla, curso o plan." })
    expect(notDeclared!.byWorksite.every((entry) => entry.nextAction?.kind === "link")).toBe(true)
    const explicit = await linkState.loadPdtpActivityLinkOverview(ACT_TRAINING, "all", { coverageIssues })
    expect(explicit!.reason).not.toBe("Falta asignar un rol ejecutor.")
    expect(explicit!.state).toBe("pending_link")

    // El cargador por programa pasa lo mismo.
    const program = await linkState.loadPdtpProgramLinkOverview(PROGRAM, "all", { coverageIssues })
    expect(Object.fromEntries(program.map((item) => [item.activityId, item.state]))).toMatchObject({
      "act-links-hist": "pending_link",
      "act-links-hist-sin-destino": "invalid",
    })
  })

  it("usa la regla del ciclo de vida para decidir qué bloquea: link_required y decision_required no", async () => {
    await seedHistoric()
    const link_required = await linkState.loadPdtpActivityLinkOverview("act-links-hist", "all", {
      coverageIssues: [{ activityId: "act-links-hist", status: "link_required", reason: "Falta vincular un curso." }],
    })
    expect(link_required).toMatchObject({ state: "pending_link" })
    const decision = await linkState.loadPdtpActivityLinkOverview("act-links-hist", "all", {
      coverageIssues: [{ activityId: "act-links-hist", status: "decision_required", reason: "Falta el padrón de personas." }],
    })
    expect(decision).toMatchObject({ state: "configured", reason: "Falta el padrón de personas." })
    const permission = await linkState.loadPdtpActivityLinkOverview("act-links-hist", "all", {
      coverageIssues: [{ activityId: "act-links-hist", status: "permission_gap", reason: "Sin responsable que pueda registrar." }],
    })
    expect(permission).toMatchObject({ state: "invalid", reason: "Sin responsable que pueda registrar." })
  })
})

describe("a qué compromiso se imputa un hecho", () => {
  const withView = { scope: "all" as const, permissions: ["prevention:pdtp:view"] }
  const fieldOperator = { scope: "all" as const, permissions: ["prevention:training:record"] }
  const imputation = (courseId: string, worksiteId: string, date?: string, access: { scope: string[] | "all"; permissions: readonly string[] } = withView) =>
    links.describePdtpFactImputation({ instrument: ref(courseId), worksiteId, date }, access)
  const ids = async (courseId: string, worksiteId: string, date?: string) => (await imputation(courseId, worksiteId, date)).map((item) => item.activityId)

  it("dice la actividad vinculada, con el mismo nombre que el resto y el enlace al Centro sólo para quien ve el programa", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)

    const result = await imputation(COURSE_A, WS_A)

    expect(result).toEqual([{
      activityId: ACT_TRAINING, programId: PROGRAM, programYear: YEAR, n: 1, title: "Capacitar a la dotación",
      href: `/prevencion/pdtp/${PROGRAM}/habilitacion?pestana=actividades&actividad=${ACT_TRAINING}`,
    }])
    // La persona de terreno sabe a qué se imputa, pero no ve el programa: sin enlace.
    expect((await imputation(COURSE_A, WS_A, undefined, fieldOperator))[0]).toMatchObject({ n: 1, title: "Capacitar a la dotación", href: null })
    // Otro instrumento no se imputa a nada.
    expect(await ids(COURSE_B, WS_A)).toEqual([])
  })

  it("un vínculo por faena sólo imputa en esa faena", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), worksiteId: WS_A }, manager)
    expect(await ids(COURSE_A, WS_A)).toEqual([ACT_TRAINING])
    expect(await ids(COURSE_A, WS_B)).toEqual([])
  })

  it("respeta la vigencia del vínculo en la fecha del hecho", async () => {
    const future = `${YEAR}-12-31`
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A), validFrom: future }, manager)
    expect(await ids(COURSE_A, WS_A)).toEqual([])
    expect(await ids(COURSE_A, WS_A, future)).toEqual([ACT_TRAINING])

    const closed = await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_B), validFrom: `${YEAR}-01-01` }, manager)
    expect(await ids(COURSE_B, WS_A)).toEqual([ACT_TRAINING])
    await links.unlinkPdtpInstrument({ linkId: closed.linkId!, reason: "Ya no se usa este curso." }, manager)
    // Hoy ya no (cerrado, exclusivo), pero un hecho de antes del cierre sí se imputó a ella.
    expect(await ids(COURSE_B, WS_A)).toEqual([])
    expect(await ids(COURSE_B, WS_A, `${YEAR}-01-01`)).toEqual([ACT_TRAINING])
  })

  it("sólo habla de faenas del alcance de quien pregunta", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    const scoped = { scope: [WS_A], permissions: ["prevention:pdtp:view"] }
    expect((await imputation(COURSE_A, WS_A, undefined, scoped)).map((item) => item.activityId)).toEqual([ACT_TRAINING])
    expect(await imputation(COURSE_A, WS_B, undefined, scoped)).toEqual([])
    expect(await imputation(COURSE_A, WS_A, undefined, { scope: [], permissions: ["prevention:pdtp:view"] })).toEqual([])
  })

  it("una actividad excluida en la faena, o de un programa que no opera ahí, no recibe el hecho", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
      id: "excl-imp", activityId: ACT_TRAINING, worksiteId: WS_A, reason: "No opera esta actividad", createdAt: new Date().toISOString(),
    })
    expect(await ids(COURSE_A, WS_A)).toEqual([])
    expect(await ids(COURSE_A, WS_B)).toEqual([ACT_TRAINING])

    // El programa del año siguiente sólo opera en la faena B.
    await links.linkPdtpInstrument({ activityId: ACT_OTHER, instrument: ref(COURSE_A) }, manager)
    expect(await ids(COURSE_A, WS_B, `${YEAR + 1}-02-01`)).toEqual([ACT_OTHER])
    expect(await ids(COURSE_A, WS_A, `${YEAR + 1}-02-01`)).toEqual([])
  })

  it("toma la versión activa del año; sin ninguna activa, la última en redacción", async () => {
    await seedProgram("pdtp-links-v2-imp", { year: YEAR, version: 2, status: "draft", memberIds: [WS_A, WS_B] })
    await seedActivity({ id: "act-links-training-v2-imp", programId: "pdtp-links-v2-imp", n: 1, catalogActivityId: CAT_TRAINING, connector: "training", mode: "instrument" })
    await links.linkPdtpInstrument({ activityId: "act-links-training-v2-imp", instrument: ref(COURSE_A) }, manager)
    // Con la v1 activa, el hecho de hoy es de la v1 (que no tiene el vínculo).
    expect(await ids(COURSE_A, WS_A)).toEqual([])

    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    expect(await ids(COURSE_A, WS_A)).toEqual(["act-links-training-v2-imp"])
  })

  it("una actividad histórica también cuenta por la compatibilidad de catálogo o por los números heredados; una con modo explícito, no", async () => {
    await seedActivity({ id: "act-links-hist-imp", programId: PROGRAM, n: 10, catalogActivityId: CAT_MANUAL, connector: "training", mode: null, title: "Histórica" })
    await seedActivity({ id: "act-links-manual-imp", programId: PROGRAM, n: 11, catalogActivityId: CAT_EVENT, connector: "training", mode: "manual", title: "Con constancia" })
    const now = new Date().toISOString()
    const catalogBinding = (id: string, catalogActivityId: string) => inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id, sourceType: "capacitacion_ocurrencia", sourceId: COURSE_A, eventType: "close", catalogActivityId, isActive: true,
      applicationScope: "catalog", createdAt: now, updatedAt: now,
    })

    // Compatibilidad de catálogo: la histórica la acredita; la de modo instrumento exige vínculo; la manual nunca.
    await catalogBinding("imp-cat-hist", CAT_MANUAL)
    await catalogBinding("imp-cat-train", CAT_TRAINING)
    await catalogBinding("imp-cat-manual", CAT_EVENT)
    expect(await ids(COURSE_A, WS_A)).toEqual(["act-links-hist-imp"])

    // Números heredados: sólo si el instrumento nunca tuvo un binding.
    await inMemoryDb.update(schema.preventionTrainingCatalogItems).set({ pdtpActivityNumbers: [10] }).where(eq(schema.preventionTrainingCatalogItems.id, COURSE_B))
    expect(await ids(COURSE_B, WS_A)).toEqual(["act-links-hist-imp"])
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "imp-had-binding", sourceType: "capacitacion_ocurrencia", sourceId: COURSE_B, eventType: "close", catalogActivityId: CAT_INSPECTION,
      isActive: false, applicationScope: "linked", createdAt: now, updatedAt: now,
    })
    expect(await ids(COURSE_B, WS_A)).toEqual([])
  })

  it("una compatibilidad desactivada no imputa, y una fecha inválida se rechaza", async () => {
    await links.linkPdtpInstrument({ activityId: ACT_TRAINING, instrument: ref(COURSE_A) }, manager)
    await inMemoryDb.update(schema.pdtpAccreditationBindings).set({ isActive: false }).where(eq(schema.pdtpAccreditationBindings.sourceId, COURSE_A))
    expect(await ids(COURSE_A, WS_A)).toEqual([])
    await expect(imputation(COURSE_A, WS_A, "2026-13-40")).rejects.toBeInstanceOf(contract.PdtpLinkValidationError)
  })
})

describe("faena propia del instrumento", () => {
  it("un plan de emergencia dice su faena; un curso, ninguna", async () => {
    expect(await catalog.loadPdtpInstrumentOwnWorksite(planRef(PLAN_A))).toEqual({ id: WS_A, name: "Faena Alfa" })
    expect(await catalog.loadPdtpInstrumentOwnWorksite(planRef(PLAN_B))).toEqual({ id: WS_B, name: "Faena Beta" })
    expect(await catalog.loadPdtpInstrumentOwnWorksite(ref(COURSE_A))).toBeNull()
    expect(await catalog.loadPdtpInstrumentOwnWorksite(planRef("no-existe"))).toBeNull()
  })
})
