/**
 * Prevención operativa para una base de desarrollo: los controles que ya tienen
 * dueño, fecha y evidencia pero no tenían seeder propio.
 *
 *   · calor (DS 594 art. 98 bis): plan por faena y temporada con sus cuatro
 *     obligaciones (a…d) declaradas;
 *   · ocurrencias de capacitación y firmas de presencia que las respaldan;
 *   · matriz de obligatoriedad de EPP por alcance (global / faena);
 *   · puntos de recursos de emergencia y la vigencia de qué activo los cubre;
 *   · cola de carga de las inspecciones en papel («Reporte de Equipos»);
 *   · declaraciones del RE-20, sus adjuntos cifrados y los archivos sensibles
 *     (cifrados en reposo) que los respaldan;
 *   · ejecuciones de derechos de privacidad, traslados de puesto y las subidas
 *     de evidencia que firma y calor referencian.
 *
 * Depende de los maestros de `base.ts` y de lo que ya crean `seed:dev` y los
 * módulos anteriores del orquestador (faenas, dotación, incidentes, catálogo de
 * capacitación, tipos de EPP, planes de emergencia, solicitudes de privacidad y
 * subidas de evidencia propias). Es determinista e idempotente: ids con prefijo
 * `dev-`, `onConflictDoNothing` y, si la tabla ya tiene filas, no se toca.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-prevencion.ts
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { and, eq, sql as dsql } from "drizzle-orm"
import * as schema from "../../db/schema"
import {
  closeSeedContext,
  countRows,
  dateOnly,
  daysAgo,
  devId,
  insertInBatches,
  iso,
  loadSeedContext,
  shortHash,
  type SeedContext,
  type SeedResult,
} from "./shared"

/** Tablas que cubre este módulo, para el reporte del entrypoint. */
const TABLES = [
  "prevention_heat_plans",
  "prevention_training_occurrences",
  "prevention_signatures",
  "prevention_epp_requirements",
  "prevention_emergency_resource_points",
  "prevention_emergency_resource_assignments",
  "prevention_inspection_intake_pages",
  "prevention_incident_statements",
  "prevention_incident_re20_attachments",
  "prevention_privacy_request_executions",
  "prevention_position_transfers",
  "prevention_sensitive_files",
  "prevention_evidence_uploads",
] as const

/** Hash de 64 hex a partir de una semilla legible (los CHECK exigen sha256). */
const hex64 = shortHash

/** Blob cifrado de mentira: el seed no cifra nada, sólo respeta el formato. */
const fakeCipher = (seed: string, length = 44): string => hex64(`cipher-${seed}`).slice(0, length)

/**
 * Lectura sin tabla reconocida. Encabezado y detalle van «leídos» y el registro automático decidido: así el
 * lector en segundo plano no toma estas páginas (no hay archivo que leer ni proveedor al que llamar).
 */
function intakeRead(day: Date) {
  const read = { status: "done", attempts: 1, updatedAt: iso(day), readerVersion: "reporte-equipos/grilla-2026-12-09", raw: null, ink: null }
  return {
    readerVersion: "reporte-equipos/grilla-2026-12-09",
    tableFound: false,
    rows: [],
    ink: null,
    folio: null,
    regions: null,
    warning: "No se reconoció la tabla del reporte: marca cada fila mirando la foto.",
    header: read,
    detail: read,
    autoRegister: { version: "limpia/2026-12-16-personas", status: "skipped", reasons: ["No se reconoció la tabla del reporte."], at: iso(day) },
  }
}

