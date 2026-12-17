/**
 * Completa los dominios que `seed:dev` deja vacíos cuando la base parte sin
 * datos previos: TI (activos, tickets, licencias), mantención (OT y registros),
 * MIPER (matriz completa), facturación (facturas, ítems y pagos), movimientos
 * de inventario, alcotests, casos de anomalía de combustible y ejecuciones PDTP.
 *
 * Usa los maestros sintéticos de `base.ts` y los que ya crean `seed-demo` y
 * `seed:dev` (faenas, trabajadores, productos, vehículos, clientes, actividades
 * PDTP). Determinista e idempotente: ids con prefijo `dev-` y umbrales por
 * tabla, igual que el resto de los módulos.
 */
import { eq } from "drizzle-orm"
import * as schema from "../../db/schema"
import type { MantEquipmentSnapshot } from "../../db/schema"
import { syncAnomalyRuleCatalog } from "@/lib/combustibles/anomaly-cases"
import {
  countRows,
  daysAgo,
  iso,
  type SeedContext,
  type SeedResult,
} from "./shared"

const sha = (seed: string) => `dev-${seed}`.padEnd(64, "0").slice(0, 64)

export async function seedGaps(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, base, actors, actor, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  const insertMany = async <T>(
    table: string,
    minimum: number,
    rows: T[],
    run: (rows: T[]) => Promise<number>,
  ): Promise<void> => {
    if ((await countRows(sql, table)) >= minimum) {
      skipped += rows.length
      return
    }
    if (!apply) {
      skipped += rows.length
      return
    }
    inserted += await run(rows)
  }

  const worksites = base.worksites.length > 0 ? base.worksites : await db.select().from(schema.worksites).limit(8)
  if (worksites.length === 0) {
    return { domain: "completar", inserted: 0, skipped: 0, notes: ["Sin faenas; no se sembró nada."] }
  }

  const workers = base.workers.length > 0
    ? base.workers
    : await db.select().from(schema.workers).where(eq(schema.workers.isActive, true)).limit(50)
  const products = base.products.length > 0
    ? base.products
    : await db.select().from(schema.products).where(eq(schema.products.isActive, true)).limit(20)
  const vehicles = base.fuelVehicles.filter((vehicle) => vehicle.worksiteId).slice(0, 12)
  const mech = actor("dev-mecanico")
  const admin = actors.adminUserId

  /* ── TI ─────────────────────────────────────────────────────────────────── */
  const assetTypes = [
    { id: "dev-it-type-notebook", name: "Notebook demo", codePrefix: "NB", category: "computacion" },
    { id: "dev-it-type-monitor", name: "Monitor demo", codePrefix: "MO", category: "periferico" },
    { id: "dev-it-type-celular", name: "Celular demo", codePrefix: "CE", category: "movilidad" },
  ]
  await insertMany("it_asset_types", 3, assetTypes, async (rows) =>
    (await db.insert(schema.itAssetTypes).values(rows).onConflictDoNothing().returning({ id: schema.itAssetTypes.id })).length)

  const assets = Array.from({ length: 12 }, (_, index) => {
    const type = assetTypes[index % assetTypes.length]!
    return {
      id: `dev-it-asset-${index + 1}`,
      code: `DEV-ACT-${String(index + 1).padStart(3, "0")}`,
      assetTypeId: type.id,
      status: "disponible" as const,
      worksiteId: worksites[index % worksites.length]!.id,
      serialNumber: `DEVSN-${String(index + 1).padStart(4, "0")}`,
      createdAt: iso(daysAgo(today, 200 + index)),
      updatedAt: iso(daysAgo(today, 10 + index)),
    }
  })
  await insertMany("it_assets", 12, assets, async (rows) =>
    (await db.insert(schema.itAssets).values(rows).onConflictDoNothing().returning({ id: schema.itAssets.id })).length)

  const tickets = Array.from({ length: 8 }, (_, index) => ({
    id: `dev-it-ticket-${index + 1}`,
    code: `DEV-TKT-${String(index + 1).padStart(4, "0")}`,
    subject: `Ticket demo ${index + 1}`,
    description: "Incidencia de demostración generada por el seed de desarrollo.",
    category: "hardware" as const,
    priority: (["baja", "normal", "alta"] as const)[index % 3],
    status: (["nuevo", "asignado", "en_progreso", "cerrado"] as const)[index % 4],
    requesterUserId: workers.length > 0 ? threadUser(index, actor) : admin,
    worksiteId: worksites[index % worksites.length]!.id,
    createdAt: iso(daysAgo(today, 30 + index)),
    updatedAt: iso(daysAgo(today, 5 + index)),
  }))
  await insertMany("it_tickets", 8, tickets, async (rows) =>
    (await db.insert(schema.itTickets).values(rows).onConflictDoNothing().returning({ id: schema.itTickets.id })).length)

  const licenses = Array.from({ length: 3 }, (_, index) => ({
    id: `dev-it-license-${index + 1}`,
    name: `Licencia demo ${index + 1}`,
    periodicity: (["mensual", "anual", "unica"] as const)[index],
    purchasedQuantity: 5 + index,
    createdAt: iso(daysAgo(today, 300)),
    updatedAt: iso(daysAgo(today, 30)),
  }))
  await insertMany("it_licenses", 3, licenses, async (rows) =>
    (await db.insert(schema.itLicenses).values(rows).onConflictDoNothing().returning({ id: schema.itLicenses.id })).length)

  const assignments = Array.from({ length: 5 }, (_, index) => ({
    id: `dev-it-license-assignment-${index + 1}`,
    licenseId: licenses[index % licenses.length]!.id,
    workerId: workers[index % Math.max(workers.length, 1)]?.id ?? null,
    worksiteId: worksites[index % worksites.length]!.id,
    assignedAt: iso(daysAgo(today, 40 + index)),
    notes: "Asignación de demostración.",
  }))
  await insertMany("it_license_assignments", 5, assignments, async (rows) =>
    (await db.insert(schema.itLicenseAssignments).values(rows).onConflictDoNothing().returning({ id: schema.itLicenseAssignments.id })).length)

  /* ── Mantención ─────────────────────────────────────────────────────────── */
  if (vehicles.length === 0) {
    notes.push("Sin vehículos; no se sembraron OT ni registros de mantención.")
  } else {
    const snapshotOf = (vehicle: (typeof vehicles)[number]): MantEquipmentSnapshot => {
      const unit = vehicle.performanceUnit === "liters_per_hour" ? "h" : "km"
      return {
        code: vehicle.code ?? vehicle.plate,
        plate: vehicle.plate,
        noPlate: false,
        type: vehicle.type,
        brand: vehicle.brand ?? "Demo",
        model: vehicle.model ?? null,
        year: vehicle.year ?? null,
        worksite: worksites.find((site) => site.id === vehicle.worksiteId)?.name ?? "Faena demo",
        unit,
      }
    }
    const workOrders = Array.from({ length: 12 }, (_, index) => {
      const vehicle = vehicles[index % vehicles.length]!
      return {
        id: `dev-mant-wo-${index + 1}`,
        folio: `OT-DEV-${String(index + 1).padStart(4, "0")}`,
        vehicleId: vehicle.id,
        worksiteId: vehicle.worksiteId!,
        status: "solicitada" as const,
        maintenance: true,
        repair: false,
        actionType: "preventiva" as const,
        equipmentSnapshot: snapshotOf(vehicle),
        requestDate: iso(daysAgo(today, 5 + index)).slice(0, 10),
        requestedByUserId: mech,
        requesterName: "Mecánico (dev)",
        observations: "Orden de trabajo de demostración.",
        createdAt: iso(daysAgo(today, 5 + index)),
        updatedAt: iso(daysAgo(today, 5 + index)),
      }
    })
    await insertMany("mant_work_orders", 12, workOrders, async (rows) =>
      (await db.insert(schema.mantWorkOrders).values(rows).onConflictDoNothing().returning({ id: schema.mantWorkOrders.id })).length)

    const records = Array.from({ length: 30 }, (_, index) => {
      const vehicle = vehicles[index % vehicles.length]!
      return {
        id: `dev-mant-record-${index + 1}`,
        kind: "C" as const,
        vehicleId: vehicle.id,
        worksiteId: vehicle.worksiteId!,
        equipmentSnapshot: snapshotOf(vehicle),
        reading: 1_000 + index * 10,
        unit: vehicle.performanceUnit === "liters_per_hour" ? "h" as const : "km" as const,
        workDate: iso(daysAgo(today, 3 + index)).slice(0, 10),
        registeredBy: mech,
        executorKind: "otro_mecanico" as const,
        executorUserId: mech,
        executorName: "Mecánico (dev)",
        signedAt: iso(daysAgo(today, 3 + index)),
        notes: "Registro correctivo de demostración.",
        createdAt: iso(daysAgo(today, 3 + index)),
        updatedAt: iso(daysAgo(today, 3 + index)),
      }
    })
    await insertMany("mant_records", 30, records, async (rows) =>
      (await db.insert(schema.mantRecords).values(rows).onConflictDoNothing().returning({ id: schema.mantRecords.id })).length)
  }

  /* ── MIPER ──────────────────────────────────────────────────────────────── */
  const methodology = {
    id: "dev-miper-methodology",
    code: "DEMO-IPER",
    name: "Metodología demo ISP",
    versionLabel: "v1",
    kind: "primary",
    authoritySource: "Metodología de demostración (scripts/dev-seed).",
    configuration: {},
    isActive: true,
    createdByUserId: admin,
  }
  // Sin mínimo global: la matriz de abajo la referencia y el fixture ya trae otras metodologías.
  await insertMany("prevention_risk_methodologies", Number.POSITIVE_INFINITY, [methodology], async (rows) =>
    (await db.insert(schema.preventionRiskMethodologies).values(rows).onConflictDoNothing().returning({ id: schema.preventionRiskMethodologies.id })).length)

  // La matriz es única por (faena, versión) y por (faena, período): sólo las faenas sin matriz reciben una sintética.
  const sitesWithMatrix = new Set(
    (await db.select({ id: schema.preventionRiskMatrices.worksiteId }).from(schema.preventionRiskMatrices)).map((row) => row.id),
  )
  const matrices = worksites.filter((site) => !sitesWithMatrix.has(site.id)).slice(0, 2).map((site, index) => ({
    id: `dev-miper-matrix-${index + 1}`,
    worksiteId: site.id,
    matrixVersion: 1,
    title: `Matriz MIPER demo — ${site.name}`,
    status: "draft" as const,
    reviewState: "none" as const,
    period: 2026,
    methodologyId: methodology.id,
    methodologySnapshot: { origen: "dev-seed" },
    revisionReason: "Matriz de demostración para pruebas.",
    participationSummary: "Elaborada por el equipo de prevención de demostración.",
    consultationEvidenceReference: "Acta demo de consulta al comité.",
    createdByUserId: actor("dev-prev"),
    createdAt: iso(daysAgo(today, 60)),
    updatedAt: iso(daysAgo(today, 10)),
  }))
  // El mínimo global no sirve aquí: el fixture ya trae matrices y las hijas de abajo dependen de éstas.
  if (matrices.length > 0 && apply) {
    inserted += (await db.insert(schema.preventionRiskMatrices).values(matrices).onConflictDoNothing().returning({ id: schema.preventionRiskMatrices.id })).length
  }

  const entries = matrices.flatMap((matrix, matrixIndex) =>
    Array.from({ length: 20 }, (_, index) => ({
      id: `dev-miper-entry-${matrixIndex + 1}-${index + 1}`,
      matrixId: matrix.id,
      hazardCode: `H-${matrixIndex + 1}-${String(index + 1).padStart(2, "0")}`,
      hazard: `Peligro demo ${index + 1}`,
      risk: `Riesgo demo ${index + 1}`,
      riskKind: "seguridad" as const,
      probability: 1 as const,
      consequence: 1 as const,
      inherentLevel: "low" as const,
      residualLevel: "low" as const,
      controlledStatus: "yes" as const,
      exposedMale: 0,
      exposedFemale: 0,
      exposedOther: 0,
      exposedPeopleCount: 0,
      version: 1,
      rowNumber: index + 1,
      createdAt: iso(daysAgo(today, 55)),
      updatedAt: iso(daysAgo(today, 20)),
    })),
  )
  await insertMany("prevention_risk_entries", 40, entries, async (rows) =>
    (await db.insert(schema.preventionRiskEntries).values(rows).onConflictDoNothing().returning({ id: schema.preventionRiskEntries.id })).length)

  const rounds = matrices.map((matrix, index) => ({
    id: `dev-miper-round-${index + 1}`,
    matrixId: matrix.id,
    roundNumber: 1,
    stage: "technical" as const,
    snapshot: { origen: "dev-seed", matriz: matrix.id },
    snapshotSha256: sha(`miper-round-${index + 1}`),
    submittedByUserId: actor("dev-prev"),
    submittedAt: iso(daysAgo(today, 30)),
    createdAt: iso(daysAgo(today, 30)),
  }))
  await insertMany("prevention_risk_review_rounds", 2, rounds, async (rows) =>
    (await db.insert(schema.preventionRiskReviewRounds).values(rows).onConflictDoNothing().returning({ id: schema.preventionRiskReviewRounds.id })).length)

  const observations = rounds.slice(0, 2).flatMap((round, roundIndex) =>
    Array.from({ length: 2 }, (_, index) => ({
      id: `dev-miper-observation-${roundIndex + 1}-${index + 1}`,
      matrixId: round.matrixId,
      roundId: round.id,
      stage: "technical" as const,
      authorUserId: actor("dev-prev"),
      body: `Observación de demostración ${index + 1}: falta respaldo de la medida de control.`,
      status: "open" as const,
      createdAt: iso(daysAgo(today, 20)),
    })),
  )
  await insertMany("prevention_risk_observations", 4, observations, async (rows) =>
    (await db.insert(schema.preventionRiskObservations).values(rows).onConflictDoNothing().returning({ id: schema.preventionRiskObservations.id })).length)

  const riskPrograms = matrices.map((matrix, index) => ({
    id: `dev-miper-program-${index + 1}`,
    matrixId: matrix.id,
    worksiteId: matrix.worksiteId,
    period: 2026,
    createdByUserId: actor("dev-prev"),
    version: 1,
    createdAt: iso(daysAgo(today, 40)),
    updatedAt: iso(daysAgo(today, 15)),
  }))
  await insertMany("prevention_risk_programs", 2, riskPrograms, async (rows) =>
    (await db.insert(schema.preventionRiskPrograms).values(rows).onConflictDoNothing().returning({ id: schema.preventionRiskPrograms.id })).length)

  /* ── Facturación ────────────────────────────────────────────────────────── */
  const invoices = Array.from({ length: 2 }, (_, index) => ({
    id: `dev-billing-invoice-${index + 1}`,
    direction: "sale" as const,
    docType: "factura",
    folio: 900_001 + index,
    issuerTaxId: "76.000.000-1",
    issuerName: "Chome demo SpA",
    receiverTaxId: "77.000.000-2",
    receiverName: "Cliente demo SpA",
    issueDate: iso(daysAgo(today, 30 + index)).slice(0, 10),
    dueDate: iso(daysAgo(today, 0)).slice(0, 10),
    totalAmount: 1_190_000 + index * 100_000,
    source: "manual" as const,
    documentStatus: "issued" as const,
    paymentStatus: "unpaid" as const,
    createdAt: iso(daysAgo(today, 30 + index)),
    updatedAt: iso(daysAgo(today, 10)),
  }))
  // Sin mínimo global: los ítems, pagos y cobranzas de abajo cuelgan de estas facturas.
  await insertMany("billing_invoices", Number.POSITIVE_INFINITY, invoices, async (rows) =>
    (await db.insert(schema.billingInvoices).values(rows).onConflictDoNothing().returning({ id: schema.billingInvoices.id })).length)

  const invoiceItems = invoices.flatMap((invoice, invoiceIndex) =>
    Array.from({ length: 15 }, (_, index) => ({
      id: `dev-billing-item-${invoiceIndex + 1}-${index + 1}`,
      invoiceId: invoice.id,
      description: `Servicio de demostración ${index + 1}`,
      quantity: 1,
      unitPrice: 10_000 + index * 1_000,
      totalAmount: 10_000 + index * 1_000,
    })),
  )
  await insertMany("billing_invoice_items", 30, invoiceItems, async (rows) =>
    (await db.insert(schema.billingInvoiceItems).values(rows).onConflictDoNothing().returning({ id: schema.billingInvoiceItems.id })).length)

  const payments = invoices.flatMap((invoice, invoiceIndex) =>
    Array.from({ length: 4 }, (_, index) => ({
      id: `dev-billing-payment-${invoiceIndex + 1}-${index + 1}`,
      invoiceId: invoice.id,
      paymentDate: iso(daysAgo(today, 20 + index)).slice(0, 10),
      amount: 100_000 + index * 10_000,
      currency: "CLP",
      source: "manual" as const,
      matchedBy: "user" as const,
      verificationStatus: "suggested" as const,
      createdAt: iso(daysAgo(today, 20 + index)),
    })),
  )
  await insertMany("billing_invoice_payments", 8, payments, async (rows) =>
    (await db.insert(schema.billingInvoicePayments).values(rows).onConflictDoNothing().returning({ id: schema.billingInvoicePayments.id })).length)

  const collections = invoices.flatMap((invoice, invoiceIndex) =>
    Array.from({ length: 3 }, (_, index) => ({
      id: `dev-billing-collection-${invoiceIndex + 1}-${index + 1}`,
      invoiceId: invoice.id,
      actionDate: iso(daysAgo(today, 10 + index)).slice(0, 10),
      actionType: "call" as const,
      outcome: "contacted" as const,
      channel: "phone" as const,
      createdBy: admin,
      notes: "Gestión de cobranza de demostración.",
      createdAt: iso(daysAgo(today, 10 + index)),
    })),
  )
  await insertMany("billing_collection_actions", 5, collections, async (rows) =>
    (await db.insert(schema.billingCollectionActions).values(rows).onConflictDoNothing().returning({ id: schema.billingCollectionActions.id })).length)

  /* ── Inventario ─────────────────────────────────────────────────────────── */
  const movements = products.length === 0 || worksites.length === 0
    ? []
    : Array.from({ length: 100 }, (_, index) => ({
        id: `dev-inv-movement-${index + 1}`,
        worksiteId: worksites[index % worksites.length]!.id,
        productId: products[index % products.length]!.id,
        type: "ajuste" as const,
        quantity: 1,
        stockBefore: 10,
        stockAfter: 11,
        performedBy: mech,
        notes: "Movimiento de demostración.",
        performedAt: iso(daysAgo(today, 60 - (index % 60))),
      }))
  if (movements.length > 0) {
    await insertMany("inventory_movements", 100, movements, async (rows) =>
      (await db.insert(schema.inventoryMovements).values(rows).onConflictDoNothing().returning({ id: schema.inventoryMovements.id })).length)
  }

  /* ── Alcotest ───────────────────────────────────────────────────────────── */
  const tests = workers.length === 0
    ? []
    : Array.from({ length: 20 }, (_, index) => ({
        id: `dev-alcohol-test-${index + 1}`,
        worksiteId: worksites[index % worksites.length]!.id,
        performedByUserId: actor("dev-prev-faena"),
        shift: "diurno",
        performedAt: iso(daysAgo(today, 30 - (index % 30))),
        testedWorkerId: workers[index % workers.length]!.id,
        result: "negativo" as const,
        selectionMethod: "sorteo" as const,
        createdAt: iso(daysAgo(today, 30 - (index % 30))),
      }))
  if (tests.length > 0) {
    await insertMany("alcohol_tests", 20, tests, async (rows) =>
      (await db.insert(schema.alcoholTests).values(rows).onConflictDoNothing().returning({ id: schema.alcoholTests.id })).length)
  }

  /* ── Anomalías de combustible ───────────────────────────────────────────── */
  if (apply) await syncAnomalyRuleCatalog()
  const rules = await db.select({ id: schema.fuelAnomalyRules.id, code: schema.fuelAnomalyRules.code }).from(schema.fuelAnomalyRules).limit(1)
  const rule = rules[0]
  if (rule) {
    const cases = Array.from({ length: 10 }, (_, index) => ({
      id: `dev-fuel-case-${index + 1}`,
      ruleId: rule.id,
      ruleCode: rule.code,
      description: `Caso de anomalía de demostración ${index + 1}`,
      severity: "low" as const,
      status: "open" as const,
      createdAt: iso(daysAgo(today, 40 - index)),
      updatedAt: iso(daysAgo(today, 20 - (index % 20))),
    }))
    await insertMany("fuel_anomaly_cases", 10, cases, async (rows) =>
      (await db.insert(schema.fuelAnomalyCases).values(rows).onConflictDoNothing().returning({ id: schema.fuelAnomalyCases.id })).length)

    const comments = cases.map((entry, index) => ({
      id: `dev-fuel-comment-${index + 1}`,
      caseId: entry.id,
      userId: actor("dev-jefe-mant"),
      body: `Comentario de demostración sobre el caso ${index + 1}.`,
      createdAt: iso(daysAgo(today, 10)),
    }))
    await insertMany("fuel_anomaly_comments", 10, comments, async (rows) =>
      (await db.insert(schema.fuelAnomalyComments).values(rows).onConflictDoNothing().returning({ id: schema.fuelAnomalyComments.id })).length)
  } else {
    notes.push("Sin catálogo de reglas de anomalía; no se sembraron casos.")
  }

  /* ── PDTP: ejecuciones ──────────────────────────────────────────────────── */
  const activities = await db.select({ id: schema.pdtpActivities.id }).from(schema.pdtpActivities).limit(20)
  if (activities.length > 0) {
    const executions = Array.from({ length: 50 }, (_, index) => {
      const activity = activities[index % activities.length]!
      return {
        id: `dev-pdtp-execution-${index + 1}`,
        activityId: activity.id,
        worksiteId: worksites[index % worksites.length]!.id,
        year: 2026,
        month: (index % 12) + 1,
        week: (index % 4) + 1,
        sequence: 1,
        status: "approved" as const,
        origin: "manual" as const,
        evidenceStatus: "not_required" as const,
        executedQuantity: 1,
        executedAt: iso(daysAgo(today, 5 + index)),
        createdAt: iso(daysAgo(today, 5 + index)),
        updatedAt: iso(daysAgo(today, 5 + index)),
      }
    })
    await insertMany("pdtp_executions", 50, executions, async (rows) =>
      (await db.insert(schema.pdtpExecutions).values(rows).onConflictDoNothing().returning({ id: schema.pdtpExecutions.id })).length)
  } else {
    notes.push("Sin actividades PDTP; no se sembraron ejecuciones.")
  }

  /* ── Soporte: completa la bandeja a 8 reportes ──────────────────────────── */
  const currentFeedback = await countRows(sql, "feedback_reports")
  if (currentFeedback < 8) {
    const extra = Array.from({ length: 8 - currentFeedback }, (_, index) => ({
      id: `dev-feedback-extra-${index + 1}`,
      tipo: "consulta" as const,
      titulo: `Reporte de demostración extra ${index + 1}`,
      descripcion: "Descripción de demostración para poblar la bandeja de soporte.",
      pagina: "/dashboard",
      priority: "normal" as const,
      estado: "abierto",
      createdBy: admin,
      createdAt: iso(daysAgo(today, 10 + index)),
      updatedAt: iso(daysAgo(today, 2 + index)),
    }))
    await insertMany("feedback_reports", 8, extra, async (rows) =>
      (await db.insert(schema.feedbackReports).values(rows).onConflictDoNothing().returning({ id: schema.feedbackReports.id })).length)
  }

  log(`  completar: ${inserted} filas insertadas, ${skipped} omitidas o planificadas`)
  return { domain: "completar", inserted, skipped, notes }
}

/** Reparte los tickets entre los usuarios de prueba activos. */
function threadUser(index: number, actor: (id: string) => string): string {
  const users = [
    "dev-admin",
    "dev-tecnico-ti",
    "dev-jefa",
    "dev-sec",
    "dev-prev",
    "dev-mecanico",
  ]
  return actor(users[index % users.length]!)
}
