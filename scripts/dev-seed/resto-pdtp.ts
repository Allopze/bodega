/**
 * Resto del módulo PDTP + revisión de conciliación de facturas de compra.
 *
 * `pdtp.ts` siembra obligaciones e instancias programadas, y `gaps.ts` las
 * ejecuciones. Este módulo cubre el resto del ciclo de vida, que hasta ahora
 * quedaba vacío en una base de desarrollo recién creada:
 *
 *   - `pdtp_approval_decisions`           firma de los pasos del programa
 *   - `pdtp_annual_evaluations`           evaluación de eficacia del año (art. 14 DS 44)
 *   - `pdtp_evidence_uploads`             registro de archivos subidos a evidencia
 *   - `pdtp_execution_deviations`         "no se hizo" / "no aplica" / "reprogramada"
 *   - `pdtp_fulfillment_event_targets`    objetivos normalizados de un evento acreditado
 *   - `pdtp_period_closures`              cierre mensual firmado por faena
 *   - `pdtp_review_requests`              cancelaciones, anulaciones y override en revisión
 *   - `pdtp_scheduled_instance_outcome_requests`  N/A o cancelación de una ocurrencia
 *   - `purchase_order_invoice_reconciliation_reviews`  excepción aceptada de conciliación
 *
 * Toma como padres lo ya sembrado (`pdtp_programs`, `pdtp_activities`,
 * `pdtp_obligations`, `pdtp_scheduled_instances`, `pdtp_executions`,
 * `pdtp_catalog_activities`, `worksites`, `users`, `purchase_orders`) y sólo
 * crea los padres mínimos que faltan: `pdtp_fulfillment_events` (sin evento no
 * hay objetivo que normalizar) y, si la orden elegida no tiene ninguna, una
 * factura de compra mínima.
 *
 * Determinista e idempotente: ids con prefijo `dev-`, `onConflictDoNothing` y
 * umbral por tabla, igual que el resto de los módulos.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-pdtp.ts
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-pdtp.ts --dry-run
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { eq, inArray, isNull } from "drizzle-orm"
import * as schema from "../../db/schema"
import {
  closeSeedContext,
  countRows,
  daysAgo,
  iso,
  loadSeedContext,
  shortHash,
  type SeedContext,
  type SeedResult,
} from "./shared"

/** Usuarios de prueba que actúan en los flujos; el primero que exista redacta. */
const PREFERRED_USERS = [
  "dev-prev-faena",
  "dev-prev",
  "dev-jefa",
  "dev-admin",
  "dev-jefe-mant",
  "dev-sup-terreno",
]

