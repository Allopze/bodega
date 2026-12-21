/**
 * lib/__tests__/pdtp-link-reconciliation.test.ts
 *
 * Reconciliación de un vínculo con los hechos anteriores a su creación.
 *
 * Cobertura:
 * - Un hecho rechazado por falta de vínculo se acredita tras vincular y reconciliar,
 *   con auditoría; repetir no duplica.
 * - Un hecho en un mes con cierre vigente no se toca (`closed_period`).
 * - Un hecho acreditado en otra actividad suma la vinculada sin reabrir la otra.
 * - Un hecho con fila en el libro sin la compatibilidad del vínculo se reprocesa sin
 *   perder sus objetivos.
 * - Sin permiso (programa, destino o alcance) → prohibido; una faena fuera del
 *   alcance sólo se cuenta (`out_of_scope`).
 * - Un run de inspección cerrado sin fila en el libro se emite por el proveedor
 *   nativo; un proveedor que no deja ejecución no fabrica ninguna.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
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

const { recordPdtpFulfillmentEvent } = await import("@/lib/services/pdtp/fulfillment")
const {
  applyPdtpLinkReconciliation,
  previewPdtpLinkReconciliation,
  registerPdtpNativeFactProvider,
} = await import("@/lib/services/pdtp/link-reconciliation")
const { PdtpLinkForbiddenError, PdtpLinkValidationError } = await import("@/lib/services/pdtp/instrument-links-contract")

const YEAR = chileDateParts().year
const USER_ID = "user-reconcile"
const WS_A = "ws-rec-a"
const WS_B = "ws-rec-b"
const PROGRAM = `pdtp-rec-${YEAR}-v1`
const FACT_AT = `${YEAR}-06-20T15:00:00.000Z`
const day = (mmdd: string) => `${YEAR}-${mmdd}`

const C_INSTR = "cat-rec-instr"
const C_HIST = "cat-rec-hist"
const A_INSTR = `${PROGRAM}-a-002`
const A_HIST = `${PROGRAM}-a-001`
const TEMPLATE = "tpl-rec-1"
const B_LINKED = "binding-rec-linked"
const B_CATALOG = "binding-rec-catalog"

const manager = {
  userId: USER_ID,
  userEmail: "reconcile@example.test",
  access: { scope: "all" as const, permissions: ["prevention:pdtp:view", "prevention:pdtp:program:manage", "prevention:inspections:manage"] },
}

const nowIso = () => new Date().toISOString()

async function seedCatalog(id: string, code: string) {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpCatalogActivities).values({ id, code, status: "active", currentRevision: 1, createdAt: now, updatedAt: now }).onConflictDoNothing()
  await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values({
    id: `${id}-r1`, catalogActivityId: id, revision: 1, title: `Actividad ${code}`,
    description: "Descripción de prueba", executionGuidance: "Guía de prueba", createdAt: now,
  }).onConflictDoNothing()
}

async function seedActivity(id: string, n: number, catalogId: string, instrumentMode: boolean, programId = PROGRAM) {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpActivities).values({
    id, programId, n, activity: `Actividad ${n}`, program: "Prevención PDTP",
    responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed", evidenceRequirement: "Registro verificable",
    sourceSheetRow: n, catalogActivityId: catalogId, catalogRevision: 1, createdAt: now, updatedAt: now,
  })
  if (instrumentMode) {
    await inMemoryDb.insert(schema.pdtpActivityExecutionConfigs).values({
      id: `cfg-${id}`, activityId: id, destinationConnectorKey: "inspections", accreditationMode: "instrument", createdAt: now, updatedAt: now,
    })
  }
}

async function seedBinding(id: string, sourceId: string, catalogActivityId: string, applicationScope: "catalog" | "linked") {
  const now = nowIso()
  await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
    id, sourceType: "inspeccion", sourceId, eventType: "execute", catalogActivityId, isActive: true, applicationScope, createdAt: now, updatedAt: now,
  })
}

let linkSeq = 0
async function seedLink(input: { worksiteId?: string | null; validFrom?: string; validUntil?: string | null; bindingId?: string; activityId?: string; programId?: string } = {}) {
  const id = `link-rec-${++linkSeq}`
  await inMemoryDb.insert(schema.pdtpActivityInstrumentLinks).values({
    id, programId: input.programId ?? PROGRAM, activityId: input.activityId ?? A_INSTR, bindingId: input.bindingId ?? B_LINKED,
    worksiteId: input.worksiteId ?? null, validFrom: input.validFrom ?? day("06-01"), validUntil: input.validUntil ?? null,
    origin: "manual", createdAt: nowIso(),
    ...(input.validUntil ? { endedAt: nowIso(), endReason: "Cierre de prueba" } : {}),
  })
  return id
}

/** Un hecho de inspección de plantilla anterior al vínculo: el motor lo rechaza por falta de vínculo. */
async function recordRejectedFact(sourceId: string, worksiteId = WS_A, occurredAt = FACT_AT) {
  const result = await recordPdtpFulfillmentEvent({
    sourceType: "inspeccion", sourceId, worksiteId, occurredAt, executedQuantity: 1,
    evidenceRef: `Inspección completada: ${sourceId}`, instrumentBindingIds: [B_LINKED], autoApproveByUserId: USER_ID,
  })
  expect(result?.accredited).toEqual([])
  return sourceId
}

