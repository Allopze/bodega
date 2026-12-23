/**
 * lib/__tests__/pdtp-activity-accreditation-config.test.ts
 *
 * Configuración de una actividad del programa: «¿cómo se acredita?» (con un
 * instrumento del submódulo, con un evento del sistema o con una constancia) y
 * «¿cómo se mide?» (modo, meta, población y conteo).
 *
 * Fija lo que Prevención necesita para planificar antes de tener el instrumento:
 *
 * - una actividad «con un instrumento» sin vínculo se envía a revisión y se
 *   activa; queda «Pendiente de vinculación» (sin bloquear) hasta que alguien
 *   vincula, y vincular después no mueve la huella firmada;
 * - un hecho propio del sistema que ya no existe, en cambio, sí bloquea;
 * - editar con «Configurar» no pisa la cobertura, su meta, su población ni el
 *   instrumento fijado;
 * - la revisión y la copia anual arrastran los vínculos, nunca ejecuciones;
 * - un programa firmado con el esquema 20 de la huella se reconstruye igual.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { clearPublishedMipers, LEGAL_DECLARATION, seedPublishedMiper } from "@/lib/testing/pdtp-miper-fixture"
import { chileDateParts } from "@/lib/utils"
import { PREDEFINED_TRAINING_CATALOG_VERSION } from "@/lib/prevention/training-occurrences-catalog"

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

const lifecycle = await import("@/lib/services/pdtp/lifecycle")
const { assertPdtpFulfillmentCoverage } = await import("@/lib/services/pdtp/fulfillment")
const { addPdtpActivity, updatePdtpActivity, duplicatePdtpActivity } = await import("@/lib/services/pdtp/activities")
const { addCatalogActivityToProgram, createPublishedCatalogActivityAndAddToProgram } = await import("@/lib/services/pdtp/activity-creation")
const { createCatalogActivity, publishCatalogActivity } = await import("@/lib/services/pdtp/catalog-activities")
const { createAnnualPdtpProgram, createLegacyPdtpProgramForTests, createPdtpRevision, describePdtpCopyReport } = await import("@/lib/services/pdtp/programs")
const { linkPdtpInstrument } = await import("@/lib/services/pdtp/instrument-links")
const { loadPdtpActivityLinkOverview } = await import("@/lib/services/pdtp/link-state")
const contentDigest = await import("@/lib/services/pdtp/content-digest")

const PROGRAM_YEAR = chileDateParts().year
const PROGRAM_ID = "pdtp-cfg-v1"
const WS_ID = "ws-cfg-1"
const WS_2 = "ws-cfg-2"
const ELABORADOR = "user-cfg-elaborador"
const JDPR = "user-cfg-jdpr"
const LEGAL = "user-cfg-legal"
const COURSE_ID = "cat-cfg-curso"
const COURSE = { sourceType: "capacitacion_ocurrencia", sourceId: COURSE_ID, eventType: "close" } as const
const ACTOR = {
  userId: ELABORADOR,
  access: { scope: "all" as const, permissions: ["prevention:pdtp:program:manage", "prevention:training:record", "prevention:training:view"] },
}

const TRAINING_CONFIG = {
  destinationConnectorKey: "training",
  completionPolicy: "manual_confirmed" as const,
  evidencePolicy: { required: false, acceptedKinds: [] },
}
const INSPECTIONS_CONFIG = { ...TRAINING_CONFIG, destinationConnectorKey: "inspections" }
const ON_DEMAND = { version: 1 as const, kind: "on_demand" as const, dueValue: 5, dueUnit: "day" as const }

async function seedProgram(options: { id?: string; year?: number; withSheet?: boolean } = {}) {
  const now = new Date().toISOString()
  const id = options.id ?? PROGRAM_ID
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id, version: 1, year: options.year ?? PROGRAM_YEAR, title: `PDTP ${options.year ?? PROGRAM_YEAR} configuración`,
    status: "draft", elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención",
    creationMode: "blank", complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    appliesToAllWorksites: true,
    createdAt: now, updatedAt: now,
  })
  if (options.withSheet === false) return
  await inMemoryDb.insert(schema.pdtpSheets).values({
    id: `${id}-pdtp_general`, code: "pdtp_general", programId: id, label: "Vista general", area: "prevencion", defaultScopeRoles: [],
  })
}

async function seedCourse(overrides: Partial<typeof schema.preventionTrainingCatalogItems.$inferInsert> = {}) {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.preventionTrainingCatalogItems).values({
    id: COURSE_ID, code: "CUR-001", title: "Conducción segura",
    itemType: "course", audience: "Conductores", catalogVersion: PREDEFINED_TRAINING_CATALOG_VERSION,
    sourceRow: 1, scheduleJson: [], pdtpActivityNumbers: [], isActive: true,
    sortOrder: 1, createdAt: now, updatedAt: now,
    ...overrides,
  })
}

let catalogCounter = 0
async function seedCatalogActivity() {
  catalogCounter += 1
  const catalog = await createCatalogActivity({
    code: `PDT-CFG-${String(catalogCounter).padStart(3, "0")}`,
    title: "Capacitar en conducción segura",
    description: "Capacitar a los conductores en conducción segura",
    executionGuidance: "Sesión con asistencia registrada",
    // Sin autor: las revisiones del catálogo son inmutables y quedan entre casos,
    // y una llave a `users` impediría limpiar los usuarios del fixture.
  })
  await publishCatalogActivity(catalog.id)
  return catalog
}

/** Una actividad del catálogo incorporada al programa con la configuración nueva. */
async function addConfiguredActivity(input: {
  programId?: string
  accreditation?: Parameters<typeof addCatalogActivityToProgram>[0]["execution"]["accreditation"]
  measurement?: Parameters<typeof addCatalogActivityToProgram>[0]["execution"]["measurement"]
  executionConfig?: typeof TRAINING_CONFIG
  actor?: Parameters<typeof addCatalogActivityToProgram>[1]
} = {}) {
  const catalog = await seedCatalogActivity()
  const programId = input.programId ?? PROGRAM_ID
  const result = await addCatalogActivityToProgram({
    programId,
    catalogActivityId: catalog.id,
    execution: {
      responsibleSlug: "prevencionista",
      audienceRoles: [],
      scheduleMode: "on_demand",
      scheduleDefinition: ON_DEMAND,
      executionConfig: input.executionConfig ?? TRAINING_CONFIG,
      evidenceRequirement: "Lista de asistencia firmada",
      accreditation: input.accreditation,
      measurement: input.measurement,
      notes: "",
    },
  }, input.actor ?? { userId: ELABORADOR })
  return { ...result, catalog }
}