export async function seedPdtpResto(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, base, actors, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  /**
   * Inserta sólo si la tabla todavía está bajo el umbral: la segunda corrida
   * informa 0 (o `skipped`) en vez de duplicar.
   */
  const insertRows = async <T>(
    table: string,
    minimum: number,
    rows: T[],
    run: (rows: T[]) => Promise<number>,
  ): Promise<void> => {
    if (rows.length === 0) return
    if ((await countRows(sql, table)) >= minimum || !apply) {
      skipped += rows.length
      return
    }
    inserted += await run(rows)
  }

  /* ── Padres ─────────────────────────────────────────────────────────────── */
  const worksites = base.worksites.length > 0
    ? base.worksites
    : await db.select().from(schema.worksites).where(eq(schema.worksites.isActive, true)).limit(8)
  if (worksites.length === 0) {
    return { domain: "pdtp-resto", inserted: 0, skipped: 0, notes: ["Sin faenas activas; no se sembró nada."] }
  }

  const programs = await db.select().from(schema.pdtpPrograms).limit(10)
  const program = programs.find((entry) => entry.status === "active") ?? programs[0]
  if (!program) {
    return { domain: "pdtp-resto", inserted: 0, skipped: 0, notes: ["No hay programa PDTP; no se sembró nada."] }
  }

  const activities = await db
    .select({
      id: schema.pdtpActivities.id,
      n: schema.pdtpActivities.n,
      activity: schema.pdtpActivities.activity,
    })
    .from(schema.pdtpActivities)
    .where(eq(schema.pdtpActivities.programId, program.id))
    .orderBy(schema.pdtpActivities.n)
  if (activities.length === 0) {
    return { domain: "pdtp-resto", inserted: 0, skipped: 0, notes: ["El programa PDTP no tiene actividades; no se sembró nada."] }
  }

  const [users, catalogActivities, experts, instances, obligations, executions] = await Promise.all([
    db.select({ id: schema.users.id }).from(schema.users).limit(500),
    db.select({ id: schema.pdtpCatalogActivities.id }).from(schema.pdtpCatalogActivities).limit(5),
    db.select({ id: schema.preventionExperts.id }).from(schema.preventionExperts).where(eq(schema.preventionExperts.isActive, true)).limit(2),
    db.select().from(schema.pdtpScheduledInstances).where(eq(schema.pdtpScheduledInstances.programId, program.id)).limit(20),
    db.select().from(schema.pdtpObligations).where(eq(schema.pdtpObligations.programId, program.id)).limit(20),
    db
      .select({ id: schema.pdtpExecutions.id, worksiteId: schema.pdtpExecutions.worksiteId, status: schema.pdtpExecutions.status, activityId: schema.pdtpExecutions.activityId, year: schema.pdtpExecutions.year, month: schema.pdtpExecutions.month, week: schema.pdtpExecutions.week })
      .from(schema.pdtpExecutions)
      .limit(400),
  ])

  const knownUsers = new Set(users.map((row) => row.id))
  const people = PREFERRED_USERS.filter((id) => knownUsers.has(id))
  if (!knownUsers.has(actors.adminUserId)) people.push(actors.adminUserId)
  /** Quien redacta / solicita. */
  const requester = people[0] ?? actors.adminUserId
  /**
   * Quien revisa. Los flujos con segregación (`pdtp_review_requests`,
   * `pdtp_scheduled_instance_outcome_requests`, `pdtp_execution_deviations`)
   * exigen que no sea quien solicitó, así que ahí va como `null` si no hay una
   * segunda persona: inventar la revisión de uno mismo rompería el CHECK.
   */
  const reviewer = people.find((id) => id !== requester) ?? null
  /** Donde la firma no exige segregación, se firma aunque sea el mismo usuario. */
  const reviewerOrSelf = reviewer ?? requester

  const expertId = experts[0]?.id ?? null
  const year = program.year

  /* ── 1. Decisiones de aprobación del programa ───────────────────────────── */
  const digestOf = (seed: string) => shortHash(`dev-seed-pdtp-resto:${seed}`)
  const approvalRows: (typeof schema.pdtpApprovalDecisions.$inferInsert)[] = [
    {
      id: "dev-pdtp-approval-decision-00001",
      programId: program.id,
      stepId: null,
      stepCode: "jdpr",
      stepLabel: "Aprobación del experto en prevención (JDPR)",
      stepOrder: 1,
      requiredPermission: "prevention:pdtp:approve",
      segregationRulesSnapshot: [],
      contentVersion: program.contentVersion,
      contentDigest: digestOf("pdtp-approval-decision-00001"),
      decision: "approved",
      actorUserId: requester,
      reason: "El programa cumple con las exigencias del DS 44 para el período 2026.",
      actingAs: null,
      actingAsStatement: null,
      decidedAt: iso(daysAgo(today, 132)),
    },
    {
      id: "dev-pdtp-approval-decision-00002",
      programId: program.id,
      stepId: null,
      stepCode: "legal",
      stepLabel: "Visto bueno de representante legal",
      stepOrder: 2,
      requiredPermission: "prevention:pdtp:legal_approve",
      segregationRulesSnapshot: [],
      contentVersion: program.contentVersion,
      contentDigest: digestOf("pdtp-approval-decision-00002"),
      decision: "approved",
      actorUserId: reviewerOrSelf,
      reason: "Se aprueba la versión 2026 del programa de trabajo preventivo.",
      actingAs: "representante_legal",
      actingAsStatement: "Declaro actuar como representante legal de la empresa, según el poder vigente.",
      decidedAt: iso(daysAgo(today, 130)),
    },
  ]
  await insertRows("pdtp_approval_decisions", 2, approvalRows, async (rows) =>
    (await db.insert(schema.pdtpApprovalDecisions).values(rows).onConflictDoNothing().returning({ id: schema.pdtpApprovalDecisions.id })).length)

  /* ── 2. Evaluación anual de eficacia ────────────────────────────────────── */
  const annualRows: (typeof schema.pdtpAnnualEvaluations.$inferInsert)[] = [
    {
      id: "dev-pdtp-annual-evaluation-2026",
      programId: program.id,
      year,
      objectives: [
        {
          objectiveId: null,
          label: "Reducir la tasa de accidentabilidad de la faena",
          target: "≤ 2 accidentes con tiempo perdido",
          achieved: "1 accidente con tiempo perdido",
          met: "si",
          comment: "La meta se cumple; se mantiene la frecuencia de charlas de cinco minutos.",
        },
        {
          objectiveId: null,
          label: "Cobertura de entrega de EPP al personal expuesto",
          target: "100 % de la dotación",
          achieved: "92 % de la dotación",
          met: "parcial",
          comment: "Faltan dos trabajadores nuevos por entregar, programados para enero.",
        },
      ],
      indicatorsSnapshot: {
        cumplimiento: 0.94,
        ejecucionesAprobadas: Math.max(executions.length, 1),
        desviosActivos: 2,
        cierresMensuales: 2,
      },
      conclusions:
        "El programa se ejecutó con un cumplimiento global sobre la meta declarada. Las brechas se concentran en la entrega de EPP al personal nuevo y en la reprogramación de actividades por detención de faena.",
      improvements: [
        {
          description: "Incorporar la entrega de EPP al checklist de inducción del primer día.",
          ownerName: "Prevencionista de faena",
          dueOn: `${year}-03-31`,
        },
        {
          description: "Reservar una semana de holgura por trimestre para reprogramaciones.",
          ownerName: "Jefatura de prevención",
          dueOn: `${year}-06-30`,
        },
      ],
      expertId,
      signedByUserId: reviewerOrSelf,
      signedAt: iso(daysAgo(today, 40)),
      signedBackupPath: "storage/pdtp-annual/dev-evaluacion-anual-2026.pdf",
      createdByUserId: requester,
      createdAt: iso(daysAgo(today, 60)),
      updatedAt: iso(daysAgo(today, 40)),
    },
    {
      id: "dev-pdtp-annual-evaluation-2025",
      programId: program.id,
      year: year - 1,
      objectives: [
        {
          objectiveId: null,
          label: "Cumplir el programa de trabajo preventivo del período anterior",
          target: "≥ 90 % de cumplimiento",
          achieved: "87 % de cumplimiento",
          met: "parcial",
          comment: "Quedaron pendientes dos actividades de la faena cordillera por clima.",
        },
      ],
      indicatorsSnapshot: { cumplimiento: 0.87, ejecucionesAprobadas: 42, desviosActivos: 0, cierresMensuales: 0 },
      conclusions:
        "Borrador de la evaluación del período anterior, pendiente de firma del experto y de su presentación al comité paritario.",
      improvements: [
        {
          description: "Adelantar la planificación de las actividades de invierno en faenas cordilleranas.",
          ownerName: "Jefatura de prevención",
          dueOn: `${year}-01-31`,
        },
      ],
      expertId: null,
      signedByUserId: null,
      signedAt: null,
      signedBackupPath: null,
      createdByUserId: requester,
      createdAt: iso(daysAgo(today, 20)),
      updatedAt: iso(daysAgo(today, 12)),
    },
  ]
  await insertRows("pdtp_annual_evaluations", 2, annualRows, async (rows) =>
    (await db.insert(schema.pdtpAnnualEvaluations).values(rows).onConflictDoNothing().returning({ id: schema.pdtpAnnualEvaluations.id })).length)

  /* ── 3. Registro de archivos de evidencia ───────────────────────────────── */
  const evidenceRows: (typeof schema.pdtpEvidenceUploads.$inferInsert)[] = [0, 1].map((index) => {
    const activity = activities[index % activities.length]!
    const worksite = worksites[index % worksites.length]!
    return {
      path: `storage/pdtp-evidence/dev-2026/dev-evidencia-pdtp-${String(index + 1).padStart(2, "0")}.pdf`,
      uploadedByUserId: requester,
      worksiteId: worksite.id,
      activityId: activity.id,
      sha256: digestOf(`pdtp-evidence-upload-${index + 1}`),
      sizeBytes: 184_320 + index * 4_096,
      mimeType: "application/pdf",
      createdAt: iso(daysAgo(today, 28 - index * 6)),
    }
  })
  await insertRows("pdtp_evidence_uploads", 2, evidenceRows, async (rows) =>
    (await db.insert(schema.pdtpEvidenceUploads).values(rows).onConflictDoNothing().returning({ path: schema.pdtpEvidenceUploads.path })).length)

  /* ── 4. Desvíos por celda ───────────────────────────────────────────────── */
  /*
   * La celda de un desvío es la misma que la de una ejecución (actividad ×
   * faena × año/mes/semana), así que se elige una que no tenga ejecución
   * sembrada: un "no se hizo" junto a una ejecución aprobada sería un dato que
   * ningún usuario real podría haber producido.
   */
  const usedCells = new Set(
    executions.map((row) => `${row.activityId}|${row.worksiteId}|${row.year}|${row.month}|${row.week}`),
  )
  const takeFreeCell = () => {
    for (let step = 0; step < 600; step++) {
      const activity = activities[step % activities.length]!
      const worksite = worksites[(step * 3) % worksites.length]!
      const month = (step % 12) + 1
      const week = (step % 4) + 1
      const key = `${activity.id}|${worksite.id}|${year}|${month}|${week}`
      if (usedCells.has(key)) continue
      usedCells.add(key)
      return { activityId: activity.id, worksiteId: worksite.id, month, week }
    }
    return null
  }

  const deviationCells = [takeFreeCell(), takeFreeCell(), takeFreeCell(), takeFreeCell()]
  const deviationReasons = [
    "No se ejecutó la actividad porque la faena estuvo detenida por una mantención mayor del equipo.",
    "La actividad no aplica en esta faena durante el período: no hay trabajadores expuestos al riesgo.",
    "Se reprogramó la actividad porque el experto no pudo asistir en la semana planificada.",
    "No aplica: la faena ya cuenta con la asesoría externa vigente para el mismo requisito legal.",
  ]
  const deviationRows = deviationCells.flatMap<(typeof schema.pdtpExecutionDeviations.$inferInsert)>((cell, index) => {
    if (!cell) return []
    const base = {
      activityId: cell.activityId,
      worksiteId: cell.worksiteId,
      year,
      month: cell.month,
      week: cell.week,
      reason: deviationReasons[index]!,
      createdByUserId: requester,
      createdAt: iso(daysAgo(today, 30 - index * 4)),
    }
    if (index === 1) {
      // N/A que todavía espera revisión de otra persona (no toca el denominador).
      return [{ ...base, id: "dev-pdtp-deviation-00002", kind: "not_applicable", status: "pending_review", targetMonth: null, targetWeek: null }]
    }
    if (index === 2) {
      // Reprogramada: siempre con celda destino distinta de la de origen.
      return [{
        ...base,
        id: "dev-pdtp-deviation-00003",
        kind: "reprogrammed",
        status: "active",
        targetMonth: (cell.month % 12) + 1,
        targetWeek: (cell.week % 4) + 1,
        reviewedByUserId: reviewer,
        reviewedAt: iso(daysAgo(today, 12)),
        reviewReason: "La reprogramación se acepta y la celda destino queda comprometida en el mes siguiente.",
      }]
    }
    if (index === 3) {
      // Rechazada: el rechazo obliga a explicar y a dejar quién y cuándo.
      return [{
        ...base,
        id: "dev-pdtp-deviation-00004",
        kind: "not_applicable",
        status: "rejected",
        targetMonth: null,
        targetWeek: null,
        reviewedByUserId: reviewer,
        reviewedAt: iso(daysAgo(today, 8)),
        reviewReason: "Se rechaza el no aplica: la faena sí está obligada por la normativa vigente.",
      }]
    }
    return [{
      ...base,
      id: "dev-pdtp-deviation-00001",
      kind: "not_performed",
      status: "active",
      targetMonth: null,
      targetWeek: null,
    }]
  })
  await insertRows("pdtp_execution_deviations", 4, deviationRows, async (rows) =>
    (await db.insert(schema.pdtpExecutionDeviations).values(rows).onConflictDoNothing().returning({ id: schema.pdtpExecutionDeviations.id })).length)

  /* ── 5. Eventos de cumplimiento y sus objetivos ─────────────────────────── */
  const fulfillmentEventRows: (typeof schema.pdtpFulfillmentEvents.$inferInsert)[] = [0, 1].map((index) => {
    const activity = activities[(index * 5) % activities.length]!
    const worksite = worksites[(index * 2) % worksites.length]!
    const id = `dev-pdtp-fulfillment-event-0000${index + 1}`
    return {
      id,
      sourceType: index === 0 ? "alcohol_test" : "emergency_drill",
      sourceId: `dev-source-${index + 1}`,
      eventType: "completed",
      sourceVersion: "2026.1",
      worksiteId: worksite.id,
      occurredAt: iso(daysAgo(today, 45 - index * 10)),
      quantity: 1,
      evidenceRef: `storage/pdtp-evidence/dev-2026/dev-evidencia-pdtp-0${index + 1}.pdf`,
      returnHref: index === 0 ? "/prevencion/alcohol" : "/prevencion/simulacros",
      idempotencyKey: id,
      status: "accredited",
      programId: program.id,
      autoApproveByUserId: null,
      actorUserId: requester,
      activityNumbers: [activity.n],
      plannedYear: year,
      periodOverrideJson: null,
      resultJson: {
        accredited: [{ activityNumber: activity.n, activityId: activity.id }],
        skipped: [],
        origen: "dev-seed",
      },
      attempts: 1,
      lastError: null,
      reconciledAt: iso(daysAgo(today, 44 - index * 10)),
      createdAt: iso(daysAgo(today, 45 - index * 10)),
      updatedAt: iso(daysAgo(today, 44 - index * 10)),
    }
  })
  await insertRows("pdtp_fulfillment_events", 2, fulfillmentEventRows, async (rows) =>
    (await db.insert(schema.pdtpFulfillmentEvents).values(rows).onConflictDoNothing().returning({ id: schema.pdtpFulfillmentEvents.id })).length)

  const existingEvents = await db
    .select({ id: schema.pdtpFulfillmentEvents.id })
    .from(schema.pdtpFulfillmentEvents)
    .where(inArray(schema.pdtpFulfillmentEvents.id, fulfillmentEventRows.map((row) => row.id!)))
  const eventIds = existingEvents.length > 0 ? existingEvents.map((row) => row.id) : fulfillmentEventRows.map((row) => row.id!)
  const targetRows: (typeof schema.pdtpFulfillmentEventTargets.$inferInsert)[] =
    catalogActivities.length === 0
      ? []
      : eventIds.slice(0, 2).map((eventId, index) => {
          const activity = activities[(index * 5) % activities.length]!
          const catalog = catalogActivities[index % catalogActivities.length]!
          return {
            id: `dev-pdtp-fulfillment-event-target-0000${index + 1}`,
            eventId,
            catalogActivityId: catalog.id,
            resolvedActivityId: activity.id,
            activityNumberSnapshot: activity.n,
            createdAt: iso(daysAgo(today, 44 - index * 10)),
          }
        })
  if (targetRows.length === 0) {
    notes.push("Sin actividades de catálogo; no se sembraron objetivos de eventos de cumplimiento.")
  }
  await insertRows("pdtp_fulfillment_event_targets", 2, targetRows, async (rows) =>
    (await db.insert(schema.pdtpFulfillmentEventTargets).values(rows).onConflictDoNothing().returning({ id: schema.pdtpFulfillmentEventTargets.id })).length)

  /* ── 6. Cierres mensuales firmados ──────────────────────────────────────── */
  const closureRows: (typeof schema.pdtpPeriodClosures.$inferInsert)[] = [0, 1].map((index) => {
    const worksite = worksites[index % worksites.length]!
    const id = `dev-pdtp-period-closure-0000${index + 1}`
    const month = 8 + index
    return {
      id,
      programId: program.id,
      worksiteId: worksite.id,
      year,
      month,
      status: "closed",
      version: 1,
      snapshotJson: {
        origen: "dev-seed",
        faena: worksite.name,
        periodo: { year, month },
        cumplimiento: 0.91 + index * 0.03,
        ejecuciones: 12 + index,
        desvios: index,
        actividades: activities.slice(0, 5).map((activity) => ({ n: activity.n, activity: activity.activity })),
      },
      digest: digestOf(`pdtp-period-closure-0000${index + 1}`),
      closedByUserId: reviewerOrSelf,
      closedAt: iso(daysAgo(today, 25 - index * 10)),
      closeReason: "Cierre mensual con la evidencia del período completa y revisada por prevención.",
      reopenedByUserId: null,
      reopenedAt: null,
      reopenReason: null,
      distributedAt: iso(daysAgo(today, 24 - index * 10)),
      distributionJson: [
        { channel: "email", recipient: "jefatura@demo.cl", sentAt: iso(daysAgo(today, 24 - index * 10)) },
        { channel: "email", recipient: "cphs@demo.cl", sentAt: iso(daysAgo(today, 24 - index * 10)) },
      ],
      expertId,
      expertSignedAt: expertId ? iso(daysAgo(today, 26 - index * 10)) : null,
      deliveredToCphsAt: iso(daysAgo(today, 23 - index * 10)),
      createdAt: iso(daysAgo(today, 27 - index * 10)),
      updatedAt: iso(daysAgo(today, 23 - index * 10)),
    }
  })
  await insertRows("pdtp_period_closures", 2, closureRows, async (rows) =>
    (await db.insert(schema.pdtpPeriodClosures).values(rows).onConflictDoNothing().returning({ id: schema.pdtpPeriodClosures.id })).length)

  /* ── 7. Solicitudes de revisión (PRV-05 / PRV-12) ───────────────────────── */
  const pendingObligation = obligations.find((row) => row.status === "pending") ?? obligations[0] ?? null
  const approvedExecution = executions.find((row) => row.status === "approved") ?? null
  const reviewTargets = {
    obligation: pendingObligation,
    execution: approvedExecution,
    worksite: worksites[0]!,
  }
  const reviewRows: (typeof schema.pdtpReviewRequests.$inferInsert)[] = [
    {
      id: "dev-pdtp-review-request-00001",
      kind: "obligation_cancellation",
      targetId: reviewTargets.obligation?.id ?? "dev-pdtp-obligation-00001",
      programId: program.id,
      worksiteId: reviewTargets.obligation?.worksiteId ?? reviewTargets.worksite.id,
      reason: "La obligación ya no corresponde: la actividad se cumplió por el registro de otro módulo.",
      payloadJson: { dueAt: reviewTargets.obligation?.dueAt ?? null, plannedQuantity: 1 },
      status: "pending_review",
      requestedByUserId: requester,
      requestedAt: iso(daysAgo(today, 6)),
      reviewedByUserId: null,
      reviewedAt: null,
      reviewReason: null,
      withdrawnByUserId: null,
      withdrawnAt: null,
    },
    {
      id: "dev-pdtp-review-request-00002",
      kind: "execution_annulment",
      targetId: reviewTargets.execution?.id ?? "dev-pdtp-execution-1",
      programId: program.id,
      worksiteId: reviewTargets.execution?.worksiteId ?? reviewTargets.worksite.id,
      reason: "Se solicita anular la ejecución porque la evidencia cargada corresponde a otra faena.",
      payloadJson: {
        year: reviewTargets.execution?.year ?? year,
        month: reviewTargets.execution?.month ?? 1,
        week: reviewTargets.execution?.week ?? 1,
      },
      status: "approved",
      requestedByUserId: requester,
      requestedAt: iso(daysAgo(today, 18)),
      reviewedByUserId: reviewer,
      reviewedAt: iso(daysAgo(today, 16)),
      reviewReason: "La evidencia adjunta no corresponde a la faena y la anulación queda autorizada.",
      withdrawnByUserId: null,
      withdrawnAt: null,
    },
    {
      id: "dev-pdtp-review-request-00003",
      kind: "override_reduction",
      targetId: "dev-pdtp-schedule-override-00001",
      programId: program.id,
      worksiteId: worksites[worksites.length - 1]!.id,
      reason: "Se pide bajar la meta de la celda porque la faena redujo su dotación a la mitad.",
      payloadJson: { year, month: 10, week: 2, plannedQuantity: 1, previousPlannedQuantity: 2 },
      status: "rejected",
      requestedByUserId: requester,
      requestedAt: iso(daysAgo(today, 9)),
      reviewedByUserId: reviewer,
      reviewedAt: iso(daysAgo(today, 7)),
      reviewReason: "No se acepta la rebaja: la dotación reducida no altera la exigencia legal de la actividad.",
      withdrawnByUserId: null,
      withdrawnAt: null,
    },
  ]
  await insertRows("pdtp_review_requests", 3, reviewRows, async (rows) =>
    (await db.insert(schema.pdtpReviewRequests).values(rows).onConflictDoNothing().returning({ id: schema.pdtpReviewRequests.id })).length)

  /* ── 8. Solicitudes de N/A o cancelación de ocurrencias ─────────────────── */
  const openInstances = instances.filter((row) => row.status === "pending" || row.status === "in_progress")
  const instancePool = (openInstances.length >= 3 ? openInstances : instances).slice(0, 3)
  const outcomeReasons = [
    "No aplica en esta faena: la actividad se reemplazó por una medida de control de mayor jerarquía.",
    "Se cancela la ocurrencia porque la faena estuvo cerrada por feriado y se reprogramará el mes siguiente.",
    "No aplica: no hubo trabajadores nuevos que inducer en la semana programada.",
  ]
  const outcomeRows: (typeof schema.pdtpScheduledInstanceOutcomeRequests.$inferInsert)[] = instancePool.map((instance, index) => {
    const row: (typeof schema.pdtpScheduledInstanceOutcomeRequests.$inferInsert) = {
      id: `dev-pdtp-instance-outcome-request-0000${index + 1}`,
      instanceId: instance.id,
      outcome: index === 1 ? "cancelled" : "not_applicable",
      reason: outcomeReasons[index]!,
      evidenceRef: index === 0 ? "storage/pdtp-evidence/dev-2026/dev-evidencia-pdtp-01.pdf" : null,
      status: index === 0 ? "pending_review" : index === 1 ? "approved" : "rejected",
      requestedByUserId: requester,
      requestedAt: iso(daysAgo(today, 14 - index * 3)),
      reviewedByUserId: index === 0 ? null : reviewer,
      reviewedAt: index === 0 ? null : iso(daysAgo(today, 12 - index * 3)),
      reviewReason: index === 0
        ? null
        : index === 1
          ? "Se acepta la cancelación y se acuerda reprogramar la ocurrencia en el mes siguiente."
          : "Se rechaza el no aplica: la faena sí tuvo ingresos de personal nuevo en la semana.",
      withdrawnByUserId: null,
      withdrawnAt: null,
      withdrawReason: null,
    }
    return row
  })
  if (outcomeRows.length === 0) {
    notes.push("Sin ocurrencias programadas; no se sembraron solicitudes de N/A o cancelación.")
  }
  await insertRows("pdtp_scheduled_instance_outcome_requests", 3, outcomeRows, async (rows) =>
    (await db.insert(schema.pdtpScheduledInstanceOutcomeRequests).values(rows).onConflictDoNothing().returning({ id: schema.pdtpScheduledInstanceOutcomeRequests.id })).length)

  /* ── 9. Revisiones de conciliación de facturas de compra ────────────────── */
  const orders = await db
    .select({
      id: schema.purchaseOrders.id,
      code: schema.purchaseOrders.code,
      totalAmount: schema.purchaseOrders.totalAmount,
      netAmount: schema.purchaseOrders.netAmount,
      worksiteId: schema.purchaseOrders.worksiteId,
    })
    .from(schema.purchaseOrders)
    .where(isNull(schema.purchaseOrders.deletedAt))
    .limit(6)

  if (orders.length === 0) {
    notes.push("Sin órdenes de compra; no se sembraron revisiones de conciliación de facturas.")
  }

  const chosenOrders = orders.slice(0, 2)
  const invoicesOfChosen = chosenOrders.length === 0
    ? []
    : await db
        .select({ id: schema.purchaseOrderInvoices.id, purchaseOrderId: schema.purchaseOrderInvoices.purchaseOrderId })
        .from(schema.purchaseOrderInvoices)
        .where(inArray(schema.purchaseOrderInvoices.purchaseOrderId, chosenOrders.map((order) => order.id)))

  /*
   * La revisión exige una factura colgando de la orden. Si la base de
   * desarrollo no tiene ninguna (o ninguna de las elegidas), se crea una
   * mínima con líneas: la revisión sin factura no tendría nada que conciliar.
   */
  const missingInvoiceOrders = chosenOrders.filter(
    (order) => !invoicesOfChosen.some((invoice) => invoice.purchaseOrderId === order.id),
  )
  const seedInvoices: (typeof schema.purchaseOrderInvoices.$inferInsert)[] = missingInvoiceOrders.map((order, index) => ({
    id: `dev-po-invoice-0000${index + 1}`,
    purchaseOrderId: order.id,
    invoiceNumber: `DEV-${900_000 + index}`,
    documentKind: "invoice",
    amount: order.totalAmount,
    issueDate: `${year}-0${3 + index}-15`,
    fileName: `dev-factura-oc-${order.code}-0${index + 1}.pdf`,
    filePath: `storage/purchase-orders/dev-factura-oc-${order.code}-0${index + 1}.pdf`,
    fileSize: 96_256 + index * 1_024,
    mimeType: "application/pdf",
    documentSupplierRut: null,
    supplierIdentityStatus: "unknown",
    supplierIdentitySource: "manual",
    uploadedBy: requester,
    uploadedAt: iso(daysAgo(today, 20 - index * 5)),
    voidedAt: null,
    voidedBy: null,
    voidReason: null,
    linkMethod: "manual_upload",
    linkOrderReference: "exact",
  }))
  /*
   * Se insertan por id fijo y no por umbral de tabla: la factura es un padre
   * mínimo, y omitirla porque la tabla ya tiene filas de otra orden dejaría la
   * revisión apuntando a una orden sin nada que conciliar.
   */
  if (seedInvoices.length > 0) {
    if (apply) {
      inserted += (await db.insert(schema.purchaseOrderInvoices).values(seedInvoices).onConflictDoNothing().returning({ id: schema.purchaseOrderInvoices.id })).length
    } else {
      skipped += seedInvoices.length
    }
  }

  const seedInvoiceItems: (typeof schema.purchaseOrderInvoiceItems.$inferInsert)[] = seedInvoices.flatMap((invoice, index) =>
    [0, 1].map((line) => ({
      id: `dev-po-invoice-item-0000${index + 1}-0${line + 1}`,
      invoiceId: invoice.id!,
      purchaseOrderItemId: null,
      sourceDteDocumentItemId: null,
      productName: line === 0 ? "Guante anticorte demo" : "Casco de seguridad demo",
      productCode: `DEV-EPP-00${line + 1}-1`,
      unitOfMeasure: "unidad",
      quantity: line === 0 ? 10 : 5,
      unitPrice: line === 0 ? 12_500 : 21_900,
      subtotal: line === 0 ? 125_000 : 109_500,
    })),
  )
  if (seedInvoiceItems.length > 0) {
    if (apply) {
      inserted += (await db.insert(schema.purchaseOrderInvoiceItems).values(seedInvoiceItems).onConflictDoNothing().returning({ id: schema.purchaseOrderInvoiceItems.id })).length
    } else {
      skipped += seedInvoiceItems.length
    }
  }

  // Se releen las facturas de las órdenes elegidas para que la revisión cite
  // las que realmente existen, sin importar si las creó este módulo u otro.
  const invoicesAfterSeed = chosenOrders.length === 0
    ? []
    : await db
        .select({ id: schema.purchaseOrderInvoices.id, purchaseOrderId: schema.purchaseOrderInvoices.purchaseOrderId })
        .from(schema.purchaseOrderInvoices)
        .where(inArray(schema.purchaseOrderInvoices.purchaseOrderId, chosenOrders.map((order) => order.id)))
  const invoicesByOrder = new Map<string, string[]>()
  for (const invoice of invoicesAfterSeed) {
    const list = invoicesByOrder.get(invoice.purchaseOrderId) ?? []
    list.push(invoice.id)
    invoicesByOrder.set(invoice.purchaseOrderId, list)
  }

  const reviewReasons = [
    "Se acepta la diferencia de montos porque la factura incluye flete no informado en la orden de compra.",
    "Se acepta la excepción: el proveedor facturó dos líneas juntas por una unidad de medida equivalente.",
  ]
  const reconciliationRows: (typeof schema.purchaseOrderInvoiceReconciliationReviews.$inferInsert)[] = chosenOrders.map((order, index) => ({
    id: `dev-po-invoice-review-0000${index + 1}`,
    purchaseOrderId: order.id,
    fingerprint: digestOf(`po-invoice-review-${order.id}`),
    reason: reviewReasons[index] ?? reviewReasons[0]!,
    evidence: {
      origen: "dev-seed",
      ordenCompra: order.code,
      montoOrden: order.totalAmount,
      montoFacturas: order.totalAmount,
      diferencia: 0,
      facturas: invoicesByOrder.get(order.id) ?? [],
    },
    reviewedBy: reviewerOrSelf,
    createdAt: iso(daysAgo(today, 15 - index * 5)),
  }))
  await insertRows("purchase_order_invoice_reconciliation_reviews", 2, reconciliationRows, async (rows) =>
    (await db.insert(schema.purchaseOrderInvoiceReconciliationReviews).values(rows).onConflictDoNothing().returning({ id: schema.purchaseOrderInvoiceReconciliationReviews.id })).length)

  log(`  pdtp-resto: ${inserted} filas insertadas, ${skipped} omitidas o planificadas`)
  return { domain: "pdtp-resto", inserted, skipped, notes }
}

/**
 * Entrypoint del módulo: siembra sólo este bloque, sin pasar por `seed:dev`.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-pdtp.ts
 *   … --dry-run   para medir sin escribir
 */
async function runStandalone(): Promise<void> {
  const apply = !process.argv.includes("--dry-run")
  const context = await loadSeedContext({ apply })
  try {
    console.log("\nResto PDTP:")
    const result = await seedPdtpResto(context)
    for (const note of result.notes) console.log(`  · ${note}`)
    console.log(`  ${apply ? "insertadas" : "planificadas"}: ${result.inserted} · omitidas: ${result.skipped}`)
  } finally {
    await closeSeedContext(context)
  }
}

const isEntrypoint = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  runStandalone().then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    },
  )
}