async function ledger(sourceId: string) {
  const [event] = await inMemoryDb.select().from(schema.pdtpFulfillmentEvents).where(eq(schema.pdtpFulfillmentEvents.sourceId, sourceId))
  return event!
}

async function executions(activityId = A_INSTR) {
  return inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, activityId))
}

async function seedRun(id: string, worksiteId: string, executedAt: string, code = `INS-${id}`, reviewedAt: string | null = null) {
  await inMemoryDb.insert(schema.preventionInspectionRuns).values({
    id, code, templateId: TEMPLATE, worksiteId, status: reviewedAt ? "reviewed" : "completed",
    executedByUserId: USER_ID, executedAt, ...(reviewedAt ? { reviewedByUserId: USER_ID, reviewedAt } : {}), createdByUserId: USER_ID,
  })
}

beforeEach(async () => {
  linkSeq = 0
  await inMemoryDb.delete(schema.pdtpFulfillmentEventTargets)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpTriggerEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.preventionInspectionRuns)
  await inMemoryDb.delete(schema.preventionInspectionTemplates)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)

  const now = nowIso()
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "reconcile@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_A, name: "Faena A", code: "RA", isActive: true },
    { id: WS_B, name: "Faena B", code: "RB", isActive: true },
  ])
  await seedCatalog(C_INSTR, "PDT-REC-INSTR")
  await seedCatalog(C_HIST, "PDT-REC-HIST")
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM, version: 1, year: YEAR, title: `PDTP ${YEAR}`, status: "active", appliesToAllWorksites: true,
    elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
    complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    activatedAt: `${YEAR}-01-02T12:00:00.000Z`, createdAt: now, updatedAt: now,
  })
  await seedActivity(A_INSTR, 2, C_INSTR, true)
  await seedBinding(B_LINKED, TEMPLATE, C_INSTR, "linked")
  await inMemoryDb.insert(schema.preventionInspectionTemplates).values({
    id: TEMPLATE, code: "inspeccion_reconcilia", versionLabel: "01", name: "Inspección de prueba", kind: "inspection",
    definitionSnapshot: { sections: [] }, contentHash: "a".repeat(64), status: "approved",
    authorUserId: USER_ID, approvedByUserId: USER_ID, approvedAt: now,
  })
})

