import { loadSeedBase, type SeedContext, type SeedResult } from "./shared"

/** Prefijo de las filas que dejaba el relleno genérico, retirado el 2026-12-28. */
const LIKE = "dev-synth-%"
/** Lo que escribía en los textos: delata sus filas en las tablas sin `id`, y las que la plataforma copió de ellas. */
const FILLER_TEXT = "^(demo-[0-9]+|Demo [0-9]+)( demo-[0-9]+)?$"

/** Evidencia que la plataforma nunca deja borrar: aquí el relleno sale apagando su disparador sólo en esa transacción. */
const SEALED: Record<string, string> = {
  prevention_risk_matrix_versions: "prevention_risk_matrix_versions_immutable_trg",
  prevention_risk_program_occurrence_records: "prevention_risk_program_occurrence_records_append_only_trg",
}

/** Lo que la siembra o la plataforma armaron a partir del relleno: se va con él. Primero lo que retiene a lo demás. */
const DEPENDENTS: readonly (readonly [table: string, column: string])[] = [
  ["mant_equipment_profiles", "vehicle_id"],
  ["hr_people", "worker_id"],
  ["traceability_integrity_resolutions", "case_id"],
  ["pdtp_executions", "source_id"],
  ["pdtp_obligations", "source_id"],
  ["prevention_campaigns", "worksite_id"],
  ["prevention_emergency_plans", "worksite_id"],
  ["prevention_protocol_applicabilities", "worksite_id"],
  ["pdtp_program_worksites", "worksite_id"],
  ["purchase_order_invoice_reconciliation_reviews", "evidence"],
  ["mant_work_order_events", "change_set"],
  ["notifications", "dedupe_key"],
]

/** Filas de relleno que otros datos ya usan: conservan su id y reciben un contenido creíble. */
const REPLACEMENTS: Record<string, Record<string, string | number | boolean>[]> = {
  worksites: [
    { name: "Faena Demo Costa", code: "DEMO-09", is_active: false },
    { name: "Faena Demo Llano", code: "DEMO-10", is_active: false },
  ],
  prevention_emergency_resource_types: [
    { canonical_name: "Extintor PQS 10 kg", agent: "PQS", capacity: 10, capacity_unit: "kg" },
    { canonical_name: "Extintor CO₂ 5 kg", agent: "CO₂", capacity: 5, capacity_unit: "kg" },
  ],
  prevention_emergency_resources: [
    { name: "Extintor PQS del taller", kind: "Extintor", location: "Acceso al taller" },
    { name: "Botiquín de faena", kind: "Botiquín", location: "Oficina de faena" },
  ],
  prevention_experts: [
    { full_name: "Experta Demo Norte", valid_from: "2026-01-01" },
    { full_name: "Experto Demo Sur", valid_from: "2026-01-01" },
  ],
}

/** Lo que `variantes` estropeaba al repetirse en cada deploy: documentos publicados sin versión vigente y registros de mantención anulados sin motivo. */
const REPAIRS = [
  `update sst_document_versions v set status = 'vigente' from sst_documents d
    where d.current_version_id = v.id and d.status in ('vigente', 'vencido') and v.status <> 'vigente' and v.id like 'dev-%'`,
  `update mant_records r set status = 'vigente' where r.status = 'anulado' and r.id like 'dev-mant-record-%'
    and not exists (select 1 from mant_record_voids v where v.record_id = r.id)`,
]

type Sql = SeedContext["sql"]

/** Las filas cuyo texto entero es el del relleno, tabla por tabla. Las que otra fila retiene se reintentan. */
async function removeByText(sql: Sql): Promise<{ removed: number; kept: string[] }> {
  const tables = await sql<{ table: string; columns: string[] }[]>`
    select c.table_name as table, array_agg(c.column_name::text) as columns from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.data_type = 'text' group by 1
  `
  const matching = (columns: string[]) => columns.map((column) => sql`${sql(column)} ~ ${FILLER_TEXT}`).reduce((all, one) => sql`${all} or ${one}`)
  let pending: typeof tables[number][] = []
  for (const row of tables) {
    const [found] = await sql`select 1 from ${sql(row.table)} where ${matching(row.columns)} limit 1`
    if (found) pending.push(row)
  }
  let removed = 0
  for (let progress = true; progress && pending.length > 0;) {
    const kept: typeof pending = []
    for (const row of pending) {
      try {
        removed += (await sql`delete from ${sql(row.table)} where ${matching(row.columns)} returning 1`).length
      } catch {
        kept.push(row)
      }
    }
    progress = kept.length < pending.length
    pending = kept
  }
  return { removed, kept: pending.map((row) => row.table) }
}

