import path from "node:path"
import ExcelJS from "exceljs"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, inArray, like, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { seedPdtpEvidenceUpload } from "@/lib/testing/pdtp-evidence-upload-fixture"
import { clearPublishedMipers, LEGAL_DECLARATION, seedMissingPublishedMipers } from "@/lib/testing/pdtp-miper-fixture"
import * as schema from "@/db/schema"
import { extractPdtpCatalogFromWorkbook, readPdtpWorkbook } from "@/lib/services/prevention-pdtp-catalog"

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

/**
 * Siembra un checklist de actividad directo en la tabla.
 *
 * El motor que los escribía se retiró. La tabla se conserva porque está dentro
 * de la huella firmada del programa, y sus filas sólo nacen al copiar hacia
 * adelante un snapshot ya firmado. Estas pruebas la usan como dato de partida
 * para verificar justamente esa copia.
 */
async function seedActivityChecklist(activityId: string, label: string) {
  const [activity] = await inMemoryDb.select().from(schema.pdtpActivities)
    .where(eq(schema.pdtpActivities.id, activityId)).limit(1)
  await inMemoryDb.insert(schema.pdtpActivityChecklists).values({
    id: `chk-${activityId}`,
    activityId,
    programId: activity!.programId,
    version: "01",
    label,
    definitionJson: {
      code: `seed-${activityId}`, version: "01", revisionDate: "2026-01-01",
      title: label, tipo: "nuevo", legalFramework: [], applicableTo: "prevencionista_faena",
      sections: [{ id: "verificacion", title: "Verificación", items: [{ id: "ejecutada", label: "Ejecutada conforme", kind: "cumple_nocumple_obs" }] }],
      closingAct: { title: "Cierre", resultOptions: [], signatureRoles: ["prevencionista_faena"] },
    },
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })
}

// H-B7: en tests, los archivos físicos no existen. Para los tests que
// usan evidenceUrl, pre-creamos los archivos en el FS real.
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PDTP_2026_SOURCE } from "@/lib/services/pdtp-adapters/contract-2026"
import { PDTP_2026_CATALOG_ACTIVITIES } from "@/lib/services/pdtp-adapters/catalog-activities-2026"
const tmpEvidenceDir = join(tmpdir(), "pdtp-evidence-test")
mkdirSync(tmpEvidenceDir, { recursive: true })
// Task 9 (M2.1): `prepareProgramForReview` declara `evidenceRequirement` para
// TODAS las actividades del catálogo (compuerta 81/81), así que cualquier
// `markPdtpExecution` corrido después de `loadActiveCatalog()` ahora exige un
// archivo real, no sólo `evidenceText`. Un único archivo genérico, reusado
// por los tests que sólo necesitan una ejecución válida como fixture (no
// están probando semántica de evidencia).
const GENERIC_EVIDENCE_NAME = "generic-test-evidence.pdf"
const GENERIC_EVIDENCE_URL = `storage/pdtp-evidence/${GENERIC_EVIDENCE_NAME}`
writeFileSync(join(tmpEvidenceDir, GENERIC_EVIDENCE_NAME), "%PDF-1.4 test")
// Revisión final 2026-09-27 (hallazgo 1): un archivo vinculado en una faena no
// se reutiliza en otra fuera del alcance de quien registra. Las pruebas que
// registran en "ws-2" con alcance ["ws-2"] usan su propio archivo genérico.
const GENERIC_EVIDENCE_URL_WS2 = "storage/pdtp-evidence/generic-test-evidence-ws2.pdf"
writeFileSync(join(tmpEvidenceDir, "generic-test-evidence-ws2.pdf"), "%PDF-1.4 test ws2")

vi.mock("@/lib/storage/config", () => ({
  resolvePdtpEvidenceFile: (filePath: string) => {
    if (typeof filePath === "string" && filePath.startsWith("storage/pdtp-evidence/")) {
      return join(tmpEvidenceDir, filePath.slice("storage/pdtp-evidence/".length))
    }
    return null
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
const PDTP_2026_WORKBOOK_CATALOG = extractPdtpCatalogFromWorkbook(
  await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath)),
)

/**
 * RBAC como dato de referencia, sembrado una vez: la compuerta 81/81 exige que
 * el rol del responsable tenga permiso en el módulo donde el cumplimiento se
 * registra, y esos nueve roles son los que el catálogo real 2026 declara
 * (consultado en `pdtp_responsible_catalog`). Va fuera del `beforeEach` porque
 * no es estado de test: ningún caso lo modifica, y reinsertarlo 70 veces sólo
 * gastaría tiempo.
 */
const CATALOG_ROLES = [
  "prevencionista_faena", "cphs", "prevencionista", "jefe_terreno", "jefe_mantencion",
  "admin_contrato", "subgerente_operaciones", "gerente_legal_rrhh", "supervisor_terreno",
] as const
await inMemoryDb.insert(schema.roles).values(
  CATALOG_ROLES.map((name) => ({ id: `role-${name}`, name, label: name })),
)
await inMemoryDb.insert(schema.permissions).values([
  { id: "perm-constancias-execute", name: "prevention:constancias:execute", module: "prevention" },
  { id: "perm-pdtp-execute", name: "prevention:pdtp:execute", module: "prevention" },
])
await inMemoryDb.insert(schema.rolePermissions).values(
  CATALOG_ROLES.flatMap((name) => [
    { roleId: `role-${name}`, permissionId: "perm-constancias-execute" },
    { roleId: `role-${name}`, permissionId: "perm-pdtp-execute" },
  ]),
)
// El despliegue 1 crea y rellena el catálogo antes de habilitar importaciones.
// El fixture replica ese orden para que el Excel 2026 vincule identidades
// existentes; un archivo realmente desconocido se cubre en la prueba dedicada.
await inMemoryDb.insert(schema.pdtpCatalogActivities).values(
  PDTP_2026_CATALOG_ACTIVITIES.map((activity) => ({
    id: activity.id,
    code: activity.code,
    // Esta suite prueba el importador genérico, no el retiro histórico (que
    // tiene cobertura propia). Mantenerlas activas permite importar una copia
    // del libro sin convertir ese fixture en una nueva selección retirada.
    status: "active",
    currentRevision: activity.revision,
    createdAt: "2026-01-01T12:00:00.000Z",
    updatedAt: "2026-01-01T12:00:00.000Z",
  })),
)
await inMemoryDb.insert(schema.pdtpCatalogActivityRevisions).values(
  PDTP_2026_CATALOG_ACTIVITIES.map((activity) => {
    const source = PDTP_2026_WORKBOOK_CATALOG.activities.find((row) => row.n === activity.legacyNumber)!
    return {
    id: `${activity.id}-r${activity.revision}`,
    catalogActivityId: activity.id,
    revision: activity.revision,
    title: activity.title,
    description: source.activity,
    executionGuidance: source.program,
    changeNote: "Manifestación histórica de prueba",
    createdAt: "2026-01-01T12:00:00.000Z",
    }
  }),
)

/** Planificado de una actividad en enero de 2026 (grilla sembrada por el catálogo). */
async function plannedInJanuary(activityId: string): Promise<number> {
  const rows = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
    .where(and(eq(schema.pdtpActivitySchedule.activityId, activityId), eq(schema.pdtpActivitySchedule.month, 1)))
  return rows.reduce((sum, row) => sum + Number(row.plannedQuantity), 0)
}

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

beforeEach(async () => {
  // Las candidatas de importación pertenecen al caso anterior y sus revisiones
  // son inmutables. El fixture desactiva el guard sólo para retirar esas filas
  // efímeras; las 87 identidades base permanecen entre pruebas.
  await inMemoryDb.execute(sql.raw("ALTER TABLE pdtp_catalog_activity_revisions DISABLE TRIGGER pdtp_catalog_revision_immutable"))
  try {
    await inMemoryDb.delete(schema.pdtpCatalogActivityRevisions)
      .where(like(schema.pdtpCatalogActivityRevisions.catalogActivityId, "pdtp-import-candidate-%"))
  } finally {
    await inMemoryDb.execute(sql.raw("ALTER TABLE pdtp_catalog_activity_revisions ENABLE TRIGGER pdtp_catalog_revision_immutable"))
  }
  await inMemoryDb.delete(schema.pdtpCatalogActivities)
    .where(like(schema.pdtpCatalogActivities.id, "pdtp-import-candidate-%"))
  await inMemoryDb.delete(schema.operationalActivityEvents)
  await inMemoryDb.delete(schema.auditLog)
  // pdtpExecutions.obligationId es `onDelete: "set null"`: si `pdtpObligations`
  // se borra primero, la cascada anula ese campo en TODAS las ejecuciones
  // huérfanas de una sola vez, y si dos de ellas (de dos obligaciones
  // distintas) comparten (actividad, faena, año, mes, semana) — un caso legítimo
  // mientras cada una cuelga de su propia obligación — la puesta a NULL
  // simultánea choca contra `pdtp_executions_activity_scope_period_unique`
  // (única para `obligation_id IS NULL`). Borrar las ejecuciones primero evita
  // que la cascada llegue a dispararse.
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpRevisionDiffDecisions)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpObligationReminders)
  await inMemoryDb.delete(schema.pdtpObligations)
  await inMemoryDb.delete(schema.pdtpProgramTemplateVersions)
  await inMemoryDb.delete(schema.pdtpProgramTemplates)
  await inMemoryDb.delete(schema.pdtpSheetActivities)
  await inMemoryDb.delete(schema.pdtpSheets)
  await inMemoryDb.delete(schema.pdtpActivitySchedule)
  // createActionPlanItem (usado por el test del expediente auditor) crea un
  // registro CAPA espejo por cada acción PDTP (pdtp_action_plan.capa_action_id
  // referencia prevention_capa_actions con onDelete: "restrict"). pdtpExecutions
  // ya se borró arriba (cascada a pdtpActionPlan), así que las tablas CAPA
  // pueden borrarse ahora sin que pdtp_action_plan las bloquee.
  await inMemoryDb.delete(schema.preventionCapaEvidence)
  await inMemoryDb.delete(schema.preventionCapaFollowups)
  await inMemoryDb.delete(schema.preventionCapaTransitions)
  await inMemoryDb.delete(schema.preventionCapaActions)
  await inMemoryDb.delete(schema.pdtpImportRows)
  await inMemoryDb.delete(schema.pdtpImportBatches)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.pdtpReviewRequests)
  await inMemoryDb.delete(schema.pdtpPrograms)
  // Las corridas y plantillas de inspección referencian `users` y `worksites` con
  // onDelete: "restrict" (la plantilla, por su `authorUserId`), así que se borran
  // antes o el DELETE de usuarios queda bloqueado. Las usa el caso de
  // `sourceType: "audit"`, que exige una auditoría real de la faena.
  await inMemoryDb.delete(schema.preventionInspectionRuns)
  await inMemoryDb.delete(schema.preventionInspectionTemplates)
  await inMemoryDb.delete(schema.workers)
  // PREV-C03.4: activar un programa siembra las casillas del año en sus faenas.
  await inMemoryDb.delete(schema.preventionTrainingOccurrenceEvidence)
  await inMemoryDb.delete(schema.preventionTrainingOccurrences)
  await inMemoryDb.delete(schema.preventionHygieneMeasurementSlots)
  await inMemoryDb.delete(schema.preventionProtocolApplicabilities)
  await inMemoryDb.delete(schema.preventionAlcotestSlots)
  await inMemoryDb.delete(schema.preventionGrdMeetingSlots)
  await inMemoryDb.delete(schema.preventionEmergencyDrillSlots)
  await inMemoryDb.delete(schema.pdtpEvidenceUploads)
  await inMemoryDb.delete(schema.pdtpExecutionDeviations)
  await inMemoryDb.delete(schema.pdtpActivityScheduleOverrides)
  await clearPublishedMipers(inMemoryDb)
  await inMemoryDb.delete(schema.worksites)
  // `audit_log.user_id` referencia users y se acumula durante los casos de
  // esta suite; debe retirarse antes de recrear los usuarios del fixture.
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values([
    { id: "user-1", name: "Elaboradora", email: "prev@example.test", hashedPassword: "x" },
    { id: "user-jdpr", name: "Jefatura DPR", email: "jdpr@example.test", hashedPassword: "x" },
    { id: "user-jdpr-2", name: "Jefatura DPR suplente", email: "jdpr2@example.test", hashedPassword: "x" },
    { id: "user-legal", name: "Legal", email: "legal@example.test", hashedPassword: "x" },
    // Segregación en `approvePdtpExecution`: quien registra el cumplimiento no
    // puede aprobarlo (hallazgo del 2026-09-02). Los tests de este archivo
    // ejecutan como "user-1"; este es el aprobador distinto que necesitan.
    { id: "user-approver", name: "Aprobadora", email: "aprobadora@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({
    id: "ws-1",
    name: "Faena A",
    code: "FA",
    isActive: true,
  })
  // Compuerta 81/81 (`assertPdtpFulfillmentCoverage`): exige que el
  // responsable declarado mapee a un rol RBAC real. `loadPdtpCatalog` siembra
  // esto solo desde el catálogo real 2026; los fixtures de este archivo que
  // arman una actividad a mano usan estos mismos slugs (ver
  // `ROLE_RESPONSIBLE_SLUGS` en `sheet-meta-2026.ts`).
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values([
    { slug: "prf", displayName: "Prevencionista de riesgos en faena", roleName: "prevencionista_faena", kind: "rbac_role" },
    { slug: "jdpr", displayName: "Jefatura DPR", roleName: "prevencionista", kind: "rbac_role" },
    { slug: "jt", displayName: "Jefe de terreno", roleName: "jefe_terreno", kind: "rbac_role" },
    { slug: "cphs", displayName: "Comité Paritario", roleName: "cphs", kind: "rbac_role" },
    { slug: "prevencionista", displayName: "Prevencionista", roleName: "prevencionista", kind: "rbac_role" },
  ])
})

// PREV-M02-B (0334): los archivos genéricos figuran como subidos por user-1,
// cada uno para su faena, que es quien los vincula en estas pruebas.
beforeEach(async () => {
  const [ws1] = await inMemoryDb.select({ id: schema.worksites.id }).from(schema.worksites).where(eq(schema.worksites.id, "ws-1"))
  const [ws2] = await inMemoryDb.select({ id: schema.worksites.id }).from(schema.worksites).where(eq(schema.worksites.id, "ws-2"))
  const [user] = await inMemoryDb.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, "user-1"))
  if (ws1 && user) await seedPdtpEvidenceUpload(inMemoryDb, { path: GENERIC_EVIDENCE_URL, worksiteId: "ws-1", userId: "user-1" })
  if (ws2 && user) await seedPdtpEvidenceUpload(inMemoryDb, { path: GENERIC_EVIDENCE_URL_WS2, worksiteId: "ws-2", userId: "user-1" })
})