describe("hechos del libro rechazados por falta de vínculo", () => {
  it("se acreditan al reconciliar el vínculo creado después, con auditoría; repetir no duplica", async () => {
    await recordRejectedFact("run-1")
    const linkId = await seedLink()

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts).toEqual({ eligible: 1, closed_period: 0, already_counted: 0, other_version: 0, out_of_scope: 0 })
    expect(preview.eligibleTotal).toBe(1)
    expect(preview.canApply).toBe(true)
    expect(preview.activityLabel).toMatch(/N°2/)
    expect(preview.ledger.sample).toEqual([expect.objectContaining({ kind: "ledger", occurredOn: day("06-20"), worksiteName: "Faena A", origin: "Inspección", status: "eligible" })])
    const [eventId] = preview.ledger.eligibleEventIds
    expect(eventId).toBeTruthy()

    const result = await applyPdtpLinkReconciliation({ linkId, eventIds: [eventId!], reason: "Plantilla ejecutada antes de vincularla" }, manager)
    expect(result).toMatchObject({ applied: { ledger: 1, native: 0 }, alreadyCounted: 0, skipped: [], before: { executions: 0 }, after: { executions: 1 } })

    const [execution] = await executions()
    expect(execution).toMatchObject({ worksiteId: WS_A, sourceType: "inspeccion", sourceId: "run-1", origin: "integration", status: "approved" })
    expect(execution?.sourceMetadataJson).toMatchObject({ accreditedVia: "instrument_link", instrumentLinkId: linkId })
    // El hecho conserva sus datos y suma lo que acreditó.
    const event = await ledger("run-1")
    expect(event).toMatchObject({ status: "accredited", occurredAt: expect.stringContaining(`${YEAR}-06-20`), worksiteId: WS_A, instrumentBindingIds: [B_LINKED] })
    expect(event.resultJson).toMatchObject({ accredited: [expect.objectContaining({ activityId: A_INSTR })] })
    expect(event.resultJson).not.toHaveProperty("noLinkForBindings")
    // Auditoría con motivo, alcance y conteos.
    const audit = await inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, linkId))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ entityType: "pdtp_activity_instrument_link", userId: USER_ID, reason: "Plantilla ejecutada antes de vincularla" })
    expect(JSON.parse(String(audit[0]?.newState))).toMatchObject({ applied: { ledger: 1, native: 0 }, executions: 1, scope: "all_worksites" })
    expect(JSON.parse(String(audit[0]?.oldState))).toMatchObject({ executions: 0 })

    // Repetir no duplica: el hecho ya no es candidato y la ejecución sigue siendo una.
    const repeated = await applyPdtpLinkReconciliation({ linkId, eventIds: [eventId!], reason: "Plantilla ejecutada antes de vincularla" }, manager)
    expect(repeated.applied).toEqual({ ledger: 0, native: 0 })
    expect(repeated.skipped).toHaveLength(1)
    expect(await executions()).toHaveLength(1)
    expect((await previewPdtpLinkReconciliation({ linkId }, manager)).eligibleTotal).toBe(0)
  })

  it("un hecho en un mes con cierre vigente de esa faena no se toca, ni con permiso", async () => {
    await recordRejectedFact("run-cerrado")
    await recordRejectedFact("run-abierto", WS_A, `${YEAR}-07-10T15:00:00.000Z`)
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: "closure-rec-jun", programId: PROGRAM, worksiteId: WS_A, year: YEAR, month: 6, status: "closed",
      snapshotJson: {}, digest: "b".repeat(64), closedByUserId: USER_ID, closedAt: nowIso(), closeReason: "Cierre mensual de prueba",
      createdAt: nowIso(), updatedAt: nowIso(),
    })
    const linkId = await seedLink()

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts).toEqual({ eligible: 1, closed_period: 1, already_counted: 0, other_version: 0, out_of_scope: 0 })
    const closed = await ledger("run-cerrado")
    const result = await applyPdtpLinkReconciliation({
      linkId, eventIds: [closed.id, ...preview.ledger.eligibleEventIds], reason: "Reconciliar lo que corresponda del vínculo",
    }, manager)
    expect(result.applied.ledger).toBe(1)
    expect(result.skipped).toEqual([expect.objectContaining({ kind: "ledger", key: closed.id, reason: expect.stringMatching(/cerrado/) })])
    expect((await executions()).map((row) => row.sourceId)).toEqual(["run-abierto"])
    expect((await ledger("run-cerrado")).status).toBe("rejected")
  })

  it("sólo toma lo que el vínculo cubre: otra faena, fuera de vigencia y otro año quedan fuera", async () => {
    await recordRejectedFact("run-otra-faena", WS_B)
    await recordRejectedFact("run-antes", WS_A, `${YEAR}-05-10T15:00:00.000Z`)
    await recordRejectedFact("run-dentro", WS_A, `${YEAR}-06-12T15:00:00.000Z`)
    await recordRejectedFact("run-despues", WS_A, `${YEAR}-06-25T15:00:00.000Z`)
    const linkId = await seedLink({ worksiteId: WS_A, validFrom: day("06-01"), validUntil: day("06-20") })

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.range).toEqual({ from: day("06-01"), to: day("06-20") })
    expect(preview.ledger.counts.eligible).toBe(1)
    expect(preview.ledger.sample.map((row) => row.occurredOn)).toEqual([day("06-12")])
  })

  it("un hecho ya contado en la actividad queda como already_counted y no se reprocesa", async () => {
    await seedActivity(A_HIST, 1, C_HIST, false)
    await seedBinding(B_CATALOG, "tpl-historica", C_HIST, "catalog")
    // Acreditado por el catálogo; luego la ejecución de la actividad vinculada ya existe por otra vía.
    await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-contado", worksiteId: WS_A, occurredAt: FACT_AT, evidenceRef: "Inspección completada: run-contado",
      catalogActivityIds: [C_HIST], instrumentBindingIds: [B_CATALOG, B_LINKED],
    })
    const linkId = await seedLink()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "exec-previa", activityId: A_INSTR, worksiteId: WS_A, year: YEAR, month: 6, week: 3, executedQuantity: 1, status: "submitted",
      origin: "integration", sourceType: "inspeccion", sourceId: "run-contado",
      idempotencyKey: `pdtp-accredit:${A_INSTR}:${WS_A}:inspeccion:run-contado`, evidenceStatus: "provided", createdAt: nowIso(), updatedAt: nowIso(),
    })
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts).toEqual({ eligible: 0, closed_period: 0, already_counted: 1, other_version: 0, out_of_scope: 0 })
    const event = await ledger("run-contado")
    const result = await applyPdtpLinkReconciliation({ linkId, eventIds: [event.id], reason: "Intento sobre un hecho ya contado" }, manager)
    expect(result).toMatchObject({ applied: { ledger: 0, native: 0 }, alreadyCounted: 1, skipped: [] })
    expect(await executions()).toHaveLength(1)
  })
})