async function loadActivity(id: string) {
  const [row] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, id))
  return row!
}

async function loadConfig(activityId: string) {
  const [row] = await inMemoryDb.select().from(schema.pdtpActivityExecutionConfigs)
    .where(eq(schema.pdtpActivityExecutionConfigs.activityId, activityId))
  return row!
}

async function openLinks(programId: string) {
  return inMemoryDb.select().from(schema.pdtpActivityInstrumentLinks)
    .where(eq(schema.pdtpActivityInstrumentLinks.programId, programId))
}

async function firmarYActivar() {
  await lifecycle.submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
  await lifecycle.approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
  await lifecycle.signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
  return lifecycle.activatePdtpProgram(PROGRAM_ID, JDPR)
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpActivityInstrumentLinks)
  await inMemoryDb.delete(schema.pdtpPeriodClosures)
  await inMemoryDb.delete(schema.pdtpExecutionDeviations)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpFulfillmentEventTargets)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpScheduledInstances)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteAssignees)
  await inMemoryDb.delete(schema.pdtpApprovalDecisions)
  await inMemoryDb.delete(schema.pdtpApprovalSteps)
  await inMemoryDb.delete(schema.pdtpActivityReminderRules)
  await inMemoryDb.delete(schema.pdtpActivityExecutionConfigs)
  await inMemoryDb.delete(schema.pdtpActivityExecutorAssignments)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteExclusions)
  await inMemoryDb.delete(schema.pdtpActivityWorksiteParams)
  await inMemoryDb.delete(schema.pdtpActivityScheduleOverrides)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  await inMemoryDb.delete(schema.pdtpSheetActivities)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpSheets)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpProgramTemplateVersions)
  await inMemoryDb.delete(schema.pdtpProgramTemplates)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.pdtpAccreditationBindings)
  // Las revisiones de catálogo son inmutables: las identidades de esta suite
  // quedan entre casos (cada una nace con su propio código) y sólo se retiran
  // las actividades y los programas que las usan.
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.rolePermissions)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.roles)
  // Activar un programa siembra las casillas del año en sus faenas.
  await inMemoryDb.delete(schema.preventionTrainingOccurrenceEvidence)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionHygieneMeasurementSlots)
  await inMemoryDb.delete(schema.preventionProtocolApplicabilities)
  await inMemoryDb.delete(schema.preventionAlcotestSlots)
  await inMemoryDb.delete(schema.preventionGrdMeetingSlots)
  await inMemoryDb.delete(schema.preventionEmergencyDrillSlots)
  await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
  await clearPublishedMipers(inMemoryDb)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values([
    { id: ELABORADOR, name: "Prevencionista", email: "cfg-prev@example.test", hashedPassword: "x", isActive: true },
    { id: JDPR, name: "Jefatura DPR", email: "cfg-jdpr@example.test", hashedPassword: "x", isActive: true },
    { id: LEGAL, name: "Legal", email: "cfg-legal@example.test", hashedPassword: "x", isActive: true },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Uno", code: "F1", isActive: true })
  await seedPublishedMiper(inMemoryDb, WS_ID)
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values({
    slug: "prevencionista", displayName: "Prevencionista", roleName: "prevencionista_faena", kind: "rbac_role",
  })
  await inMemoryDb.insert(schema.roles).values({ id: "role-cfg", name: "prevencionista_faena", label: "Prevencionista de faena" })
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-cfg-constancias", name: "prevention:constancias:execute", module: "prevention" },
    { id: "perm-cfg-pdtp", name: "prevention:pdtp:execute", module: "prevention" },
    // El ejecutor de cada destino: sin él un programa activo (o v2) marca «ejecutor sin permiso».
    { id: "perm-cfg-training", name: "prevention:training:record", module: "prevention" },
    { id: "perm-cfg-inspections", name: "prevention:inspections:execute", module: "prevention" },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-cfg", permissionId: "perm-cfg-constancias" },
    { roleId: "role-cfg", permissionId: "perm-cfg-pdtp" },
    { roleId: "role-cfg", permissionId: "perm-cfg-training" },
    { roleId: "role-cfg", permissionId: "perm-cfg-inspections" },
  ])
  await seedCourse()
  await seedProgram()
})

