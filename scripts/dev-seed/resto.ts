/**
 * Resto de la plataforma para una base de desarrollo: catálogo y fichas de
 * mantención (reutilizando `seedMantencion`) y un relleno genérico para las
 * tablas de contenido que ningún seeder cubre (prevención, TI, compras,
 * operaciones y configuración).
 *
 * El relleno genérico deriva las columnas obligatorias, los valores permitidos
 * por los CHECK y las claves foráneas desde el catálogo de PostgreSQL, e
 * inserta dos filas por tabla en orden de dependencia. Si una tabla tiene una
 * regla que no puede satisfacerse sola (varias columnas que se condicionan),
 * se omite y se informa en el reporte.
 *
 *   DATABASE_URL=postgres://…/bodega_dev npx tsx scripts/dev-seed/resto.ts
 */
import postgres from "postgres"
import * as schema from "../../db/schema"
import { seedMantencion, type MantSeedData } from "@/lib/services/mantencion/seed"
import type { SeedContext, SeedResult } from "./shared"

const INTEGRATION = /^(talana_|dte_|visionlink_|fleet_gps_|fleet_toll_|fleet_vehicle_toll_|fuel_provider_|fuel_telemetry_|fuel_control_|fuel_import_|fuel_consumption_|billing_sync_|billing_bank_|billing_external_|backup_|drizzle)/
const LOG_LIKE = /(_history|_events|_audit|_log|_runs|_batches|_rows|_rejections|_snapshots|_reminders|_deliveries|_transitions|_followups|_evidence_|_voids|_correctives|_observations|_milestones|_padron_changes|_assignees|_exclusions|_params|_overrides|_slots|_answers)$/
const SKIP = new Set([
  "code_sequences",
  "mant_folio_counters",
  "prevention_folio_counters",
  "status_history",
  "operational_activity_events",
  "password_reset_tokens",
  "user_invitations",
  "user_permissions",
  "pwa_devices",
  "app_visits",
  "attachments",
  "generated_document_archives",
  "inventory_movements_archive",
  "prevention_sensitive_access_audit",
  "sst_document_audit",
  "prevention_health_clinical_payloads",
  "prevention_incident_person_sensitive_payloads",
])

/**
 * Tablas que el relleno genérico puede llenar. Peajes queda fuera: un catálogo inventado reemplaza al que trae el código
 * y tumba sus pantallas, y una consulta inventada la toma el servicio que entra a los portales.
 */
export const isFillable = (name: string) => !INTEGRATION.test(name) && !LOG_LIKE.test(name) && !SKIP.has(name)

