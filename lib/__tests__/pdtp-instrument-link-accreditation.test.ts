/**
 * lib/__tests__/pdtp-instrument-link-accreditation.test.ts
 *
 * Motor de acreditación con vínculos operativos (`pdtp_activity_instrument_links`),
 * regla de sujetos y evento propio del sistema (`native_event`).
 *
 * Cobertura:
 * - Un instrumento parecido, otra faena, un programa de otro año o un vínculo
 *   fuera de su vigencia no aportan; un vínculo cerrado después del hecho sí.
 * - El modo `instrument` ignora un binding de catálogo y sólo acepta vínculos.
 * - Una actividad histórica suma vínculos sin perder sus bindings de catálogo.
 * - Regla de sujetos: con `subjectKey` sólo cuentan las coberturas por personas
 *   distintas, y sin él nunca.
 * - El libro conserva instrumentos y sujeto para reintentar y reprocesar.
 * - Evento propio: la obligación abierta por `incident_registered` se reporta
 *   con `incident_closed` del MISMO incidente; sin obligación abierta no pasa
 *   nada; las actividades que no nacen por evento se acreditan directo.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { chileDateParts } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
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

const { accreditPdtpFromEvent } = await import("@/lib/services/pdtp/accreditation")
const {
  recordPdtpFulfillmentEvent,
  recordPdtpFulfillmentRevocation,
  recordPendingPdtpFulfillmentEvent,
  reconcilePdtpFulfillmentEvents,
  NO_ACTIVE_PROGRAM_LAST_ERROR_TAG,
} = await import("@/lib/services/pdtp/fulfillment")
const { recordPdtpTriggerEvent, reconcilePdtpTriggerEvents } = await import("@/lib/services/pdtp/trigger-events")
const { pdtpWorkerSubjectKey } = await import("@/lib/services/pdtp/instrument-links-contract")
const {
  onInspectionCompleted, onDocumentVersionPublished, onDocumentAcknowledged, onEmergencyDrillCompleted,
} = await import("@/lib/services/pdtp-adapters/pdtp-accreditation-connectors")

const YEAR = chileDateParts().year
const USER_ID = "user-link-acc"
const WS_A = "ws-link-a"
const WS_B = "ws-link-b"
const PROGRAM = `pdtp-link-${YEAR}-v1`
const OLD_PROGRAM = `pdtp-link-${YEAR - 1}-v1`

// Fechas fijas dentro del año del programa: la vigencia de un vínculo se mide
// contra el día civil del hecho, no contra «hoy».
const FACT_AT = `${YEAR}-06-20T15:00:00.000Z`
const day = (mmdd: string) => `${YEAR}-${mmdd}`

// Catálogo
const C_HIST = "cat-link-hist"
const C_INSTR = "cat-link-instr"
const C_SUBJ = "cat-link-subj"
const C_NATIVE = "cat-link-native"
const C_EVENT = "cat-link-event"
const C_FIXED = "cat-link-fixed"

// Bindings (compatibilidad)
const B_CATALOG = "binding-catalog-hist" // catalog: aplica por catálogo a C_HIST
const B_LINKED = "binding-linked-tmpl-1" // linked: plantilla 1
const B_LOOKALIKE = "binding-linked-tmpl-2" // linked: otra plantilla, mismo destino de catálogo

// Actividades del programa vigente
const A_HIST = `${PROGRAM}-a-001`
const A_INSTR = `${PROGRAM}-a-002`
const A_SUBJ = `${PROGRAM}-a-003`
const A_NATIVE = `${PROGRAM}-a-004`
const A_EVENT = `${PROGRAM}-a-005`
const A_FIXED = `${PROGRAM}-a-006`
const A_OLD = `${OLD_PROGRAM}-a-002`

const nowIso = () => new Date().toISOString()

async function seedCatalog(id: string, code: string) {
  const now = nowIso()
  // Las revisiones del catálogo son inmutables (no se borran entre pruebas): se siembran una vez.
  await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id, code, status: "active", currentRevision: 1, createdAt: now, updatedAt: now }).onConflictDoNothing()
  await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
    id: `${id}-r1`, catalogActivityId: id, revision: 1, title: `Actividad ${code}`,
    description: "Descripción de prueba", executionGuidance: "Guía de prueba", createdAt: now,
  }).onConflictDoNothing()
}

async function seedProgram(id: string, year: number, status: "draft" | "active" = "active") {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id, version: 1, year, title: `PDTP ${year}`, status, appliesToAllWorksites: true,
    elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
    complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    activatedAt: status === "active" ? `${year}-01-02T12:00:00.000Z` : null,
    createdAt: now, updatedAt: now,
  })
}

async function seedActivity(input: {
  id: string
  programId?: string
  n: number
  catalogId: string | null
  mode?: "instrument" | "native_event" | "manual" | null
  completionEventKey?: string | null
  connectorKey?: string
  overrides?: Partial<typeof schema.pdtpActivities.$inferInsert>
}) {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpActivities).values({
    id: input.id, programId: input.programId ?? PROGRAM, n: input.n,
    activity: `Actividad ${input.n}`, program: "Prevención PDTP",
    responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
    evidenceRequirement: "Registro verificable", sourceSheetRow: input.n,
    ...(input.catalogId ? { catalogActivityId: input.catalogId, catalogRevision: 1 } : {}),
    createdAt: now, updatedAt: now,
    ...(input.overrides ?? {}),
  })
  if (input.mode !== undefined && input.mode !== null) {
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `cfg-${input.id}`, activityId: input.id, destinationConnectorKey: input.connectorKey ?? "inspections",
      accreditationMode: input.mode, completionEventKey: input.completionEventKey ?? null,
      createdAt: now, updatedAt: now,
    })
  }
}

async function seedBinding(id: string, sourceId: string, catalogActivityId: string, applicationScope: "catalog" | "linked") {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
    id, sourceType: "inspeccion", sourceId, eventType: "execute", catalogActivityId, isActive: true,
    applicationScope, createdAt: now, updatedAt: now,
  })
}

let linkSeq = 0
async function seedLink(input: {
  activityId: string
  bindingId: string
  programId?: string
  worksiteId?: string | null
  validFrom?: string
  validUntil?: string | null
}) {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpActivityInstrumentLinks).values({
    id: `link-${++linkSeq}`, programId: input.programId ?? PROGRAM, activityId: input.activityId, bindingId: input.bindingId,
    worksiteId: input.worksiteId ?? null, validFrom: input.validFrom ?? day("06-01"), validUntil: input.validUntil ?? null,
    origin: "manual", createdAt: now,
    ...(input.validUntil ? { endedAt: now, endReason: "Cambio de instrumento de prueba" } : {}),
  })
  return `link-${linkSeq}`
}

function fact(overrides: Partial<Parameters<typeof accreditPdtpFromEvent>[0]> = {}): Parameters<typeof accreditPdtpFromEvent>[0] {
  return {
    sourceType: "inspeccion", sourceId: "run-1", worksiteId: WS_A,
    occurredAt: FACT_AT, executedQuantity: 1, evidenceRef: "Inspección completada: run-1",
    ...overrides,
  }
}

async function executions() {
  return inMemoryDb.select().from(schema.pdtpExecutions)
}

beforeEach(async () => {
  linkSeq = 0
  await inMemoryDb.delete(schema.pdtpFulfillmentEventTargets)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpTriggerEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpObligations)
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.operationalActivityEvents)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "link-acc@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "FA", isActive: true },
    { id: WS_B, name: "Faena B", code: "FB", isActive: true },
  ])
  for (const [id, code] of [
    [C_HIST, "PDT-LNK-HIST"], [C_INSTR, "PDT-LNK-INSTR"], [C_SUBJ, "PDT-LNK-SUBJ"],
    [C_NATIVE, "PDT-LNK-NATIVE"], [C_EVENT, "PDT-LNK-EVENT"], [C_FIXED, "PDT-LNK-FIXED"],
  ] as const) await seedCatalog(id, code)
  await seedProgram(PROGRAM, YEAR)
})

describe("vínculos operativos: qué aporta y qué no (caso 4)", () => {
  beforeEach(async () => {
    await seedActivity({ id: A_INSTR, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedBinding(B_LINKED, "tmpl-1", C_INSTR, "linked")
    await seedBinding(B_LOOKALIKE, "tmpl-2", C_INSTR, "linked")
  })

  it("un instrumento vinculado acredita; el hecho deja el rastro del vínculo", async () => {
    const linkId = await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    const result = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited).toHaveLength(1)
    expect(result.accredited[0]).toMatchObject({ activityId: A_INSTR, created: true })
    const [execution] = await executions()
    expect(execution).toMatchObject({ activityId: A_INSTR, worksiteId: WS_A, sourceType: "inspeccion", sourceId: "run-1", subjectKey: null, origin: "integration" })
    expect(execution?.sourceMetadataJson).toMatchObject({ accreditedVia: "instrument_link", instrumentLinkId: linkId })
  })

  it("un instrumento parecido (otra plantilla del mismo destino) no aporta", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    const result = await accreditPdtpFromEvent(fact({ sourceId: "run-parecido", instrumentBindingIds: [B_LOOKALIKE] }))
    expect(result.accredited).toEqual([])
    expect(result.noLinkForBindings).toEqual([B_LOOKALIKE])
    expect(await executions()).toHaveLength(0)
  })

  it("el vínculo de una faena no aporta a otra; el de todas las faenas aporta a las dos", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED, worksiteId: WS_A })
    const otherWorksite = await accreditPdtpFromEvent(fact({ sourceId: "run-b", worksiteId: WS_B, instrumentBindingIds: [B_LINKED] }))
    expect(otherWorksite.accredited).toEqual([])
    const sameWorksite = await accreditPdtpFromEvent(fact({ sourceId: "run-a", worksiteId: WS_A, instrumentBindingIds: [B_LINKED] }))
    expect(sameWorksite.accredited).toHaveLength(1)

    await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED, worksiteId: null })
    const everywhere = await accreditPdtpFromEvent(fact({ sourceId: "run-b2", worksiteId: WS_B, instrumentBindingIds: [B_LINKED] }))
    expect(everywhere.accredited).toHaveLength(1)
  })

  it("el vínculo de un programa de otro año no aporta al programa del año del hecho", async () => {
    await seedProgram(OLD_PROGRAM, YEAR - 1)
    await seedActivity({ id: A_OLD, programId: OLD_PROGRAM, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedLink({ activityId: A_OLD, programId: OLD_PROGRAM, bindingId: B_LINKED, validFrom: `${YEAR - 1}-01-02` })
    const result = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(result.resolvedProgramId).toBe(PROGRAM)
    expect(result.accredited).toEqual([])
    expect(await executions()).toHaveLength(0)
  })

  it("fuera de la vigencia del vínculo no aporta; un vínculo cerrado después del hecho todavía lo cubre", async () => {
    // Futuro: empieza después del hecho.
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED, validFrom: day("07-01") })
    expect((await accreditPdtpFromEvent(fact({ sourceId: "run-antes", instrumentBindingIds: [B_LINKED] }))).accredited).toEqual([])
    await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)

    // Cerrado el 10 de junio (exclusivo): el hecho del 5 cuenta, el del 10 y el del 20 no.
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED, validFrom: day("05-01"), validUntil: day("06-10") })
    const before = await accreditPdtpFromEvent(fact({ sourceId: "run-5", occurredAt: `${YEAR}-06-05T15:00:00.000Z`, instrumentBindingIds: [B_LINKED] }))
    expect(before.accredited).toHaveLength(1)
    const onTheEndDay = await accreditPdtpFromEvent(fact({ sourceId: "run-10", occurredAt: `${YEAR}-06-10T15:00:00.000Z`, instrumentBindingIds: [B_LINKED] }))
    expect(onTheEndDay.accredited).toEqual([])
    const after = await accreditPdtpFromEvent(fact({ sourceId: "run-20", instrumentBindingIds: [B_LINKED] }))
    expect(after.accredited).toEqual([])
    expect((await executions()).map((row) => row.sourceId)).toEqual(["run-5"])
  })

  it("la vigencia se mide en el día civil de Chile, no en el UTC", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED, validFrom: day("06-01"), validUntil: day("06-21") })
    // 21 de junio 02:00 UTC = 20 de junio 22:00 en Chile (UTC-4 en invierno): todavía dentro de la vigencia.
    const result = await accreditPdtpFromEvent(fact({ occurredAt: `${YEAR}-06-21T02:00:00.000Z`, instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited).toHaveLength(1)
  })

  it("el modo instrumento ignora un binding de catálogo y lo informa en skippedNotLinked", async () => {
    await seedBinding(B_CATALOG, "tmpl-catalogo", C_INSTR, "catalog")
    // Sólo catálogo: la actividad en modo instrumento no acepta el hecho.
    const byCatalog = await accreditPdtpFromEvent(fact({ catalogActivityIds: [C_INSTR], instrumentBindingIds: [B_CATALOG] }))
    expect(byCatalog.accredited).toEqual([])
    expect(byCatalog.skippedNotLinked).toEqual([{ activityId: A_INSTR, activityN: 2 }])
    expect(await executions()).toHaveLength(0)

    // Con el vínculo de ese mismo binding, sí.
    await seedLink({ activityId: A_INSTR, bindingId: B_CATALOG })
    const linked = await accreditPdtpFromEvent(fact({ sourceId: "run-2", catalogActivityIds: [C_INSTR], instrumentBindingIds: [B_CATALOG] }))
    expect(linked.accredited).toHaveLength(1)
    expect(linked.skippedNotLinked).toBeUndefined()
  })

  it("una actividad excluida de la faena no se acredita aunque tenga vínculo (R4)", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    await inMemoryDb.insert(schema.pdtpActivityWorksiteExclusions).values({
      id: "excl-1", activityId: A_INSTR, worksiteId: WS_A, reason: "No aplica en la faena de prueba",
      createdByUserId: USER_ID, createdAt: nowIso(),
    } as typeof schema.pdtpActivityWorksiteExclusions.$inferInsert)
    const result = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited).toEqual([])
    expect(result.skippedExcluded).toEqual([2])
  })

  it("una actividad retirada con vínculo no aporta", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    await inMemoryDb.update(schema.pdtpActivities).set({
      status: "retired", retiredReason: "Retirada para la prueba del motor", retiredEffectiveFrom: day("03-01"), retiredAt: nowIso(),
    }).where(eq(schema.pdtpActivities.id, A_INSTR))
    expect((await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))).accredited).toEqual([])
  })

  it("reintentar el mismo hecho no duplica la ejecución", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    const retry = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(retry.accredited[0]).toMatchObject({ created: false })
    expect(await executions()).toHaveLength(1)
  })

  it("sin catálogo, números ni instrumentos no hace nada", async () => {
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    expect(await accreditPdtpFromEvent(fact())).toEqual({ accredited: [], skippedExcluded: [], skippedNotFound: [] })
  })
})

describe("modos que no aceptan vínculos", () => {
  it("un vínculo abierto sobre una actividad en modo manual o evento propio no cuenta; sólo instrumento e histórica lo aceptan", async () => {
    await seedActivity({ id: A_INSTR, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedActivity({ id: A_HIST, n: 1, catalogId: C_HIST }) // histórica (sin modo): acepta
    await seedActivity({ id: A_NATIVE, n: 4, catalogId: C_NATIVE, mode: "native_event", completionEventKey: "incidents:incident_closed", connectorKey: "incidents" })
    await seedActivity({ id: A_EVENT, n: 5, catalogId: C_EVENT, mode: "manual" })
    await seedBinding(B_LINKED, "tmpl-1", C_INSTR, "linked")
    // Un cambio de modo posterior a vincular deja vínculos abiertos sobre actividades que ya no los aceptan.
    for (const activityId of [A_INSTR, A_HIST, A_NATIVE, A_EVENT]) await seedLink({ activityId, bindingId: B_LINKED })

    const result = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited.map((entry) => entry.activityN).sort()).toEqual([1, 2])
    expect(result.skippedLinkIgnored?.map((entry) => [entry.activityN, entry.mode]).sort()).toEqual([[4, "native_event"], [5, "manual"]])
    expect((await executions()).map((row) => row.activityId).sort()).toEqual([A_HIST, A_INSTR].sort())
  })

  it("si el único vínculo es de una actividad que no lo acepta, no se acredita nada y se explica", async () => {
    await seedActivity({ id: A_EVENT, n: 5, catalogId: C_EVENT, mode: "manual" })
    await seedBinding(B_LINKED, "tmpl-1", C_EVENT, "linked")
    await seedLink({ activityId: A_EVENT, bindingId: B_LINKED })
    const result = await accreditPdtpFromEvent(fact({ instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited).toEqual([])
    expect(result.skippedLinkIgnored).toEqual([{ activityId: A_EVENT, activityN: 5, mode: "manual" }])
    expect(result.noLinkForBindings).toEqual([B_LINKED])
    expect(await executions()).toHaveLength(0)
  })
})

describe("actividad histórica: suma vínculos sin perder sus bindings de catálogo", () => {
  it("el catálogo y el vínculo operativo aportan juntos, sin duplicar la que los dos alcanzan", async () => {
    await seedActivity({ id: A_HIST, n: 1, catalogId: C_HIST }) // modo nulo: histórica
    await seedActivity({ id: A_INSTR, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedBinding(B_CATALOG, "tmpl-1", C_HIST, "catalog")
    await seedBinding(B_LINKED, "tmpl-1-linked", C_INSTR, "linked")
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
    // El vínculo operativo también apunta a la histórica: la misma actividad por los dos caminos cuenta una vez.
    await seedLink({ activityId: A_HIST, bindingId: B_LINKED })

    const result = await accreditPdtpFromEvent(fact({
      catalogActivityIds: [C_HIST],
      instrumentBindingIds: [B_CATALOG, B_LINKED],
    }))
    expect(result.accredited.map((entry) => entry.activityN).sort()).toEqual([1, 2])
    const rows = await executions()
    expect(rows).toHaveLength(2)
    // La histórica conserva su resolución por catálogo y suma el rastro del vínculo; nunca se duplica.
    expect(rows.find((row) => row.activityId === A_HIST)?.sourceMetadataJson).toMatchObject({ accreditedVia: "catalog_and_instrument_link" })
    expect(rows.find((row) => row.activityId === A_INSTR)?.sourceMetadataJson).toMatchObject({ accreditedVia: "instrument_link" })
  })

  it("con sólo el catálogo la histórica se acredita como siempre", async () => {
    await seedActivity({ id: A_HIST, n: 1, catalogId: C_HIST })
    await seedBinding(B_CATALOG, "tmpl-1", C_HIST, "catalog")
    const result = await accreditPdtpFromEvent(fact({ catalogActivityIds: [C_HIST], instrumentBindingIds: [B_CATALOG] }))
    expect(result.accredited).toHaveLength(1)
    // Acreditó por catálogo: que el instrumento no tenga vínculo no explica nada y no se informa.
    expect(result.noLinkForBindings).toBeUndefined()
    const [execution] = await executions()
    expect(execution?.sourceMetadataJson).not.toHaveProperty("accreditedVia")
  })
})

describe("regla de sujetos", () => {
  beforeEach(async () => {
    await seedActivity({
      id: A_SUBJ, n: 3, catalogId: C_SUBJ, mode: "instrument", connectorKey: "training",
      overrides: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", subjectSource: "dotacion", targetValue: 80 },
    })
    await seedActivity({ id: A_HIST, n: 1, catalogId: C_HIST }) // cantidad
    await seedBinding(B_LINKED, "curso-1", C_SUBJ, "linked")
    await seedLink({ activityId: A_SUBJ, bindingId: B_LINKED })
    await seedLink({ activityId: A_HIST, bindingId: B_LINKED })
  })

  const nominal = (workerId: string, sessionId = "sesion-1") => fact({
    sourceType: "capacitacion_sesion", sourceId: `${sessionId}:${workerId}`, evidenceRef: `Asistencia ${workerId}`,
    instrumentBindingIds: [B_LINKED], subjectKey: pdtpWorkerSubjectKey(workerId),
  })

  it("un hecho con sujeto sólo acredita coberturas por personas distintas, y guarda el sujeto", async () => {
    const result = await accreditPdtpFromEvent(nominal("w1"))
    expect(result.accredited.map((entry) => entry.activityN)).toEqual([3])
    expect(result.skippedSubjectRule).toEqual([{ activityId: A_HIST, activityN: 1, reason: "subject_not_applicable" }])
    const [execution] = await executions()
    expect(execution).toMatchObject({ activityId: A_SUBJ, subjectKey: "worker:w1" })
  })

  it("un hecho sin sujeto nunca acredita una cobertura por personas distintas", async () => {
    const result = await accreditPdtpFromEvent(fact({ sourceType: "capacitacion_ocurrencia", sourceId: "ocurrencia-1", instrumentBindingIds: [B_LINKED] }))
    expect(result.accredited.map((entry) => entry.activityN)).toEqual([1])
    expect(result.skippedSubjectRule).toEqual([{ activityId: A_SUBJ, activityN: 3, reason: "subject_required" }])
    const rows = await executions()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ activityId: A_HIST, subjectKey: null })
  })

  it("una ejecución por (persona, sesión): dos personas dos filas, la misma persona repetida una", async () => {
    await accreditPdtpFromEvent(nominal("w1"))
    await accreditPdtpFromEvent(nominal("w2"))
    await accreditPdtpFromEvent(nominal("w1"))
    const rows = await executions()
    expect(rows.map((row) => row.subjectKey).sort()).toEqual(["worker:w1", "worker:w2"])
    // La misma persona en otra sesión es otra ejecución (el cálculo cuenta personas distintas).
    await accreditPdtpFromEvent(nominal("w1", "sesion-2"))
    expect(await executions()).toHaveLength(3)
  })

  it("la sesión con nómina se aprueba sola: cerrarla es la validación", async () => {
    await accreditPdtpFromEvent({ ...nominal("w1"), autoApproveByUserId: USER_ID, actorUserId: USER_ID })
    const [execution] = await executions()
    expect(execution).toMatchObject({ status: "approved", approvedByUserId: USER_ID, subjectKey: "worker:w1" })
  })

  it("anular la fuente de una asistencia revoca sólo la ejecución de esa persona", async () => {
    await accreditPdtpFromEvent(nominal("w1"))
    await accreditPdtpFromEvent(nominal("w2"))
    await recordPdtpFulfillmentRevocation({ sourceType: "capacitacion_sesion", sourceId: "sesion-1:w1", worksiteId: WS_A, reason: "Asistencia anulada por error de nómina" })
    const rows = await executions()
    expect(rows.find((row) => row.subjectKey === "worker:w1")?.status).toBe("draft")
    expect(rows.find((row) => row.subjectKey === "worker:w2")?.status).toBe("submitted")
  })
})

describe("libro de cumplimiento: instrumentos y sujeto viajan para reintentar", () => {
  beforeEach(async () => {
    await seedActivity({ id: A_INSTR, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedBinding(B_LINKED, "tmpl-1", C_INSTR, "linked")
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
  })

  it("un fallo de integración conserva el hecho con sus instrumentos y el reproceso lo acredita por el vínculo", async () => {
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    const attempt = await recordPdtpFulfillmentEvent(fact({ sourceId: "run-espera", instrumentBindingIds: [B_LINKED], subjectKey: "worker:w9" }))
    expect(attempt).toBeNull()
    const [waiting] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(waiting).toMatchObject({ status: "error", instrumentBindingIds: [B_LINKED], subjectKey: "worker:w9" })
    expect(waiting?.lastError?.startsWith(NO_ACTIVE_PROGRAM_LAST_ERROR_TAG)).toBe(true)
    expect(await executions()).toHaveLength(0)

    // El vínculo aplica en la fecha del hecho aunque el reproceso ocurra después.
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await inMemoryDb.update(schema.pdtpActivities).set({
      coverageCounting: "distinct_subjects", indicatorMode: "coverage",
    }).where(eq(schema.pdtpActivities.id, A_INSTR))
    const summary = await reconcilePdtpFulfillmentEvents()
    expect(summary).toMatchObject({ processed: 1, accredited: 1 })
    const [accredited] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(accredited).toMatchObject({ status: "accredited", instrumentBindingIds: [B_LINKED], subjectKey: "worker:w9" })
    const [execution] = await executions()
    expect(execution).toMatchObject({ activityId: A_INSTR, subjectKey: "worker:w9" })
  })

  it("el hecho de un instrumento sin vínculo queda rechazado con la razón en el libro", async () => {
    const result = await recordPdtpFulfillmentEvent(fact({ sourceId: "run-vinculado", worksiteId: WS_B, instrumentBindingIds: [B_LINKED] }))
    // El vínculo es de todas las faenas: el instrumento vinculado aplica.
    expect(result?.accredited).toHaveLength(1)
    const rejected = await recordPdtpFulfillmentEvent(fact({ sourceId: "run-otro-instrumento", instrumentBindingIds: [B_LOOKALIKE] }))
    expect(rejected?.noLinkForBindings).toEqual([B_LOOKALIKE])
    const rows = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.sourceId, "run-otro-instrumento"))
    expect(rows[0]).toMatchObject({ status: "rejected", instrumentBindingIds: [B_LOOKALIKE] })
    expect(rows[0]?.resultJson).toMatchObject({ noLinkForBindings: [B_LOOKALIKE] })
  })

  it("el evento pendiente de la transacción de origen guarda instrumentos y sujeto", async () => {
    await inMemoryDb.transaction((tx) => recordPendingPdtpFulfillmentEvent(
      fact({ sourceId: "run-tx", instrumentBindingIds: [B_LINKED, B_LINKED], subjectKey: "worker:w1" }),
      tx as never,
    ))
    const [event] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(event).toMatchObject({ status: "pending", instrumentBindingIds: [B_LINKED], subjectKey: "worker:w1" })
  })

  it("volver a registrar la fuente sin instrumentos no conserva los del intento anterior", async () => {
    await recordPendingPdtpFulfillmentEvent(fact({ sourceId: "run-cambia", instrumentBindingIds: [B_LINKED] }), inMemoryDb as never)
    await recordPendingPdtpFulfillmentEvent(fact({ sourceId: "run-cambia", activityNumbers: [2] }), inMemoryDb as never)
    const [event] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(event?.instrumentBindingIds).toEqual([])
  })
})

describe("evento propio del sistema (native_event)", () => {
  const registered = (incidentId: string, at = `${YEAR}-06-20T12:00:00.000Z`) => recordPdtpTriggerEvent({
    connectorKey: "incidents", eventKey: "incident_registered", sourceType: "incident", sourceId: incidentId,
    worksiteId: WS_A, occurredAt: at, payload: { incidentId },
  })
  const closed = (incidentId: string, at = `${YEAR}-06-22T12:00:00.000Z`, payload: Record<string, unknown> = { incidentId }) => recordPdtpTriggerEvent({
    connectorKey: "incidents", eventKey: "incident_closed", sourceType: "incident", sourceId: incidentId,
    worksiteId: WS_A, occurredAt: at, payload,
  })

  async function seedEventBornActivity() {
    await seedActivity({
      id: A_EVENT, n: 5, catalogId: C_EVENT, mode: "native_event", completionEventKey: "incidents:incident_closed", connectorKey: "incidents",
      overrides: {
        scheduleMode: "triggered", indicatorMode: "closed_on_time", dueDays: 3,
        scheduleDefinition: { version: 1, kind: "event", triggerConnectorKey: "incidents", triggerEventKey: "incident_registered", dueValue: 3, dueUnit: "day" },
      },
    })
  }

  it("el evento de cumplimiento reporta la obligación abierta del MISMO incidente y no la de otro", async () => {
    await seedEventBornActivity()
    await registered("inc-1")
    await registered("inc-2", `${YEAR}-06-21T12:00:00.000Z`)
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 2 })
    const opened = await inMemoryDb.select().from(schema.pdtpObligations)
    expect(opened.map((row) => [row.sourceId, row.status]).sort()).toEqual([["inc-1", "pending"], ["inc-2", "pending"]].sort())

    await closed("inc-1", `${YEAR}-06-22T12:00:00.000Z`, { incidentId: "inc-1", closedByUserId: USER_ID })
    const summary = await reconcilePdtpTriggerEvents()
    expect(summary).toMatchObject({ processed: 1, ignored: 0, reported: 1 })

    const obligations = await inMemoryDb.select().from(schema.pdtpObligations)
    expect(obligations.find((row) => row.sourceId === "inc-1")?.status).toBe("reported")
    expect(obligations.find((row) => row.sourceId === "inc-2")?.status).toBe("pending")
    const [execution] = await executions()
    expect(execution).toMatchObject({ activityId: A_EVENT, sourceId: "inc-1", status: "submitted", executedByUserId: USER_ID })
    expect(execution?.evidenceText).toBe("Evento del sistema: Incidente cerrado")
  })

  it("sin obligación abierta de ese incidente no hace nada, pero el evento queda procesado (no descartado)", async () => {
    await seedEventBornActivity()
    await registered("inc-1")
    await reconcilePdtpTriggerEvents()
    await closed("inc-otro")
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 1, ignored: 0, reported: 0 })
    expect((await inMemoryDb.select().from(schema.pdtpObligations)).map((row) => row.status)).toEqual(["pending"])
    expect(await executions()).toHaveLength(0)
    const [event] = await inMemoryDb.select().from(schema.pdtpTriggerEvents).where(eq(schema.pdtpTriggerEvents.sourceId, "inc-otro"))
    expect(event?.status).toBe("processed")
  })

  it("una obligación ya reportada no se reporta dos veces", async () => {
    await seedEventBornActivity()
    await registered("inc-1")
    await reconcilePdtpTriggerEvents()
    await closed("inc-1")
    await reconcilePdtpTriggerEvents()
    await inMemoryDb.update(schema.pdtpTriggerEvents).set({ status: "pending" }).where(eq(schema.pdtpTriggerEvents.eventKey, "incident_closed"))
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ reported: 0 })
    expect(await executions()).toHaveLength(1)
  })

  it("sin plantilla ni instrumento: una actividad que no nace por evento se acredita directo con el evento", async () => {
    await seedActivity({ id: A_NATIVE, n: 4, catalogId: C_NATIVE, mode: "native_event", completionEventKey: "incidents:incident_closed", connectorKey: "incidents" })
    await closed("inc-9")
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 1, accredited: 1, ignored: 0 })
    const [execution] = await executions()
    expect(execution).toMatchObject({
      activityId: A_NATIVE, worksiteId: WS_A, sourceType: "incident", sourceId: "inc-9", origin: "integration", status: "submitted",
    })
    expect(execution?.evidenceText).toBe("Evento del sistema: Incidente cerrado")
    // Quedó en el libro, visible como acreditado.
    const [ledger] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(ledger).toMatchObject({ sourceType: "incident", sourceId: "inc-9", status: "accredited" })

    // Reprocesar el mismo evento no duplica la ejecución.
    await inMemoryDb.update(schema.pdtpTriggerEvents).set({ status: "pending" }).where(eq(schema.pdtpTriggerEvents.sourceId, "inc-9"))
    await reconcilePdtpTriggerEvents()
    expect(await executions()).toHaveLength(1)
  })

  it("cuando la fuente ya dejó su propia fila en el libro, el evento propio acredita sin reescribirla", async () => {
    await seedActivity({ id: A_FIXED, n: 6, catalogId: C_FIXED, mode: null })
    await seedActivity({ id: A_NATIVE, n: 4, catalogId: C_NATIVE, mode: "native_event", completionEventKey: "cphs:committee_constituted", connectorKey: "cphs" })
    // El productor (CPHS) ya acreditó la suya por el libro con el mismo tipo e id de fuente.
    await recordPdtpFulfillmentEvent({
      sourceType: "cphs", sourceId: "comite-1", worksiteId: WS_A, catalogActivityIds: [C_FIXED],
      occurredAt: FACT_AT, evidenceRef: "Comité paritario constituido: comite-1",
    })
    await recordPdtpTriggerEvent({
      connectorKey: "cphs", eventKey: "committee_constituted", sourceType: "cphs", sourceId: "comite-1",
      worksiteId: WS_A, occurredAt: FACT_AT, payload: { committeeId: "comite-1" },
    })
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 1, accredited: 1 })

    expect((await executions()).map((row) => row.activityId).sort()).toEqual([A_FIXED, A_NATIVE].sort())
    const ledger = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
      .where(and(eq(schema.pdtpFulfillmentEvents.sourceType, "cphs"), eq(schema.pdtpFulfillmentEvents.sourceId, "comite-1")))
    expect(ledger).toHaveLength(1)
    const targets = await inMemoryDb.select().from(schema.pdtpFulfillmentEventTargets)
      .where(eq(schema.pdtpFulfillmentEventTargets.eventId, ledger[0]!.id))
    expect(targets.map((row) => row.catalogActivityId)).toEqual([C_FIXED])
  })

  it("un evento con papel de cumplimiento en un programa que aún no está activo espera, no se descarta", async () => {
    await seedActivity({ id: A_NATIVE, n: 4, catalogId: C_NATIVE, mode: "native_event", completionEventKey: "incidents:incident_closed", connectorKey: "incidents" })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await closed("inc-9")
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 0, pending: 1, ignored: 0 })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 1, accredited: 1 })
  })

  it("sin ninguna actividad que lo use, el evento se descarta como siempre", async () => {
    await closed("inc-9")
    expect(await reconcilePdtpTriggerEvents()).toMatchObject({ processed: 0, ignored: 1 })
  })
})

describe("conectores: pasan los instrumentos del destino hasta el motor", () => {
  beforeEach(async () => {
    await seedActivity({ id: A_INSTR, n: 2, catalogId: C_INSTR, mode: "instrument" })
    await seedBinding(B_LINKED, "tmpl-1", C_INSTR, "linked")
    await seedBinding(B_LOOKALIKE, "tmpl-2", C_INSTR, "linked")
    await seedLink({ activityId: A_INSTR, bindingId: B_LINKED })
  })

  const closeRun = (runId: string, instrumentBindingIds: string[]) => inMemoryDb.transaction((tx) => onInspectionCompleted({
    runId, worksiteId: WS_A, completedAt: FACT_AT, completedByUserId: USER_ID, instrumentBindingIds,
  }, tx as never))

  it("inspección: sólo con instrumentos (sin catálogo ni números) acredita por el vínculo y se aprueba sola", async () => {
    await closeRun("run-conector", [B_LINKED])
    const [execution] = await executions()
    expect(execution).toMatchObject({ activityId: A_INSTR, sourceType: "inspeccion", sourceId: "run-conector", status: "approved" })
  })

  it("inspección: un instrumento sin vínculo cierra igual y deja el rechazo explicado en el libro", async () => {
    await closeRun("run-sin-vinculo", [B_LOOKALIKE])
    expect(await executions()).toHaveLength(0)
    const [event] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(event).toMatchObject({ sourceId: "run-sin-vinculo", status: "rejected", instrumentBindingIds: [B_LOOKALIKE] })
    expect(event?.resultJson).toMatchObject({ noLinkForBindings: [B_LOOKALIKE] })
  })

  it("inspección: sin programa activo queda pendiente en el libro con sus instrumentos", async () => {
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "draft" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await closeRun("run-pendiente", [B_LINKED])
    const [event] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)
    expect(event).toMatchObject({ status: "pending", instrumentBindingIds: [B_LINKED] })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    expect(await reconcilePdtpFulfillmentEvents()).toMatchObject({ accredited: 1 })
    expect((await executions()).map((row) => row.activityId)).toEqual([A_INSTR])
  })

  it("sin catálogo, números ni instrumentos el conector no hace nada", async () => {
    await closeRun("run-nada", [])
    await onDocumentVersionPublished({ documentId: "doc-1", versionId: "ver-1", worksiteId: WS_A, publishedAt: FACT_AT })
    await onEmergencyDrillCompleted({ drillId: "drill-0", worksiteId: WS_A, executedAt: FACT_AT, evidencePath: "storage/acta.pdf", completedByUserId: USER_ID })
    expect(await executions()).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)
  })

  it("documento publicado, acuse y simulacro acreditan por el vínculo del tipo o del plan", async () => {
    await onDocumentVersionPublished({ documentId: "doc-1", versionId: "ver-1", worksiteId: WS_A, publishedAt: FACT_AT, instrumentBindingIds: [B_LINKED] })
    await onDocumentAcknowledged({ versionId: "ver-1", targetId: "dest-1", worksiteId: WS_A, acknowledgedAt: FACT_AT, instrumentBindingIds: [B_LINKED] })
    await onEmergencyDrillCompleted({
      drillId: "drill-1", worksiteId: WS_A, executedAt: FACT_AT, evidencePath: "storage/acta.pdf",
      completedByUserId: USER_ID, instrumentBindingIds: [B_LINKED],
    })
    const rows = await executions()
    expect(rows.map((row) => `${row.sourceType}:${row.sourceId}`).sort()).toEqual(["documento:acuse:ver-1:dest-1", "documento:documento:ver-1", "emergencia:drill-1"])
    expect(new Set(rows.map((row) => row.activityId))).toEqual(new Set([A_INSTR]))
  })
})
