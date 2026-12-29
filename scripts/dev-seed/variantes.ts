/**
 * Variantes de negocio que los seeders anteriores dejaron planas para cumplir
 * un CHECK compuesto: mantención sólo correctiva, inventario sólo por ajuste,
 * alcotests sólo negativos, ejecuciones PDTP sólo aprobadas, etc.
 *
 * Inserta mantenimientos preventivos reales (con ítems y cambios de aceite) y
 * diversifica estados con UPDATE sobre las filas `dev-`/`demo-` existentes,
 * respetando las constraints de cada tabla.
 *
 *   DATABASE_URL=… npx tsx scripts/dev-seed/variantes.ts
 */
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import * as schema from "../../db/schema"
import { computeRutDv } from "../../lib/rut"
import {
  daysAgo,
  iso,
  loadSeedContext,
  closeSeedContext,
  type SeedContext,
  type SeedResult,
} from "./shared"
import { isOfficeWorksiteName, OFFICE_WORKSITE_SETTING_KEY } from "../../lib/stock/office-worksite"

/** UPDATE con lista de ids; el array viaja como un solo parámetro. */
async function updateIds(context: SeedContext, table: string, set: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0
  const result = await context.sql.unsafe(
    `update "${table}" set ${set} where id = any($1::text[])`,
    [ids] as never[],
  )
  return result.count ?? 0
}

async function pickIds(context: SeedContext, table: string, prefix: string, limit: number): Promise<string[]> {
  const rows = await context.sql.unsafe(
    `select id from "${table}" where id like $1 order by id limit ${Math.trunc(limit)}`,
    [`${prefix}%`] as never[],
  )
  return (rows as unknown as Array<{ id: string }>).map((row) => row.id)
}