/** Catálogo y fichas de mantención a partir de los vehículos sintéticos. */
export async function seedMantencionSintetica(context: SeedContext): Promise<SeedResult> {
  const { db, apply, log, actors } = context
  const notes: string[] = []

  const [worksites, vehicles] = await Promise.all([
    db.select().from(schema.worksites),
    db.select().from(schema.fuelVehicles),
  ])
  const worksitesByName = new Map(worksites.map((worksite) => [worksite.id, worksite]))
  const usable = vehicles.filter((vehicle) => vehicle.worksiteId && worksitesByName.has(vehicle.worksiteId))
  if (usable.length === 0 || worksites.length === 0) {
    return { domain: "resto", inserted: 0, skipped: 0, notes: ["Sin faenas o vehículos; no se sembró mantención."] }
  }

  const faenas = worksites.slice(0, 8).map((worksite, index) => ({
    nombre: worksite.name,
    codigoFolio: `D${String.fromCharCode(65 + index)}${String.fromCharCode(88 + (index % 3))}`,
  }))
  const byUnit = { km: usable.filter((vehicle) => vehicle.performanceUnit !== "liters_per_hour"), h: usable.filter((vehicle) => vehicle.performanceUnit === "liters_per_hour") }

  const typeFor = (vehicle: (typeof usable)[number], index: number) =>
    vehicle.performanceUnit === "liters_per_hour"
      ? (index % 2 === 0 ? "Excavadora" : "Tractor")
      : (index % 3 === 0 ? "Camioneta" : "Camión")
  const tiposEquipo = [...new Set(usable.map((vehicle, index) => `${typeFor(vehicle, index)}|${vehicle.performanceUnit === "liters_per_hour" ? "h" : "km"}`))]
    .map((entry) => {
      const [nombre, unidad] = entry.split("|") as [string, "km" | "h"]
      return { nombre, unidad }
    })

  const pautas: MantSeedData["pautas"] = [
    {
      id: "dev-pauta-km",
      nombre: "Pauta demo km",
      unidad: "km",
      intervalos: [5000, 10000],
      grupos: [
        {
          nombre: "Motor",
          items: [
            { clave: "aceite", nombre: "Cambio de aceite", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-aceite", nombre: "Cambio de filtro de aceite", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-aire", nombre: "Cambio de filtro de aire", aplicaPorIntervalo: [0, 1] },
          ],
        },
        {
          nombre: "Frenos",
          items: [{ clave: "frenos", nombre: "Revisión de frenos", aplicaPorIntervalo: [1, 1] }],
        },
      ],
    },
    {
      id: "dev-pauta-h",
      nombre: "Pauta demo horas",
      unidad: "h",
      intervalos: [250, 500],
      grupos: [
        {
          nombre: "Hidráulico",
          items: [
            { clave: "aceite-hidraulico", nombre: "Cambio de aceite hidráulico", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-hidraulico", nombre: "Cambio de filtro hidráulico", aplicaPorIntervalo: [0, 1] },
          ],
        },
        {
          nombre: "Seguridad",
          items: [{ clave: "luces", nombre: "Revisión de luces y alarma", aplicaPorIntervalo: [1, 0] }],
        },
      ],
    },
  ]

  const data: MantSeedData = {
    faenas,
    tiposEquipo,
    marcasConReglas: [...new Set(usable.map((vehicle) => vehicle.brand ?? "Demo"))],
    mecanicos: [{ nombre: "Mecánico Demo", faena: faenas[0]!.nombre }],
    talleresExternos: ["Taller Demo Uno", "Taller Demo Dos", "Taller Demo Tres"],
    conductores: context.base.workers.slice(0, 4).map((worker) => `${worker.firstName} ${worker.lastName}`),
    tiposTrabajo: ["Cambio de aceite", "Revisión de frenos", "Cambio de filtros"],
    aceites: ["Aceite demo 15W40", "Aceite hidráulico demo"],
    pautas,
    equipos: usable.map((vehicle, index) => ({
      codigo: vehicle.code ?? vehicle.plate,
      patente: vehicle.plate,
      tipo: typeFor(vehicle, index),
      marca: vehicle.brand ?? "Demo",
      modelo: vehicle.model ?? "",
      anio: vehicle.year ?? null,
      faena: worksitesByName.get(vehicle.worksiteId!)!.name,
      unidad: vehicle.performanceUnit === "liters_per_hour" ? "h" : "km",
      pautaId: vehicle.performanceUnit === "liters_per_hour" ? "dev-pauta-h" : "dev-pauta-km",
    })),
  }
  if (byUnit.km.length === 0) data.equipos = data.equipos.map((equipo) => ({ ...equipo, pautaId: "dev-pauta-h" }))

  if (!apply) {
    return { domain: "resto", inserted: 0, skipped: data.equipos.length, notes: ["Mantención planificada."] }
  }

  const report = await seedMantencion(db as unknown as Parameters<typeof seedMantencion>[0], data, { actorUserId: actors.adminUserId })
  notes.push(`mantención: ${report.equipment.profilesCreated} fichas creadas, ${report.schedules.length} pautas`)
  notes.push(`equipos: ${report.equipment.created} creados, ${report.equipment.existing} existentes, ${report.equipment.skipped.length} omitidos`)
  for (const skipped of report.equipment.skipped.slice(0, 3)) notes.push(`${skipped.code}: ${skipped.reason}`)
  for (const warning of report.warnings.slice(0, 3)) notes.push(warning)

  log(`  mantención: ${report.equipment.profilesCreated} fichas, ${report.schedules.length} pautas`)
  return { domain: "resto", inserted: report.equipment.profilesCreated, skipped: 0, notes }
}

export async function seedResto(context: SeedContext): Promise<SeedResult> {
  const catalogos = await seedMantencionSintetica(context)
  const generico = await seedRestoGenerico(context)
  return {
    domain: "resto",
    inserted: catalogos.inserted + generico.inserted,
    skipped: catalogos.skipped + generico.skipped,
    notes: [...catalogos.notes, ...generico.notes],
  }
}

/* ── Relleno genérico ────────────────────────────────────────────────────── */

type ColumnInfo = {
  table: string
  column: string
  dataType: string
  udt: string
  nullable: boolean
  hasDefault: boolean
  identity: boolean
  generated: boolean
}

type ForeignKey = { table: string; column: string; parent: string; parentColumn: string }

const UNIQUE_NAME_HINTS: Array<[RegExp, string]> = [
  [/email/i, "demo"],
  [/rut/i, "11.111.111-1"],
  [/phone|telefono/i, "+56 9 0000 0000"],
  [/url|path|key/i, "/demo/archivo.pdf"],
]

function pickFromCheck(definition: string): string | null {
  const anyArray = definition.match(/= ANY \(ARRAY\[([^\]]+)\]/i)
  const inList = definition.match(/IN \(([^)]+)\)/i)
  const raw = anyArray?.[1] ?? inList?.[1]
  if (!raw) return null
  const values = [...raw.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1]!.replaceAll("''", "'"))
  return values[0] ?? null
}