describe("una actividad con instrumento y sin vínculo no frena nada", () => {
  it("queda «Pendiente de vinculación», no bloquea el envío y se firma y se activa", async () => {
    const { annualActivityId } = await addConfiguredActivity({ accreditation: { mode: "instrument" } })

    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([
      expect.objectContaining({
        activityId: annualActivityId,
        status: "link_required",
        reason: "Pendiente de vinculación: falta elegir curso.",
        destinationModule: "Capacitación",
        requiredPermission: "prevention:training:record",
      }),
    ])
    expect(lifecycle.pdtpCoverageIssueBlocksLifecycle("link_required")).toBe(false)
    expect(await lifecycle.getPdtpSubmitReviewBlockers(PROGRAM_ID)).toEqual([])

    const active = await firmarYActivar()
    expect(active.status).toBe("active")

    // Activar no la da por lista: sigue contando como trabajo prometido que no acredita.
    const report = await lifecycle.getPdtpCoverageReport(PROGRAM_ID)
    expect(report.total).toBe(1)
    expect(report.ready).toBe(0)
    expect(report.groups).toEqual([expect.objectContaining({ status: "link_required", blocks: false })])
  })

  it("vincular después con el servicio de vínculos no mueve la huella firmada y deja la actividad configurada", async () => {
    const { annualActivityId } = await addConfiguredActivity({ accreditation: { mode: "instrument" } })
    const active = await firmarYActivar()
    expect(active.contentDigest).toBeTruthy()
    const before = await contentDigest.computePdtpProgramContentDigestForStoredVersion(PROGRAM_ID)
    expect(before.digest).toBe(active.contentDigest)

    const overviewBefore = await loadPdtpActivityLinkOverview(annualActivityId, "all")
    expect(overviewBefore?.state).toBe("pending_link")

    await linkPdtpInstrument({ activityId: annualActivityId, instrument: COURSE }, ACTOR)

    // La huella firmada es idéntica: los vínculos viven fuera de ella.
    const after = await contentDigest.computePdtpProgramContentDigestForStoredVersion(PROGRAM_ID)
    expect(after.digest).toBe(active.contentDigest)
    const [program] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))
    expect(program?.contentDigest).toBe(active.contentDigest)

    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([])
    expect((await loadPdtpActivityLinkOverview(annualActivityId, "all"))?.state).toBe("configured")
    expect((await lifecycle.getPdtpCoverageReport(PROGRAM_ID)).ready).toBe(1)
  })

  it("un vínculo en una sola faena deja pendiente a la otra, y lo dice con su nombre", async () => {
    await inMemoryDb.insert(schema.worksites).values({ id: WS_2, name: "Faena Dos", code: "F2", isActive: true })
    const { annualActivityId } = await addConfiguredActivity({ accreditation: { mode: "instrument" } })

    await linkPdtpInstrument({ activityId: annualActivityId, instrument: COURSE, worksiteId: WS_ID }, ACTOR)

    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([
      expect.objectContaining({ status: "link_required", reason: "Pendiente de vinculación: falta elegir curso en Faena Dos." }),
    ])

    // Un vínculo a todas las faenas cubre las dos.
    await linkPdtpInstrument({ activityId: annualActivityId, instrument: COURSE }, ACTOR)
    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([])
  })

  it("no oculta los bloqueos simultáneos: la falta de vínculo se agrega, no reemplaza", async () => {
    const { annualActivityId } = await addConfiguredActivity({ accreditation: { mode: "instrument" } })
    await inMemoryDb.update(schema.pdtpActivities).set({ responsibleSlugs: ["inventado"] })
      .where(eq(schema.pdtpActivities.id, annualActivityId))

    const issues = await assertPdtpFulfillmentCoverage(PROGRAM_ID)
    expect(issues.map((issue) => issue.status).sort()).toEqual(["link_required", "permission_gap"])

    // Sólo el responsable bloquea; el vínculo pendiente no aparece entre los bloqueos.
    const blockers = await lifecycle.getPdtpSubmitReviewBlockers(PROGRAM_ID)
    expect(blockers).toHaveLength(1)
    expect(blockers[0]).toMatch(/responsable que pueda registrar el cumplimiento/i)
  })

  it("una actividad de modo constancia o evento válido no pide vínculo", async () => {
    await addConfiguredActivity({ accreditation: { mode: "manual" } })
    await addConfiguredActivity({
      executionConfig: INSPECTIONS_CONFIG,
      accreditation: { mode: "native_event", completionEventKey: "inspections:inspection_completed" },
    })
    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([])
  })

  it("un evento propio que el destino dejó de ofrecer sí bloquea como destino sin configurar", async () => {
    const { annualActivityId } = await addConfiguredActivity({
      executionConfig: INSPECTIONS_CONFIG,
      accreditation: { mode: "native_event", completionEventKey: "inspections:inspection_completed" },
    })
    // El registro de conectores cambió: el evento ya no existe (el formato sigue siendo válido).
    await inMemoryDb.update(schema.pdtpActivityExecutionConfigs).set({ completionEventKey: "inspections:evento_retirado" })
      .where(eq(schema.pdtpActivityExecutionConfigs.activityId, annualActivityId))

    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([
      expect.objectContaining({
        status: "destination_not_configured",
        destinationModule: "Inspecciones",
        reason: expect.stringMatching(/no está disponible en Inspecciones/),
      }),
    ])
    expect(lifecycle.pdtpCoverageIssueBlocksLifecycle("destination_not_configured")).toBe(true)
    const blockers = await lifecycle.getPdtpSubmitReviewBlockers(PROGRAM_ID)
    expect(blockers).toEqual([expect.stringMatching(/sin definir dónde se registra/)])
    await expect(lifecycle.submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)).rejects.toThrow(/dónde se registra/)
  })
})