/** Reparte estados entre las primeras filas de cada tabla. No vuelve sobre ellas: la marca es la primera anulación. */
async function diversifyStates(context: SeedContext): Promise<number> {
  const { sql, actor } = context
  let inserted = 0

  const workOrders = await pickIds(context, "mant_work_orders", "dev-mant-wo-", 8)
  inserted += await updateIds(context, "mant_work_orders", "action_type = 'correctiva'", workOrders.slice(0, 6))
  inserted += await updateIds(context, "mant_work_orders", "action_type = 'predictiva'", workOrders.slice(6, 8))

  const recordsC = await pickIds(context, "mant_records", "dev-mant-record-", 10)
  inserted += await updateIds(context, "mant_records", "review = 'revisado'", recordsC.slice(0, 5))
  inserted += await updateIds(context, "mant_records", "review = 'observado'", recordsC.slice(5, 10))

  const movements = await pickIds(context, "inventory_movements", "dev-inv-movement-", 40)
  const movementTypes = ["ingreso_oc", "egreso_entrega", "ingreso_devolucion", "egreso_desecho"] as const
  for (const [index, type] of movementTypes.entries()) {
    inserted += await updateIds(context, "inventory_movements", `type = '${type}'`, movements.slice(index * 10, index * 10 + 10))
  }

  const tests = await pickIds(context, "alcohol_tests", "dev-alcohol-test-", 5)
  inserted += await updateIds(
    context,
    "alcohol_tests",
    "result = 'positivo', numeric_result = 0.42, result_unit = 'g_l', consent = 'otorgado', selection_method = 'sospecha_fundada'",
    tests,
  )

  const executions = await pickIds(context, "pdtp_executions", "dev-pdtp-execution-", 30)
  inserted += await updateIds(context, "pdtp_executions", "status = 'draft', evidence_status = 'pending'", executions.slice(0, 10))
  inserted += await updateIds(context, "pdtp_executions", "status = 'submitted', evidence_status = 'provided'", executions.slice(10, 20))
  inserted += await updateIds(context, "pdtp_executions", "status = 'rejected', rejection_reason = 'Rechazo de demostración', rejected_at = now()", executions.slice(20, 30))

  const payments = await pickIds(context, "billing_invoice_payments", "dev-billing-payment-", 6)
  inserted += await updateIds(
    context,
    "billing_invoice_payments",
    `verification_status = 'confirmed', confirmed_by = '${actor("dev-sec")}', confirmed_at = now(), matched_by = 'user'`,
    payments.slice(0, 4),
  )
  inserted += await updateIds(
    context,
    "billing_invoice_payments",
    `verification_status = 'rejected', rejected_by = '${actor("dev-sec")}', rejected_at = now(), rejection_reason = 'Pago no identificado'`,
    payments.slice(4, 6),
  )

  const collections = await pickIds(context, "billing_collection_actions", "dev-billing-collection-", 5)
  inserted += await updateIds(context, "billing_collection_actions", "action_type = 'email', channel = 'email', outcome = 'no_answer'", collections.slice(0, 2))
  inserted += await updateIds(context, "billing_collection_actions", "action_type = 'dispute', outcome = 'disputed', channel = 'phone'", collections.slice(2, 4))
  inserted += await updateIds(context, "billing_collection_actions", "action_type = 'commitment', outcome = 'promised_payment', commitment_date = '2026-12-20'", collections.slice(4, 5))

  const cases = await pickIds(context, "fuel_anomaly_cases", "dev-fuel-case-", 10)
  inserted += await updateIds(context, "fuel_anomaly_cases", "status = 'in_review'", cases.slice(0, 4))
  inserted += await updateIds(context, "fuel_anomaly_cases", "status = 'resolved', resolution_kind = 'lectura_corregida'", cases.slice(4, 7))
  inserted += await updateIds(context, "fuel_anomaly_cases", "status = 'dismissed'", cases.slice(7, 10))

  const assets = await pickIds(context, "it_assets", "dev-it-asset-", 6)
  inserted += await updateIds(context, "it_assets", "status = 'asignado'", assets.slice(0, 3))
  inserted += await updateIds(context, "it_assets", "status = 'en_reparacion'", assets.slice(3, 5))
  inserted += await updateIds(context, "it_assets", "status = 'dado_de_baja'", assets.slice(5, 6))

  const quotes = await pickIds(context, "repuesto_quotations", "%", 4)
  inserted += await updateIds(context, "repuesto_quotations", "status = 'selected'", quotes.slice(0, 2))
  inserted += await updateIds(context, "repuesto_quotations", "status = 'rejected'", quotes.slice(2, 4))
  const serviceQuotes = await pickIds(context, "service_quotations", "%", 4)
  inserted += await updateIds(context, "service_quotations", "status = 'selected'", serviceQuotes.slice(0, 2))
  inserted += await updateIds(context, "service_quotations", "status = 'rejected'", serviceQuotes.slice(2, 4))

  const documents = await pickIds(context, "fleet_vehicle_documents", "demo-vdoc-", 8)
  inserted += await updateIds(context, "fleet_vehicle_documents", "status = 'replaced'", documents.slice(0, 5))
  inserted += await updateIds(
    context,
    "fleet_vehicle_documents",
    `status = 'voided', voided_at = now(), voided_by = '${actor("dev-jefe-mant")}', void_reason = 'Documento reemplazado en demostración'`,
    documents.slice(5, 8),
  )

  const campaigns = await pickIds(context, "prevention_campaigns", "%", 5)
  inserted += await updateIds(
    context,
    "prevention_campaigns",
    `status = 'done', completed_at = now(), completed_by_user_id = '${actor("dev-prev")}', evidence_url = '/demo/campana.pdf', held_on = '2026-12-01'`,
    campaigns,
  )

  const distribution = await pickIds(context, "sst_document_distribution_targets", "%", 5)
  inserted += await updateIds(context, "sst_document_distribution_targets", "status = 'acusado'", distribution.slice(0, 3))
  inserted += await updateIds(
    context,
    "sst_document_distribution_targets",
    `status = 'exento', exempted_by_user_id = '${actor("dev-prev")}', exempted_at = now(), exemption_reason = 'Exento de demostración', exemption_medium = 'correo_electronico', exemption_evidence_path = '/demo/exencion.pdf'`,
    distribution.slice(3, 5),
  )

  const denominators = await pickIds(context, "safety_indicator_denominators", "demo-", 7)
  inserted += await updateIds(context, "safety_indicator_denominators", "status = 'draft'", denominators.slice(0, 4))
  inserted += await updateIds(context, "safety_indicator_denominators", "status = 'pending_review'", denominators.slice(4, 7))

  const orderItems = await pickIds(context, "purchase_order_items", "demo-", 5)
  inserted += await updateIds(context, "purchase_order_items", "status = 'cancelled'", orderItems)

  const pendingOrders = (await sql<{ id: string }[]>`
    select id from mant_work_orders where id like 'dev-mant-wo-%' and status = 'solicitada' order by id limit 6
  `).map((row) => row.id)
  inserted += await updateIds(
    context,
    "mant_work_orders",
    `status = 'asignada', assigned_to_user_id = '${actor("dev-mecanico")}', assigned_by_user_id = '${actor("dev-jefe-mant")}', assigned_at = now()`,
    pendingOrders.slice(0, 4),
  )
  inserted += await updateIds(
    context,
    "mant_work_orders",
    `status = 'anulada', voided_at = now(), voided_by_user_id = '${actor("dev-jefe-mant")}', void_reason = 'Orden anulada en demostración'`,
    pendingOrders.slice(4, 6),
  )

  const meetings = await pickIds(context, "prevention_committee_meetings", "%", 8)
  inserted += await updateIds(context, "prevention_committee_meetings", "status = 'scheduled'", meetings.slice(0, 5))
  inserted += await updateIds(
    context,
    "prevention_committee_meetings",
    "status = 'cancelled', cancellation_reason = 'Reunión cancelada por falta de quórum'",
    meetings.slice(5, 8),
  )

  const executionsFuel = await pickIds(context, "fuel_anomaly_executions", "%", 8)
  inserted += await updateIds(context, "fuel_anomaly_executions", "status = 'running'", executionsFuel.slice(0, 5))
  inserted += await updateIds(context, "fuel_anomaly_executions", "status = 'failed'", executionsFuel.slice(5, 8))

  const loads = await pickIds(context, "fuel_loads", "%", 20)
  inserted += await updateIds(context, "fuel_loads", "status = 'reconciled'", loads.slice(0, 10))
  inserted += await updateIds(context, "fuel_loads", "status = 'cancelled'", loads.slice(10, 15))
  inserted += await updateIds(context, "fuel_loads", "status = 'draft'", loads.slice(15, 20))

  const slots = await pickIds(context, "prevention_alcotest_slots", "%", 18)
  inserted += await updateIds(context, "prevention_alcotest_slots", "status = 'not_completed'", slots.slice(0, 8))
  inserted += await updateIds(
    context,
    "prevention_alcotest_slots",
    `status = 'not_applicable', not_applicable_at = now(), not_applicable_by_user_id = '${actor("dev-prev")}', not_applicable_reason = 'Casilla no aplicable en demostración'`,
    slots.slice(8, 13),
  )
  const controlSlots = (await sql<{ id: string }[]>`
    select id from prevention_alcotest_slots where kind = 'control' and status = 'pending' order by id limit 5
  `).map((row) => row.id)
  const testIds = (await sql<{ id: string }[]>`select id from alcohol_tests order by id limit 5`).map((row) => row.id)
  for (const [index, slotId] of controlSlots.entries()) {
    const testId = testIds[index]
    if (!testId) break
    inserted += await updateIds(
      context,
      "prevention_alcotest_slots",
      `status = 'completed', test_id = '${testId}', completed_at = now(), completed_by_user_id = '${actor("dev-prev")}'`,
      [slotId],
    )
  }

  const applicabilities = await pickIds(context, "prevention_protocol_applicabilities", "%", 18)
  inserted += await updateIds(context, "prevention_protocol_applicabilities", "status = 'applicable'", applicabilities.slice(0, 10))
  inserted += await updateIds(
    context,
    "prevention_protocol_applicabilities",
    "status = 'not_applicable', justification = 'No aplica en la operación de demostración'",
    applicabilities.slice(10, 18),
  )

  const grdMembers = await pickIds(context, "prevention_grd_members", "%", 6)
  inserted += await updateIds(context, "prevention_grd_members", "status = 'replaced'", grdMembers.slice(0, 2))
  inserted += await updateIds(context, "prevention_grd_members", "status = 'resigned'", grdMembers.slice(2, 4))

  const catalog = await pickIds(context, "pdtp_catalog_activities", "%", 15)
  inserted += await updateIds(context, "pdtp_catalog_activities", "status = 'active'", catalog.slice(0, 10))
  inserted += await updateIds(
    context,
    "pdtp_catalog_activities",
    "status = 'retired', retired_at = now(), retired_reason = 'Actividad retirada en demostración'",
    catalog.slice(10, 15),
  )

  const historical = (await sql<{ source_key: string }[]>`
    select source_key from mant_historical_records order by source_key limit 12
  `).map((row) => row.source_key)
  inserted += (await sql.unsafe(
    "update mant_historical_records set action_type = 'preventiva' where source_key = any($1::text[])",
    [historical.slice(0, 6)] as never[],
  )).count ?? 0
  inserted += (await sql.unsafe(
    "update mant_historical_records set action_type = 'correctiva' where source_key = any($1::text[])",
    [historical.slice(6, 12)] as never[],
  )).count ?? 0

  const paymentsMethod = await pickIds(context, "billing_invoice_payments", "dev-billing-payment-", 8)
  inserted += await updateIds(context, "billing_invoice_payments", "method = 'transferencia'", paymentsMethod.slice(0, 4))
  inserted += await updateIds(context, "billing_invoice_payments", "method = 'cheque'", paymentsMethod.slice(4, 6))
  inserted += await updateIds(context, "billing_invoice_payments", "method = 'efectivo'", paymentsMethod.slice(6, 8))

  const acks = await pickIds(context, "sst_document_acks", "%", 5)
  inserted += await updateIds(context, "sst_document_acks", "method = 'fisico'", acks)

  const voidable = (await sql<{ id: string }[]>`
    select id from mant_records where id like 'dev-mant-record-%' and status = 'vigente' order by id limit 3
  `).map((row) => row.id)
  for (const [index, recordId] of voidable.entries()) {
    inserted += (await sql.unsafe(
      `insert into mant_record_voids (id, record_id, reason, user_id) values ($1, $2, $3, '${actor("dev-jefe-mant")}') on conflict (id) do nothing`,
      [`dev-mant-void-${index + 1}`, recordId, "Registro anulado en demostración por error de digitación"] as never[],
    )).count ?? 0
  }
  inserted += await updateIds(context, "mant_records", "status = 'anulado'", voidable)

  return inserted
}