describe("hechos acreditados en otra actividad o con la fila del libro sin la compatibilidad", () => {
  beforeEach(async () => {
    await seedActivity(A_HIST, 1, C_HIST, false)
    await seedBinding(B_CATALOG, "tpl-historica", C_HIST, "catalog")
  })

  it("suma la actividad vinculada sin reabrir lo que otra actividad ya resolvió", async () => {
    // Acreditado por catálogo en la histórica; la revisión rechazó esa ejecución.
    await recordPdtpFulfillmentEvent({
      sourceType: "documento", sourceId: "documento:v1", worksiteId: WS_A, occurredAt: FACT_AT, evidenceRef: "Versión publicada",
      catalogActivityIds: [C_HIST], instrumentBindingIds: [B_CATALOG, B_LINKED],
    })
    const [historic] = await executions(A_HIST)
    await inMemoryDb.update(schema.pdtpExecutions).set({ status: "rejected", rejectionReason: "Evidencia ilegible" }).where(eq(schema.pdtpExecutions.id, historic!.id))
    const linkId = await seedLink()

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts.eligible).toBe(1)
    const result = await applyPdtpLinkReconciliation({ linkId, eventIds: preview.ledger.eligibleEventIds, reason: "Vínculo con vigencia retroactiva" }, manager)
    expect(result.applied.ledger).toBe(1)

    expect(await executions(A_INSTR)).toHaveLength(1)
    // La ejecución rechazada por la revisión sigue rechazada.
    expect((await executions(A_HIST))[0]).toMatchObject({ id: historic!.id, status: "rejected", rejectionReason: "Evidencia ilegible" })
    const event = await ledger("documento:v1")
    expect(event.resultJson).toMatchObject({ accredited: expect.arrayContaining([expect.objectContaining({ activityId: A_HIST }), expect.objectContaining({ activityId: A_INSTR })]) })
  })

  it("un run con fila en el libro sin la compatibilidad se cuenta con el motor y deja esa fila intacta", async () => {
    await seedRun("run-legado", WS_A, FACT_AT)
    // Cerrado cuando la plantilla sólo declaraba números heredados: el libro no conoce la compatibilidad.
    await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-legado", worksiteId: WS_A, occurredAt: FACT_AT, evidenceRef: "Inspección completada: run-legado",
      activityNumbers: [1], autoApproveByUserId: USER_ID,
    })
    expect(await executions(A_HIST)).toHaveLength(1)
    const rowBefore = await ledger("run-legado")
    const linkId = await seedLink()

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts.eligible).toBe(0)
    expect(preview.native.counts.eligible).toBe(1)
    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: "Plantilla vinculada después de ejecutarla" }, manager)
    expect(result.applied).toEqual({ ledger: 0, native: 1 })
    expect(await executions(A_INSTR)).toHaveLength(1)
    expect(await executions(A_HIST)).toHaveLength(1)
    // La fila compartida del libro no se reescribe: ni su resultado, ni su fecha, ni sus compatibilidades.
    expect(await ledger("run-legado")).toEqual(rowBefore)
    // Repetir no duplica.
    const again = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["run-legado"], reason: "Plantilla vinculada después de ejecutarla" }, manager)
    expect(again.applied).toEqual({ ledger: 0, native: 0 })
    expect(await executions(A_INSTR)).toHaveLength(1)
  })

  it("lo que el motor no cuenta no deja nada escrito", async () => {
    await seedRun("run-legado", WS_A, FACT_AT)
    await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-legado", worksiteId: WS_A, occurredAt: FACT_AT, evidenceRef: "Inspección completada: run-legado", activityNumbers: [1],
    })
    const rowBefore = await ledger("run-legado")
    const linkId = await seedLink()
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    // El vínculo se cerró entre la vista previa y la confirmación: el motor ya no lo cubre.
    await inMemoryDb.update(schema.pdtpActivityInstrumentLinks).set({ validUntil: day("06-05"), endedAt: nowIso(), endReason: "Cierre de prueba" })
      .where(eq(schema.pdtpActivityInstrumentLinks.id, linkId))
    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: "Confirmación tras un cambio del vínculo" }, manager)
    expect(result.applied).toEqual({ ledger: 0, native: 0 })
    expect(result.skipped).toHaveLength(1)
    expect(await ledger("run-legado")).toEqual(rowBefore)
    expect(await executions(A_INSTR)).toHaveLength(0)
  })
})