describe("crear una actividad: lo que el servidor ya no fija a mano", () => {
  it("sin measurement conserva los valores históricos según cuándo se hace la actividad", async () => {
    const onDemand = await addConfiguredActivity()
    const row = await loadActivity(onDemand.annualActivityId)
    expect(row).toMatchObject({ indicatorMode: "closed_on_time", targetValue: 100, targetUnit: "%", coverageCounting: "quantity", subjectSource: null })
    // Sin accreditation no hay intención declarada: actividad histórica.
    expect(await loadConfig(onDemand.annualActivityId)).toMatchObject({ accreditationMode: null, completionEventKey: null })
    expect(row.mechanism).toBe("sin_definir")
  })

  it("con measurement guarda lo que la persona eligió, sin pisarlo con 100 %", async () => {
    const created = await addConfiguredActivity({
      accreditation: { mode: "instrument" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 85, subjectSource: "dotacion" },
    })
    const row = await loadActivity(created.annualActivityId)
    expect(row).toMatchObject({
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 85, targetUnit: "%", subjectSource: "dotacion",
      // «Con un instrumento» se enlaza solo: el mecanismo clásico sigue a la intención.
      mechanism: "enganche",
    })
    expect(await loadConfig(created.annualActivityId)).toMatchObject({ accreditationMode: "instrument", completionEventKey: null })
  })

  it("«con una constancia» queda como constancia", async () => {
    const created = await addConfiguredActivity({ accreditation: { mode: "manual" } })
    expect((await loadActivity(created.annualActivityId)).mechanism).toBe("constancia")
  })

  it("rechaza lo que el destino no admite y no deja nada a medias", async () => {
    await expect(addConfiguredActivity({
      executionConfig: { ...TRAINING_CONFIG, destinationConnectorKey: "campaigns" },
      accreditation: { mode: "instrument" },
    })).rejects.toThrow(/no tiene instrumentos que vincular/)
    await expect(addConfiguredActivity({
      accreditation: { mode: "native_event", completionEventKey: "training:session_closed" },
    })).rejects.toThrow(/no ofrece eventos propios/)
    await expect(addConfiguredActivity({
      measurement: { indicatorMode: "planned_vs_completed" },
    })).rejects.toThrow(/a demanda o por evento/)
    await expect(addConfiguredActivity({
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 90, subjectSource: "extintores" },
    })).rejects.toThrow(/con nombres/)
    expect(await inMemoryDb.select().from(schema.pdtpActivities)).toHaveLength(0)
  })

  it("«Vincular ahora» abre el vínculo en la misma transacción que la actividad", async () => {
    const { annualActivityId, link } = await addConfiguredActivity({
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE } },
      actor: { userId: ELABORADOR, access: ACTOR.access },
    })
    expect(link).toMatchObject({ changed: true })
    const links = await openLinks(PROGRAM_ID)
    expect(links).toEqual([expect.objectContaining({ activityId: annualActivityId, worksiteId: null, validUntil: null, origin: "manual" })])
    expect(await assertPdtpFulfillmentCoverage(PROGRAM_ID)).toEqual([])
  })

  it("si el vínculo no se puede abrir, la actividad tampoco se crea (rollback conjunto)", async () => {
    await expect(createPublishedCatalogActivityAndAddToProgram({
      programId: PROGRAM_ID,
      definition: { code: "PDT-CFG-ROLLBACK", title: "Actividad nueva", description: "Descripción", executionGuidance: "Guía" },
      execution: {
        responsibleSlug: "prevencionista",
        audienceRoles: [],
        scheduleMode: "on_demand",
        scheduleDefinition: ON_DEMAND,
        executionConfig: TRAINING_CONFIG,
        evidenceRequirement: "Lista de asistencia firmada",
        accreditation: { mode: "instrument", initialLink: { instrument: { ...COURSE, sourceId: "curso-que-no-existe" } } },
        notes: "",
      },
    }, { userId: ELABORADOR, access: ACTOR.access })).rejects.toThrow(/instrumento ya no existe/i)

    expect(await inMemoryDb.select().from(schema.pdtpActivities)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpCatalogActivities).where(eq(schema.pdtpCatalogActivities.code, "PDT-CFG-ROLLBACK"))).toHaveLength(0)
    expect(await openLinks(PROGRAM_ID)).toHaveLength(0)
  })

  it("el vínculo inicial respeta el alcance: sin alcance conocido o fuera de la faena se rechaza", async () => {
    await expect(addConfiguredActivity({
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE } },
      actor: { userId: ELABORADOR },
    })).rejects.toThrow(/alcance de faenas/)
    await expect(addConfiguredActivity({
      accreditation: { mode: "instrument", initialLink: { instrument: COURSE } },
      actor: { userId: ELABORADOR, access: { scope: [WS_2], permissions: ACTOR.access.permissions } },
    })).rejects.toThrow()
    expect(await inMemoryDb.select().from(schema.pdtpActivities)).toHaveLength(0)
  })
})