function pickFromNotIn(definition: string): string {
  const raw = definition.match(/<> ALL \(ARRAY\[([^\]]+)\]/i)?.[1]
  const forbidden = new Set(raw ? [...raw.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1]) : [])
  return forbidden.has("Demo") ? "Demo alternativo" : "Demo"
}

function valueForRegex(definition: string): string | null {
  const regex = definition.match(/~\s*'([^']+)'/)?.[1]
  if (!regex) return null
  if (regex.includes("[A-Z]{3}") || (regex.includes("{3}") && regex.includes("[A-Z]"))) return "CLP"
  if (/\[0-9\]\{4\}.*\[0-9\]\{2\}.*\[0-9\]\{2\}/.test(regex) || /\\d\{4\}.*\\d\{2\}.*\\d\{2\}/.test(regex)) return "2026-12-12"
  if (/\[0-9\]\{4\}.*\[0-9\]\{2\}/.test(regex) || /\\d\{4\}.*\\d\{2\}/.test(regex)) return "2026-12"
  if (/\[0-9\]\{2\}/.test(regex) || /\\d\{2\}/.test(regex)) return "01"
  if (/\[0-9\]\{3\}/.test(regex) || /\\d\{3\}/.test(regex)) return "001"
  return "ABC123"
}

function textValue(column: ColumnInfo, checks: string[], index: number): string {
  for (const definition of checks) {
    const enumValue = pickFromCheck(definition)
    if (enumValue) return enumValue
    const regexValue = valueForRegex(definition)
    if (regexValue) return regexValue
  }
  for (const definition of checks) {
    if (/<> ALL/.test(definition)) return pickFromNotIn(definition)
  }
  for (const [hint, base] of UNIQUE_NAME_HINTS) {
    if (hint.test(column.column)) return base
  }
  if (/^(name|nombre|title|titulo|label|subject|description|descripcion|body|notes|nota|reason|motivo)/i.test(column.column)) {
    return `Demo ${index + 1}`
  }
  return `demo-${index + 1}`
}

async function fillTable(
  sql: postgres.Sql,
  table: string,
  columns: ColumnInfo[],
  foreignKeys: ForeignKey[],
  checksByTable: Map<string, string[]>,
  index: number,
  includeNullableChecked = false,
): Promise<number> {
  const fkByColumn = new Map(foreignKeys.filter((fk) => fk.table === table).map((fk) => [fk.column, fk]))
  const checks = checksByTable.get(table) ?? []
  const tableColumns = columns.filter((column) => column.table === table && !column.identity && !column.generated)
  const required = tableColumns.filter(
    (column) => !column.nullable && !column.hasDefault
      || (includeNullableChecked && column.nullable && column.column !== "id"
        && checks.some((definition) => definition.includes(`${column.column} IS NOT NULL`) && !definition.includes("="))),
  )

  const names: string[] = []
  const params: unknown[] = []
  const casts: string[] = []

  for (const column of required) {
    const columnChecks = checks.filter((definition) =>
      new RegExp(`(?<![A-Za-z0-9_])${column.column.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`).test(definition),
    )

    if (column.column === "id" && /text|character/.test(column.dataType)) {
      names.push(column.column)
      params.push(`dev-synth-${table.replaceAll("_", "")}-${index + 1}`)
      casts.push("")
      continue
    }

    const fk = fkByColumn.get(column.column)
    if (fk) {
      const rows = await sql.unsafe(`select "${fk.parentColumn}" as id from "${fk.parent}" limit 1`)
      if (rows.length === 0) throw new Error(`Sin fila padre en ${fk.parent}`)
      names.push(column.column)
      params.push(rows[0]!.id)
      casts.push("")
      continue
    }

    const type = column.dataType
    if (/uuid/.test(type) || column.udt === "uuid") {
      names.push(column.column)
      params.push("00000000-0000-4000-8000-000000000000")
      casts.push("::uuid")
    } else if (/boolean/.test(type)) {
      const mentionsOr = columnChecks.some((definition) => / OR /.test(definition) && !/=/.test(definition))
      names.push(column.column)
      params.push(mentionsOr)
      casts.push("::boolean")
    } else if (/timestamp/.test(type)) {
      names.push(column.column)
      params.push(new Date().toISOString())
      casts.push("::timestamptz")
    } else if (/^date/.test(type)) {
      names.push(column.column)
      params.push("2026-12-12")
      casts.push("::date")
    } else if (/json/.test(type)) {
      names.push(column.column)
      params.push("{}")
      casts.push("::jsonb")
    } else if (/ARRAY/.test(type) || column.udt.startsWith("_")) {
      names.push(column.column)
      params.push("{}")
      casts.push(`::${column.udt.replace(/^_/, "")}[]`)
    } else if (/int|numeric|real|double|decimal/.test(type)) {
      names.push(column.column)
      params.push(1)
      casts.push("")
    } else {
      names.push(column.column)
      params.push(textValue(column, columnChecks, index))
      casts.push("")
    }
  }

  const valueByColumn = new Map(names.map((name, position) => [name, params[position]]))
  for (const definition of checks) {
    const pair = definition.match(/\(?([a-z_]+) <> ([a-z_]+)\)?/)
    if (!pair) continue
    const [, left, right] = pair as unknown as [string, string, string]
    if (!valueByColumn.has(left) || !valueByColumn.has(right)) continue
    if (valueByColumn.get(left) !== valueByColumn.get(right)) continue
    const target = fkByColumn.get(right)
    if (target) {
      const rows = await sql.unsafe(`select "${target.parentColumn}" as id from "${target.parent}" limit 2`)
      if (rows.length > 1) valueByColumn.set(right, rows[1]!.id)
    } else {
      const current = valueByColumn.get(right)
      valueByColumn.set(right, typeof current === "number" ? current + 1 : `${String(current)}-2`)
    }
  }
  names.forEach((name, position) => { params[position] = valueByColumn.get(name) })

  const placeholders = params.map((_, position) => `$${position + 1}${casts[position]}`)
  const query = `insert into "${table}" (${names.map((name) => `"${name}"`).join(", ")}) values (${placeholders.join(", ")}) on conflict do nothing`
  await sql.unsafe(query, params as never[])
  return 1
}