describe("inspecciones: ejecutar y revisar comparten fila en el libro", () => {
  const C_REV = "cat-rec-review"
  const A_REV = `${PROGRAM}-a-003`
  const B_REVIEW = "binding-rec-review"

  beforeEach(async () => {
    await seedActivity(A_HIST, 1, C_HIST, false)
    await seedCatalog(C_REV, "PDT-REC-REVIEW")
    await seedActivity(A_REV, 3, C_REV, true)
    const now = nowIso()
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: B_REVIEW, sourceType: "inspeccion", sourceId: TEMPLATE, eventType: "review", catalogActivityId: C_REV,
      isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now,
    })
  })

  it("un vínculo de ejecución cuenta el run con su fecha de ejecución, no con la de la revisión", async () => {
    // Ejecutado el 30-03 y revisado el 02-04; la revisión (la última escritura) dejó la fila compartida en el libro.
    await seedRun("run-30-03", WS_A, `${YEAR}-03-30T15:00:00.000Z`, "INS-0330", `${YEAR}-04-02T15:00:00.000Z`)
    await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-30-03", worksiteId: WS_A, occurredAt: `${YEAR}-04-02T15:00:00.000Z`,
      evidenceRef: "Inspección completada: run-30-03", activityNumbers: [1], autoApproveByUserId: USER_ID,
    })
    const rowBefore = await ledger("run-30-03")
    // Rige hasta el 01-04 (exclusivo): la fecha de la revisión queda fuera; la de ejecución, dentro.
    const linkId = await seedLink({ validFrom: day("03-15"), validUntil: day("04-01") })

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.ledger.counts.eligible).toBe(0)
    expect(preview.native.counts.eligible).toBe(1)
    expect(preview.native.sample).toEqual([expect.objectContaining({ occurredOn: day("03-30"), origin: "Inspección INS-0330" })])

    await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["run-30-03"], reason: "Ejecución anterior al vínculo de la plantilla" }, manager)
    const [execution] = await executions(A_INSTR)
    // Cuenta en el mes de la ejecución (marzo), con la fecha de ejecución.
    expect(execution).toMatchObject({ year: YEAR, month: 3, sourceId: "run-30-03", status: "approved" })
    expect(execution?.executedAt).toContain(`${YEAR}-03-30`)
    // La fila compartida (la de la revisión) queda tal cual.
    expect(await ledger("run-30-03")).toEqual(rowBefore)
    expect(await executions(A_REV)).toHaveLength(0)
  })

  it("un vínculo de revisión cuenta el run con la fecha de revisión", async () => {
    await seedRun("run-30-03", WS_A, `${YEAR}-03-30T15:00:00.000Z`, "INS-0330", `${YEAR}-04-02T15:00:00.000Z`)
    await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-30-03", worksiteId: WS_A, occurredAt: `${YEAR}-03-30T15:00:00.000Z`,
      evidenceRef: "Inspección completada: run-30-03", activityNumbers: [1], autoApproveByUserId: USER_ID,
    })
    const linkId = await seedLink({ activityId: A_REV, bindingId: B_REVIEW, validFrom: day("04-01") })

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.sample).toEqual([expect.objectContaining({ occurredOn: day("04-02") })])
    await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["run-30-03"], reason: "Revisión anterior al vínculo de la plantilla" }, manager)
    expect((await executions(A_REV))[0]).toMatchObject({ month: 4, sourceId: "run-30-03" })
  })
})