describe("editar con «Configurar» conserva lo que no se tocó", () => {
  async function coverageActivity() {
    const created = await addConfiguredActivity({
      accreditation: { mode: "instrument" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 90, subjectSource: "dotacion" },
    })
    return created
  }

  it("reenviar la configuración sin medición no pisa la cobertura, su meta, su población ni su conteo", async () => {
    const { annualActivityId } = await coverageActivity()

    await updatePdtpActivity({
      activityId: annualActivityId,
      activity: "Texto propio del programa",
      evidenceRequirement: "Lista de asistencia firmada",
      executionConfig: TRAINING_CONFIG,
    }, ELABORADOR)

    expect(await loadActivity(annualActivityId)).toMatchObject({
      activity: "Texto propio del programa",
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 90, targetUnit: "%", subjectSource: "dotacion",
    })
    // Tampoco la intención de acreditar.
    expect(await loadConfig(annualActivityId)).toMatchObject({ accreditationMode: "instrument" })
  })

  it("el instrumento fijado en la configuración anual se conserva salvo que llegue explícito", async () => {
    const { annualActivityId, catalog } = await coverageActivity()
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpAccreditationBindings).values({
      id: "binding-cfg-pinned", sourceType: "capacitacion_ocurrencia", sourceId: COURSE_ID, eventType: "close",
      catalogActivityId: catalog.id, isActive: true, createdAt: now, updatedAt: now,
    })

    await updatePdtpActivity({ activityId: annualActivityId, executionConfig: { ...TRAINING_CONFIG, accreditationBindingId: "binding-cfg-pinned" } }, ELABORADOR)
    expect((await loadConfig(annualActivityId)).accreditationBindingId).toBe("binding-cfg-pinned")

    // Reenviar la configuración sin mencionarlo no lo quita.
    await updatePdtpActivity({ activityId: annualActivityId, executionConfig: { ...TRAINING_CONFIG, completionPolicy: "source_completed" } }, ELABORADOR)
    expect(await loadConfig(annualActivityId)).toMatchObject({ accreditationBindingId: "binding-cfg-pinned", completionPolicy: "source_completed", accreditationMode: "instrument" })

    // `null` explícito sí lo quita.
    await updatePdtpActivity({ activityId: annualActivityId, executionConfig: { ...TRAINING_CONFIG, accreditationBindingId: null } }, ELABORADOR)
    expect((await loadConfig(annualActivityId)).accreditationBindingId).toBeNull()
  })

  it("una medición parcial conserva lo que no trae y deja registro del cambio", async () => {
    const { annualActivityId } = await coverageActivity()

    await updatePdtpActivity({ activityId: annualActivityId, measurement: { indicatorMode: "coverage", targetValue: 70 } }, ELABORADOR)
    expect(await loadActivity(annualActivityId)).toMatchObject({
      indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 70, targetUnit: "%", subjectSource: "dotacion",
    })
    const log = await inMemoryDb.select().from(schema.pdtpChangeLog)
    expect(log.some((entry) => JSON.stringify(entry.after).includes("\"targetValue\":70"))).toBe(true)

    // Dejar de medir por cobertura limpia lo que sólo tiene sentido con ella.
    await updatePdtpActivity({ activityId: annualActivityId, measurement: { indicatorMode: "closed_on_time", targetValue: null } }, ELABORADOR)
    expect(await loadActivity(annualActivityId)).toMatchObject({
      indicatorMode: "closed_on_time", coverageCounting: "quantity", subjectSource: null, subjectCapabilityCodes: null, targetValue: null, targetUnit: null,
    })
  })

  it("rechaza mediciones incoherentes sin cambiar nada", async () => {
    const { annualActivityId } = await coverageActivity()
    await expect(updatePdtpActivity({ activityId: annualActivityId, measurement: { indicatorMode: "planned_vs_completed" } }, ELABORADOR))
      .rejects.toThrow(/a demanda o por evento/)
    await expect(updatePdtpActivity({ activityId: annualActivityId, measurement: { indicatorMode: "coverage", subjectSource: "extintores" } }, ELABORADOR))
      .rejects.toThrow(/con nombres/)
    expect(await loadActivity(annualActivityId)).toMatchObject({ indicatorMode: "coverage", coverageCounting: "distinct_subjects", subjectSource: "dotacion" })
  })

  it("cambiar cómo se acredita actualiza la intención y el mecanismo, pero no pisa uno clasificado a propósito", async () => {
    const { annualActivityId } = await coverageActivity()
    expect((await loadActivity(annualActivityId)).mechanism).toBe("enganche")

    await updatePdtpActivity({ activityId: annualActivityId, accreditation: { mode: "manual" } }, ELABORADOR)
    expect(await loadConfig(annualActivityId)).toMatchObject({ accreditationMode: "manual", completionEventKey: null })
    expect((await loadActivity(annualActivityId)).mechanism).toBe("constancia")

    // Repetir lo guardado no es un cambio.
    const logsBefore = (await inMemoryDb.select().from(schema.pdtpChangeLog)).length
    await updatePdtpActivity({ activityId: annualActivityId, accreditation: { mode: "manual" } }, ELABORADOR)
    expect((await inMemoryDb.select().from(schema.pdtpChangeLog)).length).toBe(logsBefore)

    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "formulario" }).where(eq(schema.pdtpActivities.id, annualActivityId))
    await updatePdtpActivity({ activityId: annualActivityId, accreditation: { mode: "instrument" } }, ELABORADOR)
    expect(await loadConfig(annualActivityId)).toMatchObject({ accreditationMode: "instrument" })
    expect((await loadActivity(annualActivityId)).mechanism).toBe("formulario")
  })

  it("el evento del sistema se valida contra el destino que queda", async () => {
    const { annualActivityId } = await coverageActivity()
    await expect(updatePdtpActivity({
      activityId: annualActivityId,
      accreditation: { mode: "native_event", completionEventKey: "training:session_closed" },
    }, ELABORADOR)).rejects.toThrow(/no ofrece eventos propios/)

    // Cambiar de destino sin volver a elegir una intención que el destino nuevo no admite.
    await expect(updatePdtpActivity({
      activityId: annualActivityId,
      executionConfig: { ...TRAINING_CONFIG, destinationConnectorKey: "campaigns" },
    }, ELABORADOR)).rejects.toThrow(/no tiene instrumentos que vincular/)

    await updatePdtpActivity({
      activityId: annualActivityId,
      executionConfig: INSPECTIONS_CONFIG,
      accreditation: { mode: "native_event", completionEventKey: "inspections:inspection_completed" },
    }, ELABORADOR)
    expect(await loadConfig(annualActivityId)).toMatchObject({
      destinationConnectorKey: "inspections", accreditationMode: "native_event", completionEventKey: "inspections:inspection_completed",
    })
  })

  it("una actividad de la grilla de semanas se corrige eligiendo su destino, sin perder las semanas", async () => {
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: "act-cfg-grilla", programId: PROGRAM_ID, n: 99, activity: "Actividad importada sin destino", program: "Prevención",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled",
      scheduleClassificationStatus: "confirmed", mechanism: "formulario", evidenceRequirement: "Registro", sourceSheetRow: 1,
      createdAt: now, updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values({
      id: "act-cfg-grilla-s", activityId: "act-cfg-grilla", year: PROGRAM_YEAR, month: 3, week: 2, plannedQuantity: 1, sourceColumn: "manual",
    })
    const statuses = async () => (await assertPdtpFulfillmentCoverage(PROGRAM_ID))
      .filter((issue) => issue.activityId === "act-cfg-grilla").map((issue) => issue.status)
    expect(await statuses()).toEqual(["destination_not_configured"])

    await updatePdtpActivity({
      activityId: "act-cfg-grilla", executionConfig: TRAINING_CONFIG, accreditation: { mode: "manual" },
    }, ELABORADOR)

    expect(await statuses()).not.toContain("destination_not_configured")
    expect(await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, "act-cfg-grilla"))).toHaveLength(1)
  })

  it("elegir el destino no exime a una constancia de semanas marcadas de decir qué respaldo pide", async () => {
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: "act-cfg-sin-evidencia", programId: PROGRAM_ID, n: 98, activity: "Constancia sin respaldo definido", program: "Prevención",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "scheduled",
      scheduleClassificationStatus: "confirmed", mechanism: "constancia", evidenceRequirement: null, sourceSheetRow: 1,
      createdAt: now, updatedAt: now,
    })
    await updatePdtpActivity({
      activityId: "act-cfg-sin-evidencia", executionConfig: TRAINING_CONFIG, accreditation: { mode: "manual" },
    }, ELABORADOR)
    const statuses = async () => (await assertPdtpFulfillmentCoverage(PROGRAM_ID))
      .filter((issue) => issue.activityId === "act-cfg-sin-evidencia").map((issue) => issue.status)
    expect(await statuses()).toContain("config_required")

    await updatePdtpActivity({ activityId: "act-cfg-sin-evidencia", evidenceRequirement: "Acta firmada" }, ELABORADOR)
    expect(await statuses()).not.toContain("config_required")
  })

  it("contestar cuándo se hace confirma una importada; corregir otra cosa no", async () => {
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: "act-cfg-por-confirmar", programId: PROGRAM_ID, n: 97, activity: "Importada sin programación", program: "Prevención",
      responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista", scheduleMode: "on_demand",
      scheduleClassificationStatus: "needs_review", mechanism: "constancia", evidenceRequirement: "Registro", sourceSheetRow: 1,
      createdAt: now, updatedAt: now,
    })
    await updatePdtpActivity({ activityId: "act-cfg-por-confirmar", notes: "Una nota" }, ELABORADOR)
    expect((await loadActivity("act-cfg-por-confirmar")).scheduleClassificationStatus).toBe("needs_review")

    await updatePdtpActivity({
      activityId: "act-cfg-por-confirmar", scheduleMode: "on_demand", scheduleDefinition: ON_DEMAND, executionConfig: TRAINING_CONFIG,
    }, ELABORADOR)
    expect((await loadActivity("act-cfg-por-confirmar")).scheduleClassificationStatus).toBe("confirmed")
    const changes = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, PROGRAM_ID))
    expect(JSON.stringify(changes)).toContain("scheduleClassificationStatus")
  })

  it("no se cambia de destino con instrumentos vinculados que el nuevo no admite", async () => {
    const { annualActivityId } = await coverageActivity()
    await linkPdtpInstrument({ activityId: annualActivityId, instrument: COURSE }, ACTOR)

    await expect(updatePdtpActivity({
      activityId: annualActivityId,
      executionConfig: INSPECTIONS_CONFIG,
      accreditation: { mode: "manual" },
    }, ELABORADOR)).rejects.toThrow(/Desvincúlalos antes de cambiar el destino/)
    expect((await loadConfig(annualActivityId)).destinationConnectorKey).toBe("training")
  })

  it("duplicar una actividad sin catálogo lleva el conteo y la intención de acreditar", async () => {
    const { annualActivityId } = await coverageActivity()
    // `duplicatePdtpActivity` sólo duplica actividades sin identidad de catálogo.
    const manual = await addPdtpActivity({
      programId: PROGRAM_ID,
      activity: "Capacitación propia del programa",
      program: "Guía propia",
      responsibleSlugs: ["prevencionista"],
      responsibleDisplay: "Prevencionista",
      scheduleMode: "on_demand",
      scheduleDefinition: ON_DEMAND,
      executionConfig: TRAINING_CONFIG,
      accreditation: { mode: "manual" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 60, subjectSource: "dotacion" },
      sheetCodes: ["pdtp_general"],
    }, ELABORADOR)
    const copy = await duplicatePdtpActivity(manual.id, ELABORADOR)

    expect(await loadActivity(copy.id)).toMatchObject({ coverageCounting: "distinct_subjects", targetValue: 60, subjectSource: "dotacion", mechanism: "constancia" })
    expect(await loadConfig(copy.id)).toMatchObject({ accreditationMode: "manual" })
    expect(annualActivityId).toBeTruthy()
  })
})