export async function seedRestoGenerico(context: SeedContext): Promise<SeedResult> {
  const { sql, apply, log } = context
  if (!apply) return { domain: "resto-generico", inserted: 0, skipped: 0, notes: ["Planificado."] }

  const tables = await sql<{ table_name: string }[]>`
    select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
  `
  const empty = await sql<{ relname: string }[]>`
    select relname from pg_stat_user_tables where schemaname = 'public' and n_live_tup = 0
  `
  const target = empty
    .map((row) => row.relname)
    .filter(isFillable)
    .filter((name) => tables.some((table) => table.table_name === name))

  const columns = await sql<ColumnInfo[]>`
    select table_name as table, column_name as column, data_type as "dataType", udt_name as udt,
           (is_nullable = 'YES') as nullable, (column_default is not null) as "hasDefault",
           (is_identity = 'YES') as identity, (is_generated = 'ALWAYS') as generated
    from information_schema.columns where table_schema = 'public'
  `
  const fks = await sql<ForeignKey[]>`
    select con.conrelid::regclass::text as table,
           att.attname as column,
           con.confrelid::regclass::text as parent,
           fatt.attname as "parentColumn"
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    join pg_attribute fatt on fatt.attrelid = con.confrelid and fatt.attnum = con.confkey[1]
    where con.contype = 'f' and con.connamespace = 'public'::regnamespace
  `
  const checks = await sql<{ table: string; definition: string }[]>`
    select conrelid::regclass::text as table, pg_get_constraintdef(oid) as definition
    from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace
  `
  const normalize = (name: string) => name.replace(/^public\./, "")
  for (const fk of fks) {
    fk.table = normalize(fk.table)
    fk.parent = normalize(fk.parent)
  }
  const checksByTable = new Map<string, string[]>()
  for (const row of checks) {
    const table = normalize(row.table)
    checksByTable.set(table, [...(checksByTable.get(table) ?? []), row.definition])
  }

  const targetSet = new Set(target)
  const pending = new Set(target)
  const filled = new Set<string>()
  let inserted = 0
  const failed: Array<{ table: string; reason: string }> = []

  for (let round = 0; round < 4 && pending.size > 0; round++) {
    for (const table of [...pending]) {
      const parents = fks.filter((fk) => fk.table === table && targetSet.has(fk.parent))
      const blocked = parents.some((fk) => !filled.has(fk.parent))
      if (blocked && round < 3) continue
      try {
        for (let index = 0; index < 2; index++) {
          inserted += await fillTable(sql, table, columns, fks, checksByTable, index)
        }
        filled.add(table)
        pending.delete(table)
      } catch {
        try {
          for (let index = 0; index < 2; index++) {
            inserted += await fillTable(sql, table, columns, fks, checksByTable, index, true)
          }
          filled.add(table)
          pending.delete(table)
        } catch (error) {
          failed.push({ table, reason: error instanceof Error ? error.message.split("\n")[0]! : String(error) })
          pending.delete(table)
        }
      }
    }
  }

  log(`  resto: ${filled.size} tablas con datos nuevos, ${failed.length} omitidas`)
  return {
    domain: "resto-generico",
    inserted,
    skipped: failed.length,
    notes: failed.slice(0, 8).map((entry) => `${entry.table}: ${entry.reason}`),
  }
}
