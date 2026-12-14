/**
 * Siembra sintética del «resto» de flota y mantención para una base de
 * desarrollo: antecedentes históricos de mantención (inspecciones, hallazgos,
 * pautas preventivas y su detalle), bitácora de taller, traslados de equipos,
 * conciliación de combustible, correcciones y coincidencias de la importación
 * de EPP, licencias de conducir, cierres de indicadores de seguridad y
 * regularizaciones de trazabilidad.
 *
 * Todo es determinista e idempotente: ids con prefijo `dev-`, `onConflictDoNothing`
 * y un umbral por tabla (si ya tiene filas, el módulo no vuelve a escribir).
 * Los traslados se insertan como hecho histórico —vehículo, origen, destino,
 * folio y motivo— sin tocar `fuel_vehicles.worksite_id`: la faena de un equipo
 * sólo cambia por `transferVehiclesTx`.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-flota.ts
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto-flota.ts --dry-run
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import * as schema from "../../db/schema"
import {
  closeSeedContext,
  countRows,
  dateOnly,
  daysAgo,
  iso,
  loadSeedContext,
  shortHash,
  type SeedContext,
  type SeedResult,
} from "./shared"

type InspectionFinding = {
  section: string
  item: string
  condition: "regular" | "mal" | "no_tiene"
}

/** Hallazgos plausibles por inspección: se repiten en ciclo para variar el tablero. */
const FINDING_TEMPLATES: readonly (readonly InspectionFinding[])[] = [
  [
    { section: "Luces y señalización", item: "Luz alta lado derecho", condition: "regular" },
    { section: "Frenos", item: "Freno de estacionamiento", condition: "mal" },
  ],
  [
    { section: "Neumáticos", item: "Neumático delantero izquierdo", condition: "regular" },
    { section: "Seguridad", item: "Extintor de cabina", condition: "no_tiene" },
  ],
  [
    { section: "Motor", item: "Filtro de aire", condition: "regular" },
  ],
  [
    { section: "Hidráulico", item: "Manguera de levante", condition: "mal" },
    { section: "Cabina", item: "Cinturón de seguridad del acompañante", condition: "regular" },
    { section: "Luces y señalización", item: "Baliza trasera", condition: "no_tiene" },
  ],
]

/** Detalle fijo de una pauta preventiva: 6 ítems, 4 realizados y 2 pendientes. */
const SCHEDULE_ITEMS: readonly { item: string; result: "realizado" | "no_realizado" | "no_aplica"; order: number }[] = [
  { item: "Cambio de aceite de motor", result: "realizado", order: 1 },
  { item: "Cambio de filtro de aceite", result: "realizado", order: 2 },
  { item: "Cambio de filtro de aire", result: "no_realizado", order: 3 },
  { item: "Revisión de frenos", result: "realizado", order: 4 },
  { item: "Revisión de suspensión", result: "realizado", order: 5 },
  { item: "Cambio de filtro hidráulico", result: "no_aplica", order: 6 },
]

const json = (value: unknown) => JSON.stringify(value)