describe("la copia y la revisión llevan la configuración y los vínculos, nunca ejecuciones", () => {
  const SOURCE_YEAR = 2076
  const TARGET_YEAR = 2077

  /** Un programa activo de otro año con una actividad con instrumento, su vínculo y una ejecución. */
  async function seedActiveSource() {
    const source = await createLegacyPdtpProgramForTests({ year: SOURCE_YEAR, title: `Programa ${SOURCE_YEAR}`, userId: ELABORADOR })
    const created = await addConfiguredActivity({
      programId: source.id,
      accreditation: { mode: "instrument" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 80, subjectSource: "dotacion" },
    })
    await linkPdtpInstrument({ activityId: created.annualActivityId, instrument: COURSE, reason: "Curso oficial de conducción" }, ACTOR)
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "exec-cfg-1", activityId: created.annualActivityId, worksiteId: WS_ID, year: SOURCE_YEAR, month: 3, week: 1,
      executedQuantity: 4, status: "approved", origin: "manual", evidenceText: "Evidencia", executedByUserId: ELABORADOR, executedAt: now,
      createdAt: now, updatedAt: now,
    })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: `${SOURCE_YEAR}-01-05T12:00:00.000Z` })
      .where(eq(schema.pdtpPrograms.id, source.id))
    const [row] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, source.id))
    return { source: row!, activityId: created.annualActivityId }
  }

  it("la revisión v+1 arrastra la configuración, el vínculo con su vigencia y ninguna ejecución", async () => {
    const { source, activityId } = await seedActiveSource()
    const [sourceLink] = await openLinks(source.id)

    const revision = await createPdtpRevision({ sourceProgramId: source.id, userId: ELABORADOR })

    const [copied] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, revision.programId))
    expect(copied).toMatchObject({ indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 80, subjectSource: "dotacion", mechanism: "enganche" })
    expect(await loadConfig(copied!.id)).toMatchObject({ accreditationMode: "instrument", completionEventKey: null })
    expect(await openLinks(revision.programId)).toEqual([
      expect.objectContaining({ activityId: copied!.id, bindingId: sourceLink!.bindingId, origin: "revision", validFrom: sourceLink!.validFrom, validUntil: null }),
    ])
    // El origen conserva el suyo y la ejecución no viaja.
    expect(await openLinks(source.id)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, copied!.id))).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.activityId, activityId))).toHaveLength(1)
  })

  it("la copia anual revalida el vínculo, lo inicia con el programa nuevo y lo cuenta en el informe", async () => {
    const { source } = await seedActiveSource()

    const result = await createAnnualPdtpProgram({ year: TARGET_YEAR, userId: ELABORADOR })
    expect(result.created).toBe(true)
    expect(result.copyReport?.instrumentLinks).toEqual({ copied: 1, skipped: [] })

    const [copied] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, result.programId))
    expect(copied).toMatchObject({ coverageCounting: "distinct_subjects", targetValue: 80, subjectSource: "dotacion" })
    expect(await loadConfig(copied!.id)).toMatchObject({ accreditationMode: "instrument" })
    expect(await openLinks(result.programId)).toEqual([
      expect.objectContaining({ activityId: copied!.id, origin: "copy", validFrom: `${TARGET_YEAR}-01-01`, validUntil: null }),
    ])
    expect(await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.year, TARGET_YEAR))).toHaveLength(0)
    expect(describePdtpCopyReport(result.copyReport!)).toMatch(/1 vínculo con instrumento copiado/)
    expect(source.id).toBeTruthy()
  })

  it("la copia anual no arrastra un vínculo cuyo instrumento ya no existe y lo avisa con el número de la actividad", async () => {
    const { source } = await seedActiveSource()
    await inMemoryDb.delete(schema.preventionTrainingCatalogItems)
    const [sourceActivity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, source.id))

    const result = await createAnnualPdtpProgram({ year: TARGET_YEAR, userId: ELABORADOR })

    expect(result.copyReport?.instrumentLinks.copied).toBe(0)
    expect(result.copyReport?.instrumentLinks.skipped).toEqual([{ activityN: sourceActivity!.n, reason: expect.stringMatching(/instrumento ya no existe/) }])
    expect(await openLinks(result.programId)).toHaveLength(0)
    expect(describePdtpCopyReport(result.copyReport!)).toMatch(new RegExp(`no se pudo revalidar.*N°${sourceActivity!.n}`))
    // La actividad llega igual: queda pendiente de vincular, no perdida.
    expect(await inMemoryDb.select().from(schema.pdtpActivities).where(and(
      eq(schema.pdtpActivities.programId, result.programId), eq(schema.pdtpActivities.n, sourceActivity!.n),
    ))).toHaveLength(1)
  })
})