export async function seedPrevencionOperativa(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, base, actors, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  const worksites = base.worksites
  if (worksites.length === 0) {
    return { domain: "prevencion-operativa", inserted: 0, skipped: 0, notes: ["Sin faenas; no se sembró prevención operativa."] }
  }

  const workers = base.workers.length > 0
    ? base.workers
    : await db.select().from(schema.workers).limit(60)
  if (workers.length === 0) {
    return { domain: "prevencion-operativa", inserted: 0, skipped: 0, notes: ["Sin dotación activa; no se sembró prevención operativa."] }
  }

  const siteAt = (index: number) => worksites[index % worksites.length]!
  const workerAt = (index: number) => workers[index % workers.length]!

  /**
   * Sólo escribe si la tabla está vacía: la segunda corrida informa lo omitido
   * en vez de duplicar, y una fila que ya exista con el mismo id tampoco choca.
   */
  const fillTable = async <T>(table: string, rows: T[], run: (rows: T[]) => Promise<number>): Promise<void> => {
    if (rows.length === 0) return
    if ((await countRows(sql, table)) > 0) {
      skipped += rows.length
      return
    }
    if (!apply) {
      skipped += rows.length
      return
    }
    inserted += await insertInBatches(rows, run)
  }

  /** Preferimos los usuarios de prueba del seed; si falta alguno, cae al admin. */
  const knownUsers = new Set((await db.select({ id: schema.users.id }).from(schema.users)).map((row) => row.id))
  const actor = (id: string) => (knownUsers.has(id) ? id : actors.adminUserId)
  const prevencionista = actor("dev-prev")
  const prevencionistaFaena = actor("dev-prev-faena")
  const comite = actor("dev-cphs")
  const admin = actors.adminUserId

  /* ── Subidas de evidencia (padre de firmas y del plan de calor) ─────────── */
  const heatEvidencePath = "storage/heat-evidence/dev-plan-calor-ws-01.pdf"
  const screenSignaturePath = "storage/signature-evidence/dev-firma-pantalla-00001.png"
  const paperSignaturePath = "storage/signature-evidence/dev-firma-papel-00002.pdf"

  const evidenceUploads: (typeof schema.preventionEvidenceUploads.$inferInsert)[] = [
    {
      path: heatEvidencePath,
      domain: "heat",
      uploadedByUserId: prevencionista,
      worksiteId: siteAt(0).id,
      sha256: hex64("dev-heat-evidence-00001"),
      sizeBytes: 184_320,
      mimeType: "application/pdf",
      createdAt: iso(daysAgo(today, 40)),
      claimedAt: iso(daysAgo(today, 39)),
    },
    {
      path: screenSignaturePath,
      domain: "signature",
      uploadedByUserId: prevencionistaFaena,
      worksiteId: siteAt(0).id,
      sha256: hex64("dev-screen-signature-00001"),
      sizeBytes: 96_400,
      mimeType: "image/png",
      createdAt: iso(daysAgo(today, 30)),
      claimedAt: iso(daysAgo(today, 30)),
    },
    {
      path: paperSignaturePath,
      domain: "signature",
      uploadedByUserId: prevencionistaFaena,
      worksiteId: siteAt(1).id,
      sha256: hex64("dev-paper-signature-00002"),
      sizeBytes: 512_000,
      mimeType: "application/pdf",
      createdAt: iso(daysAgo(today, 21)),
      claimedAt: iso(daysAgo(today, 20)),
    },
  ]
  await fillTable("prevention_evidence_uploads", evidenceUploads, async (rows) =>
    (await db.insert(schema.preventionEvidenceUploads).values(rows).onConflictDoNothing().returning({ path: schema.preventionEvidenceUploads.path })).length)

  /* ── Calor: plan por faena y temporada (DS 594 art. 98 bis) ─────────────── */
  const heatObligations = (
    complete: boolean,
    evidencePath: string | null,
  ): Record<schema.HeatObligationKey, schema.HeatObligation> => ({
    a: {
      done: complete,
      evidencePath,
      note: complete
        ? "Revisión diaria de los avisos de la DMC y de SENAPRED registrada en el libro de faena."
        : null,
    },
    b: {
      done: complete,
      evidencePath,
      note: complete
        ? "Evaluación de la exposición por puesto con la herramienta del OAL."
        : null,
    },
    c: {
      done: complete,
      evidencePath,
      note: complete
        ? "Plan de hidratación, pausas y sombra acordado con el comité paritario."
        : null,
    },
    d: {
      done: complete,
      evidencePath,
      note: complete
        ? "Cumplimiento de la norma técnica MINSAL verificado en la última visita."
        : null,
    },
  })

  const heatPlans: (typeof schema.preventionHeatPlans.$inferInsert)[] = [
    {
      id: devId("heat-plan", 1),
      worksiteId: siteAt(0).id,
      season: 2026,
      obligations: heatObligations(true, heatEvidencePath),
      measures: "Pausas de hidratación cada 45 minutos, sombra en el frente de trabajo y control de signos vitales sobre 32 °C.",
      status: "vigente",
      approvedByUserId: prevencionista,
      approvedAt: iso(daysAgo(today, 39)),
      createdByUserId: prevencionista,
      createdAt: iso(daysAgo(today, 45)),
      updatedAt: iso(daysAgo(today, 39)),
    },
    {
      id: devId("heat-plan", 2),
      worksiteId: siteAt(1).id,
      season: 2026,
      obligations: heatObligations(false, null),
      measures: "Borrador en revisión con el comité: falta cerrar la evaluación por puesto del área de acopio.",
      status: "borrador",
      approvedByUserId: null,
      approvedAt: null,
      createdByUserId: prevencionistaFaena,
      createdAt: iso(daysAgo(today, 12)),
      updatedAt: iso(daysAgo(today, 5)),
    },
  ]
  await fillTable("prevention_heat_plans", heatPlans, async (rows) =>
    (await db.insert(schema.preventionHeatPlans).values(rows).onConflictDoNothing().returning({ id: schema.preventionHeatPlans.id })).length)

  /* ── Ocurrencias de capacitación (una hecha, una pendiente) ─────────────── */
  const catalogItems = await db
    .select({ id: schema.preventionTrainingCatalogItems.id })
    .from(schema.preventionTrainingCatalogItems)
    .limit(2)

  if (catalogItems.length === 0) {
    notes.push("Sin catálogo de capacitación; no se sembraron ocurrencias.")
  } else {
    const occurrences: (typeof schema.preventionTrainingOccurrences.$inferInsert)[] = [
      {
        id: devId("training-occurrence", 1),
        catalogItemId: catalogItems[0]!.id,
        worksiteId: siteAt(0).id,
        year: 2026,
        slotKey: "2026-T1",
        scheduledMonth: 4,
        scheduledWeek: 2,
        status: "completed",
        completedAt: iso(daysAgo(today, 96)),
        completedByUserId: prevencionistaFaena,
        notApplicableAt: null,
        notApplicableByUserId: null,
        notApplicableReason: null,
        observation: "Charla ejecutada en dos turnos; asistieron 24 personas.",
        version: 1,
        createdAt: iso(daysAgo(today, 120)),
        updatedAt: iso(daysAgo(today, 96)),
      },
      {
        id: devId("training-occurrence", 2),
        catalogItemId: catalogItems[1]?.id ?? catalogItems[0]!.id,
        worksiteId: siteAt(1).id,
        year: 2026,
        slotKey: "2026-T4",
        scheduledMonth: 10,
        scheduledWeek: 1,
        status: "pending",
        completedAt: null,
        completedByUserId: null,
        notApplicableAt: null,
        notApplicableByUserId: null,
        notApplicableReason: null,
        observation: null,
        version: 1,
        createdAt: iso(daysAgo(today, 30)),
        updatedAt: iso(daysAgo(today, 30)),
      },
    ]
    await fillTable("prevention_training_occurrences", occurrences, async (rows) =>
      (await db.insert(schema.preventionTrainingOccurrences).values(rows).onConflictDoNothing().returning({ id: schema.preventionTrainingOccurrences.id })).length)
  }

  /* ── Matriz de obligatoriedad de EPP ────────────────────────────────────── */
  const eppTypes = await db.select({ id: schema.eppTypes.id }).from(schema.eppTypes).limit(3)
  if (eppTypes.length === 0) {
    notes.push("Sin tipos de EPP; no se sembró la matriz de obligatoriedad.")
  } else {
    const eppRequirements: (typeof schema.preventionEppRequirements.$inferInsert)[] = [
      {
        id: devId("epp-requirement", 1),
        eppTypeId: eppTypes[0]!.id,
        scopeType: "global",
        scopeValue: null,
        worksiteId: null,
        enforcement: "blocking",
        reason: "Obligatorio en todas las faenas y recintos de la empresa por riesgo de impacto en la cabeza.",
        legalRequirementId: null,
        riskEntryId: null,
        positionId: null,
        preferredFamilyId: null,
        isActive: true,
        createdByUserId: prevencionista,
        createdAt: iso(daysAgo(today, 75)),
        updatedAt: iso(daysAgo(today, 20)),
      },
      {
        id: devId("epp-requirement", 2),
        eppTypeId: eppTypes[1]?.id ?? eppTypes[0]!.id,
        scopeType: "worksite",
        scopeValue: siteAt(0).name,
        worksiteId: siteAt(0).id,
        enforcement: "warning",
        reason: "Exigido en el área de chancado, donde la exposición a partículas es permanente.",
        legalRequirementId: null,
        riskEntryId: null,
        positionId: null,
        preferredFamilyId: null,
        isActive: true,
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 70)),
        updatedAt: iso(daysAgo(today, 15)),
      },
    ]
    await fillTable("prevention_epp_requirements", eppRequirements, async (rows) =>
      (await db.insert(schema.preventionEppRequirements).values(rows).onConflictDoNothing().returning({ id: schema.preventionEppRequirements.id })).length)
  }

  /* ── Puntos de recursos de emergencia y su vigencia ─────────────────────── */
  const resourcePointIds = [devId("emergency-resource-point", 1), devId("emergency-resource-point", 2)]
  const emergencyTypes = await db
    .select({ id: schema.preventionEmergencyResourceTypes.id })
    .from(schema.preventionEmergencyResourceTypes)
    .limit(2)
  const emergencyVehicle = base.fuelVehicles.find((vehicle) => vehicle.worksiteId === siteAt(0).id)
    ?? base.fuelVehicles[0]
    ?? null

  const emergencyPoints: (typeof schema.preventionEmergencyResourcePoints.$inferInsert)[] = [
    {
      id: resourcePointIds[0]!,
      worksiteId: siteAt(0).id,
      code: "DEV-PUNTO-01",
      label: "Extintor PQS 6 kg — acceso principal",
      pointKind: "fixed",
      vehicleId: null,
      fixedLocation: "Acceso principal, junto a la portería",
      requiredTypeId: emergencyTypes[0]?.id ?? null,
      isActive: true,
      version: 1,
      createdAt: iso(daysAgo(today, 60)),
      updatedAt: iso(daysAgo(today, 30)),
    },
  ]
  if (emergencyVehicle) {
    emergencyPoints.push({
      id: resourcePointIds[1]!,
      worksiteId: emergencyVehicle.worksiteId ?? siteAt(1).id,
      code: "DEV-PUNTO-02",
      label: "Botiquín de faena en camioneta de terreno",
      pointKind: "vehicle",
      vehicleId: emergencyVehicle.id,
      fixedLocation: null,
      requiredTypeId: emergencyTypes[1]?.id ?? null,
      isActive: true,
      version: 1,
      createdAt: iso(daysAgo(today, 60)),
      updatedAt: iso(daysAgo(today, 30)),
    })
  } else {
    notes.push("Sin vehículos; el punto móvil de recursos de emergencia quedó fuera.")
  }
  await fillTable("prevention_emergency_resource_points", emergencyPoints, async (rows) =>
    (await db.insert(schema.preventionEmergencyResourcePoints).values(rows).onConflictDoNothing().returning({ id: schema.preventionEmergencyResourcePoints.id })).length)

  const emergencyResources = await db
    .select({ id: schema.preventionEmergencyResources.id })
    .from(schema.preventionEmergencyResources)
    .limit(2)
  if (emergencyResources.length < emergencyPoints.length) {
    notes.push("Sin activos de emergencia suficientes; no se sembraron asignaciones de recursos.")
  } else {
    const assignments: (typeof schema.preventionEmergencyResourceAssignments.$inferInsert)[] = emergencyPoints.map((point, index) => ({
      id: devId("emergency-resource-assignment", index + 1),
      pointId: point.id!,
      resourceId: emergencyResources[index]!.id,
      assignedAt: iso(daysAgo(today, 25 - index * 3)),
      unassignedAt: null,
      reason: "Cobertura vigente declarada en el plan de emergencia de la faena.",
      actorUserId: prevencionista,
    }))
    await fillTable("prevention_emergency_resource_assignments", assignments, async (rows) =>
      (await db.insert(schema.preventionEmergencyResourceAssignments).values(rows).onConflictDoNothing().returning({ id: schema.preventionEmergencyResourceAssignments.id })).length)
  }

  /* ── Cola de carga de inspecciones en papel ─────────────────────────────── */
  const inspectionRuns = await db
    .select({ id: schema.preventionInspectionRuns.id, worksiteId: schema.preventionInspectionRuns.worksiteId })
    .from(schema.preventionInspectionRuns)
    .limit(24)
  const runForSecondSite = inspectionRuns.find((run) => run.worksiteId === siteAt(1).id) ?? null

  const intakePages: (typeof schema.preventionInspectionIntakePages.$inferInsert)[] = [
    {
      id: devId("inspection-intake-page", 1),
      worksiteId: siteAt(0).id,
      templateCode: "reporte_equipos",
      batchId: "dev-intake-batch-00001",
      sourceFileName: "reporte-equipos-faena-norte.pdf",
      pageNumber: 1,
      path: "storage/inspection-evidence/dev-reporte-equipos-00001.pdf",
      mimeType: "application/pdf",
      fileSize: 248_500,
      checksumSha256: hex64("dev-inspection-page-00001"),
      extraction: intakeRead(daysAgo(today, 6)),
      suggestedDate: dateOnly(daysAgo(today, 6)),
      status: "pending",
      runId: null,
      discardedReason: null,
      uploadedByUserId: prevencionistaFaena,
      registeredByUserId: null,
      registeredAt: null,
      createdAt: iso(daysAgo(today, 6)),
    },
    {
      id: devId("inspection-intake-page", 2),
      worksiteId: siteAt(1).id,
      templateCode: "reporte_equipos",
      batchId: "dev-intake-batch-00001",
      sourceFileName: "reporte-equipos-faena-sur.pdf",
      pageNumber: 2,
      path: "storage/inspection-evidence/dev-reporte-equipos-00002.pdf",
      mimeType: "application/pdf",
      fileSize: 261_900,
      checksumSha256: hex64("dev-inspection-page-00002"),
      extraction: intakeRead(daysAgo(today, 4)),
      suggestedDate: dateOnly(daysAgo(today, 4)),
      status: runForSecondSite ? "registered" : "pending",
      runId: runForSecondSite?.id ?? null,
      discardedReason: null,
      uploadedByUserId: prevencionistaFaena,
      registeredByUserId: runForSecondSite ? prevencionista : null,
      registeredAt: runForSecondSite ? iso(daysAgo(today, 3)) : null,
      createdAt: iso(daysAgo(today, 4)),
    },
  ]
  await fillTable("prevention_inspection_intake_pages", intakePages, async (rows) =>
    (await db.insert(schema.preventionInspectionIntakePages).values(rows).onConflictDoNothing().returning({ id: schema.preventionInspectionIntakePages.id })).length)
  // Las filas sembradas antes traían una lectura con otra forma y tumbaban la revisión.
  if (context.apply) {
    for (const page of intakePages) {
      await db.update(schema.preventionInspectionIntakePages).set({ extraction: page.extraction })
        .where(and(eq(schema.preventionInspectionIntakePages.id, page.id!), dsql`${schema.preventionInspectionIntakePages.extraction}->'rows' is null`))
    }
  }

  /* ── RE-20: declaraciones, adjuntos cifrados y archivos sensibles ───────── */
  const incidents = await db
    .select({ id: schema.preventionIncidents.id, worksiteId: schema.preventionIncidents.worksiteId })
    .from(schema.preventionIncidents)
    .limit(2)

  if (incidents.length === 0) {
    notes.push("Sin incidentes; no se sembraron declaraciones ni adjuntos RE-20.")
  } else {
    const statements: (typeof schema.preventionIncidentStatements.$inferInsert)[] = [
      {
        id: devId("incident-statement", 1),
        incidentId: incidents[0]!.id,
        kind: "involved",
        deponentName: `${workerAt(0).firstName} ${workerAt(0).lastName}`,
        deponentRole: "Operador de equipo",
        statementText:
          "Al bajar de la cabina resbalé con barro acumulado en la plataforma. No hubo lesión, pero el sector quedó señalizado y se avisó al supervisor de turno.",
        encryptedPayload: null,
        encryptedIv: null,
        encryptedAuthTag: null,
        encryptedKeyVersion: null,
        signedAt: iso(daysAgo(today, 11)),
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 11)),
      },
      {
        id: devId("incident-statement", 2),
        incidentId: incidents[1]?.id ?? incidents[0]!.id,
        kind: "witness",
        deponentName: `${workerAt(1).firstName} ${workerAt(1).lastName}`,
        deponentRole: "Supervisor de terreno",
        statementText:
          "Vi la maniobra desde la caseta. El equipo venía sin señalizar y la persona se detuvo al escuchar la alarma de retroceso.",
        encryptedPayload: null,
        encryptedIv: null,
        encryptedAuthTag: null,
        encryptedKeyVersion: null,
        signedAt: iso(daysAgo(today, 10)),
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 10)),
      },
    ]
    await fillTable("prevention_incident_statements", statements, async (rows) =>
      (await db.insert(schema.preventionIncidentStatements).values(rows).onConflictDoNothing().returning({ id: schema.preventionIncidentStatements.id })).length)

    const sensitiveFiles: (typeof schema.preventionSensitiveFiles.$inferInsert)[] = [
      {
        id: devId("sensitive-file", 1),
        domain: "incident_re20",
        entityId: incidents[0]!.id,
        subjectWorkerId: workerAt(0).id,
        worksiteId: incidents[0]!.worksiteId,
        fileName: "relato-firmado-y-fotografias.zip",
        mimeType: "application/zip",
        fileSize: 2_411_520,
        encryptedFilePath: "storage/prevention-sensitive/dev-re20-00001.enc",
        sourceChecksum: hex64("dev-re20-source-00001"),
        encryptedChecksum: hex64("dev-re20-encrypted-00001"),
        iv: fakeCipher("re20-iv-00001", 16),
        authTag: fakeCipher("re20-tag-00001", 24),
        keyVersion: "v1",
        sourceDocumentId: null,
        sourceVersionId: null,
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 11)),
      },
      {
        id: devId("sensitive-file", 2),
        domain: "incident_re20",
        entityId: incidents[1]?.id ?? incidents[0]!.id,
        subjectWorkerId: workerAt(1).id,
        worksiteId: incidents[1]?.worksiteId ?? incidents[0]!.worksiteId,
        fileName: "declaracion-testigo-escaneada.pdf",
        mimeType: "application/pdf",
        fileSize: 862_100,
        encryptedFilePath: "storage/prevention-sensitive/dev-re20-00002.enc",
        sourceChecksum: hex64("dev-re20-source-00002"),
        encryptedChecksum: hex64("dev-re20-encrypted-00002"),
        iv: fakeCipher("re20-iv-00002", 16),
        authTag: fakeCipher("re20-tag-00002", 24),
        keyVersion: "v1",
        sourceDocumentId: null,
        sourceVersionId: null,
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 10)),
      },
    ]
    await fillTable("prevention_sensitive_files", sensitiveFiles, async (rows) =>
      (await db.insert(schema.preventionSensitiveFiles).values(rows).onConflictDoNothing().returning({ id: schema.preventionSensitiveFiles.id })).length)

    const attachments: (typeof schema.preventionIncidentRe20Attachments.$inferInsert)[] = [
      {
        id: devId("re20-attachment", 1),
        incidentId: incidents[0]!.id,
        clientAttachmentId: "dev-client-attachment-00001",
        sensitiveFileId: sensitiveFiles[0]!.id!,
        encryptedMetadata: fakeCipher("re20-metadata-00001"),
        metadataIv: fakeCipher("re20-metadata-iv-00001", 16),
        metadataAuthTag: fakeCipher("re20-metadata-tag-00001", 24),
        metadataKeyVersion: "v1",
        checksumSha256: hex64("dev-re20-attachment-00001"),
        fileSize: 2_411_520,
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 11)),
      },
      {
        id: devId("re20-attachment", 2),
        incidentId: incidents[1]?.id ?? incidents[0]!.id,
        clientAttachmentId: "dev-client-attachment-00002",
        sensitiveFileId: sensitiveFiles[1]!.id!,
        encryptedMetadata: fakeCipher("re20-metadata-00002"),
        metadataIv: fakeCipher("re20-metadata-iv-00002", 16),
        metadataAuthTag: fakeCipher("re20-metadata-tag-00002", 24),
        metadataKeyVersion: "v1",
        checksumSha256: hex64("dev-re20-attachment-00002"),
        fileSize: 862_100,
        createdByUserId: prevencionistaFaena,
        createdAt: iso(daysAgo(today, 10)),
      },
    ]
    await fillTable("prevention_incident_re20_attachments", attachments, async (rows) =>
      (await db.insert(schema.preventionIncidentRe20Attachments).values(rows).onConflictDoNothing().returning({ id: schema.preventionIncidentRe20Attachments.id })).length)
  }

  /* ── Ejecuciones de derechos de privacidad ──────────────────────────────── */
  const privacyRequests = await db
    .select({ id: schema.preventionPrivacyRequests.id, status: schema.preventionPrivacyRequests.status })
    .from(schema.preventionPrivacyRequests)
    .limit(10)

  /*
   * Ejecutar un derecho sólo tiene sentido sobre una solicitud que ya pasó la
   * validación de identidad: `recibida` y `validando_identidad` quedan fuera.
   */
  const executableRequests = privacyRequests.filter(
    (request) => request.status === "en_proceso" || request.status === "completada" || request.status === "suspendida_retencion",
  )

  if (executableRequests.length === 0) {
    notes.push("Sin solicitudes de privacidad en curso; no se sembraron ejecuciones.")
  } else {
    const executions: (typeof schema.preventionPrivacyRequestExecutions.$inferInsert)[] = executableRequests
      .slice(0, 2)
      .map((request, index) => ({
        id: devId("privacy-execution", index + 1),
        requestId: request.id,
        domain: (index === 0 ? "health_record" : "document") as "health_record" | "document",
        entityId: workerAt(index + 2).id,
        operation: (index === 0 ? "rectification" : "deletion") as "rectification" | "deletion",
        outcome: (index === 0 ? "applied" : "blocked_retention") as "applied" | "blocked_retention",
        beforeHash: hex64(`dev-privacy-before-0000${index + 1}`),
        afterHash: hex64(`dev-privacy-after-0000${index + 1}`),
        reason: index === 0
          ? "Se corrigió el segundo apellido en el registro de salud a solicitud del titular."
          : "No se eliminó el documento: la retención legal de cinco años sigue vigente.",
        details: {
          origen: "dev-seed",
          campos: index === 0 ? ["segundo apellido"] : ["documento"],
          solicitudEstado: request.status,
        },
        actorUserId: prevencionista,
        idempotencyKey: `${request.id}:${prevencionista}:dev-seed-${index + 1}`,
        createdAt: iso(daysAgo(today, 8 - index)),
      }))
    await fillTable("prevention_privacy_request_executions", executions, async (rows) =>
      (await db.insert(schema.preventionPrivacyRequestExecutions).values(rows).onConflictDoNothing().returning({ id: schema.preventionPrivacyRequestExecutions.id })).length)
  }

  /* ── Traslados de puesto por enfermedad profesional (art. 69 DS 44) ─────── */
  if (workers.length < 2) {
    notes.push("Dotación insuficiente; no se sembraron traslados de puesto.")
  } else {
    const transfers: (typeof schema.preventionPositionTransfers.$inferInsert)[] = [
      {
        id: devId("position-transfer", 1),
        workerId: workerAt(0).id,
        fromPositionId: null,
        toPositionId: null,
        fromPositionLabel: "Operador de equipo pesado",
        toPositionLabel: "Controlador de tráfico en patio",
        transferredOn: dateOnly(daysAgo(today, 26)),
        reason: "Recomendación del organismo administrador por exposición a ruido sobre 85 dB(A).",
        incidentId: null,
        adminOrgRequestId: null,
        createdByUserId: prevencionista,
        createdAt: iso(daysAgo(today, 26)),
      },
      {
        id: devId("position-transfer", 2),
        workerId: workerAt(1).id,
        fromPositionId: null,
        toPositionId: null,
        fromPositionLabel: "Ayudante de bodega",
        toPositionLabel: "Auxiliar administrativo de faena",
        transferredOn: dateOnly(daysAgo(today, 14)),
        reason: "Restricción de carga manual tras calificación de lumbago de origen laboral.",
        incidentId: null,
        adminOrgRequestId: null,
        createdByUserId: prevencionista,
        createdAt: iso(daysAgo(today, 14)),
      },
    ]
    await fillTable("prevention_position_transfers", transfers, async (rows) =>
      (await db.insert(schema.preventionPositionTransfers).values(rows).onConflictDoNothing().returning({ id: schema.preventionPositionTransfers.id })).length)
  }

  /* ── Firmas de presencia (pantalla y papel) ─────────────────────────────── */
  const [closedMeeting] = await db
    .select({
      id: schema.preventionCommitteeMeetings.id,
      worksiteId: schema.preventionCommittees.worksiteId,
    })
    .from(schema.preventionCommitteeMeetings)
    .innerJoin(schema.preventionCommittees, eq(schema.preventionCommitteeMeetings.committeeId, schema.preventionCommittees.id))
    .where(eq(schema.preventionCommitteeMeetings.status, "closed"))
    .limit(1)

  if (workers.length === 0) {
    notes.push("Sin trabajadores; no se sembraron firmas.")
  } else {
    const signatures: (typeof schema.preventionSignatures.$inferInsert)[] = [
      {
        id: devId("signature", 1),
        subjectType: "risk_information",
        subjectId: workerAt(0).id,
        role: "trabajador",
        signerName: `${workerAt(0).firstName} ${workerAt(0).lastName}`,
        signerWorkerId: workerAt(0).id,
        signerUserId: null,
        method: "pantalla",
        imagePath: screenSignaturePath,
        imageSha256: hex64("dev-screen-signature-00001"),
        paperEvidencePath: null,
        unableReason: null,
        worksiteId: siteAt(0).id,
        signedAt: iso(daysAgo(today, 30)),
        capturedByUserId: prevencionistaFaena,
        voidedAt: null,
        voidedByUserId: null,
        voidReason: null,
        clientIp: "190.44.120.0",
        userAgent: "Mozilla/5.0 (Linux; Android 14; SM-A546E)",
        createdAt: iso(daysAgo(today, 30)),
      },
      {
        id: devId("signature", 2),
        subjectType: "epp_delivery",
        subjectId: devId("epp-requirement", 1),
        role: "trabajador",
        signerName: `${workerAt(1).firstName} ${workerAt(1).lastName}`,
        signerWorkerId: workerAt(1).id,
        signerUserId: null,
        method: "papel",
        imagePath: null,
        imageSha256: null,
        paperEvidencePath: paperSignaturePath,
        unableReason: null,
        worksiteId: siteAt(1).id,
        signedAt: iso(daysAgo(today, 21)),
        capturedByUserId: prevencionistaFaena,
        voidedAt: null,
        voidedByUserId: null,
        voidReason: null,
        clientIp: null,
        userAgent: null,
        createdAt: iso(daysAgo(today, 21)),
      },
    ]
    // El acta del comité suma una tercera firma: el acuse de quien la recibe y
    // no pudo firmar en pantalla, que es el caso que protege `unableReason`.
    if (knownUsers.has(comite) && closedMeeting) {
      signatures.push({
        id: devId("signature", 3),
        subjectType: "committee_minutes",
        subjectId: closedMeeting.id,
        role: "receptor",
        signerName: "Gerencia de Operaciones (dev)",
        signerWorkerId: null,
        signerUserId: comite,
        method: "no_pudo_firmar",
        imagePath: null,
        imageSha256: null,
        paperEvidencePath: null,
        unableReason: "Firmó el acta fuera de la plataforma y no se pudo capturar la imagen.",
        worksiteId: closedMeeting.worksiteId,
        signedAt: iso(daysAgo(today, 18)),
        capturedByUserId: admin,
        voidedAt: null,
        voidedByUserId: null,
        voidReason: null,
        clientIp: "190.44.120.0",
        userAgent: null,
        createdAt: iso(daysAgo(today, 18)),
      })
    }
    await fillTable("prevention_signatures", signatures, async (rows) =>
      (await db.insert(schema.preventionSignatures).values(rows).onConflictDoNothing().returning({ id: schema.preventionSignatures.id })).length)
  }

  log(`  prevención operativa: ${inserted} filas insertadas, ${skipped} omitidas o planificadas`)
  return { domain: "prevencion-operativa", inserted, skipped, notes }
}

const isEntrypoint = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  // El entrypoint escribe por defecto (`--dry-run` sólo mide): así se puede
  // probar este módulo suelto sin levantar el orquestador completo.
  loadSeedContext({ apply: !process.argv.includes("--dry-run") })
    .then(async (context) => {
      try {
        const result = await seedPrevencionOperativa(context)
        for (const note of result.notes) context.log(`  · ${note}`)
        context.log(`${result.domain}: ${result.inserted} insertadas · ${result.skipped} omitidas`)
        for (const table of TABLES) {
          const [row] = await context.sql`select count(*)::int as count from ${context.sql(table)}`
          context.log(`  ${table}: ${Number(row?.count ?? 0)} filas`)
        }
      } finally {
        await closeSeedContext(context)
      }
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    })
}