describe("versiones del programa", () => {
  const PROGRAM_V2 = `pdtp-rec-${YEAR}-v2`
  const A_INSTR_V2 = `${PROGRAM_V2}-a-002`

  it("un hecho de la ventana de v2 no es elegible para el vínculo de v1 (la revisión copia el vínculo con la misma compatibilidad)", async () => {
    const now = nowIso()
    // v2 se activa el 1 de julio y reemplaza a v1, que queda dueña sólo de lo anterior.
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "closed" }).where(eq(schema.pdtpPrograms.id, PROGRAM))
    await inMemoryDb.insert(schema.pdtpPrograms).values({
      id: PROGRAM_V2, version: 2, year: YEAR, title: `PDTP ${YEAR} v2`, status: "active", appliesToAllWorksites: true,
      elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
      complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
      activatedAt: `${YEAR}-07-01T12:00:00.000Z`, createdAt: now, updatedAt: now,
    })
    await seedActivity(A_INSTR_V2, 2, C_INSTR, true, PROGRAM_V2)

    // Un hecho de junio (ventana de v1), anterior a todo vínculo.
    await recordRejectedFact("run-junio")
    // La revisión copió el vínculo a v2 y un hecho de julio (ventana de v2) ya cuenta en su actividad.
    const linkV1 = await seedLink()
    const linkV2 = await seedLink({ programId: PROGRAM_V2, activityId: A_INSTR_V2, validFrom: day("07-01") })
    const july = await recordPdtpFulfillmentEvent({
      sourceType: "inspeccion", sourceId: "run-julio", worksiteId: WS_A, occurredAt: `${YEAR}-07-10T15:00:00.000Z`,
      evidenceRef: "Inspección completada: run-julio", instrumentBindingIds: [B_LINKED], autoApproveByUserId: USER_ID,
    })
    expect(july?.resolvedProgramId).toBe(PROGRAM_V2)
    expect(july?.accredited).toEqual([expect.objectContaining({ activityId: A_INSTR_V2 })])

    const preview = await previewPdtpLinkReconciliation({ linkId: linkV1 }, manager)
    expect(preview.ledger.counts).toEqual({ eligible: 1, closed_period: 0, already_counted: 0, other_version: 1, out_of_scope: 0 })
    expect(preview.ledger.sample.map((row) => [row.occurredOn, row.status])).toEqual([[day("06-20"), "eligible"], [day("07-10"), "other_version"]])
    expect(preview.eligibleTotal).toBe(1)

    // Aplicar todo: sólo cuenta el de su ventana; el otro se omite con su motivo.
    const julyEvent = await ledger("run-julio")
    const result = await applyPdtpLinkReconciliation({
      linkId: linkV1, eventIds: [julyEvent.id, ...preview.ledger.eligibleEventIds], reason: "Reconciliar lo que corresponda a la versión 1",
    }, manager)
    expect(result.applied.ledger).toBe(1)
    expect(result.skipped).toEqual([expect.objectContaining({ key: julyEvent.id, reason: expect.stringMatching(/otra versión/i) })])
    expect((await executions(A_INSTR)).map((row) => row.sourceId)).toEqual(["run-junio"])
    expect((await executions(A_INSTR_V2)).map((row) => row.sourceId)).toEqual(["run-julio"])

    // Para el vínculo de v2 no queda nada que reconciliar.
    expect((await previewPdtpLinkReconciliation({ linkId: linkV2 }, manager)).eligibleTotal).toBe(0)
  })
})