describe("prevention PDTP service", () => {
  const prepareProgramForReview = async (programId: string) => {
    // PRG-01: cada faena debe tener su MIPER vigente para enviar y activar.
    await seedMissingPublishedMipers(inMemoryDb)
    // PDTP-003: el fixture no asocia faenas al programa, y activar así dejó de
    // ser posible sin decirlo — antes ese programa se aplicaba a todas las
    // faenas sin que nada lo declarara. Se declara aquí lo que el fixture ya
    // significaba: alcance corporativo.
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, programId))
    await inMemoryDb.update(schema.pdtpActivities)
      .set({ scheduleClassificationStatus: "confirmed" })
      .where(eq(schema.pdtpActivities.programId, programId))
    // El SLA (dueDays) y closed_on_time sólo son exigibles —y sólo tienen
    // sentido— para on_demand/triggered (lifecycle.ts:87), igual que el script
    // real `apply-pdtp-2026-demand-slas.ts`. Aplicarlo también a las
    // `scheduled` reclasificaba su indicatorMode y dejaba `executed` en 0 para
    // cualquier test que las ejecutara por planilla: closed_on_time no cuenta
    // ejecuciones, cuenta obligaciones (Fase 3).
    await inMemoryDb.update(schema.pdtpActivities)
      .set({ dueDays: 5, indicatorMode: "closed_on_time" })
      .where(and(
        eq(schema.pdtpActivities.programId, programId),
        inArray(schema.pdtpActivities.scheduleMode, ["on_demand", "triggered"]),
      ))
    // La evidencia mínima sí se declara para todas: la compuerta 81/81
    // (`assertPdtpFulfillmentCoverage`) la exige de cualquier actividad
    // `constancia`, no sólo de las on_demand/triggered.
    await inMemoryDb.update(schema.pdtpActivities)
      .set({ evidenceRequirement: "Registro verificable del caso" })
      .where(eq(schema.pdtpActivities.programId, programId))
    // Compuerta 81/81 (`assertPdtpFulfillmentCoverage`): toda actividad activa
    // necesita un mecanismo clasificado y evidencia mínima si es `constancia`.
    // El script real (`apply-pdtp-2026-mechanisms.ts`) lo hace por catálogo;
    // acá basta un valor uniforme porque los tests de este archivo ejercitan
    // el ciclo de vida del programa, no la clasificación por mecanismo.
    await inMemoryDb.update(schema.pdtpActivities)
      .set({ mechanism: "constancia" })
      .where(and(eq(schema.pdtpActivities.programId, programId), eq(schema.pdtpActivities.mechanism, "sin_definir")))
    // La carpeta de requisitos legales (N°19) debe declarar qué documentos
    // exige antes de enviar a revisión (`getPdtpLegalFolderBlockers`). El paso
    // real es `apply-pdtp-2026-legal-folder.ts`; acá basta un tipo.
    const [folder] = await inMemoryDb.select({ id: schema.pdtpActivities.id }).from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, programId), eq(schema.pdtpActivities.n, 19)))
    if (folder) {
      const now = new Date().toISOString()
      await inMemoryDb.insert(schema.sstDocumentCategories)
        .values({ slug: "legal_normativa", name: "Legal y normativa", createdAt: now, updatedAt: now })
        .onConflictDoNothing()
      await inMemoryDb.insert(schema.sstDocumentTypes)
        .values({ id: "sstdt-test-carpeta", categorySlug: "legal_normativa", code: "CARPETA-TEST", name: "Documento de carpeta", createdAt: now, updatedAt: now })
        .onConflictDoNothing()
      await inMemoryDb.insert(schema.pdtpActivityDocumentRequirements)
        .values({ id: `req-${folder.id}`, activityId: folder.id, documentTypeId: "sstdt-test-carpeta", scope: "faena", createdAt: now, updatedAt: now })
        .onConflictDoNothing()
    }
  }

  const loadCatalog = async () => {
    const { loadPdtpCatalog } = await import("@/lib/services/prevention-pdtp")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)
    return loadPdtpCatalog({
      year: 2026,
      version: 1,
      title: "Programa de Trabajo Preventivo SG-SST 2026",
      catalog,
      userId: "user-1",
    })
  }

  const loadActiveCatalog = async () => {
    const { submitPdtpProgramForReview, approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } =
      await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await prepareProgramForReview(program.id)
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")
    // La mayoría de estos casos ejercita reglas históricas del catálogo base,
    // no el corte de vigencia. Fijamos el inicio al primer bloque del año para
    // que la fecha real en que corre Vitest no cambie sus denominadores.
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ activatedAt: "2026-01-01T15:00:00.000Z" })
      .where(eq(schema.pdtpPrograms.id, program.id))
    return program
  }

  const submitForReview = async (programId: string) => {
    const { submitPdtpProgramForReview } = await import("@/lib/services/prevention-pdtp")
    await prepareProgramForReview(programId)
    return submitPdtpProgramForReview(programId, "user-1")
  }

  it("loads the Excel catalog idempotently into the PDTP program tables", async () => {
    const { loadPdtpCatalog } = await import("@/lib/services/prevention-pdtp")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)

    const first = await loadPdtpCatalog({
      year: 2026,
      version: 1,
      title: "Programa de Trabajo Preventivo SG-SST 2026",
      catalog,
      userId: "user-1",
    })
    const second = await loadPdtpCatalog({
      year: 2026,
      version: 1,
      title: "Programa de Trabajo Preventivo SG-SST 2026",
      catalog,
      userId: "user-1",
    })

    expect(second.program.id).toBe(first.program.id)

    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
    const sheets = await inMemoryDb.select().from(schema.pdtpSheets)
    const memberships = await inMemoryDb.select().from(schema.pdtpSheetActivities)
    const schedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)

    expect(activities).toHaveLength(87)
    expect(sheets).toHaveLength(8)
    const expectedMemberships = Object.values(catalog.sheetActivities).reduce((sum, items) => sum + items.length, 0)
    expect(memberships).toHaveLength(expectedMemberships)
    expect(schedule.some((cell) => cell.plannedQuantity === 5)).toBe(true)
  })

  it("creates one annual program concurrently, pins its base revision and remaps the calendar", async () => {
    const {
      createAnnualPdtpProgram,
      createPdtpTemplateVersion,
      updatePdtpActivity,
    } = await import("@/lib/services/prevention-pdtp")
    const { program: baseProgram } = await loadCatalog()
    const baseV1 = await createPdtpTemplateVersion({
      sourceProgramId: baseProgram.id,
      name: "Base preventiva 2026",
      description: "Base anual oficial de prueba",
      userId: "user-1",
      allowUnclassifiedBaseActivities: true,
    })

    const createdTogether = await Promise.all([
      createAnnualPdtpProgram({ year: 2027, userId: "user-1" }),
      createAnnualPdtpProgram({ year: 2027, userId: "user-1" }),
    ])
    expect(new Set(createdTogether.map((result) => result.programId))).toEqual(new Set(["pdtp-2027-v1"]))
    expect(createdTogether.filter((result) => result.created)).toHaveLength(1)

    const [program2027] = await inMemoryDb.select().from(schema.pdtpPrograms)
      .where(eq(schema.pdtpPrograms.year, 2027))
    expect(program2027?.version).toBe(1)
    expect(program2027?.sourceTemplateVersionId).toBe(baseV1.version.id)
    const activities2027 = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program2027!.id))
    const schedules2027 = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(inArray(schema.pdtpActivitySchedule.activityId, activities2027.map((activity) => activity.id)))
    expect(activities2027).toHaveLength(87)
    expect(schedules2027).toHaveLength(821)
    expect(new Set(schedules2027.map((cell) => cell.year))).toEqual(new Set([2027]))
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)

    const [baseActivity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, baseProgram.id))
      .limit(1)
    await updatePdtpActivity({
      activityId: baseActivity!.id,
      notes: "Corrección publicada después de crear el programa 2027.",
    }, "user-1")
    const baseV2 = await createPdtpTemplateVersion({
      sourceProgramId: baseProgram.id,
      name: "Base preventiva 2026",
      description: "Segunda revisión oficial de prueba",
      userId: "user-1",
      allowUnclassifiedBaseActivities: true,
    })
    expect(baseV2.version.version).toBe(2)

    const created2028 = await createAnnualPdtpProgram({ year: 2028, userId: "user-1" })
    expect(created2028.baseVersionId).toBe(baseV2.version.id)
    const [program2027After] = await inMemoryDb.select().from(schema.pdtpPrograms)
      .where(eq(schema.pdtpPrograms.year, 2027))
    expect(program2027After?.sourceTemplateVersionId).toBe(baseV1.version.id)
  })

  it("inherits and overrides scope, planning, targets and responsible by worksite", async () => {
    const {
      computePdtpProgramContentDigest,
      resolvePdtpEffectiveActivitiesForWorksite,
      setPdtpActivityWorksiteAdjustment,
    } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    // Este fixture conserva el contrato histórico de la Base 2026: sin filas
    // de membresía, el ajuste por faena se prepara sobre alcance corporativo
    // explícito. Los programas reales nuevos deben declararlo desde su editor.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
      .limit(1)
    const globalResponsible = activity!.responsibleDisplay
    const beforeDigest = await computePdtpProgramContentDigest(program.id)

    await setPdtpActivityWorksiteAdjustment({
      activityId: activity!.id,
      worksiteId: "ws-1",
      excluded: false,
      reason: "Ajuste específico requerido por la faena A.",
      expectedSubjectCount: 25,
      targetCoveragePercent: 90,
      responsibleSlugs: ["jdpr"],
      responsibleDisplay: "Jefatura DPR de Faena A",
      schedule: [{ month: 1, week: 1, plannedQuantity: 3 }],
    }, "user-1", ["ws-1"])

    const [params] = await inMemoryDb.select().from(schema.pdtpActivityWorksiteParams)
      .where(and(
        eq(schema.pdtpActivityWorksiteParams.activityId, activity!.id),
        eq(schema.pdtpActivityWorksiteParams.worksiteId, "ws-1"),
      ))
    const overrides = await inMemoryDb.select().from(schema.pdtpActivityScheduleOverrides)
      .where(and(
        eq(schema.pdtpActivityScheduleOverrides.activityId, activity!.id),
        eq(schema.pdtpActivityScheduleOverrides.worksiteId, "ws-1"),
      ))
    expect(params).toEqual(expect.objectContaining({
      expectedSubjectCount: 25,
      targetCoveragePercent: 90,
      responsibleSlugs: ["jdpr"],
      responsibleDisplay: "Jefatura DPR de Faena A",
    }))
    expect(overrides).toEqual([expect.objectContaining({ month: 1, week: 1, plannedQuantity: 3 })])
    expect((await computePdtpProgramContentDigest(program.id)).digest).not.toBe(beforeDigest.digest)

    await setPdtpActivityWorksiteAdjustment({
      activityId: activity!.id,
      worksiteId: "ws-1",
      excluded: true,
      reason: "La actividad no resulta aplicable en esta faena.",
    }, "user-1", ["ws-1"])
    expect((await resolvePdtpEffectiveActivitiesForWorksite(program.id, "ws-1")).some((item) => item.id === activity!.id)).toBe(false)

    await setPdtpActivityWorksiteAdjustment({
      activityId: activity!.id,
      worksiteId: "ws-1",
      excluded: false,
      reason: "Se restablece la herencia desde la definición global.",
      expectedSubjectCount: null,
      targetCoveragePercent: null,
      responsibleSlugs: null,
      responsibleDisplay: null,
      schedule: null,
    }, "user-1", ["ws-1"])
    const [inheritedParams] = await inMemoryDb.select().from(schema.pdtpActivityWorksiteParams)
      .where(eq(schema.pdtpActivityWorksiteParams.id, params!.id))
    expect(inheritedParams).toEqual(expect.objectContaining({
      expectedSubjectCount: null,
      targetCoveragePercent: null,
      responsibleSlugs: null,
      responsibleDisplay: null,
    }))
    expect(await inMemoryDb.select().from(schema.pdtpActivityScheduleOverrides)
      .where(eq(schema.pdtpActivityScheduleOverrides.activityId, activity!.id))).toHaveLength(0)
    const [inheritedActivity] = (await resolvePdtpEffectiveActivitiesForWorksite(program.id, "ws-1"))
      .filter((item) => item.id === activity!.id)
    expect(inheritedActivity?.responsibleDisplay).toBe(globalResponsible)
  })

  it("retires without renumbering, preserves prior executions and starts new activities at 90", async () => {
    const {
      addPdtpActivity,
      computePdtpProgramContentDigest,
      retirePdtpActivity,
      resolvePdtpEffectiveActivitiesForWorksite,
    } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.n, 1)))
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "execution-before-retirement",
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 4,
      executedQuantity: 1,
      status: "approved",
      createdAt: now,
      updatedAt: now,
    })

    await retirePdtpActivity({
      activityId: activity!.id,
      reason: "La actividad se reemplaza por un control corporativo equivalente.",
      effectiveFrom: "2026-08-01",
    }, "user-1")
    const [retired] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.id, activity!.id))
    expect(retired).toEqual(expect.objectContaining({ n: 1, status: "retired", retiredEffectiveFrom: "2026-08-01" }))
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)
      .where(eq(schema.pdtpExecutions.activityId, activity!.id))).toHaveLength(1)
    expect((await resolvePdtpEffectiveActivitiesForWorksite(program.id, "ws-1")).some((item) => item.id === activity!.id)).toBe(false)

    const added = await addPdtpActivity({
      programId: program.id,
      activity: "Nueva actividad posterior a la Base 2026",
      program: "Control preventivo complementario",
      responsibleSlugs: ["jdpr"],
      responsibleDisplay: "Jefatura DPR",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "annual", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      evidenceRequirement: "Registro verificable",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    expect(added.n).toBe(90)
    const digest = await computePdtpProgramContentDigest(program.id)
    expect(JSON.stringify(digest.snapshot)).toContain("\"status\":\"retired\"")
    expect(JSON.stringify(digest.snapshot)).toContain("\"retiredEffectiveFrom\":\"2026-08-01\"")
  })

  it("creates a general program without the eight Excel views and copies its reusable structure", async () => {
    const {
      addPdtpActivity,
      batchUpdatePdtpActivities,
      createLegacyPdtpProgramForTests,
      duplicatePdtpActivity,
      updatePdtpActivity,
    } = await import("@/lib/services/prevention-pdtp")
    const source = await createLegacyPdtpProgramForTests({ year: 2027, title: "Programa preventivo de controles críticos", userId: "user-1" })
    const sourceSheets = await inMemoryDb.select().from(schema.pdtpSheets).where(eq(schema.pdtpSheets.programId, source.id))
    expect(source.creationMode).toBe("blank")
    expect(sourceSheets.map((sheet) => sheet.code)).toEqual(["pdtp_general"])

    const activity = await addPdtpActivity({
      programId: source.id,
      activity: "Verificar controles antes de iniciar cada mes",
      program: "Gestión de controles críticos",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      audienceRoles: ["supervision"],
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      evidenceRequirement: "Registro firmado de la verificación",
      indicatorMode: "planned_vs_completed",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    /* Fila sembrada directo: el motor que la escribía se retiró, pero la tabla
     * se conserva —está dentro de la huella firmada— y lo que esta prueba
     * verifica sigue vivo: que copiar un programa y duplicar una actividad
     * arrastren el checklist. */
    await inMemoryDb.insert(schema.pdtpActivityChecklists).values({
      id: "chk-control-critico",
      activityId: activity.id,
      programId: source.id,
      version: "01",
      label: "Control crítico",
      definitionJson: {
        code: "control-critico",
        version: "01",
        revisionDate: "2027-01-01",
        title: "Control crítico",
        tipo: "nuevo",
        legalFramework: [],
        applicableTo: "prf",
        sections: [{ id: "control", title: "Control", items: [{ id: "item", label: "Verificar", kind: "cumple_nocumple_obs" }] }],
        closingAct: { title: "Cierre", resultOptions: [], signatureRoles: ["prf"] },
      },
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const sourceSchedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, activity.id))
    expect(sourceSchedule).toHaveLength(12)

    const copy = await createLegacyPdtpProgramForTests({
      year: 2028,
      title: "Programa preventivo de controles críticos 2028",
      userId: "user-1",
      copySheetsFromProgramId: source.id,
    })
    const [copiedActivity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, copy.id))
    const copiedSchedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, copiedActivity!.id))
    const copiedChecklists = await inMemoryDb.select().from(schema.pdtpActivityChecklists).where(eq(schema.pdtpActivityChecklists.programId, copy.id))
    expect(copy).toMatchObject({ creationMode: "program_copy", sourceProgramId: source.id, sourceContentVersion: source.contentVersion })
    expect(copiedActivity).toMatchObject({ scheduleMode: "scheduled", audienceRoles: ["supervision"] })
    expect(copiedActivity!.recurrenceRule).toMatchObject({ frequency: "monthly" })
    expect(copiedSchedule).toHaveLength(12)
    expect(new Set(copiedSchedule.map((cell) => cell.year))).toEqual(new Set([2028]))
    expect(copiedChecklists).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpApprovalDecisions)).toHaveLength(0)

    const duplicated = await duplicatePdtpActivity(copiedActivity!.id, "user-1")
    const duplicatedSchedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, duplicated.id))
    const duplicatedMemberships = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(eq(schema.pdtpSheetActivities.activityId, duplicated.id))
    const duplicatedChecklists = await inMemoryDb.select().from(schema.pdtpActivityChecklists)
      .where(eq(schema.pdtpActivityChecklists.activityId, duplicated.id))
    expect(duplicated.activity).toContain("(copia)")
    expect(duplicatedSchedule).toHaveLength(12)
    expect(duplicatedMemberships).toHaveLength(1)
    expect(duplicatedChecklists).toHaveLength(1)

    const moved = await updatePdtpActivity({
      activityId: duplicated.id,
      notes: "Extender controles a nuevas operaciones",
    }, "user-1")
    expect(moved).toMatchObject({ notes: "Extender controles a nuevas operaciones" })
    await batchUpdatePdtpActivities({
      programId: copy.id,
      activityIds: [copiedActivity!.id, duplicated.id],
      responsibleSlugs: ["jdpr"],
      responsibleDisplay: "Jefatura de Prevención",
      evidenceRequirement: "Informe consolidado del control",
    }, "user-1")
    const batchRows = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, copy.id))
    expect(batchRows.every((row) => row.responsibleDisplay === "Jefatura de Prevención")).toBe(true)
    expect(batchRows.every((row) => row.evidenceRequirement === "Informe consolidado del control")).toBe(true)
    expect(await inMemoryDb.select().from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, duplicated.id))).toHaveLength(12)
    expect(await inMemoryDb.select().from(schema.pdtpActivityChecklists).where(eq(schema.pdtpActivityChecklists.activityId, duplicated.id))).toHaveLength(1)

    await updatePdtpActivity({
      activityId: copiedActivity!.id,
      scheduleMode: "on_demand",
      recurrenceRule: null,
      dueDays: 5,
      indicatorMode: "closed_on_time",
    }, "user-1")
    expect(await inMemoryDb.select().from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.activityId, copiedActivity!.id))).toHaveLength(0)
  })

  /*
   * `addPdtpActivity` es la única vía por la que el producto incorpora una
   * identidad corporativa a un programa: el formulario "Agregar desde
   * catálogo" la llama con `catalogActivityId`. Sus guardas no tenían
   * cobertura — la tenía una segunda implementación que la aplicación nunca
   * llamaba.
   */
  it("incorporar desde el catálogo exige identidad publicada, sella la revisión y no la repite", async () => {
    const { addPdtpActivity, createLegacyPdtpProgramForTests } = await import("@/lib/services/prevention-pdtp")
    const { createCatalogActivity, createCatalogActivityRevision, publishCatalogActivity, retireCatalogActivity } =
      await import("@/lib/services/pdtp/catalog-activities")
    const program = await createLegacyPdtpProgramForTests({ year: 2031, title: "Programa que incorpora del catálogo", userId: "user-1" })
    const identidad = await createCatalogActivity({
      code: "PDT-LIVE-INCORPORAR",
      title: "Inspeccionar controles del catálogo",
      description: "Descripción corporativa vigente",
      executionGuidance: "Guía corporativa vigente",
    })
    const base = {
      programId: program.id,
      activity: "Texto libre que el catálogo debe reemplazar",
      program: "Guía libre que el catálogo debe reemplazar",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      scheduleMode: "scheduled" as const,
      recurrenceRule: { frequency: "annual" as const, interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      sheetCodes: ["pdtp_general"],
    }

    await expect(addPdtpActivity({ ...base, catalogActivityId: identidad.id }, "user-1")).rejects.toThrow(/publicada/i)

    await publishCatalogActivity(identidad.id)
    // El texto del programa sale de la revisión vigente, no del formulario.
    await createCatalogActivityRevision({
      catalogActivityId: identidad.id,
      title: "Inspeccionar controles del catálogo",
      description: "Descripción corporativa de la revisión 2",
      executionGuidance: "Guía corporativa de la revisión 2",
      changeNote: "Se precisa el alcance del control",
    })
    const incorporada = await addPdtpActivity({ ...base, catalogActivityId: identidad.id }, "user-1")
    expect(incorporada).toEqual(expect.objectContaining({
      catalogActivityId: identidad.id,
      catalogRevision: 2,
      activity: "Descripción corporativa de la revisión 2",
      program: "Guía corporativa de la revisión 2",
    }))

    await expect(addPdtpActivity({ ...base, catalogActivityId: identidad.id }, "user-1"))
      .rejects.toThrow(/ya está incorporada/i)

    // Una identidad retirada no es lo mismo que una en borrador: el mensaje
    // tiene que decir por qué no se puede, o el usuario la busca en la lista
    // de pendientes de publicación.
    const retirada = await createCatalogActivity({
      code: "PDT-LIVE-RETIRADA",
      title: "Actividad corporativa retirada",
      description: "Descripción que se conserva",
      executionGuidance: "Guía que se conserva",
    })
    await publishCatalogActivity(retirada.id)
    await retireCatalogActivity(retirada.id, "Ya no corresponde al estándar corporativo")
    await expect(addPdtpActivity({ ...base, catalogActivityId: retirada.id }, "user-1"))
      .rejects.toThrow(/retirada/i)

    await expect(addPdtpActivity({ ...base, catalogActivityId: "pdtp-catalog-inexistente" }, "user-1"))
      .rejects.toThrow(/no encontrada/i)
  })

  it("publishes immutable template versions and creates programs from the selected snapshot", async () => {
    const {
      addPdtpActivity,
      createLegacyPdtpProgramForTests,
      createPdtpTemplateVersion,
      listActivePdtpTemplates,
      listPdtpTemplatesWithVersions,
      updatePdtpActivity,
    } = await import("@/lib/services/prevention-pdtp")
    const source = await createLegacyPdtpProgramForTests({ year: 2030, title: "Base corporativa de terreno", userId: "user-1" })
    const sourceActivity = await addPdtpActivity({
      programId: source.id,
      activity: "Inspección mensual de controles críticos",
      program: "Controles críticos",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      audienceRoles: ["supervision"],
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 2 },
      evidenceRequirement: "Lista de verificación firmada",
      indicatorMode: "planned_vs_completed",
      sheetCodes: ["pdtp_general"],
    }, "user-1")

    const publishedV1 = await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Controles críticos corporativos",
      description: "Base para operaciones con trabajos críticos",
      userId: "user-1",
    })
    expect(publishedV1.version.version).toBe(1)

    await updatePdtpActivity({
      activityId: sourceActivity.id,
      activity: "Actividad modificada después de publicar v1",
      recurrenceRule: { frequency: "quarterly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
    }, "user-1")

    const fromV1 = await createLegacyPdtpProgramForTests({
      year: 2031,
      title: "Programa contractual 2031",
      userId: "user-1",
      templateVersionId: publishedV1.version.id,
    })
    const [activityFromV1] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, fromV1.id))
    const scheduleFromV1 = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, activityFromV1!.id))

    expect(fromV1).toMatchObject({
      creationMode: "template",
      sourceProgramId: source.id,
      sourceContentVersion: publishedV1.version.sourceContentVersion,
      sourceTemplateVersionId: publishedV1.version.id,
    })
    expect(activityFromV1!.activity).toBe("Inspección mensual de controles críticos")
    expect(activityFromV1!.recurrenceRule).toMatchObject({ frequency: "monthly" })
    expect(scheduleFromV1).toHaveLength(12)
    expect(new Set(scheduleFromV1.map((cell) => cell.year))).toEqual(new Set([2031]))

    const publishedV2 = await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Controles críticos corporativos",
      description: "Segunda versión",
      userId: "user-1",
    })
    const templates = await listActivePdtpTemplates()
    expect(publishedV2.version.version).toBe(2)
    expect(templates).toHaveLength(1)
    expect(templates[0]!.currentVersion.id).toBe(publishedV2.version.id)
    const inventory = await listPdtpTemplatesWithVersions()
    expect(inventory[0]!.versions.map((version) => version.version)).toEqual([2, 1])
    expect(inventory[0]!.versions.find((version) => version.version === 1)?.programs.map((program) => program.id)).toEqual([fromV1.id])
    expect(inventory[0]!.versions.find((version) => version.version === 2)?.programs).toHaveLength(0)

    const [unchangedV1Activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, fromV1.id))
    expect(unchangedV1Activity!.activity).toBe("Inspección mensual de controles críticos")
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpApprovalDecisions)).toHaveLength(0)
  })

  it("stages, applies only planning idempotently and rolls back the 2026 workbook", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, rollbackPdtpImportBatch, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Migración controlada 2026", userId: "user-1" })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    expect(staged.preview.counts).toMatchObject({ activities: 87, views: 8, plannedCells: 821, plannedQuantity: 1013, executedCells: 0, executedQuantity: 0 })
    expect(await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id))).toHaveLength(0)

    const applied = await applyPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      scope: ["ws-1"],
    })
    expect(applied).toMatchObject({ activityCount: 87, importedExecutionCount: 0 })
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)
    await applyPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", scope: ["ws-1"] })
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)

    await rollbackPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", reason: "Reversión controlada de prueba", scope: ["ws-1"] })
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id))).toHaveLength(0)
    const [rolledBack] = await inMemoryDb.select().from(schema.pdtpImportBatches).where(eq(schema.pdtpImportBatches.id, staged.batch.id))
    expect(rolledBack!.status).toBe("rolled_back")
  })

  /* Revisión final 2026-09-27 (hallazgo 4): las celdas E migradas nacen
   * `submitted` y esperan aprobación como cualquier envío, pero no dejaban
   * historial (PREV-I04): el detalle de verificación las mostraba sin origen. */
  it("las ejecuciones migradas desde el Excel dejan su entrada 'submitted' en el historial", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Migración con ejecutadas 2026", userId: "user-1" })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    // El libro oficial no trae celdas E; se agrega una al preview guardado.
    const [batch] = await inMemoryDb.select().from(schema.pdtpImportBatches).where(eq(schema.pdtpImportBatches.id, staged.batch.id))
    const preview = batch!.previewJson as { catalog: { activities: Array<{ n: number }>; importedExecutions?: unknown[] } }
    const activityNumber = preview.catalog.activities[0]!.n
    preview.catalog.importedExecutions = [{
      activityNumber, month: 3, week: 1, executedQuantity: 2,
      sourceSheet: "PDTP", sourceRow: 10, sourceColumn: "E", sourceCell: "E10",
    }]
    await inMemoryDb.update(schema.pdtpImportBatches).set({ previewJson: preview }).where(eq(schema.pdtpImportBatches.id, staged.batch.id))

    const applied = await applyPdtpImportBatch({
      batchId: staged.batch.id, userId: "user-1", worksiteId: "ws-1", scope: ["ws-1"],
      acceptMissingEvidence: true, acceptanceReason: "Migración histórica sin respaldo digital",
    })
    expect(applied).toMatchObject({ importedExecutionCount: 1 })
    const [execution] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.origin, "xlsx_import"))
    const history = await inMemoryDb.select().from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityType, "pdtp:execution"), eq(schema.auditLog.entityId, execution!.id)))
    expect(history).toHaveLength(1)
    expect(history[0]!.userId).toBe("user-1")
    expect(history[0]!.oldState).toBeNull()
    expect(JSON.parse(history[0]!.newState!)).toMatchObject({ changeType: "submitted", status: "submitted", executedQuantity: 2 })
    expect(history[0]!.reason).toMatch(/PROGRAMA_ACTIVIDADES_DEFINITIVO\.xlsx/)
  })

  it("dos revisiones con la misma descripción y guía siguen siendo una sola identidad al importar", async () => {
    const { readFile } = await import("node:fs/promises")
    const { createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const { createCatalogActivity, createCatalogActivityRevision, publishCatalogActivity } = await import("@/lib/services/pdtp/catalog-activities")
    const first = PDTP_2026_WORKBOOK_CATALOG.activities[0]!
    // Texto propio del caso: otras pruebas dejan en el catálogo las actividades del libro.
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath)) as never)
    const row = workbook.getWorksheet("PDTP GENERAL")!.getRow(first.sourceSheetRow)
    row.getCell(Number.isFinite(Number(row.getCell(1).value)) ? 2 : 3).value = "Actividad preventiva con dos revisiones"
    const content = { description: "Actividad preventiva con dos revisiones", executionGuidance: first.program }
    const identity = await createCatalogActivity({ code: "PDT-TEST-DOS-REVISIONES", title: "Título con error", ...content })
    await publishCatalogActivity(identity.id)
    await createCatalogActivityRevision({ catalogActivityId: identity.id, title: "Título corregido", ...content, changeNote: "Corrección del título" })

    const program = await createLegacyPdtpProgramForTests({ year: 2027, title: "Importación con revisiones", userId: "user-1" })
    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
      fileName: "programa-con-revisiones.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })

    expect(staged.preview.blockingErrors.filter((error) => /más de una identidad/.test(error))).toEqual([])
    expect(staged.preview.catalogCandidates.map((candidate) => candidate.activityNumber)).not.toContain(first.n)
  })

  it("creates an unknown imported activity as draft and blocks apply until explicit linking", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, linkPdtpImportCandidate, rollbackPdtpImportBatch, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath)) as never)
    const first = PDTP_2026_WORKBOOK_CATALOG.activities[0]!
    const row = workbook.getWorksheet("PDTP GENERAL")!.getRow(first.sourceSheetRow)
    const activityColumn = Number.isFinite(Number(row.getCell(1).value)) ? 2 : 3
    row.getCell(activityColumn).value = "Actividad preventiva desconocida para revisar"
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer())
    const program = await createLegacyPdtpProgramForTests({ year: 2027, title: "Importación con candidata", userId: "user-1" })

    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "programa-con-candidata.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    const [candidate] = await inMemoryDb.select().from(schema.pdtpCatalogActivities)
      .where(like(schema.pdtpCatalogActivities.id, "pdtp-import-candidate-%"))
    expect(candidate).toMatchObject({ status: "draft", currentRevision: 1 })
    /*
     * La candidata viaja como dato y no como marcador incrustado en un mensaje
     * de usuario: el bloqueo del lote no puede depender de que nadie cambie la
     * redacción, y la UI no tiene que re-parsear el texto con una regex.
     */
    expect(staged.preview.catalogCandidates).toEqual([
      { catalogActivityId: candidate!.id, activityNumber: first.n },
    ])
    expect(staged.preview.blockingErrors).toEqual([])
    await expect(applyPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", scope: ["ws-1"] }))
      .rejects.toThrow(/sigue sin publicar/i)

    const linkedPreview = await linkPdtpImportCandidate({
      batchId: staged.batch.id,
      candidateCatalogActivityId: candidate!.id,
      targetCatalogActivityId: PDTP_2026_CATALOG_ACTIVITIES[0]!.id,
      userId: "user-1",
    })
    expect(linkedPreview.blockingErrors).toEqual([])
    expect(linkedPreview.catalogCandidates).toEqual([])
    expect((await inMemoryDb.select().from(schema.pdtpCatalogActivities).where(eq(schema.pdtpCatalogActivities.id, candidate!.id)))[0])
      .toMatchObject({ status: "retired", retiredByUserId: "user-1" })
    await expect(applyPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", scope: ["ws-1"] }))
      .resolves.toMatchObject({ activityCount: 87 })
    await rollbackPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", reason: "Limpieza de candidata publicada", scope: ["ws-1"] })
  })

  /*
   * Previsualizar un Excel siembra candidatas en el catálogo corporativo. Si
   * el lote se cancela, ese borrador ya no tiene dueño: el código es inmutable
   * por trigger y la revisión no se puede borrar, así que la única salida es
   * retirarlo. Sin esto, cada archivo que alguien probó y descartó queda para
   * siempre en el catálogo que ven los selectores.
   */
  it("cancelar el preview retira las candidatas que sembró", async () => {
    const { readFile } = await import("node:fs/promises")
    const { cancelPdtpImportBatch, createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath)) as never)
    const first = PDTP_2026_WORKBOOK_CATALOG.activities[0]!
    const row = workbook.getWorksheet("PDTP GENERAL")!.getRow(first.sourceSheetRow)
    const activityColumn = Number.isFinite(Number(row.getCell(1).value)) ? 2 : 3
    row.getCell(activityColumn).value = "Actividad preventiva descartada en el preview"
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer())
    const program = await createLegacyPdtpProgramForTests({ year: 2032, title: "Importación cancelada", userId: "user-1" })

    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "programa-descartado.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    const candidateId = staged.preview.catalogCandidates![0]!.catalogActivityId

    await cancelPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", reason: "El archivo venía con una fila equivocada" })

    const [candidate] = await inMemoryDb.select().from(schema.pdtpCatalogActivities)
      .where(eq(schema.pdtpCatalogActivities.id, candidateId))
    expect(candidate).toMatchObject({ status: "retired", retiredByUserId: "user-1" })
    // La revisión se conserva: es lo que explica de dónde salió la candidata.
    expect(await inMemoryDb.select().from(schema.pdtpCatalogActivityRevisions)
      .where(eq(schema.pdtpCatalogActivityRevisions.catalogActivityId, candidateId))).toHaveLength(1)
  })

  /*
   * Un lote quedó en preview con el formato anterior, que anunciaba la
   * candidata como un `blockingError` marcado. Si al leerlo no se traduce, el
   * marcador queda como error bloqueante permanente: vincular la candidata ya
   * no toca `blockingErrors`, así que el lote no se podría aplicar nunca.
   */
  it("traduce el marcador de candidata de un lote en preview anterior al cambio", async () => {
    const { createLegacyPdtpProgramForTests, getPdtpImportBatch } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2033, title: "Lote heredado", userId: "user-1" })
    const stamp = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpImportBatches).values({
      id: "batch-legacy-marker",
      programId: program.id,
      status: "staged",
      sourceFileName: "heredado.xlsx",
      sourceMimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sourceSizeBytes: 1024,
      sourceChecksumSha256: "a".repeat(64),
      previewJson: {
        catalog: { activities: [{ n: 7 }] },
        summary: {
          blockingErrors: [
            "[catalog-candidate:pdtp-import-candidate-heredada-7] La actividad N°7 creó una candidata en borrador; revísala y publícala antes de aplicar.",
            "General es autoritativa: el programa contiene actividades ajenas al archivo (99).",
          ],
        },
        catalogActivityIdByNumber: { "7": "pdtp-import-candidate-heredada-7" },
      },
      metadataJson: {},
      warningsJson: [],
      requestedByUserId: "user-1",
      createdAt: stamp,
      updatedAt: stamp,
    })

    const loaded = await getPdtpImportBatch("batch-legacy-marker")

    expect(loaded!.preview.catalogCandidates).toEqual([
      { catalogActivityId: "pdtp-import-candidate-heredada-7", activityNumber: 7 },
    ])
    // El otro error bloqueante sigue siendo un error bloqueante.
    expect(loaded!.preview.blockingErrors).toEqual([
      "General es autoritativa: el programa contiene actividades ajenas al archivo (99).",
    ])
  })

  it("returns a read-only sheet view with monthly planned totals", async () => {
    const { loadPdtpCatalog, getPdtpSheetView } = await import("@/lib/services/prevention-pdtp")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)

    await loadPdtpCatalog({
      year: 2026,
      version: 1,
      title: "Programa de Trabajo Preventivo SG-SST 2026",
      catalog,
      userId: "user-1",
    })

    const view = await getPdtpSheetView(2026, "sup_jt")

    expect(view?.sheet.label).toBe("Supervisión y jefatura de terreno")
    expect(view?.activities).toHaveLength(18)
    expect(view?.activities.map((activity) => activity.n)).toEqual([
      15, 24, 26, 29, 31, 34, 38, 39, 40, 52, 64, 66, 68, 69, 71, 73, 75, 76,
    ])
    expect(view?.monthlyTotals.some((month) => month.planned > 0)).toBe(true)
    expect(view?.activities.find((activity) => activity.n === 38)?.totalPlanned).toBeGreaterThan(12)
  })

  it("marks weekly execution quantities idempotently inside worksite scope", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 38))

    const first = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 3,
      evidenceText: "Charla ejecutada en turno A",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    const second = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 5,
      evidenceText: "Charla completada",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    expect(second.id).toBe(first.id)
    expect(second.executedQuantity).toBe(5)
    expect(second.evidenceText).toBe("Charla completada")

    const executions = await inMemoryDb.select().from(schema.pdtpExecutions)
    expect(executions).toHaveLength(1)

    await expect(markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 2,
      executedQuantity: 1,
    }, "user-1", [])).rejects.toThrow(/sin acceso/i)
  })

  it("markPdtpExecution rejects execution against a draft program", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    // Program is created in `draft` by loadCatalog — no activation here.
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select()
      .from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
      .limit(1)

    await expect(markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 1,
    }, "user-1", ["ws-1"])).rejects.toThrow(/estado activo/i)

    // No execution row should be persisted.
    const executions = await inMemoryDb.select().from(schema.pdtpExecutions)
    expect(executions).toHaveLength(0)
  })

  it("includes execution totals for the selected worksite in the sheet view", async () => {
    const { markPdtpExecution, getPdtpSheetView } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 38))
    await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 4,
      evidenceText: "Charla ejecutada en turno A",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    // PREV-C01: enviada y sin revisar es "por aprobar", no ejecutado.
    const pendingView = await getPdtpSheetView(2026, "sup_jt", "ws-1")
    const pendingRow = pendingView?.activities.find((item) => item.n === 38)
    expect(pendingRow?.monthlyExecuted[0]).toBe(0)
    expect(pendingRow?.pendingTotalExecuted).toBe(4)

    const { approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    const [execution] = await inMemoryDb.select().from(schema.pdtpExecutions)
      .where(eq(schema.pdtpExecutions.activityId, activity!.id))
    await approvePdtpExecution(execution!.id, "user-approver", ["ws-1"])

    const view = await getPdtpSheetView(2026, "sup_jt", "ws-1")
    const row = view?.activities.find((item) => item.n === 38)

    expect(row?.monthlyExecuted[0]).toBe(4)
    expect(row?.totalExecuted).toBe(4)
    expect(view?.monthlyTotals[0]?.executed).toBe(4)
  })

  it("builds an Excel report payload for the selected sheet and worksite", async () => {
    const { loadPdtpCatalog, buildPdtpExport } = await import("@/lib/services/prevention-pdtp")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)

    await loadPdtpCatalog({
      year: 2026,
      version: 1,
      title: "Programa de Trabajo Preventivo SG-SST 2026",
      catalog,
      userId: "user-1",
    })

    const report = await buildPdtpExport({ year: 2026, sheetCode: "cphs", worksiteId: "ws-1", scope: ["ws-1"] })

    expect(report.filenameBase).toBe("pdtp-sg-sst-2026-cphs")
    expect(report.worksheetName).toBe("Comité Paritario Higiene SST")
    expect(report.headers).toContain("Ene P histórico")
    expect(report.headers).toContain("Ene E histórico")
    expect(report.headers).toContain("Ene P exigible")
    expect(report.headers).toContain("Ene E exigible")
    expect(report.headers).toContain("Plan anual exigible")
    expect(report.rows).toHaveLength(4)
    expect(report.rows[0]?.[0]).toBe(11)
  })

  it("keeps action-plan export rows inside the selected worksite and caller scope", async () => {
    const { buildPdtpExport, markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 38))
    const executionA = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Charla ejecutada en Faena A", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", "all")
    const executionB = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Charla ejecutada en Faena B", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", "all")
    const now = new Date().toISOString()
    // D11: la acción del PDTP vive en CAPA; `sourceId` es la ejecución.
    await inMemoryDb.insert(schema.preventionCapaActions).values([
      {
        id: "action-ws-1", code: "CAPA-EXP-001", sourceType: "pdtp", sourceId: executionA.id,
        worksiteId: "ws-1", finding: "Hallazgo Faena A", actionDescription: "Acción A",
        responsibleSnapshot: "Persona A", responsibleRole: "prf", priority: "medium",
        targetDate: "2026-02-01", status: "pending", evidenceRequired: true,
        createdByUserId: "user-1", createdAt: now, updatedAt: now,
      },
      {
        id: "action-ws-2", code: "CAPA-EXP-002", sourceType: "pdtp", sourceId: executionB.id,
        worksiteId: "ws-2", finding: "Hallazgo Faena B", actionDescription: "Acción B",
        responsibleSnapshot: "Persona B", responsibleRole: "prf", priority: "medium",
        targetDate: "2026-02-01", status: "pending", evidenceRequired: true,
        createdByUserId: "user-1", createdAt: now, updatedAt: now,
      },
    ])

    // 15-07 01:30 UTC es el 14-07 a las 21:30 en Chile (invierno, UTC-4).
    await inMemoryDb.insert(schema.preventionCapaTransitions).values({
      id: "trans-exp-1", actionId: "action-ws-1", changeType: "status", fromStatus: "pending", toStatus: "in_progress",
      reason: "Avance", actorUserId: "user-1", createdAt: "2026-07-15T01:30:00.000Z",
    })

    // PGlite devuelve los instantes en la zona del proceso; el Postgres de prod, en UTC. Se lee como en prod.
    const [{ TimeZone: previousZone }] = (await pg.query<{ TimeZone: string }>("show timezone")).rows as [{ TimeZone: string }]
    await pg.exec("set time zone 'UTC'")
    let report: Awaited<ReturnType<typeof buildPdtpExport>>
    try {
      report = await buildPdtpExport({ year: 2026, sheetCode: "pdtp_general", worksiteId: "ws-1", scope: ["ws-1"] })
    } finally {
      await pg.exec(`set time zone '${previousZone}'`)
    }
    const actionSheet = report.sheets?.find((sheet) => sheet.worksheetName === "Plan de acción")
    const actionRows = actionSheet?.rows ?? []
    expect(JSON.stringify(actionRows)).toContain("Hallazgo Faena A")
    expect(JSON.stringify(actionRows)).not.toContain("Hallazgo Faena B")

    // «Plazo» es una celda de fecha (día calendario tal cual), no el texto de la base.
    expect(actionSheet!.headers[5]).toBe("Plazo")
    expect(actionRows[0]![5]).toBeInstanceOf(Date)
    expect((actionRows[0]![5] as Date).toISOString()).toBe("2026-02-01T00:00:00.000Z")
    expect(actionSheet!.columnFormats).toEqual({ 5: "dd-mm-yyyy" })

    // «Fecha» del seguimiento: el día civil de Chile del instante (14-07), no el de UTC (15-07).
    const followupSheet = report.sheets?.find((sheet) => sheet.worksheetName === "Seguimiento")
    expect(followupSheet!.headers[1]).toBe("Fecha")
    const julyRow = followupSheet!.rows.find((row) => (row[1] as Date).toISOString().startsWith("2026-07"))
    expect(julyRow).toBeDefined()
    expect(julyRow![1]).toBeInstanceOf(Date)
    expect((julyRow![1] as Date).toISOString()).toBe("2026-07-14T00:00:00.000Z")
    expect(followupSheet!.columnFormats).toEqual({ 1: "dd-mm-yyyy" })

    await expect(buildPdtpExport({
      year: 2026, sheetCode: "pdtp_general", worksiteId: "ws-2", scope: ["ws-1"],
    })).rejects.toThrow(/sin acceso/i)
  })

  it("getPdtpComplianceIndicators returns 0 executions when none recorded", async () => {
    const { getPdtpComplianceIndicators } = await import("@/lib/services/prevention-pdtp")
    await loadCatalog()

    const result = await getPdtpComplianceIndicators(2026, "ws-1")

    expect(result).not.toBeNull()
    expect(result!.target).toBe(0.9)
    expect(result!.monthly).toHaveLength(12)
    // All months have planned activities (global program)
    expect(result!.monthly.some((m) => m.planned > 0)).toBe(true)
    // No executions yet
    expect(result!.monthly.every((m) => m.executed === 0)).toBe(true)
    expect(result!.annual.executed).toBe(0)
    // Month 1 (January) has programmed activities in the Excel
    expect(result!.monthly[0]!.planned).toBe(76)
  })

  it("empieza el cumplimiento en la semana de aceptación y no castiga actividades anteriores", async () => {
    const {
      createLegacyPdtpProgramForTests,
      addPdtpActivity,
      submitPdtpProgramForReview,
      approvePdtpProgramJdpr,
      signPdtpProgramLegal,
      activatePdtpProgram,
      buildPdtpExport,
      getPdtpComplianceIndicators,
      getPdtpComplianceByCategoryForScope,
      getPdtpIntegralCompliance,
      getPdtpIntegralComplianceForScope,
      getPdtpManagementReport,
      getPdtpSheetViewByProgram,
      markPdtpExecution,
    } = await import("@/lib/services/prevention-pdtp")

    const program = await createLegacyPdtpProgramForTests({
      year: 2035,
      title: "Programa aceptado a mitad de año",
      userId: "user-1",
    })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad mensual desde la aceptación",
      program: "Gestión preventiva",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 3 },
      evidenceRequirement: "Registro verificable",
      indicatorMode: "planned_vs_completed",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await prepareProgramForReview(program.id)
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ activatedAt: "2035-07-15T15:00:00.000Z" })
      .where(eq(schema.pdtpPrograms.id, program.id))

    // Simula una evidencia histórica/importada anterior a la activación. Debe
    // conservarse en el expediente, pero nunca sumar al cumplimiento exigible.
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "execution-before-midyear-activation",
      activityId: activity.id,
      worksiteId: "ws-1",
      year: 2035,
      month: 1,
      week: 3,
      executedQuantity: 1,
      status: "approved",
      evidenceText: "Evidencia histórica de enero conservada para trazabilidad",
      evidencePhotos: [],
      createdAt: now,
      updatedAt: now,
    })

    const result = await getPdtpComplianceIndicators(program.id, "ws-1")

    expect(result!.monthly.slice(0, 6).every((month) => month.planned === 0 && month.percent === null)).toBe(true)
    expect(result!.monthly.slice(6).every((month) => month.planned === 1)).toBe(true)
    // Se compara el subconjunto exacto de campos con `toEqual` estricto (no
    // `annual` completo con `toMatchObject`, que dejaría pasar cualquier
    // valor futuro sin que el test se entere): la tarea 1.4 agregó
    // `zeroActivityMonths`/`zeroActivityIds` a `annual`, ajeno a lo que este
    // caso prueba (el corte de vigencia a mitad de año), así que se
    // desestructuran solo los campos que sí importan aquí.
    const { planned, executed, percent } = result!.annual
    expect({ planned, executed, percent }).toEqual({ planned: 6, executed: 0, percent: 0 })

    const report = await getPdtpManagementReport({
      programId: program.id,
      worksiteId: "ws-1",
      scope: ["ws-1"],
    })
    expect(report!.activities).toHaveLength(1)
    expect(report!.activities[0]!.planned).toBe(6)

    await expect(getPdtpComplianceByCategoryForScope(program.id, ["ws-1"]))
      .resolves.toEqual([{ category: "Sin objetivo asignado", unassigned: true, planned: 6, executed: 0, percent: 0 }])
    await expect(getPdtpIntegralCompliance(program.id, "ws-1"))
      .resolves.toMatchObject({ ejecucion: 0, verificacion: null, cierre: null })
    await expect(getPdtpIntegralComplianceForScope(program.id, ["ws-1"]))
      .resolves.toMatchObject({ ejecucion: 0, verificacion: null, cierre: null })

    const view = await getPdtpSheetViewByProgram(program.id, "pdtp_general", "ws-1")
    expect(view!.activities[0]).toMatchObject({
      monthlyPlanned: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      effectiveMonthlyPlanned: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
      totalPlanned: 12,
      effectiveTotalPlanned: 6,
    })
    expect(view!.activities[0]!.executions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "execution-before-midyear-activation",
        evidenceText: "Evidencia histórica de enero conservada para trazabilidad",
      }),
    ]))

    const exported = await buildPdtpExport({
      programId: program.id,
      year: 2035,
      sheetCode: "pdtp_general",
      worksiteId: "ws-1",
      scope: ["ws-1"],
    })
    const januaryPlannedIndex = exported.headers.indexOf("Ene P histórico")
    const januaryExecutedIndex = exported.headers.indexOf("Ene E histórico")
    const januaryEffectivePlannedIndex = exported.headers.indexOf("Ene P exigible")
    const annualEffectivePlannedIndex = exported.headers.indexOf("Plan anual exigible")
    expect(exported.rows[0]?.[januaryPlannedIndex]).toBe(1)
    expect(exported.rows[0]?.[januaryExecutedIndex]).toBe(1)
    expect(exported.rows[0]?.[januaryEffectivePlannedIndex]).toBe(0)
    expect(exported.rows[0]?.[annualEffectivePlannedIndex]).toBe(6)

    await expect(markPdtpExecution({
      activityId: activity.id,
      worksiteId: "ws-1",
      year: 2035,
      month: 2,
      week: 3,
      executedQuantity: 1,
    }, "user-1", ["ws-1"])).rejects.toThrow(/aún no estaba activo/i)
  })

  it("getPdtpComplianceIndicators suma solo cantidades aprobadas", async () => {
    const { getPdtpComplianceIndicators, markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
    const act1 = activities[0]!
    const act2 = activities[1]!

    // La misma actividad ejecutada tres veces aporta tres al cumplimiento.
    const exec1 = await markPdtpExecution({
      activityId: act1.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 3,
      evidenceText: "Registro de la actividad 1",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    // Una segunda actividad aporta su propia cantidad al total mensual.
    const exec2 = await markPdtpExecution({
      activityId: act2.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 2,
      evidenceText: "Registro de la actividad 2",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(exec2.id, "user-approver", ["ws-1"])

    // Force a draft execution (directly insert)
    const act3 = activities[2]!
    const draftId = `${act3.id}-e-ws-1-2026-01-1`
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: draftId,
      activityId: act3.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 1,
      executedQuantity: 1,
      status: "draft",
      evidencePhotos: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const result = await getPdtpComplianceIndicators(2026, "ws-1")
    // Solo act2 (approved) cuenta; submitted y draft se mantienen como avance
    // operativo, pero no forman parte del cumplimiento formal. Desde PREV-C02
    // cada actividad aporta como máximo su plan del mes.
    expect(result!.monthly[0]!.executed).toBe(Math.min(2, await plannedInJanuary(act2.id)))
    expect(exec1.status).toBe("submitted")
  })

  it("caps overcompliance at the planned quantity per cell in the indicator (regla R3, respuesta 2.4)", async () => {
    // PRV-03: registrar exige que la semana ya haya ocurrido; el reloj se
    // fija en la semana 1 de enero del año del programa, la celda que registra.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2029-01-02T15:00:00.000Z") })
    try {
    const {
      createLegacyPdtpProgramForTests, addPdtpActivity, submitPdtpProgramForReview, approvePdtpProgramJdpr,
      signPdtpProgramLegal, activatePdtpProgram, markPdtpExecution, approvePdtpExecution,
      getPdtpComplianceIndicators,
    } = await import("@/lib/services/prevention-pdtp")

    const program = await createLegacyPdtpProgramForTests({ year: 2029, title: "Programa con sobrecumplimiento", userId: "user-1" })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad con meta baja y ejecución real mayor",
      program: "Guía de ejecución",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      evidenceRequirement: "Registro verificable",
      indicatorMode: "planned_vs_completed",
      sheetCodes: [],
    }, "user-1")

    await prepareProgramForReview(program.id)
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")

    // La meta de la celda (mes 1, sem 1) es 1, pero se ejecutan 3 unidades reales.
    const execution = await markPdtpExecution({
      activityId: activity.id, worksiteId: "ws-1", year: 2029, month: 1, week: 1, executedQuantity: 3,
      evidenceText: "Registro verificable de la ejecución", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(execution.id, "user-approver", ["ws-1"])

    const result = await getPdtpComplianceIndicators(program.id, "ws-1")
    // Techo (R3): la celda aporta min(3,1)=1 al indicador, no 3; el mes no
    // supera el 100 %.
    expect(result!.monthly[0]).toMatchObject({ planned: 1, executed: 1, percent: 1 })
    // Anual: 12 celdas de 1; solo la primera tiene ejecución, capada a 1.
    expect(result!.annual).toMatchObject({ planned: 12, executed: 1, percent: 0.08 })
    // El dato crudo permanece intacto en pdtpExecutions (el techo es solo del indicador).
    const [raw] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, execution.id))
    expect(raw!.executedQuantity).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it("coverage activities are all-or-nothing per month (R1/R2, respuesta 2.2)", async () => {
    // PRV-03: registrar exige que la semana ya haya ocurrido; el reloj se
    // fija en la semana 1 de enero del año del programa, la celda que registra.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2031-01-02T15:00:00.000Z") })
    try {
    const {
      createLegacyPdtpProgramForTests, addPdtpActivity, submitPdtpProgramForReview, approvePdtpProgramJdpr,
      signPdtpProgramLegal, activatePdtpProgram, markPdtpExecution, approvePdtpExecution,
      getPdtpComplianceIndicators,
    } = await import("@/lib/services/prevention-pdtp")

    // Este test nació apoyándose en un padrón INFERIDO de la dotación activa de
    // la faena (4 activos + 1 inactivo que no contaba), según la respuesta 1 del
    // cuestionario 2026-07: "meta de cobertura = trabajadores esperados de la
    // faena". Esa inferencia se retiró de `compliance.ts`: era correcta para las
    // actividades cuyo sujeto ES la dotación (N°17, 18, 23), pero fabricaba un
    // denominador para las que no —el sujeto de la N°24 son los extintores y el
    // de la N°50 los expuestos, un subconjunto—, dando 0 % permanente sin que
    // nada fallara. Ahora el padrón se declara, y lo que este test cubre sigue
    // siendo lo suyo: la regla de todo-o-nada por mes.
    //
    // La dotación se siembra igual, precisamente para probar que YA NO se usa.
    const now0 = new Date().toISOString()
    await inMemoryDb.insert(schema.workers).values(
      [1, 2, 3, 4].map((i) => ({ id: `wk-cov-${i}`, rut: `9.000.00${i}-0`, firstName: `T${i}`, lastName: "Cobertura", position: "Operador", worksiteId: "ws-1", isActive: true, createdAt: now0 }))
        .concat([{ id: "wk-cov-inactivo", rut: "9.000.009-9", firstName: "Ex", lastName: "Trabajador", position: "Operador", worksiteId: "ws-1", isActive: false, createdAt: now0 }]),
    )

    const program = await createLegacyPdtpProgramForTests({ year: 2031, title: "Programa cobertura", userId: "user-1" })
    const mkCoverage = (order: number, name: string) => addPdtpActivity({
      programId: program.id, activity: name,
      program: "Guía", responsibleSlugs: ["prf"], responsibleDisplay: "Prevencionista",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 3, weekOfMonth: 1 },
      evidenceRequirement: "Registro", indicatorMode: "coverage", sheetCodes: [],
    }, "user-1")
    const actUnder = await mkCoverage(1, "Cobertura incompleta")
    const actFull = await mkCoverage(2, "Cobertura completa")

    await prepareProgramForReview(program.id)
    // prepareProgramForReview homogeniza indicatorMode a "closed_on_time"; estas
    // dos actividades son de cobertura, se restablece antes de firmar el programa.
    await inMemoryDb.update(schema.pdtpActivities).set({ indicatorMode: "coverage" })
      .where(inArray(schema.pdtpActivities.id, [actUnder.id, actFull.id]))
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")

    // Padrón declarado = 4 por actividad, distinto del plannedQuantity=3 para que
    // se vea que el umbral es el padrón y no lo planificado.
    const { setPdtpActivityWorksiteParams } = await import("@/lib/services/pdtp/worksites")
    await setPdtpActivityWorksiteParams(actUnder.id, "ws-1", { expectedSubjectCount: 4 }, "user-1")
    await setPdtpActivityWorksiteParams(actFull.id, "ws-1", { expectedSubjectCount: 4 }, "user-1")

    // actUnder cubre 3 (<4) → no acredita nada (todo o nada).
    const e1 = await markPdtpExecution({ activityId: actUnder.id, worksiteId: "ws-1", year: 2031, month: 1, week: 1, executedQuantity: 3, evidenceText: "Registro de cobertura incompleta", evidenceUrl: GENERIC_EVIDENCE_URL }, "user-1", ["ws-1"])
    await approvePdtpExecution(e1.id, "user-approver", ["ws-1"])
    // actFull cubre 4 (=4) → acredita completo.
    const e2 = await markPdtpExecution({ activityId: actFull.id, worksiteId: "ws-1", year: 2031, month: 1, week: 1, executedQuantity: 4, evidenceText: "Registro de cobertura completa", evidenceUrl: GENERIC_EVIDENCE_URL }, "user-1", ["ws-1"])
    await approvePdtpExecution(e2.id, "user-approver", ["ws-1"])

    const result = await getPdtpComplianceIndicators(program.id, "ws-1")
    // Mes 1: padrón = 4 por actividad; denominador = 4 + 4 = 8;
    // ejecutado = 0 (incompleta) + 4 (completa) = 4.
    expect(result!.monthly[0]).toMatchObject({ planned: 8, executed: 4, percent: 0.5 })
    } finally {
      vi.useRealTimers()
    }
  })

  // PRV-11 (auditoría 2026-09-28): corregir el padrón con el programa vigente
  // rige desde el mes del cambio; los meses anteriores conservan el suyo.
  it("un cambio del padrón en septiembre no reescribe el cumplimiento de enero", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2032-01-02T15:00:00.000Z") })
    try {
      const {
        createLegacyPdtpProgramForTests, addPdtpActivity, submitPdtpProgramForReview, approvePdtpProgramJdpr,
        signPdtpProgramLegal, activatePdtpProgram, markPdtpExecution, approvePdtpExecution,
        getPdtpComplianceIndicators,
      } = await import("@/lib/services/prevention-pdtp")
      const program = await createLegacyPdtpProgramForTests({ year: 2032, title: "Programa padrón", userId: "user-1" })
      const activity = await addPdtpActivity({
        programId: program.id, activity: "Cobertura con padrón que cambia",
        program: "Guía", responsibleSlugs: ["prf"], responsibleDisplay: "Prevencionista",
        scheduleMode: "scheduled",
        recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 3, weekOfMonth: 1 },
        evidenceRequirement: "Registro", indicatorMode: "coverage", sheetCodes: [],
      }, "user-1")
      await prepareProgramForReview(program.id)
      await inMemoryDb.update(schema.pdtpActivities).set({ indicatorMode: "coverage" }).where(eq(schema.pdtpActivities.id, activity.id))
      await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true }).where(eq(schema.pdtpPrograms.id, program.id))
      await submitPdtpProgramForReview(program.id, "user-1")
      await approvePdtpProgramJdpr(program.id, "user-jdpr")
      await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
      await activatePdtpProgram(program.id, "user-jdpr")

      const { setPdtpActivityWorksiteParams } = await import("@/lib/services/pdtp/worksites")
      await setPdtpActivityWorksiteParams(activity.id, "ws-1", { expectedSubjectCount: 4 }, "user-1")
      const enero = await markPdtpExecution({ activityId: activity.id, worksiteId: "ws-1", year: 2032, month: 1, week: 1, executedQuantity: 4, evidenceText: "Cobertura completa de enero", evidenceUrl: GENERIC_EVIDENCE_URL }, "user-1", ["ws-1"])
      await approvePdtpExecution(enero.id, "user-approver", ["ws-1"])
      expect((await getPdtpComplianceIndicators(program.id, "ws-1"))!.monthly[0]).toMatchObject({ planned: 4, executed: 4 })

      vi.setSystemTime(new Date("2032-09-10T15:00:00.000Z"))
      await setPdtpActivityWorksiteParams(activity.id, "ws-1", { expectedSubjectCount: 6 }, "user-1")

      const after = await getPdtpComplianceIndicators(program.id, "ws-1")
      expect(after!.monthly[0]).toMatchObject({ planned: 4, executed: 4 }) // enero conserva su padrón
      expect(after!.monthly[8]).toMatchObject({ planned: 6 }) // septiembre, el nuevo
    } finally {
      vi.useRealTimers()
    }
  })

  it("getPdtpComplianceIndicatorsForScope aggregates approved executions across authorized worksites instead of returning 0 without a faena (UX-01)", async () => {
    const { getPdtpComplianceIndicators, getPdtpComplianceIndicatorsForScope, markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })

    // Dos actividades con plan en enero: desde PREV-C02 lo ejecutado sin plan
    // en el mes no aporta, así que el agregado se mide sobre actividades que
    // sí tenían algo que cumplir.
    const januaryPlanned = await inMemoryDb.selectDistinct({ activityId: schema.pdtpActivitySchedule.activityId })
      .from(schema.pdtpActivitySchedule).where(eq(schema.pdtpActivitySchedule.month, 1))
    const plannedIds = new Set(januaryPlanned.map((row) => row.activityId))
    const activities = (await inMemoryDb.select().from(schema.pdtpActivities)).filter((activity) => plannedIds.has(activity.id))
    const act1 = activities[0]!
    const act2 = activities[1]!

    const exec1 = await markPdtpExecution({
      activityId: act1.id, worksiteId: "ws-1", year: 2026, month: 1, week: 1, executedQuantity: 3,
      evidenceText: "Registro de la actividad 1 en Faena A", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(exec1.id, "user-approver", ["ws-1"])
    await seedPdtpEvidenceUpload(inMemoryDb, { path: GENERIC_EVIDENCE_URL_WS2, worksiteId: "ws-2", userId: "user-1" })
    const exec2 = await markPdtpExecution({
      activityId: act2.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1, executedQuantity: 2,
      evidenceText: "Registro de la actividad 2 en Faena B", evidenceUrl: GENERIC_EVIDENCE_URL_WS2,
    }, "user-1", ["ws-2"])
    await approvePdtpExecution(exec2.id, "user-approver", ["ws-2"])

    // Sin faena, executed queda estructuralmente en 0 aunque haya avance real.
    const unscoped = await getPdtpComplianceIndicators(2026)
    expect(unscoped!.annual.executed).toBe(0)

    // El scope agrega entre faenas. Cada actividad aporta como máximo su plan
    // del mes en su faena (PREV-C02).
    const expected = Math.min(3, await plannedInJanuary(act1.id)) + Math.min(2, await plannedInJanuary(act2.id))
    expect(expected).toBeGreaterThan(0)
    const scoped = await getPdtpComplianceIndicatorsForScope(2026, ["ws-1", "ws-2"])
    expect(scoped).not.toBeNull()
    expect(scoped!.worksiteCount).toBe(2)
    expect(scoped!.monthly[0]!.executed).toBe(expected)
    expect(scoped!.annual.executed).toBe(expected)
    // El planificado se cuenta una vez por faena agregada, no una vez global.
    const single = await getPdtpComplianceIndicators(2026, "ws-1")
    expect(scoped!.annual.planned).toBe(single!.annual.planned * 2)

    // Falla cerrado: sin faenas explícitas no hay agregado.
    expect(await getPdtpComplianceIndicatorsForScope(2026, [])).toBeNull()

    // El desglose por faena viaja junto al agregado: el tablero necesita las dos
    // cosas y antes recalculaba el indicador una vez por faena en un segundo
    // round-trip, además de mostrar 0 % al no elegir faena.
    expect(scoped!.perWorksite.map((entry) => entry.worksiteId)).toEqual(["ws-1", "ws-2"])
    expect(scoped!.perWorksite[0]!.indicators!.annual.executed).toBe(Math.min(3, await plannedInJanuary(act1.id)))
    expect(scoped!.perWorksite[1]!.indicators!.annual.executed).toBe(Math.min(2, await plannedInJanuary(act2.id)))
  })

  it("aplica la regla de dotación CPHS (<25 excluye la N°11) y el cumplimiento respeta la exclusión (R4)", async () => {
    const { syncPdtpCphsHeadcountExclusion, getPdtpComplianceIndicators } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })

    // 10 trabajadores activos en ws-1 (<25 → CPHS no aplica).
    for (let i = 0; i < 10; i++) {
      await inMemoryDb.insert(schema.workers).values({
        id: `w-${i}`, firstName: "Trab", lastName: `${i}`, worksiteId: "ws-1", isActive: true, createdAt: new Date().toISOString(),
      })
    }

    const result = await syncPdtpCphsHeadcountExclusion(program.id, "ws-1", "user-1")
    expect(result.headcount).toBe(10)
    expect(result.cphsApplies).toBe(false)
    // D5 (diseño 2026-08-12): sólo queda la N°11 ("constituir el comité"). Las
    // N°12/13/14 —cursos, reunión mensual y plan de trabajo del comité— pasaron
    // al programa propio del CPHS, así que ya no son del PDTP y no se excluyen
    // desde acá.
    expect(result.changed).toBe(1)
    const exclusions = await inMemoryDb.select().from(schema.pdtpActivityWorksiteExclusions)
      .where(eq(schema.pdtpActivityWorksiteExclusions.worksiteId, "ws-1"))
    expect(exclusions).toHaveLength(1)
    const [excludedActivity] = await inMemoryDb.select({ n: schema.pdtpActivities.n })
      .from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, exclusions[0]!.activityId))
    expect(excludedActivity!.n).toBe(11)

    // La N°11 es `on_demand`: su denominador son los casos reales, no un plan
    // numérico. Excluirla no mueve el planificado — antes sí lo movía porque la
    // N°13 (reunión mensual, 12 u/año) entraba en el mismo grupo.
    const excluded = await getPdtpComplianceIndicators(program.id, "ws-1")
    const full = await getPdtpComplianceIndicators(program.id, "ws-2")
    expect(excluded!.annual.planned).toBe(full!.annual.planned)
  })

  /**
   * La regla R4 estaba implementada, documentada y probada por faena, pero
   * ninguna pantalla ni acción la llamaba: `syncPdtpCphsHeadcountExclusion`
   * sólo tenía como llamador al test de arriba. Por eso la matriz de
   * aplicabilidad del programa 2026 llegó a producción con CERO exclusiones y
   * las actividades del Comité Paritario contaban en faenas que no alcanzan la
   * dotación que lo exige (DS 44: más de 25 trabajadores propios).
   *
   * Este caso fija el barrido a nivel de programa —lo que la UI necesita para
   * ofrecerlo en un control— y su condición de borde: es idempotente, y vuelve
   * a incluir la actividad si la faena cruza el umbral hacia arriba.
   */
  it("barre la regla de dotación CPHS sobre todas las faenas del programa, y es idempotente (R4)", async () => {
    const { syncPdtpCphsHeadcountExclusionsForProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await inMemoryDb.insert(schema.worksites).values([
      { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
      { id: "ws-3", name: "Faena C", code: "FC", isActive: true },
    ])
    // Sin faenas declaradas ni alcance corporativo no hay nada que barrer, y
    // eso es correcto (PDTP-003): el barrido no puede inventar el alcance que
    // el programa no declaró.
    expect((await syncPdtpCphsHeadcountExclusionsForProgram(program.id, "user-1", "all")).evaluated).toBe(0)
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))

    const seedWorkers = async (worksiteId: string, count: number) => {
      if (count === 0) return
      await inMemoryDb.insert(schema.workers).values(
        Array.from({ length: count }, (_, i) => ({
          id: `w-${worksiteId}-${i}`, firstName: "Trab", lastName: `${i}`,
          worksiteId, isActive: true, createdAt: new Date().toISOString(),
        })),
      )
    }
    // ws-1: 41 (supera 25 → el comité aplica). ws-2: 20 y ws-3: 3 → no aplica.
    await seedWorkers("ws-1", 41)
    await seedWorkers("ws-2", 20)
    await seedWorkers("ws-3", 3)

    const first = await syncPdtpCphsHeadcountExclusionsForProgram(program.id, "user-1", "all")
    expect(first.evaluated).toBe(3)
    expect(first.changed).toBe(2)
    expect(first.perWorksite.find((row) => row.worksiteId === "ws-1")!.cphsApplies).toBe(true)

    const exclusions = await inMemoryDb.select().from(schema.pdtpActivityWorksiteExclusions)
    expect(exclusions.map((row) => row.worksiteId).sort()).toEqual(["ws-2", "ws-3"])

    // Idempotente: correrlo de nuevo no reescribe nada ni duplica bitácora.
    const second = await syncPdtpCphsHeadcountExclusionsForProgram(program.id, "user-1", "all")
    expect(second.changed).toBe(0)
    expect(await inMemoryDb.select().from(schema.pdtpActivityWorksiteExclusions)).toHaveLength(2)

    // Si la faena crece y cruza el umbral, la actividad vuelve a incluirse: la
    // regla es reversible, no una baja definitiva.
    await seedWorkers("ws-2-grow", 0)
    await inMemoryDb.insert(schema.workers).values(
      Array.from({ length: 10 }, (_, i) => ({
        id: `w-ws-2-grow-${i}`, firstName: "Trab", lastName: `g${i}`,
        worksiteId: "ws-2", isActive: true, createdAt: new Date().toISOString(),
      })),
    )
    const third = await syncPdtpCphsHeadcountExclusionsForProgram(program.id, "user-1", "all")
    expect(third.changed).toBe(1)
    expect((await inMemoryDb.select().from(schema.pdtpActivityWorksiteExclusions)).map((row) => row.worksiteId)).toEqual(["ws-3"])
  })

  /**
   * PDTP-003 (auditoría 2026-09-14) — Un programa sin faenas declaradas se
   * aplicaba a todas. `resolvePdtpActiveProgramForEvent` trataba
   * `members.length === 0` como "cualquier faena", así que un programa creado
   * y activado antes de asignarle faenas absorbía las acreditaciones de toda
   * la organización. Podía ser deliberado —un programa corporativo— pero era
   * indistinguible de uno mal configurado, y nada obligaba a decirlo.
   */
  it("no envía a revisión un programa que no declara faenas ni declara que aplica a todas", async () => {
    const { getPdtpSubmitReviewBlockers, submitPdtpProgramForReview } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await prepareProgramForReview(program.id)
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: false }).where(eq(schema.pdtpPrograms.id, program.id))

    expect(await getPdtpSubmitReviewBlockers(program.id)).toEqual([expect.stringMatching(/en qué faenas se aplica/)])
    await expect(submitPdtpProgramForReview(program.id, "user-1")).rejects.toThrow(/en qué faenas se aplica/)
    const [after] = await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id))
    expect(after?.status).toBe("draft")
  })

  it("no activa un programa sin faenas que ya estaba firmado de antes, y dice cómo seguir", async () => {
    const { submitPdtpProgramForReview, approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const programId = program.id
    // Hoy el envío lo impide; se quita el alcance después de firmar para
    // reproducir los que se enviaron antes de esa regla.
    await prepareProgramForReview(programId)
    await submitPdtpProgramForReview(programId, "user-1")
    await approvePdtpProgramJdpr(programId, "user-jdpr")
    await signPdtpProgramLegal(programId, "user-legal", LEGAL_DECLARATION)
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: false })
      .where(eq(schema.pdtpPrograms.id, programId))

    await expect(activatePdtpProgram(programId, "user-jdpr")).rejects.toThrow(/alcance corporativo/i)
  })

  it("declarar faenas apaga el alcance corporativo: las dos cosas juntas se contradicen", async () => {
    const { setPdtpProgramWorksites } = await import("@/lib/services/pdtp/worksites")
    const { program } = await loadCatalog()
    await setPdtpProgramWorksites(program.id, [], "user-1", "all", true)
    await setPdtpProgramWorksites(program.id, ["ws-1"], "user-1", "all")
    const [after] = await inMemoryDb.select().from(schema.pdtpPrograms)
      .where(eq(schema.pdtpPrograms.id, program.id))
    expect(after?.appliesToAllWorksites).toBe(false)
  })

  it("program lifecycle freezes a digest and segregates draft → review → active", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram, getActivePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const programId = program.id

    // Cannot activate without both approvals
    await expect(activatePdtpProgram(programId, "user-jdpr")).rejects.toThrow(/revisión/i)

    const submitted = await submitForReview(programId)
    expect(submitted.status).toBe("in_review")
    expect(submitted.approvedByJdprUserId).toBeNull()
    const reviewed = await approvePdtpProgramJdpr(programId, "user-jdpr")
    expect(reviewed.status).toBe("in_review")
    expect(reviewed.contentDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(reviewed.reviewSnapshotJson).toBeTruthy()
    // Cannot activate with only JDPR approval
    await expect(activatePdtpProgram(programId, "user-jdpr")).rejects.toThrow(/legal/i)

    await expect(signPdtpProgramLegal(programId, "user-jdpr", LEGAL_DECLARATION)).rejects.toThrow(/distintas/i)
    await signPdtpProgramLegal(programId, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(programId, "user-jdpr")

    const active = await getActivePdtpProgram(2026)
    expect(active?.id).toBe(programId)
    expect(active?.status).toBe("active")
    expect(active?.approvedByJdprUserId).toBe("user-jdpr")
    expect(active?.approvedByLegalUserId).toBe("user-legal")
    expect(active?.activatedByUserId).toBe("user-jdpr")
    expect(active?.activatedAt).toBeTruthy()
  })

  it("blocks review while an imported schedule classification remains unresolved", async () => {
    await seedMissingPublishedMipers(inMemoryDb) // PRG-01: cada faena necesita su MIPER vigente
    const { addPdtpActivity, createLegacyPdtpProgramForTests, submitPdtpProgramForReview, updatePdtpActivity } =
      await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2032, title: "Programa con clasificación pendiente", userId: "user-1" })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Evaluar una condición preventiva heredada",
      program: "Guía por confirmar",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "on_demand",
      scheduleClassificationStatus: "needs_review",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    // Mecanismo clasificado a mano: esta prueba fija los bloqueadores de
    // calendario y SLA, no los de la compuerta 81/81 (`assertPdtpFulfillmentCoverage`).
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "constancia", evidenceRequirement: "Registro verificable" })
      .where(eq(schema.pdtpActivities.id, activity.id))

    await expect(submitPdtpProgramForReview(program.id, "user-1")).rejects.toThrow(/requiere confirmar cuándo/i)
    // El mismo motivo tiene que poder consultarse ANTES de pulsar el botón,
    // para que la tarjeta de estado lo muestre en vez de dejar que el envío
    // falle.
    const { getPdtpSubmitReviewBlockers } = await import("@/lib/services/prevention-pdtp")
    // La consulta previa lista TODOS los motivos, no sólo el primero que
    // haría fallar el envío: esa actividad incumple dos reglas a la vez.
    const blockers = await getPdtpSubmitReviewBlockers(program.id)
    expect(blockers).toHaveLength(2)
    expect(blockers[0]).toMatch(/requiere confirmar cuándo/i)
    expect(blockers[1]).toMatch(/necesita plazo, evidencia/i)

    await updatePdtpActivity({
      activityId: activity.id,
      scheduleMode: "triggered",
      scheduleClassificationStatus: "confirmed",
      triggerType: "desviacion_critica",
      triggerDescription: "Cuando se detecta una desviación crítica",
      dueDays: 2,
      evidenceRequirement: "Registro de la desviación y cierre verificable",
      indicatorMode: "closed_on_time",
    }, "user-1")
    expect(await getPdtpSubmitReviewBlockers(program.id)).toEqual([])
    await expect(submitPdtpProgramForReview(program.id, "user-1")).resolves.toMatchObject({ status: "in_review" })
  })

  it("does not block review on a retired activity with an unresolved classification", async () => {
    await seedMissingPublishedMipers(inMemoryDb) // PRG-01: cada faena necesita su MIPER vigente
    // Hallazgo real (2026-09-02): las N°12, 14 y 21 quedaron retiradas por G12
    // con `schedule_classification_status = 'needs_review'` sin resolver — se
    // retiraron antes de que ese dato importara — y bloqueaban el envío del
    // programa para siempre, porque nadie vuelve a tocar una actividad ya
    // retirada. Una actividad activa sana debe bastar para enviar a revisión.
    const { addPdtpActivity, createLegacyPdtpProgramForTests, retirePdtpActivity, submitPdtpProgramForReview } =
      await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2033, title: "Programa con retirada pendiente", userId: "user-1" })
    const retired = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad que se va a retirar",
      program: "Guía por confirmar",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "on_demand",
      scheduleClassificationStatus: "needs_review",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await retirePdtpActivity({
      activityId: retired.id,
      reason: "Duplica otra actividad del programa.",
      effectiveFrom: "2033-01-01",
    }, "user-1")
    const active = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad activa y completa",
      program: "Guía confirmada",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "scheduled",
      scheduleClassificationStatus: "confirmed",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    // `mechanism` no está en el whitelist de `updatePdtpActivity` — sólo lo
    // escribe el script de clasificación (ver `apply-pdtp-2026-mechanisms.ts`),
    // igual que en producción.
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "constancia", evidenceRequirement: "Registro verificable" })
      .where(eq(schema.pdtpActivities.id, active.id))

    const { getPdtpSubmitReviewBlockers } = await import("@/lib/services/prevention-pdtp")
    expect(await getPdtpSubmitReviewBlockers(program.id)).toEqual([])
    await expect(submitPdtpProgramForReview(program.id, "user-1")).resolves.toMatchObject({ status: "in_review" })
  })

  it("rejects self-approval by the elaborator", async () => {
    const { approvePdtpProgramJdpr } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await submitForReview(program.id)
    await expect(approvePdtpProgramJdpr(program.id, "user-1")).rejects.toThrow(/elaboró/i)
  })

  // PREV-M05: el paso JDPR sólo excluía al elaborador. Un prevencionista que no
  // creó el programa podía editarlo, enviarlo a revisión y aprobarlo él mismo.
  it("rejects JDPR approval by whoever submitted the program for review", async () => {
    const { approvePdtpProgramJdpr, submitPdtpProgramForReview } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await prepareProgramForReview(program.id)
    await submitPdtpProgramForReview(program.id, "user-jdpr-2")

    await expect(approvePdtpProgramJdpr(program.id, "user-jdpr-2")).rejects.toThrow(/envió el programa a revisión/i)
    await expect(approvePdtpProgramJdpr(program.id, "user-jdpr")).resolves.toMatchObject({ approvedByJdprUserId: "user-jdpr" })
  })

  it("treats an identical lifecycle retry as idempotent", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    const firstSubmission = await submitForReview(program.id)
    const retriedSubmission = await submitForReview(program.id)
    expect(retriedSubmission.contentDigest).toBe(firstSubmission.contentDigest)
    const firstReview = await approvePdtpProgramJdpr(program.id, "user-jdpr")
    const retriedReview = await approvePdtpProgramJdpr(program.id, "user-jdpr")
    expect(retriedReview.contentDigest).toBe(firstReview.contentDigest)
    await expect(approvePdtpProgramJdpr(program.id, "user-jdpr-2")).rejects.toThrow(/ya fue resuelto/i)

    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")
    await activatePdtpProgram(program.id, "user-jdpr")

    const lifecycleEntries = await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(lifecycleEntries.filter((entry) => entry.section === "lifecycle" || entry.section.startsWith("approval:"))).toHaveLength(4)
  })

  it("rejects stale signatures when signed content changes outside the service guards", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await inMemoryDb.update(schema.pdtpPrograms).set({ title: "Contenido alterado" }).where(eq(schema.pdtpPrograms.id, program.id))
    await expect(signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)).rejects.toThrow(/contenido cambió/i)
  })

  it("renombrar el paso legal después de enviar a revisión no cambia la huella ni invalida la firma (PRG-02)", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal } = await import("@/lib/services/prevention-pdtp")
    const { computePdtpProgramContentDigestForStoredVersion, LEGAL_STEP_LABEL, LEGACY_LEGAL_STEP_LABEL } = await import("@/lib/services/pdtp/content-digest")
    const { displayApprovalStepLabel } = await import("@/lib/prevention/pdtp/approval-step-label")
    const { getPdtpApprovalProgress } = await import("@/lib/services/pdtp/approval-flow")
    expect(displayApprovalStepLabel({ code: "legal", label: LEGACY_LEGAL_STEP_LABEL })).toBe(LEGAL_STEP_LABEL)
    const { program } = await loadCatalog()
    await prepareProgramForReview(program.id)
    // Estado previo a la migración 0417: el paso legal con su etiqueta anterior.
    await inMemoryDb.update(schema.pdtpApprovalSteps).set({ label: LEGACY_LEGAL_STEP_LABEL })
      .where(and(eq(schema.pdtpApprovalSteps.programId, program.id), eq(schema.pdtpApprovalSteps.code, "legal")))
    const { submitPdtpProgramForReview } = await import("@/lib/services/prevention-pdtp")
    const submitted = await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")

    // La migración renombra la fila.
    await inMemoryDb.update(schema.pdtpApprovalSteps).set({ label: LEGAL_STEP_LABEL })
      .where(and(eq(schema.pdtpApprovalSteps.programId, program.id), eq(schema.pdtpApprovalSteps.code, "legal")))
    const { digest } = await computePdtpProgramContentDigestForStoredVersion(program.id)
    expect(digest).toBe(submitted.contentDigest)

    await expect(signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)).resolves.toBeTruthy()
    const progress = await getPdtpApprovalProgress(program.id)
    expect(progress.find((step) => step.code === "legal")?.label).toBe(LEGAL_STEP_LABEL)
  })

  it("la declaración del representante legal se recompone en el servidor con la razón social (PRG-02)", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal } = await import("@/lib/services/prevention-pdtp")
    const { getCompanyProfile } = await import("@/lib/services/system-settings")
    const { legalRepresentativeStatement } = await import("@/lib/prevention/pdtp/legal-representative")
    const { program } = await loadCatalog()
    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", {
      actingAs: "representante_legal",
      actingAsStatement: "Texto armado por el cliente que no es el de la casilla",
    })
    const [decision] = await inMemoryDb.select().from(schema.pdtpApprovalDecisions)
      .where(and(eq(schema.pdtpApprovalDecisions.programId, program.id), eq(schema.pdtpApprovalDecisions.stepCode, "legal")))
    expect(decision?.actingAsStatement).toBe(legalRepresentativeStatement((await getCompanyProfile()).name))
  })

  it("allows only one concurrent JDPR transition", async () => {
    const { approvePdtpProgramJdpr } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await submitForReview(program.id)
    const results = await Promise.allSettled([
      approvePdtpProgramJdpr(program.id, "user-jdpr"),
      approvePdtpProgramJdpr(program.id, "user-jdpr-2"),
    ])
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1)
  })

  it("runs an ordered configurable approval flow without hardcoded JDPR or Legal steps", async () => {
    const {
      activatePdtpProgram,
      decidePdtpApprovalStep,
      getPdtpApprovalProgress,
      listPdtpApprovalDecisions,
      replacePdtpApprovalSteps,
    } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await replacePdtpApprovalSteps(program.id, [
      {
        code: "revision_tecnica",
        label: "Revisión técnica",
        requiredPermission: "prevention:pdtp:approve",
        segregationRules: ["not_elaborator"],
      },
      {
        code: "validacion_operacional",
        label: "Validación operacional",
        requiredPermission: "prevention:pdtp:program:manage",
        segregationRules: ["different_from_previous"],
      },
      {
        code: "aprobacion_final",
        label: "Aprobación final",
        requiredPermission: "prevention:pdtp:sign_legal",
        segregationRules: ["different_from_step:revision_tecnica"],
      },
    ], "user-1")

    const submitted = await submitForReview(program.id)
    expect(submitted.contentDigest).toMatch(/^[a-f0-9]{64}$/)
    const progress = await getPdtpApprovalProgress(program.id)
    expect(progress.map((step) => step.code)).toEqual(["revision_tecnica", "validacion_operacional", "aprobacion_final"])
    await expect(replacePdtpApprovalSteps(program.id, [{
      code: "otro",
      label: "Otro paso",
      requiredPermission: "prevention:pdtp:approve",
    }], "user-1")).rejects.toThrow(/bloqueado/i)
    await expect(decidePdtpApprovalStep({
      programId: program.id, stepCode: "validacion_operacional", userId: "user-jdpr-2", decision: "approved",
    })).rejects.toThrow(/Primero debe aprobarse/i)
    await expect(decidePdtpApprovalStep({
      programId: program.id, stepCode: "revision_tecnica", userId: "user-1", decision: "approved",
    })).rejects.toThrow(/elaboró/i)

    const technical = await decidePdtpApprovalStep({
      programId: program.id, stepCode: "revision_tecnica", userId: "user-jdpr", decision: "approved",
    })
    const technicalRetry = await decidePdtpApprovalStep({
      programId: program.id, stepCode: "revision_tecnica", userId: "user-jdpr", decision: "approved",
    })
    expect(technicalRetry.decision.id).toBe(technical.decision.id)
    await expect(decidePdtpApprovalStep({
      programId: program.id, stepCode: "validacion_operacional", userId: "user-jdpr", decision: "approved",
    })).rejects.toThrow(/personas distintas/i)
    await decidePdtpApprovalStep({
      programId: program.id, stepCode: "validacion_operacional", userId: "user-jdpr-2", decision: "approved",
    })
    await expect(activatePdtpProgram(program.id, "user-jdpr")).rejects.toThrow(/Aprobación final/i)
    await decidePdtpApprovalStep({
      programId: program.id, stepCode: "aprobacion_final", userId: "user-legal", decision: "approved",
    })
    const activated = await activatePdtpProgram(program.id, "user-jdpr")
    expect(activated.status).toBe("active")
    expect(activated.approvedByJdprUserId).toBeNull()
    expect(activated.approvedByLegalUserId).toBeNull()

    const decisions = await listPdtpApprovalDecisions(program.id, activated.contentVersion)
    expect(decisions).toHaveLength(3)
    expect(decisions.every((decision) => decision.contentDigest === activated.contentDigest)).toBe(true)
    expect(decisions.map((decision) => decision.stepLabel)).toEqual(["Revisión técnica", "Validación operacional", "Aprobación final"])
  })

  it("activates a template configured with a single approval step", async () => {
    const {
      activatePdtpProgram,
      decidePdtpApprovalStep,
      listPdtpApprovalDecisions,
      replacePdtpApprovalSteps,
    } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await replacePdtpApprovalSteps(program.id, [{
      code: "aprobacion_unica",
      label: "Aprobación única",
      requiredPermission: "prevention:pdtp:approve",
      segregationRules: ["not_elaborator"],
    }], "user-1")

    await submitForReview(program.id)
    await decidePdtpApprovalStep({
      programId: program.id,
      stepCode: "aprobacion_unica",
      userId: "user-jdpr",
      decision: "approved",
    })
    const activated = await activatePdtpProgram(program.id, "user-jdpr")

    expect(activated.status).toBe("active")
    expect(await listPdtpApprovalDecisions(program.id, activated.contentVersion)).toHaveLength(1)
  })

  it("blocks every signed-content mutation surface once review starts", async () => {
    const {
      approvePdtpProgramJdpr,
      deletePdtpProgram,
      updatePdtpActivity,
      updatePdtpProgram,
    } = await import("@/lib/services/prevention-pdtp")
    const { linkPdtpActivitySource } = await import("@/lib/services/prevention-risk-legal")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
      .limit(1)

    const access = {
      userId: "user-1",
      scope: { mode: "some" as const, ids: ["ws-1"] },
      permissions: ["prevention:pdtp:program:manage"],
    }
    // `sourceType: "audit"` exige una corrida real del motor de inspecciones cuya
    // plantilla sea de tipo `audit` (DS 44 art. 22 n°4): `linkPdtpActivitySource`
    // resuelve la fuente y verifica pertenencia a la faena, así que un id suelto
    // ya no basta.
    await inMemoryDb.insert(schema.preventionInspectionTemplates).values({
      id: "tpl-auditoria-interna", code: "AUD-INT", versionLabel: "01",
      name: "Auditoría interna del SGSST", kind: "audit",
      definitionSnapshot: {},
      // El CHECK exige exactamente 64 caracteres (SHA-256 en hexadecimal).
      contentHash: "a".repeat(64),
      // `draft` es el estado por defecto y basta: la consulta de `linkPdtpActivitySource`
      // filtra por `kind = 'audit'`, no por el estado de la plantilla.
      authorUserId: "user-1",
    })
    await inMemoryDb.insert(schema.preventionInspectionRuns).values({
      id: "auditoria-interna-1", code: "AUD-2026-0001",
      templateId: "tpl-auditoria-interna", worksiteId: "ws-1", status: "planned",
      createdByUserId: "user-1",
    })
    await linkPdtpActivitySource({
      activityId: activity!.id,
      worksiteId: "ws-1",
      sourceType: "audit",
      sourceId: "auditoria-interna-1",
      justification: "Auditoría preventiva definida para la faena.",
    }, access)

    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")

    await expect(updatePdtpProgram(program.id, { title: "Cambio posterior" }, "user-1")).rejects.toThrow(/bloqueado/i)
    await expect(updatePdtpActivity({ activityId: activity!.id, activity: "Cambio posterior" }, "user-1")).rejects.toThrow(/bloqueado/i)
    await expect(linkPdtpActivitySource({
      activityId: activity!.id,
      worksiteId: "ws-1",
      sourceType: "audit",
      sourceId: "auditoria-interna-2",
      justification: "Cambio posterior al inicio de la revisión.",
    }, access)).rejects.toThrow(/bloqueado/i)
    await expect(deletePdtpProgram(program.id)).rejects.toThrow(/bloqueado/i)
  })

  it("rejects, reopens as a new content version and archives with an audited reason", async () => {
    const {
      approvePdtpProgramJdpr,
      archivePdtpProgram,
      deletePdtpProgram,
      rejectPdtpProgram,
      reopenRejectedPdtpProgram,
      updatePdtpProgram,
    } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await expect(rejectPdtpProgram(program.id, "user-legal", "corto")).rejects.toThrow(/10 caracteres/i)
    const rejected = await rejectPdtpProgram(
      program.id,
      "user-legal",
      "Falta justificar la programación de actividades críticas.",
    )
    expect(rejected.status).toBe("rejected")
    expect(rejected.rejectionReason).toMatch(/programación/)
    const retriedRejection = await rejectPdtpProgram(
      program.id,
      "user-legal",
      "Falta justificar la programación de actividades críticas.",
    )
    expect(retriedRejection.rejectedAt).toBe(rejected.rejectedAt)

    const reopened = await reopenRejectedPdtpProgram(
      program.id,
      "user-1",
      "Se corregirá la programación observada por Legal.",
    )
    expect(reopened.status).toBe("draft")
    expect(reopened.contentVersion).toBe(2)
    expect(reopened.contentDigest).toBeNull()
    expect(reopened.reviewSnapshotJson).toBeNull()
    expect(reopened.approvedByJdprUserId).toBeNull()
    expect(reopened.approvedByLegalUserId).toBeNull()
    expect(reopened.lastReopenReason).toMatch(/programación/)
    const retriedReopen = await reopenRejectedPdtpProgram(
      program.id,
      "user-1",
      "Se corregirá la programación observada por Legal.",
    )
    expect(retriedReopen.contentVersion).toBe(2)

    await updatePdtpProgram(program.id, { title: "Programa corregido" }, "user-1")
    await submitForReview(program.id)
    const reviewedAgain = await approvePdtpProgramJdpr(program.id, "user-jdpr")
    expect(reviewedAgain.contentDigest).not.toBe(rejected.contentDigest)

    const archived = await archivePdtpProgram(
      program.id,
      "user-jdpr",
      "Se archiva esta revisión porque será reemplazada por otra versión.",
    )
    expect(archived.status).toBe("archived")
    expect(archived.archiveReason).toMatch(/reemplazada/)
    await expect(deletePdtpProgram(program.id)).rejects.toThrow(/bloqueado/i)

    const lifecycleEntries = await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(lifecycleEntries.filter((entry) => entry.section === "lifecycle" || entry.section.startsWith("approval:"))).toHaveLength(7)
    expect(lifecycleEntries.some((entry) => entry.note?.includes("rechazado"))).toBe(true)
    expect(lifecycleEntries.some((entry) => entry.note?.includes("reabierto"))).toBe(true)
    expect(lifecycleEntries.some((entry) => entry.note?.includes("archivado"))).toBe(true)
  })

  it("does not reactivate a closed program", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "closed" }).where(eq(schema.pdtpPrograms.id, program.id))

    await expect(activatePdtpProgram(program.id, "user-jdpr")).rejects.toThrow(/revisión/i)
  })

  it("lifecycle transitions write change log entries", async () => {
    const { approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(log.length).toBeGreaterThanOrEqual(3)
    expect(log.some((entry) => entry.section === "approval:jdpr" && String(entry.note).includes("JDPR"))).toBe(true)
    expect(log.some((entry) => entry.section === "approval:legal" && String(entry.note).includes("Legal"))).toBe(true)
    expect(log.some((entry) => entry.section === "lifecycle" && String(entry.note).includes("activado"))).toBe(true)
  })

  it("approvePdtpExecution: submitted→approved, rejects wrong scope", async () => {
    const { markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))
    const exec = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 2,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Registro verificable del caso",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    expect(exec.status).toBe("submitted")

    // Wrong scope → rejected
    await expect(approvePdtpExecution(exec.id, "user-approver", ["ws-other"])).rejects.toThrow(/sin acceso/i)

    // Correct scope → approved
    const approved = await approvePdtpExecution(exec.id, "user-approver", ["ws-1"])
    expect(approved.status).toBe("approved")
    expect(approved.approvedByUserId).toBe("user-approver")

    const events = await inMemoryDb.select().from(schema.operationalActivityEvents)
      .where(eq(schema.operationalActivityEvents.entityId, exec.id))
    expect(events.map((event) => event.eventType)).toEqual([
      "pdtp.execution_submitted",
      "pdtp.execution_approved",
    ])
    expect(events.every((event) => event.worksiteId === "ws-1")).toBe(true)
    expect(events.find((event) => event.eventType === "pdtp.execution_submitted")?.actorUserId).toBe("user-1")
    expect(events.find((event) => event.eventType === "pdtp.execution_approved")?.actorUserId).toBe("user-approver")

    // Already approved → throws
    await expect(approvePdtpExecution(exec.id, "user-approver", ["ws-1"])).rejects.toThrow(/ya fue aprobada/i)
  })

  it("solo permite una transición terminal cuando aprobar y rechazar compiten", async () => {
    const { markPdtpExecution, approvePdtpExecution, rejectPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))
    const execution = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 2,
      week: 2,
      executedQuantity: 1,
      evidenceText: "Registro verificable del caso",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    const results = await Promise.allSettled([
      approvePdtpExecution(execution.id, "user-approver", ["ws-1"]),
      rejectPdtpExecution(execution.id, "user-1", "Revisión concurrente", ["ws-1"]),
    ])

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    const [stored] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, execution.id))
    expect(["approved", "rejected"]).toContain(stored!.status)
  })

  it("listPendingPdtpExecutions: only submitted rows, scope filtering, joined names", async () => {
    const { markPdtpExecution, approvePdtpExecution, listPendingPdtpExecutions } =
      await import("@/lib/services/prevention-pdtp")
    const { countPendingPdtpExecutions } = await import("@/lib/services/pdtp/executions")
    const program = await loadActiveCatalog()
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })

    const [act1] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))
    const [act2] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 2))
    const [act3] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 3))

    // Pending, worksite A
    await markPdtpExecution({
      activityId: act1!.id, worksiteId: "ws-1", year: 2026, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Registro verificable del caso A", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    // Pending, worksite B
    await seedPdtpEvidenceUpload(inMemoryDb, { path: GENERIC_EVIDENCE_URL_WS2, worksiteId: "ws-2", userId: "user-1" })
    await markPdtpExecution({
      activityId: act2!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 2, executedQuantity: 1,
      evidenceText: "Registro verificable del caso B", evidenceUrl: GENERIC_EVIDENCE_URL_WS2,
    }, "user-1", ["ws-2"])
    // Approved (not pending) — must be excluded
    const exec3 = await markPdtpExecution({
      activityId: act3!.id, worksiteId: "ws-1", year: 2026, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Registro verificable del caso C", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(exec3.id, "user-approver", ["ws-1"])

    const all = await listPendingPdtpExecutions("all", { year: 2026 })
    expect(all).toHaveLength(2)
    expect(all.map((e) => e.worksiteId).sort()).toEqual(["ws-1", "ws-2"])
    const row1 = all.find((e) => e.worksiteId === "ws-1")
    expect(row1?.worksiteName).toBe("Faena A")
    expect(row1?.activityId).toBe(act1!.id)
    expect(row1?.activityName).toBe(act1!.activity)
    expect(row1?.activityN).toBe(1)

    const scopedToA = await listPendingPdtpExecutions(["ws-1"], { year: 2026 })
    expect(scopedToA).toHaveLength(1)
    expect(scopedToA[0]?.worksiteId).toBe("ws-1")

    const scopedToNone = await listPendingPdtpExecutions([], { year: 2026 })
    expect(scopedToNone).toHaveLength(0)

    // Quien aprueba ve quién la registró.
    expect(row1?.executedByName).toBeTruthy()

    // Sin respaldo, la bandeja lo dice en vez de ofrecer un «Aprobar» que el servidor siempre niega.
    expect(row1?.lacksEvidence).toBe(false)
    await inMemoryDb.update(schema.pdtpExecutions).set({ evidenceUrl: null, evidencePhotos: [] }).where(eq(schema.pdtpExecutions.id, row1!.id))
    const [bare] = await listPendingPdtpExecutions(["ws-1"], { year: 2026 })
    expect(bare?.lacksEvidence).toBe(true)
    await expect(approvePdtpExecution(row1!.id, "user-approver", ["ws-1"])).rejects.toThrow(/sin evidencia verificable/)

    // PRG-12: el aviso de la ficha cuenta lo mismo que lista la bandeja que enlaza.
    const filter = { programId: program.id }
    for (const scope of ["all", ["ws-1", "ws-2"], ["ws-1"], []] as Array<"all" | string[]>) {
      expect(await countPendingPdtpExecutions(scope, filter)).toBe((await listPendingPdtpExecutions(scope, filter)).length)
    }
    expect(await countPendingPdtpExecutions("all", filter)).toBe(2)
    expect(await countPendingPdtpExecutions("all", { ...filter, worksiteId: "ws-2" })).toBe(1)
    // Pedir una faena ajena no amplía el alcance.
    expect(await countPendingPdtpExecutions(["ws-1"], { ...filter, worksiteId: "ws-2" })).toBe(0)
  })

  it("updatePdtpActivity: edits fields and writes change log", async () => {
    const { updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    const updated = await updatePdtpActivity({
      activityId: activity!.id,
      activity: "Actividad editada",
      notes: "Nota de prueba",
    }, "user-1")

    expect(updated.activity).toBe("Actividad editada")
    expect(updated.notes).toBe("Nota de prueba")

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(log.length).toBeGreaterThanOrEqual(1)
    expect(log.some((entry) => entry.section === `activity:1`)).toBe(true)
  })

  it("listPdtpProgramScheduleForYear: acota al año pedido y no mezcla celdas de otros años", async () => {
    const { listPdtpProgramScheduleForYear } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    // Una celda del año siguiente con el MISMO (mes, semana) que una del año
    // del programa: es el caso que corrompía la matriz del editor, porque
    // indexa por `mes-semana` y la del año equivocado ganaba.
    await inMemoryDb.insert(schema.pdtpActivitySchedule).values([
      { id: `${activity!.id}-s-${program.year}-03-2`, activityId: activity!.id, year: program.year, month: 3, week: 2, plannedQuantity: 1, sourceColumn: "manual" },
      { id: `${activity!.id}-s-${program.year + 1}-03-2`, activityId: activity!.id, year: program.year + 1, month: 3, week: 2, plannedQuantity: 99, sourceColumn: "manual" },
    ]).onConflictDoNothing()

    const rows = await listPdtpProgramScheduleForYear([activity!.id], program.year)
    expect(rows.every((row) => row.year === program.year)).toBe(true)
    expect(rows.some((row) => row.plannedQuantity === 99)).toBe(false)
    expect(rows.find((row) => row.month === 3 && row.week === 2)?.plannedQuantity).toBe(1)

    expect(await listPdtpProgramScheduleForYear([], program.year)).toEqual([])
  })

  it("updatePdtpActivity: editar texto no reescribe la planificación ajustada a mano (regresión)", async () => {
    const { updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    const rule = { frequency: "monthly" as const, interval: 1, plannedQuantity: 1, weekOfMonth: 2 }
    // Primera asignación de frecuencia sobre las celdas heredadas del Excel:
    // reemplaza planificación de origen desconocido, así que se confirma.
    await updatePdtpActivity({ activityId: activity!.id, scheduleMode: "scheduled", recurrenceRule: rule, scheduleReplaceConfirmed: true }, "user-1")
    // Ajuste manual: dos semanas que la regla mensual no genera.
    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleOverrides: [
        { month: 1, week: 1, plannedQuantity: 3 },
        { month: 7, week: 4, plannedQuantity: 2 },
      ],
    }, "user-1")

    const before = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(before).toHaveLength(2)

    // El diálogo de edición manda SIEMPRE scheduleMode y recurrenceRule: antes
    // esto re-proyectaba la recurrencia y borraba las dos celdas manuales.
    await updatePdtpActivity({
      activityId: activity!.id,
      activity: "Texto editado sin tocar el calendario",
      scheduleMode: "scheduled",
      recurrenceRule: { weekOfMonth: 2, plannedQuantity: 1, interval: 1, frequency: "monthly" },
    }, "user-1")

    const after = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(after).toHaveLength(2)
    expect(after.map((row) => `${row.month}-${row.week}=${row.plannedQuantity}`).sort())
      .toEqual(["1-1=3", "7-4=2"])
  })

  it("updatePdtpActivity: cambiar la recurrencia sobre celdas manuales exige confirmación explícita", async () => {
    const { updatePdtpActivity, PdtpScheduleConflictError } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 2 },
      scheduleReplaceConfirmed: true,
    }, "user-1")
    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleOverrides: [{ month: 1, week: 1, plannedQuantity: 3 }, { month: 7, week: 4, plannedQuantity: 2 }],
    }, "user-1")

    const logsBefore = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))

    await expect(updatePdtpActivity({
      activityId: activity!.id,
      activity: "No debe persistir",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "quarterly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
    }, "user-1")).rejects.toThrow(PdtpScheduleConflictError)

    // El rechazo ocurre dentro de la transacción, antes de cualquier escritura:
    // ni el texto ni el changelog se movieron.
    const [untouched] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, activity!.id))
    expect(untouched!.activity).not.toBe("No debe persistir")
    const logsAfter = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(logsAfter).toHaveLength(logsBefore.length)
    expect(await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))).toHaveLength(2)

    const logIdsBeforeConfirm = new Set((await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.programId, program.id))).map((entry) => entry.id))

    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "quarterly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      scheduleReplaceConfirmed: true,
    }, "user-1")

    const replaced = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(replaced.map((row) => row.month).sort((a, b) => a - b)).toEqual([1, 4, 7, 10])

    const confirmedLog = (await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id)))
      .find((entry) => !logIdsBeforeConfirm.has(entry.id))
    expect(confirmedLog).toBeDefined()
    expect((confirmedLog!.after as Record<string, unknown>).scheduleReplaceConfirmed).toBe(true)
    const auditedAfter = confirmedLog!.after as Record<string, unknown>
    // 7-4 desaparece; 1-1 no se elimina, baja de 3 a 1 (también es pérdida).
    expect(auditedAfter.scheduleRemovedCellCount).toBe(1)
    expect(auditedAfter.scheduleSourceBefore).toBe("manual")
    expect(auditedAfter.schedulePlannedTotal).toEqual({ from: 5, to: 4 })
    // El estado previo queda registrado de verdad, no como "see after".
    expect(confirmedLog!.before as Record<string, unknown>).toHaveProperty("schedule")
  })

  it("updatePdtpActivity: reproyecta sin fricción cuando las celdas venían de la propia regla", async () => {
    const { updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 2 },
      scheduleReplaceConfirmed: true,
    }, "user-1")
    // Ya alineada con su propia regla: cambiarla no necesita confirmación.
    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "quarterly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
    }, "user-1")

    const cells = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(cells.map((row) => row.month).sort((a, b) => a - b)).toEqual([1, 4, 7, 10])
  })

  it("updatePdtpActivity: guardar la matriz conserva la recurrencia declarada y la marca desalineada", async () => {
    const { updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { derivePdtpScheduleSource, deriveScheduleHorizon } = await import("@/lib/services/pdtp/recurrence")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    const rule = { frequency: "monthly" as const, interval: 1, plannedQuantity: 1, weekOfMonth: 2 }
    await updatePdtpActivity({ activityId: activity!.id, scheduleMode: "scheduled", recurrenceRule: rule, scheduleReplaceConfirmed: true }, "user-1")
    const updated = await updatePdtpActivity({
      activityId: activity!.id,
      scheduleOverrides: [{ month: 5, week: 3, plannedQuantity: 4 }],
    }, "user-1")

    expect(updated.recurrenceRule).toMatchObject({ frequency: "monthly" })
    const cells = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(derivePdtpScheduleSource({
      cells: cells.map((row) => ({ month: row.month, week: row.week, plannedQuantity: Number(row.plannedQuantity) })),
      scheduleMode: "scheduled",
      recurrenceRule: rule,
      horizon: deriveScheduleHorizon(program),
    })).toBe("manual")
  })

  it("updatePdtpActivity: rechaza la escritura cuando la planificación cambió en otra sesión", async () => {
    const { updatePdtpActivity, PdtpScheduleConflictError } = await import("@/lib/services/prevention-pdtp")
    const { scheduleCellsFingerprint } = await import("@/lib/services/pdtp/recurrence")
    const { program } = await loadCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleOverrides: [{ month: 2, week: 1, plannedQuantity: 1 }],
    }, "user-1")
    const stale = scheduleCellsFingerprint([{ month: 9, week: 1, plannedQuantity: 7 }])

    await expect(updatePdtpActivity({
      activityId: activity!.id,
      scheduleOverrides: [{ month: 2, week: 1, plannedQuantity: 2 }],
      expectedScheduleFingerprint: stale,
    }, "user-1")).rejects.toThrow(PdtpScheduleConflictError)

    const cells = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(cells.map((row) => Number(row.plannedQuantity))).toEqual([1])
  })

  it("updatePdtpActivity: un período parcial acota la proyección a sus meses", async () => {
    const { updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()
    await inMemoryDb.update(schema.pdtpPrograms)
      .set({ periodStart: `${program.year}-04-01`, periodEnd: `${program.year}-09-30` })
      .where(eq(schema.pdtpPrograms.id, program.id))
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))

    await updatePdtpActivity({
      activityId: activity!.id,
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      scheduleReplaceConfirmed: true,
    }, "user-1")

    const cells = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(and(eq(schema.pdtpActivitySchedule.activityId, activity!.id), eq(schema.pdtpActivitySchedule.year, program.year)))
    expect(cells.map((row) => row.month).sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9])
  })

  it("updatePdtpActivity: throws if program is not draft", async () => {
    const { updatePdtpActivity, approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    await submitForReview(program.id)
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))
    await expect(updatePdtpActivity({ activityId: activity!.id, activity: "X" }, "user-1"))
      .rejects.toThrow(/bloqueado/i)
  })

  it("addPdtpActivity: creates activity with n = maxN + 1 and writes change log", async () => {
    const { addPdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    const created = await addPdtpActivity({
      programId: program.id,
      activity: "Nueva actividad de prueba",
      program: "Reunión online",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      sheetCodes: ["pdtp_general"],
    }, "user-1")

    expect(created.n).toBe(90)  // 89 existing + 1
    expect(created.activity).toBe("Nueva actividad de prueba")

    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, program.id))
    expect(log.some((entry) => entry.section === "activity:90")).toBe(true)

    // Verify sheet membership was created
    const memberships = await inMemoryDb.select().from(schema.pdtpSheetActivities).where(eq(schema.pdtpSheetActivities.activityId, created.id))
    expect(memberships.length).toBeGreaterThanOrEqual(1)
  })

  it("addPdtpActivity: displayOrder es MAX+1 por hoja, no número de actividad", async () => {
    const { addPdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    // La hoja cphs tiene 4 actividades oficiales (11, 12, 13, 14). El
    // MAX(displayOrder) actual es 4. Una actividad manual agregada
    // debe quedar con displayOrder = 5, no con displayOrder = 90.
    const a1 = await addPdtpActivity({
      programId: program.id,
      activity: "A1",
      program: "X",
      responsibleSlugs: ["cphs"],
      responsibleDisplay: "CPHS",
      sheetCodes: ["cphs"],
    }, "user-1")
    const memberships1 = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(eq(schema.pdtpSheetActivities.activityId, a1.id))
    expect(memberships1[0]!.displayOrder).toBe(5)
    expect(memberships1[0]!.sheetRow).toBe(5)

    const a2 = await addPdtpActivity({
      programId: program.id,
      activity: "A2",
      program: "X",
      responsibleSlugs: ["cphs"],
      responsibleDisplay: "CPHS",
      sheetCodes: ["cphs"],
    }, "user-1")
    const memberships2 = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(eq(schema.pdtpSheetActivities.activityId, a2.id))
    expect(memberships2[0]!.displayOrder).toBe(6)
  })

  it("rejectPdtpExecution: submitted→rejected, motivo persistido, re-envío la vuelve a submitted", async () => {
    const { markPdtpExecution, rejectPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 1))
    const exec = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 3,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Cantidad mal ingresada",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    expect(exec.status).toBe("submitted")

    // No se puede rechazar fuera de scope (antes de rechazar)
    await expect(rejectPdtpExecution(exec.id, "user-1", "Fuera de mi alcance", ["ws-other"])).rejects.toThrow(/sin acceso/i)

    // Rechazar con motivo
    const rejected = await rejectPdtpExecution(exec.id, "user-1", "Cantidad debe ser 3, no 1", ["ws-1"])
    expect(rejected.status).toBe("rejected")
    expect(rejected.rejectionReason).toBe("Cantidad debe ser 3, no 1")
    expect(rejected.rejectedByUserId).toBe("user-1")
    expect(rejected.rejectedAt).toBeTruthy()

    // No se puede rechazar dos veces
    await expect(rejectPdtpExecution(exec.id, "user-1", "Otro motivo", ["ws-1"])).rejects.toThrow(/ya fue rechazada/i)

    // Re-envío por el prevencionista con cantidad corregida → vuelve a submitted y limpia el rechazo
    const resubmitted = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 3,
      week: 1,
      executedQuantity: 3,
      evidenceText: "Corregido",
    }, "user-1", ["ws-1"])
    expect(resubmitted.status).toBe("submitted")
    expect(resubmitted.rejectionReason).toBeNull()
    expect(resubmitted.rejectedAt).toBeNull()
    expect(resubmitted.executedQuantity).toBe(3)

    // Ahora se puede aprobar normalmente
    const approved = await approvePdtpExecution(resubmitted.id, "user-approver", ["ws-1"])
    expect(approved.status).toBe("approved")
    expect(approved.approvedByUserId).toBe("user-approver")
  })

  // PRV-08 (auditoría 2026-09-28): la aprobada no se reescribe; registrar sobre
  // su celda crea un complemento que vuelve a pasar por aprobación.
  it("markPdtpExecution: sobre una celda aprobada crea un complemento, no reescribe la aprobada", async () => {
    const { markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 2))
    const exec = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 4,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Registro verificable del caso",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(exec.id, "user-approver", ["ws-1"])

    const complement = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 4,
      week: 1,
      executedQuantity: 2,
      evidenceText: "Las dos charlas que faltaban",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    expect(complement).toMatchObject({ status: "submitted", sequence: 2, executedQuantity: 2 })
    expect(complement.id).not.toBe(exec.id)
    const [original] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, exec.id))
    expect(original).toMatchObject({ status: "approved", executedQuantity: 1 })
  })

  it("rejectPdtpExecution: rechaza si el motivo está vacío", async () => {
    const { markPdtpExecution, rejectPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 3))
    const exec = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 5,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Registro verificable del caso",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])

    await expect(rejectPdtpExecution(exec.id, "user-1", "", ["ws-1"])).rejects.toThrow(/motivo del rechazo/i)
    await expect(rejectPdtpExecution(exec.id, "user-1", "   ", ["ws-1"])).rejects.toThrow(/motivo del rechazo/i)
    // #24: el motivo exige el mismo mínimo que el resto del módulo (10), y
    // cuenta sin los espacios de relleno.
    await expect(rejectPdtpExecution(exec.id, "user-1", "Ilegible", ["ws-1"])).rejects.toThrow(/al menos 10 caracteres/i)
    await expect(rejectPdtpExecution(exec.id, "user-1", "   Ilegible     ", ["ws-1"])).rejects.toThrow(/al menos 10 caracteres/i)
    const [stored] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, exec.id))
    expect(stored!.status).toBe("submitted")
  })

  it("approvePdtpExecution: una ejecución rechazada no se aprueba sin reenvío (#23)", async () => {
    const { markPdtpExecution, rejectPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 3))
    const exec = await markPdtpExecution({
      activityId: activity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 7,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Registro verificable del caso",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await rejectPdtpExecution(exec.id, "user-approver", "El acta no trae las firmas", ["ws-1"])

    await expect(approvePdtpExecution(exec.id, "user-approver", ["ws-1"])).rejects.toThrow(/Ya fue rechazada/)
    const [stored] = await inMemoryDb.select().from(schema.pdtpExecutions).where(eq(schema.pdtpExecutions.id, exec.id))
    expect(stored!.status).toBe("rejected")
    expect(stored!.rejectionReason).toBe("El acta no trae las firmas")
  })

  it("getPdtpSheetView prefiere el programa activo sobre el más reciente por versión", async () => {
    const { loadPdtpCatalog, getPdtpSheetView, approvePdtpProgramJdpr, signPdtpProgramLegal, activatePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)

    // v1 → activar
    const { program: v1 } = await loadPdtpCatalog({ year: 2026, version: 1, title: "v1", catalog, userId: "user-1" })
    await submitForReview(v1.id)
    await approvePdtpProgramJdpr(v1.id, "user-jdpr")
    await signPdtpProgramLegal(v1.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(v1.id, "user-jdpr")

    // v2 creado como draft (sin activar)
    await loadPdtpCatalog({ year: 2026, version: 2, title: "v2", catalog, userId: "user-1" })

    const view = await getPdtpSheetView(2026, "pdtp_general")
    expect(view?.program.id).toBe(v1.id)
    expect(view?.program.status).toBe("active")
  })

  it("setPdtpActivityOverride: no guarda una meta en una semana en que la actividad ya está retirada (F125)", async () => {
    const { setPdtpActivityOverride } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 5))
    await inMemoryDb.update(schema.pdtpActivities).set({
      status: "retired", retiredEffectiveFrom: "2026-03-08", retiredReason: "Se reemplaza por otra actividad", retiredAt: "2026-03-01T12:00:00.000Z",
    }).where(eq(schema.pdtpActivities.id, activity!.id))
    const goal = (week: number) => setPdtpActivityOverride({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 3, week, plannedQuantity: 4,
      reason: "Ajuste por dotación efectiva de la faena",
    }, "user-1", "all")
    await expect(goal(2)).rejects.toThrow(/está retirada para el período/)
    await expect(goal(1)).resolves.toMatchObject({ status: "applied" })
  })

  it("setPdtpActivityOverride: respeta el scope de faenas del usuario", async () => {
    const { setPdtpActivityOverride, deletePdtpActivityOverride } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 5))

    // Scope ["ws-1"] no puede fijar override para ws-2
    await expect(setPdtpActivityOverride({
      activityId: activity!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1, plannedQuantity: 4,
      reason: "Ajuste por dotación efectiva de la faena",
    }, "user-1", ["ws-1"])).rejects.toThrow(/sin acceso/i)

    // Scope "all" sí puede
    const created = await setPdtpActivityOverride({
      activityId: activity!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1, plannedQuantity: 4,
      reason: "Ajuste por dotación efectiva de la faena",
    }, "user-1", "all")
    expect(created).toMatchObject({ status: "applied", override: { plannedQuantity: 4 } })

    // delete con scope [] no puede borrar
    await expect(deletePdtpActivityOverride({
      activityId: activity!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1,
      reason: "Retorno a la meta corporativa vigente",
    }, "user-1", [])).rejects.toThrow(/sin acceso/i)

    // delete con scope que contiene ws-2 sí. Volver al catálogo desde una
    // meta mayor es una reducción (M-06): la aplica la aprobación de otra
    // persona, que también queda en el control de cambios.
    const reduction = await deletePdtpActivityOverride({
      activityId: activity!.id, worksiteId: "ws-2", year: 2026, month: 1, week: 1,
      reason: "Retorno a la meta corporativa vigente",
    }, "user-1", ["ws-2"])
    if (reduction.status === "pending_review") {
      const { reviewPdtpReviewRequest } = await import("@/lib/services/pdtp/review-requests")
      await reviewPdtpReviewRequest({ requestId: reduction.requestId, decision: "approve" }, "user-jdpr", "all")
    }
    const remaining = await inMemoryDb.select().from(schema.pdtpActivityScheduleOverrides)
      .where(eq(schema.pdtpActivityScheduleOverrides.worksiteId, "ws-2"))
    expect(remaining).toHaveLength(0)
    const overrideAudit = await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.section, `override:${activity!.n}`))
    expect(overrideAudit).toHaveLength(2)
    expect(overrideAudit[0]?.after).toMatchObject({ plannedQuantity: 4, reason: "Ajuste por dotación efectiva de la faena" })
    expect(overrideAudit[1]?.before).toMatchObject({ plannedQuantity: 4 })
    expect(overrideAudit[1]?.after).toMatchObject({ reason: "Retorno a la meta corporativa vigente" })
  })

  it("addPdtpActivity: acepta múltiples responsibleSlugs y sheetCodes (H-M2)", async () => {
    const { addPdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { program } = await loadCatalog()

    const created = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad con múltiples responsables y hojas",
      program: "X",
      responsibleSlugs: ["prf", "jt", "jdpr"],
      responsibleDisplay: "PRF, JT, JDPR",
      sheetCodes: ["pdtp_general", "cphs", "capacitacion"],
    }, "user-1")

    expect(created.responsibleSlugs).toEqual(["prf", "jt", "jdpr"])

    const memberships = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(eq(schema.pdtpSheetActivities.activityId, created.id))
    expect(memberships).toHaveLength(3)
    const sheetCodes = memberships.map((m) => m.sheetCode).sort()
    expect(sheetCodes).toEqual(["capacitacion", "cphs", "pdtp_general"])
  })

  it("markPdtpExecution: preserva evidencePhotos históricas en re-envíos (H-M3 append-only)", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 38))

    // H-B7: pre-creamos archivos físicos para que la validación de
    // existencia (H-B7) los acepte
    for (const name of ["foto-001.pdf", "foto-002.pdf", "foto-003.pdf"]) {
      writeFileSync(join(tmpEvidenceDir, name), "%PDF-1.4 test")
      await seedPdtpEvidenceUpload(inMemoryDb, { path: `storage/pdtp-evidence/${name}`, worksiteId: "ws-1", userId: "user-1" })
    }

    // 1ra ejecución con foto 1
    const first = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 1,
      executedQuantity: 1, evidenceText: "Foto 1",
      evidenceUrl: "storage/pdtp-evidence/foto-001.pdf",
      evidencePhotos: ["storage/pdtp-evidence/foto-001.pdf"],
    }, "user-1", ["ws-1"])
    expect(first.evidencePhotos).toEqual(["storage/pdtp-evidence/foto-001.pdf"])

    // 2da ejecución (mismo período) con foto 2 → debe preservar foto 1
    const second = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 1,
      executedQuantity: 1, evidenceText: "Foto 2",
      evidenceUrl: "storage/pdtp-evidence/foto-002.pdf",
      evidencePhotos: ["storage/pdtp-evidence/foto-002.pdf"],
    }, "user-1", ["ws-1"])
    expect(second.evidencePhotos).toEqual([
      "storage/pdtp-evidence/foto-001.pdf",
      "storage/pdtp-evidence/foto-002.pdf",
    ])
    expect(second.evidenceUrl).toBe("storage/pdtp-evidence/foto-002.pdf")

    // 3ra ejecución con la misma foto 1 + foto 3 → no duplica foto 1
    const third = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 1,
      executedQuantity: 1, evidenceText: "Foto 3",
      evidenceUrl: "storage/pdtp-evidence/foto-003.pdf",
      evidencePhotos: [
        "storage/pdtp-evidence/foto-001.pdf",
        "storage/pdtp-evidence/foto-003.pdf",
      ],
    }, "user-1", ["ws-1"])
    expect(third.evidencePhotos).toEqual([
      "storage/pdtp-evidence/foto-001.pdf",
      "storage/pdtp-evidence/foto-002.pdf",
      "storage/pdtp-evidence/foto-003.pdf",
    ])
    // evidenceUrl: el último enviado (foto-003)
    expect(third.evidenceUrl).toBe("storage/pdtp-evidence/foto-003.pdf")
  })

  it("markPdtpExecution: si no se envía evidenceUrl, preserva el previo (H-M3)", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 39))

    // H-B7: pre-creamos el archivo físico
    writeFileSync(join(tmpEvidenceDir, "preservada.pdf"), "%PDF-1.4 test")
    await seedPdtpEvidenceUpload(inMemoryDb, { path: "storage/pdtp-evidence/preservada.pdf", worksiteId: "ws-1", userId: "user-1" })

    // 1ra con evidencia
    await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 2,
      executedQuantity: 1,
      evidenceUrl: "storage/pdtp-evidence/preservada.pdf",
    }, "user-1", ["ws-1"])

    // 2da sin evidenciaUrl → debe preservar el previo
    const second = await markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 2,
      executedQuantity: 1,
      evidenceText: "Solo texto",
    }, "user-1", ["ws-1"])
    expect(second.evidenceUrl).toBe("storage/pdtp-evidence/preservada.pdf")
  })

  it("H-B7: una evidenceUrl nueva cuyo archivo físico no existe hace fallar el envío (revisión final, hallazgo 2)", async () => {
    const { markPdtpExecution } = await import("@/lib/services/prevention-pdtp")
    await loadActiveCatalog()

    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.n, 40))

    // No escribimos el archivo en disco → resolvePdtpEvidenceFile
    // retorna un path que existsSync rechaza. Antes se guardaba la ejecución
    // sin esa ruta, en silencio; ahora el envío falla y lo dice.
    await expect(markPdtpExecution({
      activityId: activity!.id, worksiteId: "ws-1", year: 2026, month: 6, week: 3,
      executedQuantity: 1,
      evidenceUrl: "storage/pdtp-evidence/inexistente.pdf",
      evidencePhotos: [GENERIC_EVIDENCE_URL],
    }, "user-1", ["ws-1"])).rejects.toThrow(/"inexistente\.pdf" ya no está en el almacenamiento/)
  })

  it("creates and copies a non-2026 program without inheriting the workbook as product structure", async () => {
    const {
      addPdtpActivity,
      createLegacyPdtpProgramForTests,
    } = await import("@/lib/services/prevention-pdtp")

    const source = await createLegacyPdtpProgramForTests({
      year: 2027,
      title: "Programa de controles críticos 2027",
      userId: "user-1",
    })
    const sourceSheets = await inMemoryDb.select().from(schema.pdtpSheets)
      .where(eq(schema.pdtpSheets.programId, source.id))
    expect(source.creationMode).toBe("blank")
    expect(sourceSheets.map((sheet) => sheet.code)).toEqual(["pdtp_general"])

    const longDescription = `Verificar controles críticos antes del inicio. ${"Detalle operacional verificable. ".repeat(12)}`
    const activity = await addPdtpActivity({
      programId: source.id,
      activity: longDescription,
      program: "Controles críticos",
      responsibleSlugs: ["prevencionista"],
      responsibleDisplay: "Equipo de Prevención",
      audienceRoles: ["jefe_terreno"],
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 2 },
      evidenceRequirement: "Registro firmado con hallazgos y acciones",
      indicatorMode: "planned_vs_completed",
      targetValue: 100,
      targetUnit: "%",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await seedActivityChecklist(activity.id, "Verificación de controles")

    const projected = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, activity.id))
    expect(projected).toHaveLength(12)
    expect(activity.activity).toBe(longDescription)

    const copied = await createLegacyPdtpProgramForTests({
      year: 2028,
      title: "Programa de controles críticos 2028",
      userId: "user-1",
      copySheetsFromProgramId: source.id,
    })
    const [copiedActivity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, copied.id))
    const copiedSchedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, copiedActivity!.id))
    const copiedChecklists = await inMemoryDb.select().from(schema.pdtpActivityChecklists)
      .where(eq(schema.pdtpActivityChecklists.programId, copied.id))
    const copiedExecutions = await inMemoryDb.select().from(schema.pdtpExecutions)
      .where(eq(schema.pdtpExecutions.activityId, copiedActivity!.id))

    expect(copied.creationMode).toBe("program_copy")
    expect(copied.sourceProgramId).toBe(source.id)
    expect(copied.sourceContentVersion).toBe(source.contentVersion)
    expect(copiedActivity).toMatchObject({
      scheduleMode: "scheduled",
      evidenceRequirement: "Registro firmado con hallazgos y acciones",
      audienceRoles: ["jefe_terreno"],
    })
    expect(copiedSchedule).toHaveLength(12)
    expect(new Set(copiedSchedule.map((cell) => cell.year))).toEqual(new Set([2028]))
    expect(copiedChecklists).toHaveLength(1)
    expect(copiedExecutions).toHaveLength(0)
  })

  it("publishes immutable template versions and materializes each program from the selected snapshot", async () => {
    const {
      addPdtpActivity,
      createLegacyPdtpProgramForTests,
      createPdtpTemplateVersion,
      listActivePdtpTemplates,
      updatePdtpActivity,
    } = await import("@/lib/services/prevention-pdtp")

    const source = await createLegacyPdtpProgramForTests({
      year: 2027,
      title: "Programa base de controles críticos",
      userId: "user-1",
    })
    const sourceActivity = await addPdtpActivity({
      programId: source.id,
      activity: "Verificar controles críticos antes de iniciar el turno",
      program: "Controles críticos",
      responsibleSlugs: ["prevencionista"],
      responsibleDisplay: "Equipo de Prevención",
      audienceRoles: ["jefe_terreno"],
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      evidenceRequirement: "Lista de verificación firmada",
      indicatorMode: "planned_vs_completed",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await seedActivityChecklist(sourceActivity.id, "Checklist de controles")

    const publishedV1 = await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Base controles críticos",
      description: "Base reutilizable para operaciones con controles críticos",
      userId: "user-1",
    })

    await updatePdtpActivity({
      activityId: sourceActivity.id,
      activity: "Verificar controles críticos antes de cada turno y registrar desviaciones",
      evidenceRequirement: "Lista firmada y registro de desviaciones",
    }, "user-1")
    const publishedV2 = await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Base controles críticos",
      description: "Base reutilizable actualizada",
      userId: "user-1",
    })

    const fromV1 = await createLegacyPdtpProgramForTests({
      year: 2028,
      title: "Programa 2028 desde plantilla v1",
      userId: "user-1",
      templateVersionId: publishedV1.version.id,
    })
    const fromV2 = await createLegacyPdtpProgramForTests({
      year: 2029,
      title: "Programa 2029 desde plantilla v2",
      userId: "user-1",
      templateVersionId: publishedV2.version.id,
    })

    const [v1Activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, fromV1.id))
    const [v2Activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, fromV2.id))
    const v1Schedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, v1Activity!.id))
    const v2Schedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, v2Activity!.id))
    const v1Checklists = await inMemoryDb.select().from(schema.pdtpActivityChecklists)
      .where(eq(schema.pdtpActivityChecklists.programId, fromV1.id))
    const latestTemplates = await listActivePdtpTemplates()

    expect(publishedV1.version.version).toBe(1)
    expect(publishedV2.version.version).toBe(2)
    expect(fromV1).toMatchObject({
      creationMode: "template",
      sourceProgramId: source.id,
      sourceTemplateVersionId: publishedV1.version.id,
    })
    expect(v1Activity?.activity).toBe("Verificar controles críticos antes de iniciar el turno")
    expect(v1Activity?.evidenceRequirement).toBe("Lista de verificación firmada")
    expect(v2Activity?.activity).toBe("Verificar controles críticos antes de cada turno y registrar desviaciones")
    expect(v2Activity?.evidenceRequirement).toBe("Lista firmada y registro de desviaciones")
    expect(v1Schedule).toHaveLength(12)
    expect(v2Schedule).toHaveLength(12)
    expect(new Set(v1Schedule.map((cell) => cell.year))).toEqual(new Set([2028]))
    expect(new Set(v2Schedule.map((cell) => cell.year))).toEqual(new Set([2029]))
    expect(v1Checklists).toHaveLength(1)
    expect(latestTemplates).toHaveLength(1)
    expect(latestTemplates[0]?.currentVersion.id).toBe(publishedV2.version.id)
  })

  it("round-trips the five long 2026 activities without swapping or truncating their meaning", async () => {
    const { buildPdtpExport, readPdtpActivityContent, updatePdtpActivity } = await import("@/lib/services/prevention-pdtp")
    const { PDTP_2026_LONG_TEXT_ACTIVITY_IDS } = await import("@/lib/services/pdtp-adapters/contract-2026")
    const workbook = await readPdtpWorkbook(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const catalog = extractPdtpCatalogFromWorkbook(workbook)
    const { program } = await loadCatalog()
    const longTextIds = new Set<number>(PDTP_2026_LONG_TEXT_ACTIVITY_IDS)
    const expected = new Map(catalog.activities
      .filter((activity) => longTextIds.has(activity.n))
      .map((activity) => [activity.n, { activityDescription: activity.activity, executionGuidance: activity.program }]))
    expect(expected.size).toBe(PDTP_2026_LONG_TEXT_ACTIVITY_IDS.length)
    expect([...expected.values()].some((content) => content.activityDescription.length > 200 || content.executionGuidance.length > 200)).toBe(true)

    const persisted = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
    for (const number of PDTP_2026_LONG_TEXT_ACTIVITY_IDS) {
      const row = persisted.find((activity) => activity.n === number)!
      const content = readPdtpActivityContent(row)
      expect(content).toEqual(expected.get(number))
      await updatePdtpActivity({
        activityId: row.id,
        activity: content.activityDescription,
        program: content.executionGuidance,
      }, "user-1")
    }

    const report = await buildPdtpExport({
      programId: program.id,
      year: program.year,
      sheetCode: "pdtp_general",
      worksiteId: "ws-1",
      scope: ["ws-1"],
    })
    expect(report.headers.slice(0, 4)).toEqual(["N°", "Actividad preventiva", "Guía de ejecución", "Responsables"])
    for (const number of PDTP_2026_LONG_TEXT_ACTIVITY_IDS) {
      const row = report.rows.find((candidate) => candidate[0] === number)!
      expect({ activityDescription: row[1], executionGuidance: row[2] }).toEqual(expected.get(number))
    }
  })

  it("mantiene los limites programa/plan/ejecucion: acreditar una ejecucion no muta el plan ni el contenido firmado", async () => {
    const { markPdtpExecution, approvePdtpExecution, getActivePdtpProgram } = await import("@/lib/services/prevention-pdtp")
    const program = await loadActiveCatalog()

    const before = await getActivePdtpProgram(2026)
    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.scheduleMode, "scheduled")))
    const target = activities[0]!
    const scheduleBefore = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, target.id))

    const execution = await markPdtpExecution({
      activityId: target.id, worksiteId: "ws-1", year: program.year, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Registro verificable del caso", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(execution.id, "user-approver", ["ws-1"])

    // La ejecucion vive en su propia tabla: no reescribe la planificacion...
    const scheduleAfter = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(eq(schema.pdtpActivitySchedule.activityId, target.id))
    expect(scheduleAfter).toEqual(scheduleBefore)
    // ...ni la definicion de la actividad...
    const activityAfter = await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, target.id))
    expect(activityAfter[0]).toEqual(target)
    // ...ni la version/digest firmados del programa (GOV-02: la firma cubre contenido, no avance).
    const after = await getActivePdtpProgram(2026)
    expect(after?.contentDigest).toBe(before?.contentDigest)
    expect(after?.version).toBe(before?.version)
  })

  it("audiences (sheet memberships) reuse the same 87 activities instead of duplicating rows per view", async () => {
    const { program } = await loadCatalog()

    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
    expect(activities).toHaveLength(87)

    // pdtpSheetActivities no tiene programId propio: las membresías se leen
    // por los activityId de este programa, contra las ocho vistas globales
    // de la referencia 2026 (loadPdtpCatalog las crea sin programId, como
    // plantillas compartidas — resolveSheetForProgram las usa como fallback).
    const memberships = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(inArray(schema.pdtpSheetActivities.activityId, activities.map((a) => a.id)))

    // 8 vistas 2026 con membresías solapadas (una actividad puede pertenecer
    // a varias audiencias) suman más filas de membresía que actividades...
    expect(memberships.length).toBeGreaterThan(activities.length)
    // ...pero ninguna vista crea una copia de la actividad: el conjunto de
    // activityId referenciados por las membresías nunca excede las 87 filas
    // reales, y cada fila de pdtpActivities sigue siendo única por n.
    const referencedActivityIds = new Set(memberships.map((m) => m.activityId))
    expect(referencedActivityIds.size).toBeLessThanOrEqual(activities.length)
    expect(new Set(activities.map((a) => a.n)).size).toBe(activities.length)
  })

  it("keeps the 22 no-P activities visible without contaminating the calendarized denominator", async () => {
    const { listPdtpProgramActivities, getPdtpComplianceIndicators } = await import("@/lib/services/prevention-pdtp")
    // Base definitiva: 87 actividades, incluidas las que no tienen P numérica.
    const { PDTP_2026_SOURCE_INVARIANTS, PDTP_2026_NO_NUMERIC_PLAN_ACTIVITY_IDS } = await import("@/lib/services/pdtp-adapters/contract-2026")
    const { program } = await loadCatalog()

    const activities = await listPdtpProgramActivities(program.id)
    expect(activities).toHaveLength(PDTP_2026_SOURCE_INVARIANTS.activityCount)
    // Las 22 siguen visibles en el listado del constructor...
    for (const number of PDTP_2026_NO_NUMERIC_PLAN_ACTIVITY_IDS) {
      expect(activities.some((a) => a.n === number)).toBe(true)
    }

    // ...pero no aportan ninguna celda al denominador calendarizado: el total
    // planificado anual coincide exactamente con las 821 celdas/1.013
    // unidades de las 65 actividades que sí tienen P, sin inflar ni recortar
    // por la presencia de las 22 sin plan numérico.
    const indicators = await getPdtpComplianceIndicators(program.id, "ws-1")
    expect(indicators?.annual.planned).toBe(PDTP_2026_SOURCE_INVARIANTS.plannedQuantityTotal)
  })

  it("getPdtpManagementReport reports avance/desviaciones by actividad and fails closed outside scope", async () => {
    const { getPdtpManagementReport, markPdtpExecution, approvePdtpExecution } = await import("@/lib/services/prevention-pdtp")
    // Base definitiva normalizada.
    const { PDTP_2026_SOURCE_INVARIANTS } = await import("@/lib/services/pdtp-adapters/contract-2026")
    const program = await loadActiveCatalog()

    // Falla cerrado: una faena fuera del alcance del llamador nunca genera el reporte.
    await expect(getPdtpManagementReport({ programId: program.id, worksiteId: "ws-1", scope: ["ws-2"] }))
      .rejects.toThrow(/sin acceso/i)

    const report = await getPdtpManagementReport({ programId: program.id, worksiteId: "ws-1", scope: ["ws-1"] })
    expect(report).not.toBeNull()
    expect(report!.indicatorDefinitions.length).toBeGreaterThan(0)

    const scheduledCount = report!.activities.length
    expect(scheduledCount).toBe(PDTP_2026_SOURCE_INVARIANTS.activityCount - PDTP_2026_SOURCE_INVARIANTS.noNumericPlanCount)
    expect(report!.activities.every((activity) => activity.executed === 0)).toBe(true)
    expect(report!.activities.every((activity) => activity.responsibles.length > 0)).toBe(true)

    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.scheduleMode, "scheduled")))
    // Una actividad anual (planned = 1) cumple su meta con una sola ejecución
    // aprobada (percent = 1.0 >= complianceTarget) — no sirve para probar el
    // filtro "deviates" más abajo. H-17 (AUDITORIA_BUGS_2026-08-05.md): elegir
    // explícitamente, con orden determinista, una actividad con más de una
    // unidad planificada en el año, en vez de `activities[0]` sin `ORDER BY`.
    // PREV-C02: lo ejecutado topa a lo planificado del mes, así que además
    // tiene que tener plan en enero —el mes que se registra abajo—.
    const januaryPlanned = new Map(await Promise.all(activities.map(async (activity) => [activity.n, await plannedInJanuary(activity.id)] as const)))
    const candidateRow = report!.activities.find((row) => row.planned > 1 && (januaryPlanned.get(row.activityNumber) ?? 0) > 0)!
    const target = activities.find((activity) => activity.n === candidateRow.activityNumber)!
    const execution = await markPdtpExecution({
      activityId: target.id, worksiteId: "ws-1", year: program.year, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Registro verificable del caso", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(execution.id, "user-approver", ["ws-1"])

    const updated = await getPdtpManagementReport({ programId: program.id, worksiteId: "ws-1", scope: ["ws-1"] })
    const updatedTarget = updated!.activities.find((row) => row.activityNumber === target.n)!
    expect(updatedTarget.executed).toBeGreaterThan(0)
    // El motivo por el que sigue en desviación tiene que quedar explícito: una
    // sola unidad ejecutada, contra un plan mayor a uno, no alcanza la meta.
    expect(updatedTarget.percent).toBeLessThan(program.complianceTarget)
    expect(updated!.activities.filter((row) => row.activityNumber !== target.n).every((row) => row.executed === 0)).toBe(true)

    const deviating = await getPdtpManagementReport({
      programId: program.id, worksiteId: "ws-1", scope: ["ws-1"], filters: { status: "deviates" },
    })
    expect(deviating!.activities.every((row) => !row.meetsTarget)).toBe(true)
    expect(deviating!.activities.some((row) => row.activityNumber === target.n)).toBe(true)
  })

  it("getPdtpAuditDossier assembles executions, sources, obligations, actions, approvals and changes scoped to one faena, and fails closed outside scope", async () => {
    const {
      getPdtpAuditDossier, markPdtpExecution, approvePdtpExecution,
      createActionPlanItem, addFollowup,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await loadActiveCatalog()

    await expect(getPdtpAuditDossier({ programId: program.id, worksiteId: "ws-1", scope: ["ws-2"] }))
      .rejects.toThrow(/sin acceso/i)

    const activities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.scheduleMode, "scheduled")))
    const target = activities[0]!
    const execution = await markPdtpExecution({
      activityId: target.id, worksiteId: "ws-1", year: program.year, month: 1, week: 1, executedQuantity: 1,
      evidenceText: "Registro fotográfico revisado en terreno", evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await approvePdtpExecution(execution.id, "user-approver", ["ws-1"])

    const action = await createActionPlanItem({
      executionId: execution.id, hallazgo: "Hallazgo de auditoría", accion: "Corregir",
      responsableRole: "prevencionista_faena", responsable: "Juan Pérez", plazo: "2099-01-01", prioridad: "media",
    } as never, "user-1")
    await addFollowup({ actionPlanItemId: action.id, estadoNuevo: "en_proceso", observacion: "Seguimiento inicial" }, "user-1")

    await inMemoryDb.insert(schema.preventionPdtpSourceLinks).values({
      id: "source-link-1", activityId: target.id, worksiteId: "ws-1", sourceType: "risk_control", sourceId: "control-1",
      sourceVersionSnapshot: "v1", justification: "Vínculo MIPER validado", createdByUserId: "user-1", createdAt: new Date().toISOString(),
    })
    await inMemoryDb.insert(schema.pdtpImportBatches).values({
      id: "batch-dossier-1", programId: program.id, status: "applied", adapterCode: "pdtp_2026_xlsx_v1",
      sourceFileName: "referencia.xlsx", sourceMimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sourceSizeBytes: 1, sourceChecksumSha256: "a".repeat(64), previewJson: {}, metadataJson: {}, warningsJson: [],
      targetWorksiteId: "ws-1", requestedByUserId: "user-1", appliedByUserId: "user-1",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), appliedAt: new Date().toISOString(),
    })

    const dossier = await getPdtpAuditDossier({ programId: program.id, worksiteId: "ws-1", scope: ["ws-1"] })
    expect(dossier).not.toBeNull()
    expect(dossier!.contentDigest).not.toBeNull()

    // Ejecuciones: incluye la aprobada, sin exponer la URL/texto de evidencia cruda.
    const executionRow = dossier!.executions.find((e) => e.executionId === execution.id)!
    expect(executionRow.status).toBe("approved")
    expect(executionRow.hasEvidence).toBe(true)
    expect(executionRow).not.toHaveProperty("evidenceUrl")
    expect(executionRow).not.toHaveProperty("evidenceText")

    // Fuentes, acciones, seguimientos y lotes de importación quedan acotados a la faena solicitada.
    expect(dossier!.sourceLinks.some((s) => s.id === "source-link-1")).toBe(true)
    const actionRow = dossier!.actions.find((a) => a.id === action.id)!
    expect(actionRow.worksiteId).toBe("ws-1")
    // D11: la bitácora del expediente sale de `prevention_capa_transitions`, que
    // registra cada hecho por separado. `createActionPlanItem` + un
    // `addFollowup` con observación y cambio de estado dejan tres entradas
    // (creada, nota, en implementación) donde el espejo guardaba una.
    const followups = dossier!.followupsByActionId[action.id]!
    expect(followups.map((f) => f.estadoNuevo)).toEqual(["en_proceso", "pendiente", "pendiente"])
    expect(followups.some((f) => f.observacion === "Seguimiento inicial")).toBe(true)
    expect(dossier!.importBatches.some((b) => b.id === "batch-dossier-1")).toBe(true)

    // Aprobaciones y cambios del programa completo (no dependen de una faena).
    expect(dossier!.approvalSteps.length).toBeGreaterThan(0)
    expect(dossier!.approvalSteps.every((step) => step.decision?.decision === "approved")).toBe(true)
    expect(dossier!.changes.length).toBeGreaterThan(0)

    // Otra faena sin datos ve las mismas aprobaciones/cambios (a nivel de programa) pero listas vacías en lo acotado por faena.
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-2", name: "Faena B", code: "FB", isActive: true })
    const otherFaena = await getPdtpAuditDossier({ programId: program.id, worksiteId: "ws-2", scope: ["ws-2"] })
    expect(otherFaena!.executions).toHaveLength(0)
    expect(otherFaena!.sourceLinks).toHaveLength(0)
    expect(otherFaena!.importBatches).toHaveLength(0)
    expect(otherFaena!.changes.length).toBe(dossier!.changes.length)
  })

  it("stages without mutations, blocks activities outside General, applies P authoritatively and rolls back", async () => {
    const { readFile } = await import("node:fs/promises")
    const {
      addPdtpActivity,
      applyPdtpImportBatch,
      cancelPdtpImportBatch,
      createLegacyPdtpProgramForTests,
      getPdtpComplianceIndicators,
      rollbackPdtpImportBatch,
      stagePdtpXlsxImport,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa destino de migración", userId: "user-1" })
    const priorActivity = await addPdtpActivity({
      programId: program.id,
      activity: "Actividad previa que debe poder restaurarse",
      program: "Guía previa",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "annual", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await seedActivityChecklist(priorActivity.id, "Checklist previo")
    await inMemoryDb.insert(schema.preventionPdtpSourceLinks).values({
      id: "source-link-before-import",
      activityId: priorActivity.id,
      worksiteId: "ws-1",
      sourceType: "audit",
      sourceId: "audit-before-import",
      sourceVersionSnapshot: "v1",
      justification: "Vínculo previo que debe conservarse",
      createdByUserId: "user-1",
    })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))

    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    const afterStageActivities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id))
    expect(afterStageActivities).toHaveLength(1)
    expect(afterStageActivities[0]?.activity).toBe("Actividad previa que debe poder restaurarse")
    expect(staged.preview.counts).toMatchObject({ activities: 87, plannedCells: 821, plannedQuantity: 1013, executedCells: 0, executedQuantity: 0 })
    expect(staged.preview.counts).toMatchObject({
      scheduleRowsReplaced: 0,
      checklistBindingsPreserved: 0,
      sourceLinksPreserved: 0,
      checklistBindingsLost: 0,
      sourceLinksLost: 0,
    })
    expect(staged.preview.calendarChanges.some((change) => change.activityNumber === priorActivity.n)).toBe(false)
    expect(staged.preview.blockingErrors).toEqual([
      expect.stringContaining("General es autoritativa"),
    ])

    await expect(applyPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      worksiteId: "ws-ajena",
      acceptMissingEvidence: true,
      acceptanceReason: "Intento controlado con una faena ajena",
      scope: ["ws-1"],
    })).rejects.toThrow(/no tienes esa faena autorizada/i)
    expect(await inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id))).toHaveLength(1)

    await expect(applyPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      worksiteId: "ws-1",
      acceptMissingEvidence: true,
      acceptanceReason: "Histórico validado por Jefatura de Prevención",
      scope: ["ws-1"],
    })).rejects.toThrow(/General es autoritativa/)
    await cancelPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      reason: "Se revisará y retirará la actividad ajena antes de reimportar.",
    })
    await inMemoryDb.delete(schema.pdtpActivities).where(eq(schema.pdtpActivities.id, priorActivity.id))

    const cleanStaged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    expect(cleanStaged.preview.blockingErrors).toEqual([])
    const applied = await applyPdtpImportBatch({
      batchId: cleanStaged.batch.id,
      userId: "user-1",
      worksiteId: "ws-1",
      acceptMissingEvidence: true,
      acceptanceReason: "Base autoritativa validada por Jefatura de Prevención",
      scope: ["ws-1"],
    })
    expect(applied).toMatchObject({ activityCount: 87, sheetCount: 8, plannedCellCount: 821, importedExecutionCount: 0, preservedExtraActivities: 0 })
    const [importedActivities, importedExecutions, appliedProgram, documentHistory, roleLegend] = await Promise.all([
      inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id)),
      inMemoryDb.select().from(schema.pdtpExecutions),
      inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id)),
      inMemoryDb.select().from(schema.pdtpDocumentHistory).where(eq(schema.pdtpDocumentHistory.programId, program.id)),
      inMemoryDb.select().from(schema.pdtpRoleLegendEntries).where(eq(schema.pdtpRoleLegendEntries.programId, program.id)),
    ])
    expect(importedActivities).toHaveLength(87)
    expect(importedActivities.filter((activity) => activity.scheduleClassificationStatus === "needs_review")).toHaveLength(22)
    expect(importedActivities.filter((activity) => activity.scheduleClassificationStatus === "confirmed")).toHaveLength(65)
    expect(importedExecutions).toHaveLength(0)
    expect(appliedProgram[0]).toMatchObject({ documentCode: "RE-36", indicatorPeriodicity: "Mensual", measurementOwner: "Cada faena" })
    expect(documentHistory.map((entry) => entry.entryKind).sort()).toEqual(["approval", "change_control", "elaboration"])
    expect(documentHistory.find((entry) => entry.entryKind === "approval")?.linkedUserId).toBeNull()
    expect(roleLegend).toHaveLength(5)
    // Subconjunto exacto con `toEqual` estricto, no `annual` completo con
    // `toMatchObject`: la tarea 1.4 agregó `zeroActivityMonths`/
    // `zeroActivityIds` a `annual` (aquí serían casi todas las 87 actividades
    // importadas, irrelevante para lo que este caso de importación prueba).
    // `planned`/`executed`/`percent` — la fórmula que sí importa aquí —
    // quedan intactos.
    const importedAnnual = (await getPdtpComplianceIndicators(program.id, "ws-1"))?.annual
    const { planned: importedPlanned, executed: importedExecuted, percent: importedPercent } = importedAnnual!
    expect({ planned: importedPlanned, executed: importedExecuted, percent: importedPercent }).toEqual({ planned: 1013, executed: 0, percent: 0 })

    const { submitPdtpProgramForReview } = await import("@/lib/services/prevention-pdtp")
    await expect(submitPdtpProgramForReview(program.id, "user-1")).rejects.toThrow(/22 actividades.*requieren confirmar/i)

    await applyPdtpImportBatch({
      batchId: cleanStaged.batch.id,
      userId: "user-1",
      worksiteId: "ws-1",
      acceptMissingEvidence: true,
      acceptanceReason: "Reintento idempotente del lote validado",
      scope: ["ws-1"],
    })
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)

    await rollbackPdtpImportBatch({
      batchId: cleanStaged.batch.id,
      userId: "user-1",
      reason: "Restaurar el estado anterior de la prueba",
      scope: ["ws-1"],
    })
    const [rolledBackActivities, rolledBackExecutions, rolledBackChecklist, rolledBackSourceLink, rolledBackHistory, rolledBackRoleLegend] = await Promise.all([
      inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id)),
      inMemoryDb.select().from(schema.pdtpExecutions),
      inMemoryDb.select().from(schema.pdtpActivityChecklists).where(eq(schema.pdtpActivityChecklists.activityId, priorActivity.id)),
      inMemoryDb.select().from(schema.preventionPdtpSourceLinks).where(eq(schema.preventionPdtpSourceLinks.activityId, priorActivity.id)),
      inMemoryDb.select().from(schema.pdtpDocumentHistory).where(eq(schema.pdtpDocumentHistory.programId, program.id)),
      inMemoryDb.select().from(schema.pdtpRoleLegendEntries).where(eq(schema.pdtpRoleLegendEntries.programId, program.id)),
    ])
    expect(rolledBackActivities).toHaveLength(0)
    expect(rolledBackExecutions).toHaveLength(0)
    expect(rolledBackChecklist).toHaveLength(0)
    expect(rolledBackSourceLink).toHaveLength(0)
    expect(rolledBackHistory).toHaveLength(0)
    expect(rolledBackRoleLegend).toHaveLength(0)

    const cancellationProgram = await createLegacyPdtpProgramForTests({ year: 2027, title: "Prueba de cancelación persistente", userId: "user-1" })
    const cancelled = await stagePdtpXlsxImport({
      programId: cancellationProgram.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    await cancelPdtpImportBatch({
      batchId: cancelled.batch.id,
      userId: "user-1",
      reason: "Cancelar para verificar un nuevo análisis",
    })
    const [cancelledRow] = await inMemoryDb.select().from(schema.pdtpImportBatches)
      .where(eq(schema.pdtpImportBatches.id, cancelled.batch.id))
    expect(cancelledRow).toMatchObject({
      status: "cancelled",
      cancelledByUserId: "user-1",
      cancellationReason: "Cancelar para verificar un nuevo análisis",
    })
    const restaged = await stagePdtpXlsxImport({
      programId: cancellationProgram.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    expect(restaged.batch.id).not.toBe(cancelled.batch.id)
    expect(restaged.batch.status).toBe("staged")
  })

  it("preserves a historical execution while applying a planning-only base", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Prueba de atomicidad tardía", userId: "user-1" })
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpActivities).values({
      id: `${program.id}-activity-6-existing`,
      programId: program.id,
      n: 6,
      activity: "Actividad seis anterior",
      program: "Programa anterior",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      sourceSheetRow: 1,
      createdAt: now,
      updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpExecutions).values({
      id: "execution-conflict-before-import",
      activityId: `${program.id}-activity-6-existing`,
      worksiteId: "ws-1",
      year: 2026,
      month: 1,
      week: 4,
      executedQuantity: 1,
      status: "draft",
      idempotencyKey: "manual-conflict-before-import",
      createdAt: now,
      updatedAt: now,
    })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })

    await expect(applyPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      worksiteId: "ws-1",
      scope: ["ws-1"],
    })).resolves.toMatchObject({ importedExecutionCount: 0 })

    const [activitiesAfterFailure, executionsAfterFailure, scheduleAfterFailure, batchAfterFailure] = await Promise.all([
      inMemoryDb.select().from(schema.pdtpActivities).where(eq(schema.pdtpActivities.programId, program.id)),
      inMemoryDb.select().from(schema.pdtpExecutions),
      inMemoryDb.select().from(schema.pdtpActivitySchedule),
      inMemoryDb.select().from(schema.pdtpImportBatches).where(eq(schema.pdtpImportBatches.id, staged.batch.id)),
    ])
    expect(activitiesAfterFailure).toHaveLength(87)
    expect(activitiesAfterFailure.find((activity) => activity.n === 6)?.activity).not.toBe("Actividad seis anterior")
    expect(executionsAfterFailure).toHaveLength(1)
    expect(scheduleAfterFailure).toHaveLength(821)
    expect(batchAfterFailure[0]?.status).toBe("applied")
  })

  it("FR-10: con el programa activo la carga crea una revisión pendiente y no toca lo aprobado", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa activo con carga", userId: "user-1" })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const input = { bytes, fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", userId: "user-1" }

    // Estado de partida: el programa quedó cargado, aprobado y activo.
    const first = await stagePdtpXlsxImport({ ...input, programId: program.id })
    await applyPdtpImportBatch({ batchId: first.batch.id, userId: "user-1", scope: ["ws-1"] })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: new Date().toISOString() })
      .where(eq(schema.pdtpPrograms.id, program.id))
    // Lo aprobado diverge de la planilla en la actividad 6: la carga la debe «cambiar» sólo en la revisión.
    await inMemoryDb.update(schema.pdtpActivities).set({ activity: "Actividad seis aprobada" })
      .where(and(eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.n, 6)))

    // El mismo archivo no trae cambios: se dice, y no se abre una revisión vacía.
    await expect(stagePdtpXlsxImport({ ...input, programId: program.id })).rejects.toThrow(/ya está cargado en el programa 2026 v1/)
    expect(await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.year, 2026))).toHaveLength(1)
    // Con otro archivo (aquí, otro checksum para el lote ya aplicado) sí se prepara.
    await inMemoryDb.update(schema.pdtpImportBatches).set({ sourceChecksumSha256: "f".repeat(64) })
      .where(eq(schema.pdtpImportBatches.id, first.batch.id))

    const staged = await stagePdtpXlsxImport({ ...input, programId: program.id })
    expect(staged.preview.revision).toMatchObject({ version: 2, sourceProgramId: program.id })
    expect(staged.preview.counts.updates).toBeGreaterThanOrEqual(1)
    expect(staged.batch.programId).toBe(staged.preview.revision!.programId)
    expect(staged.preview.warnings.some((warning) => warning.includes("está activo y no se modifica"))).toBe(true)

    const applied = await applyPdtpImportBatch({ batchId: staged.batch.id, userId: "user-1", scope: ["ws-1"] })
    expect(applied).toMatchObject({ activityCount: 87, importedExecutionCount: 0 })

    const activity6 = async (programId: string) => (await inMemoryDb.select().from(schema.pdtpActivities)
      .where(and(eq(schema.pdtpActivities.programId, programId), eq(schema.pdtpActivities.n, 6))))[0]!.activity
    expect(await activity6(program.id)).toBe("Actividad seis aprobada")
    expect(await activity6(staged.preview.revision!.programId)).not.toBe("Actividad seis aprobada")
    const [active, revision] = await Promise.all([
      inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, program.id)).then((rows) => rows[0]!),
      inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.id, staged.preview.revision!.programId)).then((rows) => rows[0]!),
    ])
    expect(active.status).toBe("active")
    // La revisión conserva su linaje: la aprobación compara contra el programa activo.
    expect(revision).toMatchObject({ status: "draft", version: 2, sourceProgramId: program.id, creationMode: "program_copy" })
    const log = await inMemoryDb.select().from(schema.pdtpChangeLog).where(eq(schema.pdtpChangeLog.programId, revision.id))
    expect(log.some((entry) => entry.section === "import:apply" && (entry.note ?? "").includes("pendiente de aprobación"))).toBe(true)
  })

  it("FR-10: una planilla que no se puede leer no abre la revisión v+1 del programa activo", async () => {
    const { createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa activo con planilla rota", userId: "user-1" })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: new Date().toISOString() })
      .where(eq(schema.pdtpPrograms.id, program.id))
    // Un .xlsx válido como archivo, pero sin la hoja «General» del PDTP.
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet("Otra hoja")
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer())

    await expect(stagePdtpXlsxImport({
      programId: program.id, bytes, fileName: "sin-hoja-general.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", userId: "user-1",
    })).rejects.toThrow(/No se encontro la hoja/)
    // Antes la revisión se creaba primero: quedaba una v2 vacía colgando de un programa que no cambió.
    expect(await inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.year, 2026))).toHaveLength(1)
  })

  it("FR-10: la revisión abierta se reutiliza y cuenta para el archivo duplicado", async () => {
    const { readFile } = await import("node:fs/promises")
    const { applyPdtpImportBatch, createLegacyPdtpProgramForTests, stagePdtpXlsxImport } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa activo con revisión abierta", userId: "user-1" })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const input = { bytes, fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", userId: "user-1" }
    const first = await stagePdtpXlsxImport({ ...input, programId: program.id })
    await applyPdtpImportBatch({ batchId: first.batch.id, userId: "user-1", scope: ["ws-1"] })
    await inMemoryDb.update(schema.pdtpPrograms).set({ status: "active", activatedAt: new Date().toISOString() })
      .where(eq(schema.pdtpPrograms.id, program.id))
    // El lote del programa vigente ya no es «el mismo archivo»: así la carga llega a la revisión.
    await inMemoryDb.update(schema.pdtpImportBatches).set({ sourceChecksumSha256: "f".repeat(64) })
      .where(eq(schema.pdtpImportBatches.id, first.batch.id))
    const programsOfYear = async () => inMemoryDb.select().from(schema.pdtpPrograms).where(eq(schema.pdtpPrograms.year, 2026))

    const staged = await stagePdtpXlsxImport({ ...input, programId: program.id })
    expect(staged.preview.revision).toMatchObject({ version: 2 })
    expect(await programsOfYear()).toHaveLength(2)

    // El mismo archivo, con el preview aún pendiente en la revisión: devuelve ese preview, no abre una v3.
    const again = await stagePdtpXlsxImport({ ...input, programId: program.id })
    expect(again.batch.id).toBe(staged.batch.id)
    expect(await programsOfYear()).toHaveLength(2)

    // Una carga nueva (otro checksum) entra a la MISMA revisión abierta.
    await inMemoryDb.update(schema.pdtpImportBatches).set({ sourceChecksumSha256: "e".repeat(64) })
      .where(eq(schema.pdtpImportBatches.id, staged.batch.id))
    const second = await stagePdtpXlsxImport({ ...input, programId: program.id })
    expect(second.batch.id).not.toBe(staged.batch.id)
    expect(second.batch.programId).toBe(staged.batch.programId)
    expect(await programsOfYear()).toHaveLength(2)

    // Ya aplicado en la revisión abierta: el archivo no trae cambios y se dice, sin abrir otra.
    await applyPdtpImportBatch({ batchId: second.batch.id, userId: "user-1", scope: ["ws-1"] })
    await expect(stagePdtpXlsxImport({ ...input, programId: program.id })).rejects.toThrow(/ya está cargado en la revisión v2/)
    expect(await programsOfYear()).toHaveLength(2)
  })

  it("preserves declared document identities and links them only through explicit reconciliation", async () => {
    const { createLegacyPdtpProgramForTests, getPdtpDocumentMetadata, reconcilePdtpDeclaredActor } = await import("@/lib/services/prevention-pdtp")
    const { computePdtpProgramContentDigest } = await import("@/lib/services/pdtp/content-digest")
    const program = await createLegacyPdtpProgramForTests({ year: 2032, title: "Programa con historia documental", userId: "user-1" })
    const now = new Date().toISOString()
    await inMemoryDb.insert(schema.pdtpImportBatches).values({
      id: "batch-document-history",
      programId: program.id,
      status: "applied",
      adapterCode: "pdtp_2026_xlsx_v1",
      sourceFileName: "referencia.xlsx",
      sourceMimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sourceSizeBytes: 1,
      sourceChecksumSha256: "a".repeat(64),
      previewJson: {},
      metadataJson: {},
      warningsJson: [],
      requestedByUserId: "user-1",
      appliedByUserId: "user-1",
      createdAt: now,
      updatedAt: now,
      appliedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpDocumentHistory).values({
      id: "declared-approval",
      programId: program.id,
      entryKind: "approval",
      stableKey: "approval",
      declaredActorName: "Nombre conservado del documento",
      declaredActorTitle: "Cargo declarado",
      declaredAtText: "23-12-2025",
      sourceImportBatchId: "batch-document-history",
      createdAt: now,
      updatedAt: now,
    })
    await inMemoryDb.insert(schema.pdtpRoleLegendEntries).values({
      id: "declared-role-prf",
      programId: program.id,
      code: "PRF",
      label: "Prevencionista de Riesgos de Faena",
      sourceImportBatchId: "batch-document-history",
      createdAt: now,
    })

    const beforeDigest = await computePdtpProgramContentDigest(program.id)
    const before = await getPdtpDocumentMetadata(program.id)
    expect(before.history[0]).toMatchObject({
      linkedUserName: null,
      adapterCode: "pdtp_2026_xlsx_v1",
      entry: { declaredActorName: "Nombre conservado del documento", linkedUserId: null },
    })
    expect(before.roleLegend[0]).toMatchObject({ adapterCode: "pdtp_2026_xlsx_v1", entry: { code: "PRF" } })

    const reconciled = await reconcilePdtpDeclaredActor({
      historyEntryId: "declared-approval",
      linkedUserId: "user-legal",
      actorUserId: "user-1",
      reason: "Identidad contrastada con el registro corporativo",
    })
    const afterDigest = await computePdtpProgramContentDigest(program.id)
    expect(reconciled).toMatchObject({
      declaredActorName: "Nombre conservado del documento",
      linkedUserId: "user-legal",
      reconciledByUserId: "user-1",
      reconciliationReason: "Identidad contrastada con el registro corporativo",
    })
    expect(afterDigest.digest).not.toBe(beforeDigest.digest)
  })

  it("repeats the 2026 post-import bootstrap without duplicating template versions", async () => {
    const { readFile } = await import("node:fs/promises")
    const {
      applyPdtpImportBatch,
      createLegacyPdtpProgramForTests,
      createPdtpTemplateVersion,
      finalizePdtpImportBootstrap,
      rollbackPdtpImportBatch,
      stagePdtpXlsxImport,
      publishPdtpBase2026Revision,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Bootstrap repetible 2026", userId: "user-1" })
    const bytes = await readFile(path.resolve(process.cwd(), PDTP_2026_SOURCE.repoPath))
    const staged = await stagePdtpXlsxImport({
      programId: program.id,
      bytes,
      fileName: "PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      userId: "user-1",
    })
    await applyPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      worksiteId: "ws-1",
      acceptMissingEvidence: true,
      acceptanceReason: "Ejecuciones históricas validadas para bootstrap",
      scope: ["ws-1"],
    })

    await expect(createPdtpTemplateVersion({
      sourceProgramId: program.id,
      name: "Referencia preventiva 2026",
      userId: "user-1",
      skipIfUnchanged: true,
    })).rejects.toThrow(/sin confirmar cuándo se realizan/i)
    await inMemoryDb.update(schema.pdtpActivities).set({ scheduleClassificationStatus: "confirmed" })
      .where(eq(schema.pdtpActivities.programId, program.id))
    const firstTemplate = await publishPdtpBase2026Revision({
      sourceProgramId: program.id,
      sourceChecksumSha256: staged.batch.sourceChecksumSha256,
      userId: "user-1",
    })
    await finalizePdtpImportBootstrap({
      batchId: staged.batch.id,
      userId: "user-1",
      checklistIdsCreated: [],
      templateIdCreated: firstTemplate.template.id,
      templateVersionIdCreated: firstTemplate.version.id,
    })
    const secondTemplate = await publishPdtpBase2026Revision({
      sourceProgramId: program.id,
      sourceChecksumSha256: staged.batch.sourceChecksumSha256,
      userId: "user-1",
    })
    const artifactsAfterRetry = await finalizePdtpImportBootstrap({
      batchId: staged.batch.id,
      userId: "user-1",
      checklistIdsCreated: [],
    })

    expect(secondTemplate).toMatchObject({ unchanged: true })
    expect(secondTemplate.version.id).toBe(firstTemplate.version.id)
    expect(artifactsAfterRetry).toMatchObject({
      checklistIdsCreated: [],
      templateIdCreated: firstTemplate.template.id,
      templateVersionIdCreated: firstTemplate.version.id,
    })
    // Una importación cruda no crea checklists: el instrumento de la actividad
    // es su plantilla de inspección. Las filas de `pdtp_activity_checklists`
    // sólo nacen al copiar hacia adelante un snapshot ya firmado.
    expect(await inMemoryDb.select().from(schema.pdtpActivityChecklists)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpProgramTemplateVersions)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)

    await rollbackPdtpImportBatch({
      batchId: staged.batch.id,
      userId: "user-1",
      reason: "Revertir bootstrap completo durante la prueba",
      scope: ["ws-1"],
    })
    expect(await inMemoryDb.select().from(schema.pdtpActivities)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpActivityChecklists)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.pdtpProgramTemplateVersions)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.pdtpProgramTemplates)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.pdtpExecutions)).toHaveLength(0)
  })

  it("operates triggered obligations idempotently, separates sin casos and closes only after approval", async () => {
    await seedMissingPublishedMipers(inMemoryDb) // PRG-01: cada faena necesita su MIPER vigente
    const {
      addPdtpActivity,
      approvePdtpExecution,
      approvePdtpProgramJdpr,
      cancelPdtpObligation,
      createPdtpObligation,
      createLegacyPdtpProgramForTests,
      getPdtpDemandIndicator,
      listPdtpDemandActivities,
      listPdtpObligationReminderCandidates,
      listPdtpObligations,
      recordPdtpObligationReminder,
      refreshPdtpObligationStatuses,
      rejectPdtpExecution,
      reportPdtpObligation,
      signPdtpProgramLegal,
      submitPdtpProgramForReview,
      activatePdtpProgram,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa operacional por eventos", userId: "user-1" })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Investigar y cerrar una desviación crítica",
      program: "Abrir el caso, investigar y documentar el cierre",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "triggered",
      scheduleClassificationStatus: "confirmed",
      triggerType: "incident_closed",
      triggerDescription: "Cuando se registra una desviación crítica",
      dueDays: 2,
      evidenceRequirement: "Informe de investigación y evidencia de cierre",
      indicatorMode: "closed_on_time",
      targetValue: 100,
      targetUnit: "%",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    // PREV-B02: el respaldo de este caso vive en el expediente del incidente;
    // la actividad declara explícitamente que basta la observación escrita.
    await inMemoryDb.update(schema.pdtpActivities).set({ manualEvidencePolicy: "declaration_allowed" })
      .where(eq(schema.pdtpActivities.id, activity.id))
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "constancia" })
      .where(eq(schema.pdtpActivities.id, activity.id))
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")

    expect(await getPdtpDemandIndicator({ programId: program.id, worksiteId: "ws-1", scope: ["ws-1"] }))
      .toMatchObject({ state: "no_cases", caseCount: 0, rate: null })
    expect((await listPdtpDemandActivities()).map((item) => item.id)).toContain(activity.id)

    const currentSourceAt = new Date(Date.now() - 60_000).toISOString()
    const firstInput = {
      activityId: activity.id,
      worksiteId: "ws-1",
      origin: "manual" as const,
      clientRequestId: "incident:case-1",
      sourceType: "incident",
      sourceId: "case-1",
      sourceOccurredAt: currentSourceAt,
      plannedQuantity: 1,
      manualReason: "Caso operacional validado por la persona responsable",
    }
    await expect(createPdtpObligation({
      activityId: activity.id,
      worksiteId: "ws-1",
      origin: "integration",
      sourceType: "incident",
      sourceId: "case-without-timestamp",
      userId: "user-1",
      scope: ["ws-1"],
    })).rejects.toThrow(/fecha y hora del evento/i)
    await expect(createPdtpObligation({ ...firstInput, userId: "user-1", scope: [] })).rejects.toThrow(/sin acceso/i)
    const first = await createPdtpObligation({ ...firstInput, userId: "user-1", scope: ["ws-1"] })
    const retried = await createPdtpObligation({ ...firstInput, userId: "user-1", scope: ["ws-1"] })
    expect(first.created).toBe(true)
    expect(retried).toMatchObject({ created: false, obligation: { id: first.obligation.id } })

    const oldSourceAt = new Date(Date.now() - 10 * 86_400_000).toISOString()
    const second = await createPdtpObligation({
      ...firstInput,
      clientRequestId: "incident:case-2",
      sourceId: "case-2",
      sourceOccurredAt: oldSourceAt,
      userId: "user-1",
      scope: ["ws-1"],
    })
    await refreshPdtpObligationStatuses()
    const queue = await listPdtpObligations({ scope: ["ws-1"], programId: program.id })
    expect(queue).toHaveLength(2)
    expect(queue.find((item) => item.obligation.id === second.obligation.id)?.obligation.status).toBe("overdue")

    const reminderCandidates = await listPdtpObligationReminderCandidates({ scope: ["ws-1"] })
    expect(reminderCandidates.find((item) => item.obligation.id === second.obligation.id)?.window).toBe("overdue")
    const reminder = await recordPdtpObligationReminder({
      obligationId: second.obligation.id,
      recipientUserId: "user-1",
      window: "overdue",
    })
    const reminderRetry = await recordPdtpObligationReminder({
      obligationId: second.obligation.id,
      recipientUserId: "user-1",
      window: "overdue",
    })
    expect(reminder.created).toBe(true)
    expect(reminderRetry.created).toBe(false)

    await expect(reportPdtpObligation({ obligationId: first.obligation.id, executedQuantity: 1, userId: "user-1", scope: ["ws-1"] }))
      .rejects.toThrow(/evidencia requerida/i)
    const firstReport = await reportPdtpObligation({
      obligationId: first.obligation.id,
      executedQuantity: 1,
      evidenceText: "Informe y fotografías revisadas en el expediente del incidente",
      userId: "user-1",
      scope: ["ws-1"],
    })
    const firstReportRetry = await reportPdtpObligation({
      obligationId: first.obligation.id,
      executedQuantity: 1,
      evidenceText: "Informe y fotografías revisadas en el expediente del incidente",
      userId: "user-1",
      scope: ["ws-1"],
    })
    const secondReport = await reportPdtpObligation({
      obligationId: second.obligation.id,
      executedQuantity: 1,
      evidenceText: "Informe tardío asociado al segundo expediente",
      userId: "user-1",
      scope: ["ws-1"],
    })
    expect(firstReport.obligation.status).toBe("reported")
    expect(firstReportRetry.created).toBe(false)
    expect(secondReport.obligation.status).toBe("reported")
    const obligationExecutions = await inMemoryDb.select().from(schema.pdtpExecutions)
      .where(eq(schema.pdtpExecutions.activityId, activity.id))
    expect(obligationExecutions).toHaveLength(2)
    expect(new Set(obligationExecutions.map((execution) => `${execution.year}-${execution.month}-${execution.week}`)).size).toBe(1)

    await rejectPdtpExecution(secondReport.execution.id, "user-jdpr", "La evidencia debe corregirse antes del cierre", ["ws-1"])
    await cancelPdtpObligation({
      obligationId: second.obligation.id,
      reason: "El caso fue fusionado formalmente con otro expediente",
      userId: "user-1",
      scope: ["ws-1"],
    })
    await approvePdtpExecution(firstReport.execution.id, "user-jdpr", ["ws-1"])

    expect(await getPdtpDemandIndicator({ programId: program.id, worksiteId: "ws-1", scope: ["ws-1"] })).toMatchObject({
      state: "with_cases",
      caseCount: 1,
      completed: 1,
      onTime: 1,
      rate: 1,
    })
    const [closed, cancelled] = await Promise.all([
      inMemoryDb.select().from(schema.pdtpObligations).where(eq(schema.pdtpObligations.id, first.obligation.id)),
      inMemoryDb.select().from(schema.pdtpObligations).where(eq(schema.pdtpObligations.id, second.obligation.id)),
    ])
    expect(closed[0]?.status).toBe("completed")
    expect(cancelled[0]).toMatchObject({ status: "cancelled", cancellationReason: "El caso fue fusionado formalmente con otro expediente" })
  })

  it("getPdtpComplianceIndicators mide closed_on_time por obligaciones vencidas ese mes (Fase 3, 2026-09-02)", async () => {
    await seedMissingPublishedMipers(inMemoryDb) // PRG-01: cada faena necesita su MIPER vigente
    const {
      addPdtpActivity,
      approvePdtpExecution,
      approvePdtpProgramJdpr,
      cancelPdtpObligation,
      createPdtpObligation,
      createLegacyPdtpProgramForTests,
      getPdtpComplianceIndicators,
      getPdtpComplianceByCategoryForScope,
      reportPdtpObligation,
      signPdtpProgramLegal,
      submitPdtpProgramForReview,
      activatePdtpProgram,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2026, title: "Programa closed_on_time", userId: "user-1" })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Cerrar el caso dentro del plazo del RE-20",
      program: "Abrir, investigar y cerrar cada caso",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "on_demand",
      scheduleClassificationStatus: "confirmed",
      dueDays: 2,
      evidenceRequirement: "Evidencia del cierre",
      indicatorMode: "closed_on_time",
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "constancia" })
      .where(eq(schema.pdtpActivities.id, activity.id))
    // PDTP-003: el fixture no asocia faenas; se declara el alcance corporativo,
    // que es lo que este programa ya significaba antes de tener que decirlo.
    await inMemoryDb.update(schema.pdtpPrograms).set({ appliesToAllWorksites: true })
      .where(eq(schema.pdtpPrograms.id, program.id))
    await submitPdtpProgramForReview(program.id, "user-1")
    await approvePdtpProgramJdpr(program.id, "user-jdpr")
    await signPdtpProgramLegal(program.id, "user-legal", LEGAL_DECLARATION)
    await activatePdtpProgram(program.id, "user-jdpr")
    await inMemoryDb.update(schema.pdtpPrograms).set({ activatedAt: "2026-01-01T15:00:00.000Z" }).where(eq(schema.pdtpPrograms.id, program.id))

    // Sin casos en marzo: el mes no debe aportar ni planned ni executed.
    const beforeAny = await getPdtpComplianceIndicators(program.id, "ws-1")
    expect(beforeAny?.monthly[2]).toMatchObject({ planned: 0, executed: 0, percent: null })

    // Caso 1: vence el 3 de marzo (occurredAt 1 de marzo + dueDays 2), se
    // reporta y aprueba a tiempo.
    const onTime = await createPdtpObligation({
      activityId: activity.id, worksiteId: "ws-1", origin: "integration",
      sourceType: "incident", sourceId: "case-on-time", sourceOccurredAt: "2026-03-01T12:00:00.000Z",
      userId: "user-1", scope: ["ws-1"],
    })
    const onTimeReport = await reportPdtpObligation({
      obligationId: onTime.obligation.id, executedQuantity: 1, evidenceText: "Cierre a tiempo",
      reportedAt: "2026-03-02T12:00:00.000Z", userId: "user-1", scope: ["ws-1"],
    })
    await approvePdtpExecution(onTimeReport.execution.id, "user-jdpr", ["ws-1"])

    // Caso 2: mismo mes de vencimiento, se reporta después del plazo.
    const late = await createPdtpObligation({
      activityId: activity.id, worksiteId: "ws-1", origin: "integration",
      sourceType: "incident", sourceId: "case-late", sourceOccurredAt: "2026-03-05T12:00:00.000Z",
      userId: "user-1", scope: ["ws-1"],
    })
    const lateReport = await reportPdtpObligation({
      obligationId: late.obligation.id, executedQuantity: 1, evidenceText: "Cierre fuera de plazo",
      reportedAt: "2026-03-10T12:00:00.000Z", userId: "user-1", scope: ["ws-1"],
    })
    await approvePdtpExecution(lateReport.execution.id, "user-jdpr", ["ws-1"])

    // Caso 3: cancelado — no debe contar ni en el denominador.
    const cancelledCase = await createPdtpObligation({
      activityId: activity.id, worksiteId: "ws-1", origin: "integration",
      sourceType: "incident", sourceId: "case-cancelled", sourceOccurredAt: "2026-03-08T12:00:00.000Z",
      userId: "user-1", scope: ["ws-1"],
    })
    await cancelPdtpObligation({ obligationId: cancelledCase.obligation.id, reason: "Caso duplicado, se fusionó con otro expediente", userId: "user-1", scope: ["ws-1"] })

    const result = await getPdtpComplianceIndicators(program.id, "ws-1")
    // Denominador 2 (el cancelado no cuenta), numerador 1 (sólo el cerrado a tiempo).
    expect(result?.monthly[2]).toMatchObject({ planned: 2, executed: 1, percent: 0.5 })
    // Un mes sin casos sigue sin aportar nada, no un 0 %.
    expect(result?.monthly[5]).toMatchObject({ planned: 0, executed: 0, percent: null })

    // El desglose por eje también los cuenta (2026-09-03): antes estas
    // actividades aportaban planned=0 y desaparecían de su eje, porque son
    // `on_demand` y no tienen celdas de cronograma. La unidad es el caso.
    const byCategory = await getPdtpComplianceByCategoryForScope(program.id, ["ws-1"])
    expect(byCategory).toEqual([
      { category: "Sin objetivo asignado", unassigned: true, planned: 2, executed: 1, percent: 0.5 },
    ])
  })

  it("verifies legacy signed digests with their stored snapshot schema", async () => {
    const {
      computePdtpProgramContentDigest,
      computePdtpProgramContentDigestForStoredVersion,
      addPdtpActivity,
      createLegacyPdtpProgramForTests,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2038, title: "Programa con huella histórica", userId: "user-1" })
    await addPdtpActivity({
      programId: program.id,
      activity: "Actividad histórica",
      program: "Control preventivo",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "Prevencionista",
      scheduleMode: "scheduled",
      recurrenceRule: { frequency: "annual", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
      sheetCodes: ["pdtp_general"],
    }, "user-1")
    const [activity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, program.id)).limit(1)
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "constancia" })
      .where(eq(schema.pdtpActivities.id, activity!.id))
    const legacy = await computePdtpProgramContentDigest(program.id, undefined, { schemaVersion: 13 })
    await inMemoryDb.update(schema.pdtpPrograms).set({
      contentDigest: legacy.digest,
      reviewSnapshotJson: legacy.snapshot,
    }).where(eq(schema.pdtpPrograms.id, program.id))
    await inMemoryDb.update(schema.pdtpActivities).set({ mechanism: "enganche" })
      .where(eq(schema.pdtpActivities.id, activity!.id))

    const stored = await computePdtpProgramContentDigestForStoredVersion(program.id)
    const current = await computePdtpProgramContentDigest(program.id)
    expect(stored.schemaVersion).toBe(13)
    expect(stored.digest).toBe(legacy.digest)
    expect(current.digest).not.toBe(legacy.digest)
  })

  /**
   * I3 (QA 2026-09-16, ronda de arreglos): el builder sólo sabe deshacer los
   * cambios de forma de `schemaVersion` ≥13, ≥14, ≥15 y ≥16
   * (executorAssignments, mechanism, alcance corporativo y objetivos); las
   * versiones 9 a 11 quedan incorporadas sin condición y no
   * hay forma de reproducir cómo se veía la huella antes de esos cambios. Sin
   * esta compuerta, verificar un programa firmado en, por ejemplo, la versión
   * 10 devolvía en silencio un digest que nunca coincide con el firmado —
   * indistinguible de un drift de contenido real. Fija que en vez de eso la
   * ruta de verificación falle con un error explícito y legible.
   */
  it("rechaza explícitamente verificar una huella firmada en un esquema anterior al reconstruible", async () => {
    const {
      computePdtpProgramContentDigestForStoredVersion,
      PdtpUnreconstructibleContentSchemaError,
      MIN_RECONSTRUCTIBLE_PDTP_CONTENT_SCHEMA_VERSION,
      createLegacyPdtpProgramForTests,
    } = await import("@/lib/services/prevention-pdtp")
    expect(MIN_RECONSTRUCTIBLE_PDTP_CONTENT_SCHEMA_VERSION).toBe(12)

    const program = await createLegacyPdtpProgramForTests({ year: 2039, title: "Programa con huella pre-12", userId: "user-1" })
    // No importa que este `contentDigest` no derive de nada real: el punto es
    // que la ruta de verificación ni siquiera debe intentar compararlo, sino
    // rechazar la versión de esquema antes de calcular nada.
    await inMemoryDb.update(schema.pdtpPrograms).set({
      contentDigest: "f".repeat(64),
      reviewSnapshotJson: { schemaVersion: 10 },
    }).where(eq(schema.pdtpPrograms.id, program.id))

    await expect(computePdtpProgramContentDigestForStoredVersion(program.id))
      .rejects.toBeInstanceOf(PdtpUnreconstructibleContentSchemaError)
    await expect(computePdtpProgramContentDigestForStoredVersion(program.id))
      .rejects.toThrow(/esquema anterior al mínimo|esquema 10/)
  })

  it("no asume el esquema actual cuando una huella histórica no lo declaró", async () => {
    const {
      computePdtpProgramContentDigestForStoredVersion,
      PdtpContentSchemaVersionMissingError,
      createLegacyPdtpProgramForTests,
    } = await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({ year: 2040, title: "Programa con esquema ausente", userId: "user-1" })
    await inMemoryDb.update(schema.pdtpPrograms).set({
      contentDigest: "e".repeat(64),
      reviewSnapshotJson: null,
    }).where(eq(schema.pdtpPrograms.id, program.id))

    await expect(computePdtpProgramContentDigestForStoredVersion(program.id))
      .rejects.toBeInstanceOf(PdtpContentSchemaVersionMissingError)
    await expect(computePdtpProgramContentDigestForStoredVersion(program.id))
      .rejects.toThrow(/sin versión de esquema declarada/i)
  })

  // PGlite conserva el lock de `FOR UPDATE` hasta cerrar el archivo de
  // pruebas, a diferencia de PostgreSQL que lo libera al cerrar la
  // transacción. Este caso queda al final para probar la contención real sin
  // contaminar los fixtures históricos que lo siguen en el emulador.
  it("creates one v+1 revision concurrently and never copies executions or approval decisions", async () => {
    const {
      comparePdtpRevisionToCurrentBase,
      buildPdtpProgramContentSnapshot,
      createPdtpRevision,
      createPdtpTemplateVersion,
      decidePdtpRevisionDiff,
      listPdtpRevisionDiffDecisions,
      markPdtpExecution,
    } = await import("@/lib/services/prevention-pdtp")
    const source = await loadActiveCatalog()
    await inMemoryDb.update(schema.pdtpPrograms).set({
      complianceTarget: 0.84,
      // PostgreSQL `real` enforces una suma estricta (sin epsilon) de uno;
      // estas fracciones son exactamente representables en binario.
      pesoEjecucion: 0.625,
      pesoVerificacion: 0.25,
      pesoCierre: 0.125,
    }).where(eq(schema.pdtpPrograms.id, source.id))
    const [sourceActivity] = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, source.id))
      .limit(1)
    await markPdtpExecution({
      activityId: sourceActivity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 2,
      week: 1,
      executedQuantity: 1,
      evidenceText: "Evidencia que debe permanecer en v1",
      evidenceUrl: GENERIC_EVIDENCE_URL,
    }, "user-1", ["ws-1"])
    await inMemoryDb.insert(schema.pdtpActivityScheduleOverrides).values({
      id: "revision-diff-override-source",
      activityId: sourceActivity!.id,
      worksiteId: "ws-1",
      year: 2026,
      month: 2,
      week: 1,
      plannedQuantity: 4,
      updatedByUserId: "user-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    })
    await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Base preventiva 2026",
      userId: "user-1",
      allowUnclassifiedBaseActivities: true,
    })

    /* La membresía viaja a la versión nueva conservando SU fecha de
     * incorporación. Es el dato desde el cual se calcula qué le exige el
     * programa a esta faena: escribir la fecha de la copia haría que cada
     * versión declarara que todas las faenas entraron ese día, y versionar en
     * noviembre borraría el año entero de su denominador. */
    await inMemoryDb.insert(schema.pdtpProgramWorksites).values({
      id: "pw-revision-addedat",
      programId: source.id,
      worksiteId: "ws-1",
      isActive: true,
      addedByUserId: "user-1",
      addedAt: "2026-01-15T12:00:00.000Z",
    })

    const revisions = await Promise.all([
      createPdtpRevision({ sourceProgramId: source.id, userId: "user-1" }),
      createPdtpRevision({ sourceProgramId: source.id, userId: "user-1" }),
    ])
    expect(new Set(revisions.map((revision) => revision.programId))).toEqual(new Set(["pdtp-2026-v2"]))

    const revision = revisions[0]!.program
    expect(revision).toMatchObject({
      year: 2026,
      version: 2,
      status: "draft",
      sourceProgramId: source.id,
      sourceContentVersion: source.contentVersion,
      complianceTarget: 0.84,
      pesoEjecucion: 0.625,
      pesoVerificacion: 0.25,
      pesoCierre: 0.125,
    })
    const [sourceAfter] = await inMemoryDb.select().from(schema.pdtpPrograms)
      .where(eq(schema.pdtpPrograms.id, source.id))
    expect(sourceAfter?.status).toBe("active")

    const revisionActivities = await inMemoryDb.select().from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.programId, revision.id))
    const revisionSchedule = await inMemoryDb.select().from(schema.pdtpActivitySchedule)
      .where(inArray(schema.pdtpActivitySchedule.activityId, revisionActivities.map((activity) => activity.id)))
    const revisionExecutions = await inMemoryDb.select().from(schema.pdtpExecutions)
      .where(inArray(schema.pdtpExecutions.activityId, revisionActivities.map((activity) => activity.id)))
    const revisionDecisions = await inMemoryDb.select().from(schema.pdtpApprovalDecisions)
      .where(eq(schema.pdtpApprovalDecisions.programId, revision.id))
    const [revisionMembership] = await inMemoryDb.select().from(schema.pdtpProgramWorksites)
      .where(eq(schema.pdtpProgramWorksites.programId, revision.id))
    expect(revisionMembership?.worksiteId).toBe("ws-1")
    expect(new Date(revisionMembership!.addedAt).toISOString()).toBe("2026-01-15T12:00:00.000Z")

    expect(revisionActivities).toHaveLength(87)
    expect(new Set(revisionSchedule.map((cell) => cell.year))).toEqual(new Set([2026]))
    expect(revisionExecutions).toHaveLength(0)
    expect(revisionDecisions).toHaveLength(0)

    await inMemoryDb.update(schema.pdtpActivities)
      .set({ notes: "Cambio publicado por la Base preventiva v2." })
      .where(eq(schema.pdtpActivities.id, sourceActivity!.id))
    await inMemoryDb.update(schema.pdtpActivityScheduleOverrides)
      .set({ plannedQuantity: 7, updatedAt: "2026-02-01T00:00:00.000Z" })
      .where(eq(schema.pdtpActivityScheduleOverrides.id, "revision-diff-override-source"))
    await inMemoryDb.insert(schema.pdtpSheets).values({
      id: "source-base-new-sheet",
      code: "base_nuevo",
      programId: source.id,
      label: "Nueva vista de la Base",
      area: "prevencion",
      defaultScopeRoles: ["prevencionista"],
      isActive: true,
    })
    await inMemoryDb.insert(schema.pdtpSheetActivities).values({
      id: "source-base-new-sheet-activity",
      sheetId: "source-base-new-sheet",
      sheetCode: "base_nuevo",
      activityId: sourceActivity!.id,
      sheetRow: 1,
      displayOrder: 1,
    })
    const baseV2 = await createPdtpTemplateVersion({
      sourceProgramId: source.id,
      name: "Base preventiva 2026",
      userId: "user-1",
      allowUnclassifiedBaseActivities: true,
    })
    // Una Base histórica puede no traer todavía la identidad de catálogo. La
    // revisión sí la conserva; el comparador debe caer al número compartido,
    // no presentar la actividad como alta y baja simultáneas.
    const legacyBaseSnapshot = structuredClone(baseV2.version.snapshotJson) as {
      activities?: Array<Record<string, unknown>>
    }
    const legacyBaseActivity = legacyBaseSnapshot.activities?.find((activity) => activity.n === sourceActivity!.n)
    if (legacyBaseActivity) {
      delete legacyBaseActivity.catalogActivityId
      delete legacyBaseActivity.catalogRevision
    }
    await inMemoryDb.update(schema.pdtpProgramTemplateVersions)
      .set({ snapshotJson: legacyBaseSnapshot })
      .where(eq(schema.pdtpProgramTemplateVersions.id, baseV2.version.id))
    const diff = await comparePdtpRevisionToCurrentBase(revision.id)
    // El resumen cuenta deltas reales: la revisión mantiene el override 4 y
    // la Base vigente ya tiene 7; los ajustes restantes no se inflan por el
    // mero hecho de existir en ambas fotos.
    expect(diff?.worksiteAdjustments).toBe(1)
    expect(diff?.worksiteExclusions).toBe(0)
    expect(diff?.retiredActivities).toBe(0)
    expect(diff?.addedActivities).toBe(0)
    expect(diff?.missingActivities).toBe(0)
    const changed = diff?.items.find((item) => item.activityNumber === sourceActivity!.n)
    expect(changed).toMatchObject({ kind: "catalog_revision_changed" })

    // Repetir la misma decisión debe ser idempotente: no vuelve a mutar la
    // revisión ni agrega otra entrada de bitácora.
    const keptActivity = revisionActivities.find((activity) => activity.n !== sourceActivity!.n)!
    await inMemoryDb.update(schema.pdtpActivities).set({ notes: "Diferencia local que se conserva" })
      .where(eq(schema.pdtpActivities.id, keptActivity.id))
    const keptDiff = await comparePdtpRevisionToCurrentBase(revision.id)
    const keptItem = keptDiff?.items.find((item) => item.activityNumber === keptActivity.n)
    expect(keptItem).toMatchObject({ kind: "content_changed" })
    await decidePdtpRevisionDiff({
      programId: revision.id,
      activityIdentity: keptItem!.identity,
      decision: "kept",
      userId: "user-1",
    })
    const logAfterFirstKeep = await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.programId, revision.id))
    await decidePdtpRevisionDiff({
      programId: revision.id,
      activityIdentity: keptItem!.identity,
      decision: "kept",
      userId: "user-1",
    })
    const logAfterSecondKeep = await inMemoryDb.select().from(schema.pdtpChangeLog)
      .where(eq(schema.pdtpChangeLog.programId, revision.id))
    expect(logAfterSecondKeep).toHaveLength(logAfterFirstKeep.length)

    await decidePdtpRevisionDiff({
      programId: revision.id,
      activityIdentity: changed!.identity,
      decision: "applied",
      userId: "user-1",
    })
    await expect(decidePdtpRevisionDiff({
      programId: revision.id,
      activityIdentity: changed!.identity,
      decision: "applied",
      userId: "user-1",
    })).resolves.toMatchObject({ decision: "applied", activityIdentity: changed!.identity })
    await expect(decidePdtpRevisionDiff({
      programId: revision.id,
      activityIdentity: changed!.identity,
      decision: "kept",
      userId: "user-1",
    })).rejects.toThrow(/ya tiene una decisión/i)
    const afterSnapshot = await buildPdtpProgramContentSnapshot(revision.id) as { activities: Array<Record<string, unknown>> }
    const [storedBaseV2] = await inMemoryDb.select({ snapshotJson: schema.pdtpProgramTemplateVersions.snapshotJson })
      .from(schema.pdtpProgramTemplateVersions)
      .where(eq(schema.pdtpProgramTemplateVersions.id, baseV2.version.id))
      .limit(1)
    const baseSnapshot = storedBaseV2!.snapshotJson as { activities: Array<Record<string, unknown>> }
    const appliedActivity = afterSnapshot.activities.find((activity) => activity.n === sourceActivity!.n)!
    const baseActivity = baseSnapshot.activities.find((activity) => activity.n === sourceActivity!.n)!
    const differentKeys = [...new Set([...Object.keys(appliedActivity), ...Object.keys(baseActivity)])]
      // Una Base histórica puede omitir columnas que el snapshot actual
      // serializa como null; ambas formas representan la misma ausencia.
      .filter((key) => JSON.stringify(appliedActivity[key] ?? null) !== JSON.stringify(baseActivity[key] ?? null))
    expect(differentKeys).toEqual([])
    const [appliedOverride] = await inMemoryDb.select().from(schema.pdtpActivityScheduleOverrides)
      .where(and(
        eq(schema.pdtpActivityScheduleOverrides.activityId, revisionActivities.find((activity) => activity.n === sourceActivity!.n)!.id),
        eq(schema.pdtpActivityScheduleOverrides.worksiteId, "ws-1"),
      ))
    expect(appliedOverride?.plannedQuantity).toBe(7)
    const [copiedSheet] = await inMemoryDb.select().from(schema.pdtpSheets)
      .where(and(eq(schema.pdtpSheets.programId, revision.id), eq(schema.pdtpSheets.code, "base_nuevo")))
    expect(copiedSheet).toMatchObject({ label: "Nueva vista de la Base", area: "prevencion" })
    const [copiedMembership] = await inMemoryDb.select().from(schema.pdtpSheetActivities)
      .where(and(
        eq(schema.pdtpSheetActivities.sheetId, copiedSheet!.id),
        eq(schema.pdtpSheetActivities.activityId, revisionActivities.find((activity) => activity.n === sourceActivity!.n)!.id),
      ))
    expect(copiedMembership).toBeDefined()
    expect(await listPdtpRevisionDiffDecisions(revision.id, baseV2.version.id))
      .toEqual(expect.arrayContaining([expect.objectContaining({ activityIdentity: changed!.identity, decision: "applied" })]))
  })
})

