import { ensurePreventionProgramSlotsForWorksiteTx } from "../../../lib/services/prevention-program-slots"
import { currentPdtpPeriod } from "../../../lib/services/pdtp/period"
import type { SeedContext, SeedResult } from "../shared"

const DOMAIN = "casillas"
const DRAFT_PLANS_KEPT = 2

/**
 * Las casillas que el programa preventivo exige a cada faena: capacitaciones, simulacros, sesiones del CGRD, alcotest y
 * evaluación de higiene. Las crea la migración de cada deploy para las faenas del programa, y la siembra las suma a
 * todas: sin este módulo, el deploy siguiente deja unas 2.700 casillas vencidas. Aquí se crean con la función de la
 * plataforma y la mayoría de las pasadas queda cumplida, con su simulacro, acta o control detrás.
 */
export async function seedCasillas(context: SeedContext): Promise<SeedResult> {
  const { sql, db, actor } = context
  if (!context.apply) return { domain: DOMAIN, inserted: 0, skipped: 0, notes: ["Planificado."] }

  let created = 0
  for (const worksite of context.base.worksites) {
    const counts = await db.transaction((tx) => ensurePreventionProgramSlotsForWorksiteTx(tx, worksite.id))
    created += Object.values(counts).reduce((all, one) => all + one, 0)
  }

  const now = currentPdtpPeriod(context.today)
  /** Casillas de semanas ya cerradas, sin resolver. `s` es siempre la casilla. */
  const due = sql`s.status = 'pending' and (s.year, s.scheduled_month, s.scheduled_week) < (${now.year}::int, ${now.month}::int, ${now.week}::int)`
  /** Un día hábil cualquiera de la semana de la casilla. */
  const when = sql`make_timestamptz(s.year, s.scheduled_month, s.scheduled_week * 7 - 3, 11, 0, 0, 'America/Santiago')`
  /** Cifra fija de 0 a 99 por casilla: repetir la siembra elige siempre las mismas. */
  const draw = sql`(('x' || substr(md5(s.id), 1, 7))::bit(28)::int % 100)`
  const prevention = actor("dev-prev-faena")
  const boss = actor("dev-prev")

  let done = 0
  const count = async (query: PromiseLike<{ length: number }>) => { done += (await query).length }

  /** Cifra fija de 0 a 99 por faena y mes: concentra lo pendiente en algunos meses en vez de repartirlo en todos. */
  const luck = sql`(('x' || substr(md5(s.worksite_id || '-' || coalesce(s.scheduled_month, 0)), 1, 7))::bit(28)::int % 100)`
  await count(sql`
    update prevention_training_occurrences s set status = 'not_applicable', not_applicable_at = ${when}, not_applicable_by_user_id = ${boss},
      not_applicable_reason = 'En la faena no hay personas en el cargo al que apunta el curso.', updated_at = ${when}
    where ${due} and ${luck} < 91 and ${draw} between 85 and 88 returning 1`)
  await count(sql`
    update prevention_training_occurrences s set status = 'completed', completed_at = ${when}, completed_by_user_id = ${prevention}, updated_at = ${when}
    where ${due} and (${luck} < 62 or (${luck} < 91 and ${draw} < 78)) returning 1`)
  await count(sql`
    update prevention_training_occurrences s set status = 'not_completed', observation = 'Se suspendió por mal tiempo; queda para el mes siguiente.', updated_at = ${when}
    where ${due} and ${luck} between 62 and 90 and ${draw} between 92 and 95 returning 1`)

  // Simulacros: necesitan el plan aprobado. Dos faenas conservan el suyo en borrador, para ver ese aviso.
  await count(sql`
    update prevention_emergency_plans p set status = 'approved', version = version + 1, approved_by_user_id = ${boss},
      approved_at = make_timestamptz(${now.year}::int, 1, 20, 11, 0, 0, 'America/Santiago'), diffused_on = ${`${now.year}-01-27`}, diffusion_medium = 'Charla de inicio de turno'
    where p.status = 'draft' and p.id in (
      select id from prevention_emergency_plans where status = 'draft' and exists (select 1 from prevention_emergency_scenarios e where e.plan_id = prevention_emergency_plans.id)
      order by id desc offset ${DRAFT_PLANS_KEPT}) returning 1`)
  await count(sql`
    insert into prevention_emergency_drills (id, plan_id, worksite_id, scenario_type, scenario_type_label_snapshot, scheduled_for, executed_at, status,
      duration_minutes, evacuation_seconds, participants_count, outcome, observations, created_by_user_id, created_at, updated_at)
    select 'dev-casilla-' || s.id, p.id, s.worksite_id, t.code, t.label, ${when}, ${when} + interval '20 minutes', 'completed',
      25 + ${draw} % 20, 110 + ${draw}, 9 + ${draw} % 5, case when ${draw} % 4 = 0 then 'needs_improvement' else 'satisfactory' end,
      'Evacuación completa hasta el punto de encuentro, con conteo de personas.', ${prevention}, ${when} - interval '20 days', ${when}
    from prevention_emergency_drill_slots s
    join prevention_emergency_plans p on p.worksite_id = s.worksite_id and p.status = 'approved'
    join lateral (
      select code, label from prevention_emergency_scenario_types t
      order by exists (select 1 from prevention_emergency_scenarios e where e.plan_id = p.id and e.type = t.code) desc, md5(t.code || s.id) limit 1) t on true
    where ${due} and ${draw} < 85 on conflict do nothing returning 1`)
  await count(sql`
    update prevention_emergency_drill_slots s set status = 'completed', drill_id = d.id, completed_at = d.executed_at, completed_by_user_id = ${prevention}, updated_at = d.executed_at
    from prevention_emergency_drills d where d.id = 'dev-casilla-' || s.id and s.status = 'pending' returning 1`)

  // Sesiones del CGRD: con comité, un acta por casilla; sin él, no aplican y la plataforma da el mismo motivo.
  await count(sql`
    insert into prevention_grd_meetings (id, code, committee_id, agenda, minutes, quorum_reached, created_by_user_id, created_at, held_on, evidence_url)
    select 'dev-casilla-' || s.id, 'CGRD-DEV-' || s.year || '-' || upper(substr(md5(s.id), 1, 6)), c.id, m.agenda, m.minutes, true, ${prevention}, ${when}, ${when}, m.evidence_url
    from prevention_grd_meeting_slots s
    join prevention_grd_committees c on c.worksite_id = s.worksite_id and c.status = 'active'
    join lateral (select agenda, minutes, evidence_url from prevention_grd_meetings where committee_id = c.id order by id limit 1) m on true
    where ${due} on conflict do nothing returning 1`)
  await count(sql`
    update prevention_grd_meeting_slots s set status = 'completed', meeting_id = m.id, completed_at = m.held_on, completed_by_user_id = ${prevention}, updated_at = m.held_on
    from prevention_grd_meetings m where m.id = 'dev-casilla-' || s.id and s.status = 'pending' returning 1`)
  await count(sql`
    update prevention_grd_meeting_slots s set status = 'not_applicable', not_applicable_at = ${when}, not_applicable_by_user_id = ${boss}, updated_at = ${when},
      not_applicable_reason = 'Centro de trabajo con ' || n.workers || ' personas trabajadoras: el DS 44 exige coordinador de gestión de riesgos de desastres, no comité.'
    from (select worksite_id, count(*) as workers from workers where is_active group by 1) n
    where n.worksite_id = s.worksite_id and n.workers <= 25 and ${due}
      and not exists (select 1 from prevention_grd_committees c where c.worksite_id = s.worksite_id and c.status = 'active') returning 1`)

  // Alcotest: un control por casilla y, para los envíos, el del mes anterior.
  await count(sql`
    insert into alcohol_tests (id, worksite_id, performed_by_user_id, tested_worker_id, shift, performed_at, result, selection_method, created_at, updated_at)
    select 'dev-casilla-' || s.id, s.worksite_id, ${prevention}, w.id, 'diurno', ${when}, 'negativo', 'sorteo', ${when}, ${when}
    from prevention_alcotest_slots s
    join lateral (select id from workers where worksite_id = s.worksite_id and is_active order by md5(id || s.id) limit 1) w on true
    where s.kind = 'control' and ${due} and ${draw} < 88 on conflict do nothing returning 1`)
  await count(sql`
    update prevention_alcotest_slots s set status = 'completed', test_id = t.id, completed_at = t.performed_at, completed_by_user_id = ${prevention}, updated_at = t.performed_at
    from alcohol_tests t where t.id = 'dev-casilla-' || s.id and s.status = 'pending' returning 1`)
  const reported = sql`(make_date(s.year, s.scheduled_month, 1) - interval '1 month')`
  await count(sql`
    insert into alcohol_test_dispatches (id, worksite_id, year, month, sent_by_user_id, sent_at, recipient, test_count, created_at, updated_at)
    select 'dev-casilla-' || s.id, s.worksite_id, extract(year from ${reported})::int, extract(month from ${reported})::int, ${boss}, ${when},
      'Departamento de Prevención y Gerencia de RR.HH.',
      (select count(*) from alcohol_tests t where t.worksite_id = s.worksite_id and date_trunc('month', t.performed_at at time zone 'America/Santiago') = ${reported}), ${when}, ${when}
    from prevention_alcotest_slots s where s.kind = 'envio' and ${due} and ${draw} < 88 on conflict do nothing returning 1`)
  await count(sql`
    update prevention_alcotest_slots s set status = 'completed', dispatch_id = d.id, completed_at = d.sent_at, completed_by_user_id = ${boss}, updated_at = d.sent_at
    from alcohol_test_dispatches d
    where d.worksite_id = s.worksite_id and d.year = extract(year from ${reported}) and d.month = extract(month from ${reported}) and s.kind = 'envio' and ${due} returning 1`)

  // Higiene: la casilla anual la cumple una medición de la misma faena, si la hay.
  await count(sql`
    update prevention_hygiene_measurement_slots s set status = 'completed', measurement_id = m.id, completed_at = ${when}, completed_by_user_id = ${prevention}, updated_at = ${when}
    from (select distinct on (g.worksite_id) g.worksite_id, x.id from prevention_exposure_measurements x join prevention_exposure_groups g on g.id = x.group_id order by g.worksite_id, x.id) m
    where m.worksite_id = s.worksite_id and ${due} returning 1`)

  // Respaldos: lista y foto en cada simulacro cumplido; la lista, en uno de cada diez cursos.
  await count(sql`
    insert into prevention_emergency_drill_evidence (id, drill_id, file_name, storage_path, mime_type, file_size_bytes, sha256, uploaded_by_user_id, uploaded_at)
    select 'dev-casilla-' || d.id || '-' || f.n, d.id, f.name, 'dev/emergencias/' || d.id || '-' || f.name, f.mime, f.size,
      encode(sha256(convert_to(d.id || f.name, 'UTF8')), 'hex'), ${prevention}, coalesce(d.executed_at, d.created_at)
    from prevention_emergency_drills d
    cross join (values (1, 'lista-asistencia.pdf', 'application/pdf', 184320), (2, 'punto-de-encuentro.jpg', 'image/jpeg', 912384)) f(n, name, mime, size)
    where d.status = 'completed' on conflict do nothing returning 1`)
  await count(sql`
    insert into prevention_training_occurrence_evidence (id, occurrence_id, file_name, storage_path, mime_type, file_size_bytes, sha256, uploaded_by_user_id, uploaded_at)
    select 'dev-casilla-' || s.id, s.id, 'lista-de-asistencia.pdf', 'dev/capacitacion/' || s.id || '.pdf', 'application/pdf', 156672,
      encode(sha256(convert_to(s.id, 'UTF8')), 'hex'), ${prevention}, coalesce(s.completed_at, s.updated_at)
    from prevention_training_occurrences s where s.status = 'completed' and ${draw} between 40 and 49 on conflict do nothing returning 1`)

  return { domain: DOMAIN, inserted: created + done, skipped: 0, notes: [`${created} casillas creadas y ${done} cambios para dejar cumplidas las pasadas.`] }
}