describe("permisos y alcance", () => {
  it("sin permiso para administrar el programa, sin el del destino o con alcance parcial en un vínculo de todas las faenas: prohibido", async () => {
    await recordRejectedFact("run-1")
    const linkId = await seedLink()
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    const input = { linkId, eventIds: preview.ledger.eligibleEventIds, reason: "Reconciliación sin los permisos necesarios" }

    const noManage = { ...manager, access: { ...manager.access, permissions: ["prevention:pdtp:view", "prevention:inspections:manage"] } }
    await expect(applyPdtpLinkReconciliation(input, noManage)).rejects.toBeInstanceOf(PdtpLinkForbiddenError)
    const noDestination = { ...manager, access: { ...manager.access, permissions: ["prevention:pdtp:view", "prevention:pdtp:program:manage"] } }
    await expect(applyPdtpLinkReconciliation(input, noDestination)).rejects.toThrow(/configurar Inspecciones/)
    const scoped = { ...manager, access: { ...manager.access, scope: [WS_A] } }
    await expect(applyPdtpLinkReconciliation(input, scoped)).rejects.toThrow(/todas ellas/)
    expect(await executions()).toHaveLength(0)

    // La vista previa avisa que no puede aplicar, con el motivo.
    expect(await previewPdtpLinkReconciliation({ linkId }, noManage)).toMatchObject({ canApply: false, denial: expect.stringMatching(/administrar el programa/) })
  })

  it("una faena fuera del alcance sólo se cuenta, sin revelar detalles, y su vínculo no se toca", async () => {
    await recordRejectedFact("run-a", WS_A)
    await recordRejectedFact("run-b", WS_B)
    const linkId = await seedLink()
    const scoped = { ...manager, access: { ...manager.access, scope: [WS_A] } }

    const preview = await previewPdtpLinkReconciliation({ linkId }, scoped)
    expect(preview.ledger.counts).toEqual({ eligible: 1, closed_period: 0, already_counted: 0, other_version: 0, out_of_scope: 1 })
    expect(preview.ledger.sample).toHaveLength(1)
    expect(preview.ledger.sample[0]?.worksiteName).toBe("Faena A")
    expect(JSON.stringify(preview)).not.toContain("Faena B")
    expect(preview.canApply).toBe(false)
  })

  it("un vínculo de una faena fuera del alcance no existe para quien mira; el motivo es obligatorio", async () => {
    const linkId = await seedLink({ worksiteId: WS_B })
    const scoped = { ...manager, access: { ...manager.access, scope: [WS_A] } }
    await expect(previewPdtpLinkReconciliation({ linkId }, scoped)).rejects.toBeInstanceOf(PdtpLinkValidationError)
    await expect(applyPdtpLinkReconciliation({ linkId, eventIds: ["x"], reason: "corto" }, manager)).rejects.toThrow(/motivo/)
    await expect(applyPdtpLinkReconciliation({ linkId, reason: "Sin registros elegidos para reconciliar" }, manager)).rejects.toThrow(/al menos un registro/)
  })
})