describe("PDTP — cambio de fuente de padrón", () => {
  it("limpia las capacidades al mover la actividad a una fuente que no las usa", async () => {
    const { addPdtpActivity, createLegacyPdtpProgramForTests, updatePdtpActivity } =
      await import("@/lib/services/prevention-pdtp")
    const program = await createLegacyPdtpProgramForTests({
      year: 2037, title: "Programa con padrón por capacidad", userId: "user-1",
    })
    const activity = await addPdtpActivity({
      programId: program.id,
      activity: "Manejo a la defensiva",
      program: "Prevención",
      responsibleSlugs: ["prf"],
      responsibleDisplay: "PRF",
      scheduleMode: "on_demand",
      scheduleClassificationStatus: "confirmed",
      indicatorMode: "coverage",
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
      sheetCodes: ["pdtp_general"],
    }, "user-1")

    // El llamador sólo cambia la fuente. Antes los códigos anteriores
    // sobrevivían y la validación los rechazaba contra la fuente nueva, así que
    // este cambio era imposible sin limpiarlos en la misma llamada.
    await updatePdtpActivity({ activityId: activity.id, subjectSource: "dotacion" }, "user-1")

    const [guardada] = await inMemoryDb.select()
      .from(schema.pdtpActivities)
      .where(eq(schema.pdtpActivities.id, activity.id))
      .limit(1)
    expect(guardada?.subjectSource).toBe("dotacion")
    expect(guardada?.subjectCapabilityCodes).toBeNull()
  })
})