export async function seedVariantes(context: SeedContext): Promise<SeedResult> {
  const { db, sql, apply, today, log, actor } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  if (!apply) return { domain: "variantes", inserted: 0, skipped: 0, notes: ["Planificado."] }

  /* ── Mantención preventiva ─────────────────────────────────────────────── */
  const preventiveCount = await sql<{ c: number }[]>`
    select count(*)::int c from mant_records where kind = 'P'
  `
  if (preventiveCount[0]!.c < 10) {
    const profiles = await sql<
      { vehicle_id: string; code: string | null; plate: string; schedule_id: string; unit: string; worksite_id: string; name: string }[]
    >`
      select p.vehicle_id, v.code, v.plate, p.schedule_id, coalesce(p.unit, 'km') unit, v.worksite_id, s.name
      from mant_equipment_profiles p
      join fuel_vehicles v on v.id = p.vehicle_id
      join mant_schedules s on s.id = p.schedule_id
      where p.schedule_id is not null and v.is_active and v.worksite_id is not null
      order by p.vehicle_id
      limit 12
    `
    const versions = new Map<string, number>(
      (await sql<{ schedule_id: string; v: number }[]>`
        select schedule_id, max(version)::int v from mant_schedule_versions group by 1
      `).map((row) => [row.schedule_id, row.v]),
    )
    const itemsBySchedule = new Map<string, Array<{ item_key: string; name: string }>>()
    for (const row of await sql<{ schedule_id: string; item_key: string; name: string }[]>`
      select schedule_id, item_key, name from mant_schedule_items order by sort_order limit 40
    `) {
      itemsBySchedule.set(row.schedule_id, [...(itemsBySchedule.get(row.schedule_id) ?? []), row])
    }
    const oils = await sql<{ id: string; name: string }[]>`select id, name from mant_oils order by name limit 2`

    const records = profiles.map((profile, index) => ({
      id: `dev-mant-preventiva-${String(index + 1).padStart(2, "0")}`,
      kind: "P" as const,
      vehicleId: profile.vehicle_id,
      worksiteId: profile.worksite_id,
      equipmentSnapshot: {
        // El código y la patente del equipo, no su id: «Mis últimos registros» de la app del mecánico los lee de aquí.
        code: profile.code ?? profile.plate,
        plate: profile.plate,
        noPlate: false,
        type: "Equipo demo",
        brand: "Demo",
        model: null,
        year: null,
        worksite: "Faena demo",
        unit: profile.unit === "h" ? ("h" as const) : ("km" as const),
      },
      reading: 10_000 + index * 500,
      unit: profile.unit === "h" ? ("h" as const) : ("km" as const),
      workDate: iso(daysAgo(today, 10 + index * 4)).slice(0, 10),
      registeredBy: actor("dev-mecanico"),
      executorKind: "otro_mecanico" as const,
      executorUserId: actor("dev-mecanico"),
      executorName: "Mecánico (dev)",
      signedAt: iso(daysAgo(today, 10 + index * 4)),
      scheduleId: profile.schedule_id,
      scheduleVersion: versions.get(profile.schedule_id) ?? 1,
      scheduleNameSnapshot: profile.name,
      intervalValue: profile.unit === "h" ? 500 : 10_000,
      suggestedIntervalValue: profile.unit === "h" ? 500 : 10_000,
      notes: "Preventiva de demostración ejecutada según la pauta del equipo.",
      createdAt: iso(daysAgo(today, 9 + index * 4)),
      updatedAt: iso(daysAgo(today, 9 + index * 4)),
    }))

    const created = await db.insert(schema.mantRecords).values(records).onConflictDoNothing().returning({ id: schema.mantRecords.id })
    inserted += created.length

    const recordItems = records.flatMap((record, index) => {
      const scheduleId = profiles[index]!.schedule_id
      const items = (itemsBySchedule.get(scheduleId) ?? []).slice(0, 3)
      return items.map((item, position) => ({
        id: `dev-mant-preventiva-item-${String(index + 1).padStart(2, "0")}-${position + 1}`,
        recordId: record.id,
        itemKey: item.item_key,
        groupName: "Pauta demo",
        itemName: item.name,
        sortOrder: position + 1,
        value: "R",
      }))
    })
    if (recordItems.length > 0) {
      inserted += (await db.insert(schema.mantRecordItems).values(recordItems).onConflictDoNothing().returning({ id: schema.mantRecordItems.id })).length
    }

    const oilChanges = oils.length === 0
      ? []
      : records.slice(0, 4).map((record, index) => ({
          id: `dev-mant-preventiva-aceite-${index + 1}`,
          recordId: record.id,
          vehicleId: record.vehicleId,
          workDate: record.workDate,
          oilId: oils[index % oils.length]!.id,
          component: index % 2 === 0 ? "Motor" : "Transmisión",
          liters: 12 + index * 4,
          createdAt: iso(daysAgo(today, 9 + index * 4)),
        }))
    if (oilChanges.length > 0) {
      inserted += (await db.insert(schema.mantRecordOilChanges).values(oilChanges).onConflictDoNothing().returning({ id: schema.mantRecordOilChanges.id })).length
    }
    notes.push(`preventivas: ${created.length} registros con ${recordItems.length} ítems y ${oilChanges.length} cambios de aceite`)
  } else {
    skipped += 1
  }

  /* ── Variantes por UPDATE ──────────────────────────────────────────────── */
  // Una sola vez por base: repetirlas en cada deploy pisaba lo cambiado en la app y anulaba otros tres registros.
  const [varied] = await sql`select 1 from mant_record_voids where id = 'dev-mant-void-1'`
  if (varied) skipped += 1
  else inserted += await diversifyStates(context)

  /* ── Reparaciones de entorno ───────────────────────────────────────────── */
  const rutTables = ["workers", "suppliers", "fuel_suppliers", "clients", "prevention_experts"]
  let rutsFixed = 0
  for (const table of rutTables) {
    const rows = (await sql.unsafe(
      `select distinct rut from "${table}" where rut is not null and rut <> ''`,
    )) as unknown as Array<{ rut: string }>
    for (const { rut } of rows) {
      const compact = rut.replace(/[^0-9kK]/g, "").toUpperCase()
      const body = compact.slice(0, -1)
      if (!/^[0-9]{7,8}$/.test(body)) continue
      const dv = computeRutDv(body)
      if (compact.slice(-1) === dv) continue
      const next = rut.includes(".")
        ? `${body.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`
        : `${body}-${dv}`
      inserted += (await sql.unsafe(`update "${table}" set rut = $1 where rut = $2`, [next, rut] as never[])).count ?? 0
      rutsFixed += 1
    }
  }
  if (rutsFixed > 0) notes.push(`ruts corregidos: ${rutsFixed}`)

  inserted += (await sql`
    update ppa_submissions
       set triggered_reasons = '[]'::jsonb
     where jsonb_typeof(triggered_reasons) <> 'array'
  `).count ?? 0

  // Encendidos de partida; si alguien los apagó en la app, siguen apagados.
  inserted += (await sql`
    insert into system_settings (key, value, updated_at)
    values ('emails_enabled', 'true', now())
    on conflict (key) do update set value = 'true', updated_at = now() where system_settings.value not in ('true', 'false')
  `).count ?? 0

  inserted += (await sql`delete from email_templates where key like '/%'`).count ?? 0

  // Bodega de origen de los despachos: «Oficina Demo Central» no está entre los
  // nombres que reconoce el respaldo y despachar fallaba con «No se pudo
  // determinar la bodega de la oficina» (2026-12-14). Sólo si la base no tiene
  // ya el ajuste ni una oficina reconocible (el fixture E2E trae la real).
  const [officeSetting] = await sql`select 1 from system_settings where key = ${OFFICE_WORKSITE_SETTING_KEY}`
  const activeWorksites = await sql<{ name: string }[]>`select name from worksites where is_active`
  if (!officeSetting && !activeWorksites.some((worksite) => isOfficeWorksiteName(worksite.name))) {
    inserted += (await sql`
      insert into system_settings (key, value, updated_at)
      select ${OFFICE_WORKSITE_SETTING_KEY}, id, now() from worksites where id = 'dev-ws-08' and is_active
      on conflict (key) do nothing
    `).count ?? 0
  }

  await sql.unsafe(`
DO $$
DECLARE r record; yr int; pat text; v_max bigint; seq text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('OC','purchase_orders'),('SOL','purchase_requests'),('REP','purchase_requests'),('SER','purchase_requests'),
    ('REC','receipts'),('ENT','deliveries'),('GDI','dispatch_guides'),('AJU','stock_adjustments'),
    ('DES','stock_adjustments'),('DEV','stock_returns'),('CON','physical_inventory_counts'),('PF','billing_proposals'),
    ('CTR','contracts'),('ACT','it_asset_assignments'),('INC','it_tickets'),('INSP','prevention_inspection_runs'),
    ('CAPA','prevention_capa_actions'),('CPHS','prevention_committee_meetings'),('RD','prevention_management_reviews'),
    ('PE','prevention_emergency_plans'),('PT','prevention_work_permits'),('CGRD','prevention_grd_meetings'),
    ('RPT','prevention_incident_public_reports'),('CMP','prevention_campaigns'),('COORD','prevention_external_engagements'),
    ('FISC','prevention_external_engagements'),('OAL','prevention_external_engagements'),('EXT','prevention_external_engagements'),
    ('NP','mant_parts_notes')
  ) AS t(prefix,tbl) LOOP
    yr := CASE WHEN r.prefix IN ('SOL','GDI') THEN 0 ELSE 2026 END;
    pat := CASE WHEN yr = 0 THEN r.prefix || '-%' ELSE r.prefix || '-' || yr || '-%' END;
    EXECUTE format($f$SELECT COALESCE(MAX(NULLIF(regexp_replace(code, '^.*-', ''), '')::bigint), 0) FROM %I WHERE code LIKE %L AND code ~ '-[0-9]+$'$f$, r.tbl, pat) INTO v_max;
    IF v_max > 0 THEN
      PERFORM next_document_code(r.prefix, yr);
      seq := 'code_seq_' || lower(r.prefix) || '_' || yr::text;
      EXECUTE format($f$SELECT setval(%L::regclass, %s, true)$f$, seq, v_max);
    END IF;
  END LOOP;
END $$;
`)

  notes.push(`variantes: ${inserted} filas insertadas/actualizadas`)
  log(`  variantes: ${inserted} filas`)
  return { domain: "variantes", inserted, skipped, notes }
}

const isEntrypoint = process.argv[1] !== undefined
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  loadSeedContext({ apply: true }).then(async (context) => {
    try {
      console.log(await seedVariantes(context))
    } finally {
      await closeSeedContext(context)
    }
    process.exit(0)
  }).catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
