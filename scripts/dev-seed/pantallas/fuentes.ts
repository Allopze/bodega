import type { SeedContext, SeedResult } from "../shared"

const DOMAIN = "fuentes"

/**
 * De dónde sale cada actividad del programa anual: medidas de la MIPER, requisitos legales, cursos, inspecciones,
 * planes, comités, campañas y protocolos. Va después de `casillas.ts`, que da por cumplidos los cursos y aprueba los
 * planes que aquí se citan. Quedan actividades y riesgos sin fuente, para ver esos avisos.
 */
export async function seedFuentes({ sql, apply, today, actor }: SeedContext): Promise<SeedResult> {
  if (!apply) return { domain: DOMAIN, inserted: 0, skipped: 0, notes: ["Planificado."] }
  const year = today.getUTCFullYear()
  const boss = actor("dev-prev")
  const at = `${year}-01-20T14:00:00.000Z`

  // Los protocolos del MINSAL nacen sin evaluar en cada faena. Sílice y calor quedan así, como lo que falta por revisar.
  const protocols = await sql`
    update prevention_protocol_applicabilities p set status = v.status, justification = v.reason, periodicity_months = v.months, last_assessed_on = ${`${year}-01-20`},
      next_assessment_on = ${`${year + 1}-01-20`}, assessed_by_user_id = ${boss}, version = version + 1, updated_at = ${at}
    from (values ('prexor', 'applicable', 'Hay puestos sobre 82 dB(A) según la medición de ruido.', 12), ('uv', 'applicable', 'Hay trabajo a la intemperie todo el año.', 12),
      ('psicosocial', 'applicable', 'Se aplica a todo centro de trabajo.', 24), ('tmert', 'applicable', 'Hay tareas repetitivas y manejo manual de carga.', 12),
      ('hiperbaria', 'not_applicable', 'No se trabaja en altura geográfica ni bajo presión.', null), ('citostaticos', 'not_applicable', 'No se manipulan medicamentos citostáticos.', null)
    ) v(code, status, reason, months)
    where v.code = p.protocol_code and p.status = 'pending_assessment' returning 1`

  /** Cada consulta entrega el número de la actividad, la faena, el registro que la respalda y cómo se lo nombra. */
  const sources = [
    ["risk_control", "Medida de la MIPER vigente que esta actividad ejecuta.", sql`
      select v.n, m.worksite_id, c.id as source_id, 'MIPER v' || m.matrix_version || ' · control v' || c.version as snapshot
      from prevention_risk_matrices m
      join prevention_risk_entries e on e.matrix_id = m.id
      join prevention_risk_controls c on c.risk_entry_id = e.id and c.status <> 'retired'
      join (values (1, 41), (2, 43), (3, 56), (5, 27), (8, 46), (14, 83)) v(row_number, n) on v.row_number = e.row_number
      where m.status = 'published' and m.id like 'dev-miper-matrix-%' and ('x' || substr(md5(e.id), 1, 7))::bit(28)::int % 100 < 70`],
    ["legal_requirement", "La actividad da cumplimiento a este requisito en la faena.", sql`
      select v.n, a.worksite_id, r.id as source_id, r.code || ' v' || r.requirement_version as snapshot
      from prevention_legal_requirements r
      join prevention_legal_applicabilities a on a.requirement_id = r.id and a.applicability_status = 'applicable'
      join (values ('DS44-7', 35), ('DS44-15', 15), ('DS594-12', 10), ('DS594-45', 24), ('DS594-53', 23), ('L16744-66', 11), ('L16744-76', 72), ('MAND-REG', 22), ('DS148-31', 27)) v(code, n) on v.code = r.code
      where r.status = 'published'`],
    ["capacitacion", "Curso realizado en la faena.", sql`
      select distinct on (n.value, s.worksite_id) n.value::int as n, s.worksite_id, s.id as source_id, i.code || ' ' || s.year as snapshot
      from prevention_training_occurrences s join prevention_training_catalog_items i on i.id = s.catalog_item_id
      cross join lateral jsonb_array_elements_text(i.pdtp_activity_numbers) n(value)
      where s.status = 'completed' and s.year = ${year}::int order by n.value, s.worksite_id, s.completed_at, s.id`],
    ["inspeccion", "Inspección ejecutada con la plantilla del programa.", sql`
      select distinct on (n.value, r.worksite_id) n.value::int as n, r.worksite_id, r.id as source_id, r.code as snapshot
      from prevention_inspection_runs r join prevention_inspection_templates t on t.id = r.template_id
      cross join lateral jsonb_array_elements_text(t.pdtp_activity_numbers) n(value)
      where r.status in ('completed', 'reviewed') order by n.value, r.worksite_id, r.scheduled_for, r.id`],
    ["cphs", "Comité paritario en funciones.", sql`
      select 11 as n, worksite_id, id as source_id, name || ' v' || version as snapshot from prevention_committees where status = 'active'`],
    ["emergencia", "Plan de emergencia aprobado de la faena.", sql`
      select v.n, worksite_id, id as source_id, code || ' v' || version as snapshot
      from prevention_emergency_plans cross join (values (83), (84)) v(n) where status = 'approved'`],
    ["campana", "Campaña del programa de vida saludable y conducción.", sql`
      select v.n, c.worksite_id, c.id as source_id, c.code as snapshot from prevention_campaigns c
      join (values ('VIDA', 85), ('ESTRES', 86), ('ALCOHOL', 87), ('VIAL', 88), ('CIEGOS', 89)) v(suffix, n) on c.code like '%-' || v.suffix`],
    ["protocolo_minsal", "Protocolo declarado aplicable en la faena.", sql`
      select v.n, p.worksite_id, p.id as source_id, upper(p.protocol_code) || ' v' || p.version as snapshot from prevention_protocol_applicabilities p
      join (values ('prexor', 46), ('tmert', 47), ('psicosocial', 48), ('uv', 49)) v(code, n) on v.code = p.protocol_code where p.status = 'applicable'`],
    ["contractual_obligation", "Coordinación con la empresa mandante.", sql`
      select 20 as n, worksite_id, id as source_id, code || ' · ' || occurred_on as snapshot from prevention_external_engagements where kind = 'coordinacion'`],
  ] as const

  let linked = 0
  for (const [type, justification, source] of sources) {
    linked += (await sql`
      insert into prevention_pdtp_source_links (id, activity_id, worksite_id, source_type, source_id, source_version_snapshot, justification, created_by_user_id, created_at)
      select 'dev-fuente-' || md5(concat_ws('|', a.id, x.worksite_id, ${type}::text, x.source_id)), a.id, x.worksite_id, ${type}, x.source_id, x.snapshot, ${justification}, ${boss}, ${at}
      from (${source}) x
      join pdtp_programs p on p.year = ${year}::int and p.status = 'active'
      join pdtp_activities a on a.program_id = p.id and a.n = x.n and a.status = 'active'
      on conflict do nothing returning 1`).length
  }
  return { domain: DOMAIN, inserted: protocols.length + linked, skipped: 0, notes: [`${linked} actividades por faena con su fuente y ${protocols.length} protocolos evaluados.`] }
}