export async function seedFlotaResto(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, base, actors, actor, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  /** Inserta sólo si la tabla aún no tiene datos; cuenta lo que realmente entró. */
  const fill = async <T>(
    table: string,
    rows: T[],
    run: (rows: T[]) => Promise<number>,
  ): Promise<void> => {
    if (rows.length === 0) return
    if ((await countRows(sql, table)) > 0) {
      skipped += rows.length
      return
    }
    if (!apply) {
      skipped += rows.length
      return
    }
    inserted += await run(rows)
  }

  const worksites = base.worksites.length > 0
    ? base.worksites
    : await db.select().from(schema.worksites).limit(8)
  const vehicles = base.fuelVehicles.length > 0
    ? base.fuelVehicles
    : await db.select().from(schema.fuelVehicles).limit(20)
  const workers = base.workers.length > 0
    ? base.workers
    : await db.select().from(schema.workers).limit(40)
  const products = base.products.length > 0
    ? base.products
    : await db.select().from(schema.products).limit(20)

  if (worksites.length === 0 || vehicles.length === 0) {
    return {
      domain: "resto-flota",
      inserted: 0,
      skipped: 0,
      notes: ["Sin faenas o vehículos sembrados; no hay base para el resto de flota."],
    }
  }

  const admin = actors.adminUserId
  const mech = actor("dev-mecanico")
  const worksiteOf = (vehicle: (typeof vehicles)[number]) =>
    worksites.find((site) => site.id === vehicle.worksiteId) ?? worksites[0]!

  /* ── Mantención histórica: inspecciones diarias ─────────────────────────── */
  const inspections: (typeof schema.mantHistoricalInspections.$inferInsert)[] = []
  const findings: (typeof schema.mantHistoricalFindings.$inferInsert)[] = []

  for (let index = 0; index < 6; index++) {
    const vehicle = vehicles[index % vehicles.length]!
    const worksite = worksiteOf(vehicle)
    const inspectionDate = dateOnly(daysAgo(today, 118 - index * 11))
    const sourceKey = `dev-hist-inspection-${String(index + 1).padStart(2, "0")}`
    const template = FINDING_TEMPLATES[index % FINDING_TEMPLATES.length]!
    const unitKind = index % 3 === 2 ? "CARRO" : "CAMION"
    const reading = 96_400 + index * 7_350

    inspections.push({
      sourceKey,
      fingerprint: shortHash(`${sourceKey}:${vehicle.plate}:${inspectionDate}`),
      sourceFile: "dev-consolidado-inspecciones-2026.xlsx",
      sourceSheet: "INSPECCIONES",
      sourceRow: 2 + index,
      sourceRecordId: `DEV-IN-${String(index + 1).padStart(5, "0")}`,
      submittedAt: `${inspectionDate} 07:${String(15 + index * 5).padStart(2, "0")}:00`,
      inspectionDate,
      formKind: unitKind === "CARRO" ? "CAMION_CON_CARRO" : "CAMION",
      unitKind,
      equipmentText: `${vehicle.plate} · ${vehicle.code ?? "S/C"}`,
      vehicleId: vehicle.id,
      equipmentMatch: "linked",
      worksiteText: worksite.name,
      worksiteId: worksite.id,
      reading,
      goodCount: 12 + (index % 3),
      regularCount: template.filter((finding) => finding.condition === "regular").length,
      badCount: template.filter((finding) => finding.condition === "mal").length,
      missingCount: template.filter((finding) => finding.condition === "no_tiene").length,
      notApplicableCount: 2,
      fields: [
        { header: "PATENTE", value: vehicle.plate },
        { header: "EQUIPO", value: vehicle.code ?? "S/C" },
        { header: "KILOMETRAJE", value: String(reading) },
        { header: "FAENA", value: worksite.name },
        { header: "INSPECTOR", value: "Prevencionista faena (dev)" },
      ],
      importedBy: admin,
      importedAt: iso(daysAgo(today, 30 - index)),
    })

    template.forEach((finding, position) => {
      findings.push({
        sourceKey: `dev-hist-finding-${String(index + 1).padStart(2, "0")}-${position + 1}`,
        inspectionSourceKey: sourceKey,
        sourceRow: 2 + index + position,
        foundOn: inspectionDate,
        section: finding.section,
        item: finding.item,
        condition: finding.condition,
        importedAt: iso(daysAgo(today, 30 - index)),
      })
    })
  }

  await fill("mant_historical_inspections", inspections, async (rows) =>
    (await db.insert(schema.mantHistoricalInspections).values(rows).onConflictDoNothing().returning({ id: schema.mantHistoricalInspections.sourceKey })).length)

  await fill("mant_historical_findings", findings, async (rows) =>
    (await db.insert(schema.mantHistoricalFindings).values(rows).onConflictDoNothing().returning({ id: schema.mantHistoricalFindings.sourceKey })).length)

  /* ── Mantención histórica: pautas preventivas y su detalle ───────────────── */
  const checks: (typeof schema.mantHistoricalScheduleChecks.$inferInsert)[] = []
  const checkItems: (typeof schema.mantHistoricalScheduleItems.$inferInsert)[] = []

  for (let index = 0; index < 5; index++) {
    const vehicle = vehicles[(index * 3 + 1) % vehicles.length]!
    const worksite = worksiteOf(vehicle)
    const performedOn = dateOnly(daysAgo(today, 105 - index * 14))
    const sourceKey = `dev-hist-schedule-check-${String(index + 1).padStart(2, "0")}`
    const isHours = vehicle.performanceUnit === "liters_per_hour"
    const done = SCHEDULE_ITEMS.filter((entry) => entry.result === "realizado").length
    const notDone = SCHEDULE_ITEMS.filter((entry) => entry.result === "no_realizado").length
    const notApplicable = SCHEDULE_ITEMS.filter((entry) => entry.result === "no_aplica").length

    checks.push({
      sourceKey,
      fingerprint: shortHash(`${sourceKey}:${vehicle.plate}:${performedOn}`),
      sourceFile: "dev-consolidado-pautas-2026.xlsx",
      sourceSheet: "PAUTAS_PREVENTIVAS",
      sourceRow: 2 + index,
      submittedAt: `${performedOn} 16:${String(10 + index * 4).padStart(2, "0")}:00`,
      performedOn,
      formKind: isHours ? "MAQUINAS" : "CAMIONES",
      scheduleLabel: isHours ? "500 HORAS" : index % 2 === 0 ? "10.000 KM" : "40.000 KM",
      equipmentText: `${vehicle.plate} · ${vehicle.code ?? "S/C"}`,
      vehicleId: vehicle.id,
      equipmentMatch: "linked",
      worksiteText: worksite.name,
      worksiteId: worksite.id,
      reading: isHours ? 4_120 + index * 240 : 118_900 + index * 9_400,
      doneCount: done,
      notDoneCount: notDone,
      notApplicableCount: notApplicable,
      compliance: Number((done / (done + notDone)).toFixed(4)),
      mechanic: "Mecánico (dev)",
      observations: index % 2 === 0
        ? "Se reprograma el cambio de filtro de aire para la próxima pauta."
        : "Pauta ejecutada sin observaciones relevantes.",
      itemsNotDone: SCHEDULE_ITEMS.filter((entry) => entry.result === "no_realizado").map((entry) => entry.item),
      filtersPhotoUrl: `https://drive.google.com/dev/${vehicle.plate}-filtros-${index + 1}`,
      stickerPhotoUrl: `https://drive.google.com/dev/${vehicle.plate}-sticker-${index + 1}`,
      isTest: false,
      fields: [
        { header: "PATENTE", value: vehicle.plate },
        { header: "PAUTA", value: isHours ? "500 HORAS" : "10.000 KM" },
        { header: "FECHA", value: performedOn },
        { header: "MECANICO", value: "Mecánico (dev)" },
      ],
      importedBy: admin,
      importedAt: iso(daysAgo(today, 28 - index)),
    })

    for (const entry of SCHEDULE_ITEMS) {
      checkItems.push({
        sourceKey: shortHash(`${sourceKey}:${entry.item}`),
        checkSourceKey: sourceKey,
        itemName: entry.item,
        result: entry.result,
        sortOrder: entry.order,
        importedAt: iso(daysAgo(today, 28 - index)),
      })
    }
  }

  await fill("mant_historical_schedule_checks", checks, async (rows) =>
    (await db.insert(schema.mantHistoricalScheduleChecks).values(rows).onConflictDoNothing().returning({ id: schema.mantHistoricalScheduleChecks.sourceKey })).length)

  await fill("mant_historical_schedule_items", checkItems, async (rows) =>
    (await db.insert(schema.mantHistoricalScheduleItems).values(rows).onConflictDoNothing().returning({ id: schema.mantHistoricalScheduleItems.sourceKey })).length)

  /* ── Bitácora de taller ─────────────────────────────────────────────────── */
  const records = await db
    .select({ id: schema.mantRecords.id })
    .from(schema.mantRecords)
    .limit(8)

  const workshopUpdates: (typeof schema.mantWorkshopUpdates.$inferInsert)[] = []
  for (const [index, record] of records.entries()) {
    const createdAt = daysAgo(today, 40 - index * 3)
    workshopUpdates.push({
      id: `dev-workshop-update-${String(index + 1).padStart(2, "0")}`,
      recordId: record.id,
      kind: index % 2 === 0 ? "sigue" : "salio",
      note: index % 2 === 0
        ? `Sigue en taller: se espera repuesto ${index + 1} (bomba hidráulica).`
        : null,
      exitDate: index % 2 === 0 ? null : dateOnly(createdAt),
      userId: mech,
      deviceId: `dev-device-taller-${(index % 3) + 1}`,
      createdAt: iso(createdAt),
      receivedAt: iso(createdAt),
    })
  }

  if (records.length === 0) notes.push("Sin registros de mantención; no se sembró la bitácora de taller.")
  await fill("mant_workshop_updates", workshopUpdates, async (rows) =>
    (await db.insert(schema.mantWorkshopUpdates).values(rows).onConflictDoNothing().returning({ id: schema.mantWorkshopUpdates.id })).length)

  /* ── Traslados de equipos (hecho histórico, sin tocar la faena actual) ──── */
  const byPlate = new Map(vehicles.map((vehicle) => [vehicle.plate, vehicle]))
  const transferSpecs: Array<{
    id: string
    folio: string
    effectiveDate: string
    toIndex: number
    reason: string
    authorizedBy: string
    plates: string[]
    fromIndexes: number[]
    voided: boolean
  }> = [
    {
      id: "dev-fleet-transfer-01",
      folio: "TR-DEV-0001",
      effectiveDate: dateOnly(daysAgo(today, 150)),
      toIndex: 1,
      reason: "Refuerzo de flota para el contrato de movimiento de áridos del trimestre.",
      authorizedBy: "Gerencia de Operaciones (dev)",
      plates: ["BCDF-09", "BCDF-18"],
      fromIndexes: [4, 2],
      voided: false,
    },
    {
      id: "dev-fleet-transfer-02",
      folio: "TR-DEV-0002",
      effectiveDate: dateOnly(daysAgo(today, 92)),
      toIndex: 3,
      reason: "Traslado solicitado por el jefe de faena para cubrir turnos de noche.",
      authorizedBy: "Subgerencia de Operaciones (dev)",
      plates: ["BCDF-02", "BCDF-14"],
      fromIndexes: [0, 6],
      voided: false,
    },
    {
      id: "dev-fleet-transfer-03",
      folio: "TR-DEV-0003",
      effectiveDate: dateOnly(daysAgo(today, 60)),
      toIndex: 5,
      reason: "Traslado provisorio mientras se habilita el patio de la faena de origen.",
      authorizedBy: "Jefatura de Faena (dev)",
      plates: [],
      fromIndexes: [],
      voided: true,
    },
  ]

  const transfers: (typeof schema.fleetTransfers.$inferInsert)[] = []
  const transferItems: (typeof schema.fleetTransferItems.$inferInsert)[] = []

  for (const spec of transferSpecs) {
    const destination = worksites[spec.toIndex % worksites.length]!
    transfers.push({
      id: spec.id,
      folio: spec.folio,
      effectiveDate: spec.effectiveDate,
      toWorksiteId: destination.id,
      reason: spec.reason,
      authorizedBy: spec.authorizedBy,
      createdBy: admin,
      createdAt: iso(daysAgo(today, 160)),
      voidedAt: spec.voided ? iso(daysAgo(today, 58)) : null,
      voidedBy: spec.voided ? admin : null,
      voidReason: spec.voided ? "Traslado anulado por cambio de programa del contrato." : null,
    })

    spec.plates.forEach((plate, position) => {
      const vehicle = byPlate.get(plate)
      if (!vehicle) return
      const origin = worksites[spec.fromIndexes[position]! % worksites.length]!
      transferItems.push({
        id: `${spec.id}-item-${position + 1}`,
        transferId: spec.id,
        vehicleId: vehicle.id,
        fromWorksiteId: origin.id,
      })
    })
  }

  await fill("fleet_transfers", transfers, async (rows) =>
    (await db.insert(schema.fleetTransfers).values(rows).onConflictDoNothing().returning({ id: schema.fleetTransfers.id })).length)

  await fill("fleet_transfer_items", transferItems, async (rows) =>
    (await db.insert(schema.fleetTransferItems).values(rows).onConflictDoNothing().returning({ id: schema.fleetTransferItems.id })).length)

  /* ── Conciliación de combustible ────────────────────────────────────────── */
  const [fuelLoads, cycleMovements] = await Promise.all([
    db.select({ id: schema.fuelLoads.id, vehicleId: schema.fuelLoads.vehicleId }).from(schema.fuelLoads).limit(2),
    db.select({ id: schema.fuelCycleMovements.id, vehicleId: schema.fuelCycleMovements.vehicleId })
      .from(schema.fuelCycleMovements)
      .limit(4),
  ])
  const load = fuelLoads[0]
  const loadAlt = fuelLoads[1] ?? fuelLoads[0]
  const cycle = cycleMovements.filter((movement) => movement.vehicleId !== null)
  const [cycleA, cycleB] = [cycle[0] ?? cycleMovements[0], cycle[1] ?? cycleMovements[1] ?? cycleMovements[0]]

  if (load && cycleA) {
    const syncRun: typeof schema.fuelProviderSyncRuns.$inferInsert = {
      id: "dev-fuel-provider-sync-run-1",
      provider: "copec",
      trigger: "cron",
      requestedFrom: dateOnly(daysAgo(today, 30)),
      requestedTo: dateOnly(daysAgo(today, 1)),
      receivedFrom: dateOnly(daysAgo(today, 30)),
      receivedTo: dateOnly(daysAgo(today, 2)),
      status: "success",
      correlationId: "dev-copec-sync-2026-01",
      actorUserId: admin,
      pages: 2,
      files: 1,
      rowsReceived: 4,
      rowsAccepted: 4,
      rowsRejected: 0,
      rowsPending: 0,
      rowsReprocessed: 0,
      startedAt: iso(daysAgo(today, 2)),
      finishedAt: iso(daysAgo(today, 2)),
      affectedQuantity: 624,
      affectedAmount: 812_400,
    }
    await fill("fuel_provider_sync_runs", [syncRun], async (rows) =>
      (await db.insert(schema.fuelProviderSyncRuns).values(rows).onConflictDoNothing().returning({ id: schema.fuelProviderSyncRuns.id })).length)

    const transactions: (typeof schema.fuelProviderTransactions.$inferInsert)[] = [0, 1, 2, 3].map((index) => {
      const occurredOn = dateOnly(daysAgo(today, 12 - index * 2))
      const quantity = 120 + index * 15
      const unitPrice = 1_302
      return {
        id: `dev-fuel-provider-tx-${String(index + 1).padStart(2, "0")}`,
        syncRunId: syncRun.id,
        provider: "copec",
        sourceAccount: "COPEC-DEV-001",
        identityKey: `dev-copec-tx-${index + 1}`,
        externalId: `EXT-DEV-${index + 1}`,
        fingerprint: shortHash(`dev-copec-tx-${index + 1}`),
        sourceRowKey: `fila-${index + 2}`,
        worksiteId: worksites[index % worksites.length]!.id,
        vehicleId: vehicles[index % vehicles.length]!.id,
        sourceProduct: "DIESEL",
        sourcePlate: vehicles[index % vehicles.length]!.plate,
        occurredAt: occurredOn,
        quantity,
        unitPrice,
        amount: quantity * unitPrice,
        status: "accepted",
        payloadHash: shortHash(`dev-copec-payload-${index + 1}`),
        documentNumber: `DEV-COPEC-${String(index + 1).padStart(5, "0")}`,
        granularity: "transaction",
        amountBasis: "reported",
        createdAt: iso(daysAgo(today, 2)),
        updatedAt: iso(daysAgo(today, 2)),
      }
    })

    await fill("fuel_provider_transactions", transactions, async (rows) =>
      (await db.insert(schema.fuelProviderTransactions).values(rows).onConflictDoNothing().returning({ id: schema.fuelProviderTransactions.id })).length)

    const links: (typeof schema.fuelReconciliationLinks.$inferInsert)[] = [
      {
        id: "dev-fuel-reconciliation-link-01",
        providerTransactionId: transactions[0]!.id,
        linkType: "fuel_load",
        fuelLoadId: load.id,
        cycleMovementId: null,
        dteDocumentId: null,
        status: "matched",
        matchMethod: "plate_and_date",
        litersDelta: 0.5,
        amountDelta: 0,
        toleranceLiters: 2,
        toleranceAmount: 1_000,
        reason: "Carga interna identificada por patente y fecha dentro de la ventana.",
        decidedBy: admin,
        decidedAt: iso(daysAgo(today, 3)),
        createdAt: iso(daysAgo(today, 3)),
        updatedAt: iso(daysAgo(today, 3)),
      },
      {
        id: "dev-fuel-reconciliation-link-02",
        providerTransactionId: transactions[1]!.id,
        linkType: "cycle_movement",
        fuelLoadId: null,
        cycleMovementId: cycleA.id,
        dteDocumentId: null,
        status: "matched",
        matchMethod: "cycle_window",
        litersDelta: -1.2,
        amountDelta: -1_560,
        toleranceLiters: 3,
        toleranceAmount: 2_000,
        reason: "Movimiento de ciclo asociado por equipo y ventana de 48 horas.",
        decidedBy: actor("dev-jefe-mant"),
        decidedAt: iso(daysAgo(today, 4)),
        createdAt: iso(daysAgo(today, 4)),
        updatedAt: iso(daysAgo(today, 4)),
      },
      {
        id: "dev-fuel-reconciliation-link-03",
        providerTransactionId: transactions[2]!.id,
        linkType: "fuel_load",
        fuelLoadId: null,
        cycleMovementId: null,
        dteDocumentId: null,
        status: "unmatched",
        matchMethod: null,
        reason: "Sin carga interna en la ventana de 72 horas; queda para revisión.",
        createdAt: iso(daysAgo(today, 5)),
        updatedAt: iso(daysAgo(today, 5)),
      },
      {
        id: "dev-fuel-reconciliation-link-04",
        providerTransactionId: transactions[3]!.id,
        linkType: "cycle_movement",
        fuelLoadId: null,
        cycleMovementId: null,
        dteDocumentId: null,
        status: "ambiguous",
        matchMethod: null,
        reason: "Dos movimientos de ciclo compatibles; se requiere decisión manual.",
        createdAt: iso(daysAgo(today, 6)),
        updatedAt: iso(daysAgo(today, 6)),
      },
    ]
    if (cycleB) {
      links.push({
        id: "dev-fuel-reconciliation-link-05",
        providerTransactionId: transactions[3]!.id,
        linkType: "cycle_movement",
        fuelLoadId: null,
        cycleMovementId: cycleB.id,
        dteDocumentId: null,
        status: "accepted_exception",
        matchMethod: "manual_review",
        litersDelta: 4.8,
        amountDelta: 6_240,
        toleranceLiters: 5,
        toleranceAmount: 8_000,
        reason: "Excepción aceptada por diferencia de densidad informada por el proveedor.",
        decidedBy: actor("dev-jefe-mant"),
        decidedAt: iso(daysAgo(today, 5)),
        createdAt: iso(daysAgo(today, 5)),
        updatedAt: iso(daysAgo(today, 5)),
      })
    }
    if (loadAlt && loadAlt.id !== load.id) {
      links.push({
        id: "dev-fuel-reconciliation-link-06",
        providerTransactionId: transactions[2]!.id,
        linkType: "fuel_load",
        fuelLoadId: loadAlt.id,
        cycleMovementId: null,
        dteDocumentId: null,
        status: "matched",
        matchMethod: "document_number",
        litersDelta: 0,
        amountDelta: 0,
        toleranceLiters: 2,
        toleranceAmount: 1_000,
        reason: "Carga interna identificada por número de documento del proveedor.",
        decidedBy: admin,
        decidedAt: iso(daysAgo(today, 5)),
        createdAt: iso(daysAgo(today, 5)),
        updatedAt: iso(daysAgo(today, 5)),
      })
    }

    await fill("fuel_reconciliation_links", links, async (rows) =>
      (await db.insert(schema.fuelReconciliationLinks).values(rows).onConflictDoNothing().returning({ id: schema.fuelReconciliationLinks.id })).length)
  } else {
    notes.push("Sin cargas o movimientos de combustible; no se sembró la conciliación.")
  }

  /* ── Importación de EPP: correcciones y coincidencias ───────────────────── */
  if (products.length > 0) {
    const batch: typeof schema.eppImportBatches.$inferInsert = {
      id: "dev-epp-import-batch-1",
      source: "xlsx",
      fileName: "dev-catalogo-epp-2026.xlsx",
      fileHash: "dev-epp-import-file-hash-0001",
      status: "approved",
      headersJson: json({ columns: ["CODIGO", "NOMBRE", "TALLA", "UNIDAD"] }),
      sourceFileJson: json({ sheets: ["CATALOGO"], rows: 4 }),
      sourceFileData: "ZGV2LWVwcC1jYXRhbG9nby0yMDI2",
      rulesVersion: "epp-normalization-v1",
      createdBy: admin,
      approvedBy: admin,
      approvedAt: iso(daysAgo(today, 20)),
      createdAt: iso(daysAgo(today, 21)),
      updatedAt: iso(daysAgo(today, 20)),
    }
    await fill("epp_import_batches", [batch], async (rows) =>
      (await db.insert(schema.eppImportBatches).values(rows).onConflictDoNothing().returning({ id: schema.eppImportBatches.id })).length)

    const sourceCodes = ["EPP-DEV-001", "EPP-DEV-002", "EPP-DEV-003", "EPP-DEV-004"]
    const rows: (typeof schema.eppImportRows.$inferInsert)[] = sourceCodes.map((sourceCode, index) => ({
      id: `dev-epp-import-row-${String(index + 1).padStart(2, "0")}`,
      batchId: batch.id,
      rowNumber: 2 + index,
      sourceCode,
      originalJson: json({ CODIGO: sourceCode, NOMBRE: `Elemento demo ${index + 1}` }),
      normalizedJson: json({ code: sourceCode, name: `Elemento demo ${index + 1}`, unit: "UN" }),
      identityKey: `dev-epp-identity-${index + 1}`,
      severity: index % 3 === 0 ? "warning" : "info",
      decision: index % 2 === 0 ? "pending" : "matched",
      targetProductId: products[index % products.length]!.id,
      reviewReason: index % 3 === 0 ? "Nombre del origen no coincide exactamente con el maestro." : null,
      createdAt: iso(daysAgo(today, 21)),
      updatedAt: iso(daysAgo(today, 20)),
    }))
    await fill("epp_import_rows", rows, async (chunks) =>
      (await db.insert(schema.eppImportRows).values(chunks).onConflictDoNothing().returning({ id: schema.eppImportRows.id })).length)

    const corrections: (typeof schema.eppImportCorrections.$inferInsert)[] = rows.flatMap((row, index) =>
      index % 2 === 0
        ? [
            {
              id: `dev-epp-import-correction-${String(index + 1).padStart(2, "0")}`,
              rowId: row.id!,
              field: "nombre",
              originalValue: `ELEMENTO DEMO ${index + 1}`,
              proposedValue: `Elemento demo ${index + 1}`,
              ruleId: "epp-normalization-v1:titlecase",
              confidence: 92 - index,
              disposition: "proposed",
              createdAt: iso(daysAgo(today, 20)),
            },
          ]
        : [],
    )
    await fill("epp_import_corrections", corrections, async (chunk) =>
      (await db.insert(schema.eppImportCorrections).values(chunk).onConflictDoNothing().returning({ id: schema.eppImportCorrections.id })).length)

    const matches: (typeof schema.eppImportMatches.$inferInsert)[] = rows.map((row, index) => ({
      id: `dev-epp-import-match-${String(index + 1).padStart(2, "0")}`,
      rowId: row.id!,
      productId: products[index % products.length]!.id,
      score: 95 - index * 3,
      reasonsJson: json([{ rule: "codigo_externo", weight: 0.6 }, { rule: "nombre_similar", weight: 0.4 }]),
      disposition: index % 2 === 0 ? "proposed" : "applied",
    }))
    await fill("epp_import_matches", matches, async (chunk) =>
      (await db.insert(schema.eppImportMatches).values(chunk).onConflictDoNothing().returning({ id: schema.eppImportMatches.id })).length)
  } else {
    notes.push("Sin productos; no se sembró la importación de EPP.")
  }

  /* ── Licencias de conducir ──────────────────────────────────────────────── */
  const licenseSpecs: Array<{ classes: string[]; offset: number; notes: string | null }> = [
    { classes: ["A2", "B"], offset: 210, notes: "Prórroga por 6 meses informada por la mutualidad." },
    { classes: ["A4", "B"], offset: -19, notes: "Vence a fin de año; renovación en trámite en la Dirección de Tránsito." },
    { classes: ["B"], offset: 25, notes: "Venció a mitad de noviembre; se pidió hora para renovar." },
    { classes: ["A3", "A5", "D"], offset: 95, notes: "Habilitada para transporte de personal." },
    { classes: ["A2_ANTIGUA", "B"], offset: 5, notes: "Licencia antigua vencida; queda pendiente el canje al formato nuevo." },
    { classes: ["F"], offset: 300, notes: "Curso de operador de grúa vigente." },
  ]

  const licenses: (typeof schema.workerDriverLicenses.$inferInsert)[] = workers
    .slice(0, licenseSpecs.length)
    .map((worker, index) => {
      const spec = licenseSpecs[index]!
      return {
        workerId: worker.id,
        classes: spec.classes,
        expiresAt: dateOnly(daysAgo(today, spec.offset)),
        notes: spec.notes,
        updatedByUserId: admin,
        createdAt: iso(daysAgo(today, 180)),
        updatedAt: iso(daysAgo(today, 15)),
      }
    })

  if (licenses.length === 0) notes.push("Sin trabajadores; no se sembraron licencias de conducir.")
  await fill("worker_driver_licenses", licenses, async (rows) =>
    (await db.insert(schema.workerDriverLicenses).values(rows).onConflictDoNothing().returning({ id: schema.workerDriverLicenses.workerId })).length)

  /* ── Cierres de indicadores de seguridad ────────────────────────────────── */
  const periods: (typeof schema.safetyIndicatorPeriods.$inferInsert)[] = []
  for (const [index, site] of worksites.slice(0, 3).entries()) {
    for (const month of [1, 2]) {
      const closedAt = iso(daysAgo(today, 300 - index * 10 - month * 5))
      const reopened = index === 1 && month === 2
      periods.push({
        id: `dev-safety-period-${index + 1}-${month}`,
        worksiteId: site.id,
        year: 2026,
        month,
        closedByUserId: actor("dev-prev"),
        closedAt,
        status: reopened ? "reopened" : "closed",
        snapshotId: null,
        closeReason: `Cierre mensual de ${month === 1 ? "enero" : "febrero"} de 2026 tras conciliar accidentes y días perdidos.`,
        reopenedByUserId: reopened ? admin : null,
        reopenedAt: reopened ? iso(daysAgo(today, 240)) : null,
        reopenReason: reopened ? "Se recibió un accidente extemporáneo informado por la mutualidad." : null,
        version: reopened ? 2 : 1,
      })
    }
  }

  await fill("safety_indicator_periods", periods, async (rows) =>
    (await db.insert(schema.safetyIndicatorPeriods).values(rows).onConflictDoNothing().returning({ id: schema.safetyIndicatorPeriods.id })).length)

  /* ── Regularizaciones de trazabilidad ───────────────────────────────────── */
  const requestItems = await db
    .select({ id: schema.purchaseRequestItems.id })
    .from(schema.purchaseRequestItems)
    .limit(2)

  const cases: (typeof schema.traceabilityIntegrityCases.$inferInsert)[] = requestItems.map((item, index) => ({
    id: `dev-trz-case-${index + 1}`,
    findingKey: `dev-trz-finding-${index + 1}`,
    requestItemId: item.id,
    worksiteId: worksites[index % worksites.length]!.id,
    findingCode: index % 2 === 0 ? "DELIVERY_EXCEEDS_FAENA_RECEIPT" : "DELIVERY_BEFORE_FAENA_RECEIPT",
    snapshot: {
      origen: "dev-seed",
      quantityDelivered: 12 + index,
      quantityReceived: 10 + index,
      detectedBy: "detector-trazabilidad",
    },
    detectedAt: iso(daysAgo(today, 45 - index * 10)),
    occurrence: 1,
    lastDetectedAt: iso(daysAgo(today, 45 - index * 10)),
  }))

  /*
   * El caso es el padre que exige la FK de la regularización, así que se
   * asegura siempre (ids fijos + `onConflictDoNothing`), no con el umbral por
   * tabla: un caso preexistente de otro módulo no debe impedir el nuestro.
   */
  if (cases.length > 0 && apply) {
    inserted += (await db
      .insert(schema.traceabilityIntegrityCases)
      .values(cases)
      .onConflictDoNothing()
      .returning({ id: schema.traceabilityIntegrityCases.id })).length
  } else if (!apply) {
    skipped += cases.length
  }

  const existingCases = await db
    .select({ id: schema.traceabilityIntegrityCases.id, occurrence: schema.traceabilityIntegrityCases.occurrence })
    .from(schema.traceabilityIntegrityCases)
    .orderBy(schema.traceabilityIntegrityCases.id)
    .limit(3)

  const resolutions: (typeof schema.traceabilityIntegrityResolutions.$inferInsert)[] = existingCases
    .map((entry, index) => ({
      id: `dev-trz-resolution-${String(index + 1).padStart(2, "0")}`,
      caseId: entry.id,
      action: index === 1 ? "compensating_movement" : "acknowledge",
      reason: index === 1
        ? "Se registra movimiento compensatorio por el exceso entregado en faena."
        : "Se reconoce el descuadre: la recepción en faena se digitó con un día de desfase.",
      compensatingMovementId: index === 1 ? "dev-inv-movement-comp-01" : null,
      resolvedBy: index === 1 ? actors.adminUserId : actor("dev-jefe-mant"),
      createdAt: iso(daysAgo(today, 30 - index * 5)),
      occurrence: entry.occurrence,
    }))

  if (resolutions.length === 0) notes.push("Sin casos de trazabilidad; no se sembraron regularizaciones.")
  // Mismo criterio que el caso: ids fijos por caso y ocurrencia, sin umbral por tabla.
  if (apply && resolutions.length > 0) {
    inserted += (await db
      .insert(schema.traceabilityIntegrityResolutions)
      .values(resolutions)
      .onConflictDoNothing()
      .returning({ id: schema.traceabilityIntegrityResolutions.id })).length
  } else if (!apply) {
    skipped += resolutions.length
  }

  log(`  resto-flota: ${inserted} filas insertadas, ${skipped} omitidas o planificadas`)
  return { domain: "resto-flota", inserted, skipped, notes }
}

/* ── Entrypoint standalone ─────────────────────────────────────────────────── */

const entrypoint = process.argv[1]
const isEntrypoint = entrypoint !== undefined && resolve(entrypoint) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  // Igual que `seed:dev:apply`, pero acotado a este módulo: `--dry-run` mide sin escribir.
  const apply = !process.argv.includes("--dry-run")
  loadSeedContext({ apply })
    .then(async (context) => {
      try {
        const result = await seedFlotaResto(context)
        for (const note of result.notes) console.log(`  · ${note}`)
        console.log(`  resto-flota ${apply ? "insertadas" : "planificadas"}: ${result.inserted} · omitidas: ${result.skipped}`)
      } finally {
        await closeSeedContext(context)
      }
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    })
}