describe("hechos nativos que nunca entraron al libro", () => {
  it("un run de inspección cerrado sin fila en el libro se emite por el proveedor y cuenta en la actividad", async () => {
    await seedRun("run-nativo", WS_A, FACT_AT, "INS-0042")
    await seedRun("run-fuera-de-rango", WS_A, `${YEAR}-05-10T15:00:00.000Z`)
    await seedRun("run-otra-faena", WS_B, FACT_AT)
    const linkId = await seedLink({ worksiteId: WS_A })

    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native).toMatchObject({ available: true, counts: { eligible: 1, closed_period: 0, already_counted: 0, other_version: 0, out_of_scope: 0 }, eligibleFactKeys: ["run-nativo"] })
    expect(preview.native.sample).toEqual([expect.objectContaining({ kind: "native", origin: "Inspección INS-0042", occurredOn: day("06-20"), worksiteName: "Faena A" })])
    expect(await inMemoryDb.select().from(schema.pdtpFulfillmentEvents)).toHaveLength(0)

    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: preview.native.eligibleFactKeys, reason: "Inspecciones cerradas antes de vincular la plantilla" }, manager)
    expect(result).toMatchObject({ applied: { ledger: 0, native: 1 }, skipped: [], before: { executions: 0 }, after: { executions: 1 } })
    const [execution] = await executions()
    expect(execution).toMatchObject({ worksiteId: WS_A, sourceType: "inspeccion", sourceId: "run-nativo", status: "approved", approvedByUserId: USER_ID })
    // Quedó en el libro, con la compatibilidad del vínculo.
    expect(await ledger("run-nativo")).toMatchObject({ status: "accredited", instrumentBindingIds: [B_LINKED] })

    // Repetir no duplica ni vuelve a ofrecer el hecho.
    const again = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(again.native.counts.eligible).toBe(0)
    const repeated = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["run-nativo"], reason: "Inspecciones cerradas antes de vincular la plantilla" }, manager)
    expect(repeated.applied).toEqual({ ledger: 0, native: 0 })
    expect(await executions()).toHaveLength(1)
  })

  it("un run de un mes con cierre vigente no se emite", async () => {
    await seedRun("run-cerrado", WS_A, FACT_AT)
    await inMemoryDb.insert(schema.pdtpPeriodClosures).values({
      id: "closure-rec-native", programId: PROGRAM, worksiteId: WS_A, year: YEAR, month: 6, status: "closed",
      snapshotJson: {}, digest: "c".repeat(64), closedByUserId: USER_ID, closedAt: nowIso(), closeReason: "Cierre mensual de prueba",
      createdAt: nowIso(), updatedAt: nowIso(),
    })
    const linkId = await seedLink()
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.counts).toEqual({ eligible: 0, closed_period: 1, already_counted: 0, other_version: 0, out_of_scope: 0 })
    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["run-cerrado"], reason: "Intento sobre un mes cerrado del programa" }, manager)
    expect(result.applied.native).toBe(0)
    expect(result.skipped[0]).toMatchObject({ kind: "native", reason: expect.stringMatching(/cerrado/) })
    expect(await executions()).toHaveLength(0)
  })

  it("un proveedor que no deja la ejecución no fabrica ninguna; un tipo sin proveedor se informa", async () => {
    const emit = vi.fn(async () => undefined)
    registerPdtpNativeFactProvider("curso_prueba", {
      listFacts: async () => [{ factKey: "sesion-1:w1", factSourceType: "capacitacion_sesion", occurredAt: FACT_AT, worksiteId: WS_A, label: "Sesión de prueba", emit }],
    })
    const now = nowIso()
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "binding-rec-curso", sourceType: "curso_prueba", sourceId: "curso-1", eventType: "close", catalogActivityId: C_INSTR,
      isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now,
    })
    const linkId = await seedLink({ bindingId: "binding-rec-curso" })
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native.eligibleFactKeys).toEqual(["sesion-1:w1"])

    const result = await applyPdtpLinkReconciliation({ linkId, nativeFactKeys: ["sesion-1:w1"], reason: "Probar un proveedor que no acredita nada" }, manager)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(result.applied.native).toBe(0)
    expect(result.skipped).toEqual([expect.objectContaining({ key: "sesion-1:w1", reason: expect.stringMatching(/no lo dejó contado/) })])
    expect(await executions()).toHaveLength(0)
  })

  it("un instrumento de un tipo sin proveedor registrado lo informa y no ofrece hechos nativos", async () => {
    const now = nowIso()
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "binding-rec-sin-proveedor", sourceType: "tipo_sin_proveedor", sourceId: "x-1", eventType: "execute", catalogActivityId: C_INSTR,
      isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now,
    })
    const linkId = await seedLink({ bindingId: "binding-rec-sin-proveedor" })
    const preview = await previewPdtpLinkReconciliation({ linkId }, manager)
    expect(preview.native).toMatchObject({ available: false, eligibleFactKeys: [] })
    expect(preview.eligibleTotal).toBe(0)
  })
})