/**
 * Quita el relleno genérico que `deploy:dev` insertaba en toda tabla vacía. Escribía «demo-2» donde va una fecha o el
 * tipo de una pauta, y con eso fallaban el inicio de TI, Indicadores de Prevención y otras pantallas.
 *
 * Borra las filas `dev-synth-*` y, por cascada, lo que cuelga de ellas: también filas de la siembra, que su módulo
 * vuelve a crear después sobre un dato bueno. En una base sin relleno no hace nada, así que este archivo sobra cuando
 * las bases de desarrollo hayan pasado por él.
 */
export async function seedLimpieza(context: SeedContext): Promise<SeedResult> {
  const { sql, apply } = context

  const withId = await sql<{ table: string }[]>`
    select c.table_name as table from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.column_name = 'id' and c.data_type = 'text'
  `
  const filler = async (table: string) => (await sql<{ id: string }[]>`select id from ${sql(table)} where id like ${LIKE} order by id`).map((row) => row.id)

  const pending = new Map<string, string[]>()
  for (const { table } of withId) {
    const ids = await filler(table)
    if (ids.length > 0) pending.set(table, ids)
  }
  const found = [...pending.values()].flat().length
  if (!apply) return { domain: "limpieza", inserted: 0, skipped: found, notes: [`${found} filas de relleno por quitar.`] }

  let removed = 0
  for (const [table, column] of DEPENDENTS) {
    removed += (await sql`delete from ${sql(table)} where ${sql(column)}::text like ${`%${LIKE}`} returning 1`).length
  }
  for (let progress = true; progress && pending.size > 0;) {
    progress = false
    for (const [table, ids] of pending) {
      const kept: string[] = []
      for (const id of ids) {
        try {
          await sql.begin(async (tx) => {
            const trigger = SEALED[table]
            if (trigger) await tx`alter table ${tx(table)} disable trigger ${tx(trigger)}`
            await tx`delete from ${tx(table)} where id = ${id}`
            if (trigger) await tx`alter table ${tx(table)} enable trigger ${tx(trigger)}`
          })
          removed++
          progress = true
        } catch {
          kept.push(id) // La retiene otra fila: se reintenta en la vuelta siguiente.
        }
      }
      if (kept.length > 0) pending.set(table, kept)
      else pending.delete(table)
    }
  }

  let replaced = 0
  for (const [table, rows] of Object.entries(REPLACEMENTS)) {
    for (const [index, row] of rows.entries()) {
      const id = `dev-synth-${table.replaceAll("_", "")}-${index + 1}`
      if (!pending.get(table)?.includes(id)) continue
      const changed = Object.entries(row).map(([column, value]) => sql`${sql(column)} is distinct from ${value}`)
      const differs = changed.reduce((all, one) => sql`${all} or ${one}`)
      replaced += (await sql`update ${sql(table)} set ${sql(row)} where id = ${id} and (${differs}) returning 1`).length
    }
  }

  const byText = await removeByText(sql)
  removed += byText.removed

  for (const repair of REPAIRS) replaced += (await sql.unsafe(repair)).count ?? 0

  // Lo leído al empezar todavía trae el relleno: los módulos que siguen sembrarían sobre filas que ya no están.
  if (removed + replaced > 0) Object.assign(context.base, await loadSeedBase(context.db))

  const unexplained = [...pending.keys(), ...byText.kept].filter((table) => !(table in REPLACEMENTS)).sort()
  return {
    domain: "limpieza",
    inserted: replaced,
    skipped: 0,
    notes: [
      `${removed} filas de relleno quitadas y ${replaced} corregidas.`,
      ...(unexplained.length > 0 ? [`Relleno que otros datos retienen: ${unexplained.join(", ")}.`] : []),
    ],
  }
}