describe("las plantillas de programa llevan cómo se acredita y cómo se cuenta, nunca vínculos", () => {
  it("instanciar una Base restaura el modo, el evento y el conteo de la cobertura sin copiar el vínculo del programa", async () => {
    const { createPdtpTemplateVersion } = await import("@/lib/services/pdtp/templates")
    const instrument = await addConfiguredActivity({
      accreditation: { mode: "instrument" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 75, subjectSource: "dotacion" },
    })
    const event = await addConfiguredActivity({
      executionConfig: INSPECTIONS_CONFIG,
      accreditation: { mode: "native_event", completionEventKey: "inspections:inspection_completed" },
    })
    await linkPdtpInstrument({ activityId: instrument.annualActivityId, instrument: COURSE }, ACTOR)

    const published = await createPdtpTemplateVersion({ sourceProgramId: PROGRAM_ID, name: "Base preventiva 2026", userId: ELABORADOR })
    expect(published.version.snapshotJson).toMatchObject({ schemaVersion: 21 })

    const result = await createAnnualPdtpProgram({ year: 2078, userId: ELABORADOR, source: { kind: "base" } })
    expect(result.program.creationMode).toBe("base_2026")

    const copies = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, result.programId))
    expect(copies).toHaveLength(2)
    const byNumber = new Map(copies.map((row) => [row.n, row]))
    const sourceInstrument = await loadActivity(instrument.annualActivityId)
    const sourceEvent = await loadActivity(event.annualActivityId)
    expect(byNumber.get(sourceInstrument.n)).toMatchObject({ indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 75, subjectSource: "dotacion" })
    expect(await loadConfig(byNumber.get(sourceInstrument.n)!.id)).toMatchObject({ accreditationMode: "instrument", completionEventKey: null })
    expect(await loadConfig(byNumber.get(sourceEvent.n)!.id)).toMatchObject({
      accreditationMode: "native_event", completionEventKey: "inspections:inspection_completed",
    })

    // El vínculo es de aquel programa, aquel año y aquella faena: la plantilla no lo lleva.
    expect(await openLinks(result.programId)).toHaveLength(0)
    expect(await openLinks(PROGRAM_ID)).toHaveLength(1)
  })

  it("una foto anterior a la huella 21 queda con el conteo histórico y sin modo de acreditación", async () => {
    const { createPdtpTemplateVersion, instantiatePdtpTemplateVersion } = await import("@/lib/services/pdtp/templates")
    await addConfiguredActivity({ accreditation: { mode: "instrument" } })
    const published = await createPdtpTemplateVersion({ sourceProgramId: PROGRAM_ID, name: "Plantilla antigua de prueba", userId: ELABORADOR })
    // Lo que una versión publicada con el esquema 20 no sabe decir.
    const legacy = published.version.snapshotJson as { schemaVersion: number; activities: Array<Record<string, unknown>>; executionConfigs: Array<Record<string, unknown>> }
    const stripped = {
      ...legacy,
      schemaVersion: 20,
      activities: legacy.activities.map(({ coverageCounting: _counting, ...rest }) => rest),
      executionConfigs: legacy.executionConfigs.map(({ accreditationMode: _mode, completionEventKey: _key, ...rest }) => rest),
    }
    await inMemoryDb.update(schema.pdtpProgramTemplateVersions).set({ snapshotJson: stripped })
      .where(eq(schema.pdtpProgramTemplateVersions.id, published.version.id))

    await seedProgram({ id: "pdtp-cfg-target", year: 2079, withSheet: false })
    await inMemoryDb.transaction((tx) => instantiatePdtpTemplateVersion({
      templateVersionId: published.version.id, targetProgramId: "pdtp-cfg-target", targetYear: 2079, client: tx as never,
    }))

    const [copy] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, "pdtp-cfg-target"))
    expect(copy).toMatchObject({ coverageCounting: "quantity" })
    expect(await loadConfig(copy!.id)).toMatchObject({ accreditationMode: null, completionEventKey: null })
  })
})

describe("la huella: esquema 21 firma la intención; los firmados con 20 se reconstruyen igual", () => {
  it("el esquema vigente es el 21 y firma cómo se acredita y cómo cuenta una cobertura", async () => {
    expect(contentDigest.CURRENT_PDTP_CONTENT_SCHEMA_VERSION).toBe(21)
    const { annualActivityId } = await addConfiguredActivity({
      accreditation: { mode: "instrument" },
      measurement: { indicatorMode: "coverage", coverageCounting: "distinct_subjects", targetValue: 90, subjectSource: "dotacion" },
    })
    type Shape = {
      schemaVersion: number
      activities: Array<Record<string, unknown>>
      executionConfigs: Array<Record<string, unknown>>
    }
    const v21 = await contentDigest.buildPdtpProgramContentSnapshot(PROGRAM_ID) as unknown as Shape
    expect(v21.schemaVersion).toBe(21)
    expect(v21.activities).toEqual([expect.objectContaining({ coverageCounting: "distinct_subjects" })])
    expect(v21.executionConfigs).toEqual([expect.objectContaining({ accreditationMode: "instrument", completionEventKey: null })])

    const before = (await contentDigest.computePdtpProgramContentDigest(PROGRAM_ID)).digest
    await updatePdtpActivity({ activityId: annualActivityId, accreditation: { mode: "manual" } }, ELABORADOR)
    expect((await contentDigest.computePdtpProgramContentDigest(PROGRAM_ID)).digest).not.toBe(before)
  })

  it("un programa firmado con el esquema 20 se reconstruye igual aunque ahora tenga intención de acreditar", async () => {
    const { annualActivityId } = await addConfiguredActivity({
      measurement: { indicatorMode: "coverage", coverageCounting: "quantity", targetValue: 90, subjectSource: "dotacion" },
    })

    // Se firma con el esquema 20: sin modo de acreditación ni conteo en la foto.
    const signed = await contentDigest.computePdtpProgramContentDigest(PROGRAM_ID, undefined, { schemaVersion: 20 })
    type Shape = { schemaVersion: number; activities: Array<Record<string, unknown>>; executionConfigs: Array<Record<string, unknown>> }
    const snapshot20 = signed.snapshot as unknown as Shape
    expect(snapshot20.schemaVersion).toBe(20)
    expect(snapshot20.activities.some((entry) => "coverageCounting" in entry)).toBe(false)
    expect(snapshot20.executionConfigs.some((entry) => "accreditationMode" in entry || "completionEventKey" in entry)).toBe(false)
    await inMemoryDb.update(schema.pdtpPrograms).set({
      status: "in_review", contentDigest: signed.digest, reviewSnapshotJson: signed.snapshot,
    }).where(eq(schema.pdtpPrograms.id, PROGRAM_ID))

    // Con el tiempo la actividad gana intención y conteo (columnas que el 20 no conoce).
    await inMemoryDb.update(schema.pdtpActivities).set({ coverageCounting: "distinct_subjects" }).where(eq(schema.pdtpActivities.id, annualActivityId))
    await inMemoryDb.update(schema.pdtpActivityExecutionConfigs).set({ accreditationMode: "instrument" })
      .where(eq(schema.pdtpActivityExecutionConfigs.activityId, annualActivityId))

    const stored = await contentDigest.computePdtpProgramContentDigestForStoredVersion(PROGRAM_ID)
    expect(stored.schemaVersion).toBe(20)
    expect(stored.digest).toBe(signed.digest)
    // El esquema vigente, en cambio, ya ve la diferencia.
    expect((await contentDigest.computePdtpProgramContentDigest(PROGRAM_ID)).digest).not.toBe(signed.digest)
  })
})
