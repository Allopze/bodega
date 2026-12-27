/**
 * Recursos Humanos: ficha, contratos, ausencias, saldo de vacaciones y documentos
 * de cada trabajador. Referencia: `docs/rrhh/contrato.md`.
 *
 * Los datos nacen en Talana y se trasladan con `lib/integrations/talana/hr/`.
 * Cada fila trasladada lleva su id de Talana (`external_id`, con prefijo porque
 * vacaciones y ausencias son dos numeraciones) y una huella del contenido, para
 * que repetir el traslado no duplique ni pise lo que RR. HH. corrigió a mano.
 *
 * Quién manda en las ausencias de una persona lo dice `hr_people.absences_source`:
 * `talana` hasta que se abre su faena y `chome` desde entonces.
 *
 * Minimización: ni sueldo, ni banco, ni AFP, ni salud previsional. De una licencia
 * médica sólo el tipo y las fechas: un CHECK impide guardarle motivo o comentario.
 */
import { sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { preventionSensitiveFiles } from "./prevention/privacy"
import { users } from "./users"
import { workers, worksites } from "./worksites"

const civilDate = (column: unknown) => sql`${column} IS NULL OR ${column} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`
const maxLength = (column: unknown, max: number) => sql`${column} IS NULL OR length(${column}) <= ${sql.raw(String(max))}`
const externalId = (column: unknown, prefix: string) => sql`${column} IS NULL OR ${column} ~ ${sql.raw(`'^${prefix}:[0-9]+$'`)}`

/**
 * Faenas abiertas en Chome. Sin fila = nunca se abrió: sus ausencias se leen de
 * Talana. Abrir una pasa a `chome` a toda su gente (`hr_people.absences_source`)
 * y quien entre después a esa faena parte también en Chome.
 */
export const hrWorksites = pgTable("hr_worksites", {
  worksiteId:     text("worksite_id").primaryKey().references(() => worksites.id, { onDelete: "restrict" }),
  absencesSource: text("absences_source").notNull().default("talana"),
  openedAt:       timestamp("opened_at", { withTimezone: true, mode: "string" }),
  openedByUserId: text("opened_by_user_id").references(() => users.id, { onDelete: "set null" }),
  /** Vuelta atrás: sólo si no quedaban envíos pendientes a Talana. */
  closedAt:       timestamp("closed_at", { withTimezone: true, mode: "string" }),
  closedByUserId: text("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  closeReason:    text("close_reason"),
  updatedAt:      timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  check("hr_worksites_source_valid", sql`${table.absencesSource} IN ('talana', 'chome')`),
  check("hr_worksites_open_has_date", sql`${table.absencesSource} <> 'chome' OR ${table.openedAt} IS NOT NULL`),
  check("hr_worksites_close_reason_valid", maxLength(table.closeReason, 500)),
])

/**
 * Datos de RR. HH. de un trabajador, aparte de `workers` para que los lea sólo
 * quien tiene permiso: `workers` la usan entregas, prevención y mantención.
 */
export const hrPeople = pgTable("hr_people", {
  workerId:                 text("worker_id").primaryKey().references(() => workers.id, { onDelete: "restrict" }),
  talanaPersonId:           integer("talana_person_id").unique(),
  personalEmail:            text("personal_email"),
  mobile:                   text("mobile"),
  phone:                    text("phone"),
  address:                  text("address"),
  commune:                  text("commune"),
  birthDate:                text("birth_date"),
  nationality:              text("nationality"),
  /** Jefatura directa: otro trabajador, o una cuenta cuando esa persona no tiene ficha. A lo más una. */
  managerWorkerId:          text("manager_worker_id").references(() => workers.id, { onDelete: "set null" }),
  managerUserId:            text("manager_user_id").references(() => users.id, { onDelete: "set null" }),
  /** Desde cuándo se cuenta la antigüedad para el feriado (`vacacionesReconocidoDesde` o la contratación). */
  seniorityOn:              text("seniority_on"),
  /** Años acreditados con otros empleadores (art. 68, máximo 10). Nulo = no se sabe. */
  priorYears:               integer("prior_years"),
  absencesSource:           text("absences_source").notNull().default("talana"),
  absencesSwitchedAt:       timestamp("absences_switched_at", { withTimezone: true, mode: "string" }),
  absencesSwitchedByUserId: text("absences_switched_by_user_id").references(() => users.id, { onDelete: "set null" }),
  /**
   * Base del merge a tres bandas (mismo criterio que `talana_worker_links`):
   * campo → huella del último valor de Talana que se aplicó. Se guarda la huella
   * y no el valor para no tener los datos de contacto dos veces.
   */
  talanaBase:               jsonb("talana_base").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  talanaSyncedAt:           timestamp("talana_synced_at", { withTimezone: true, mode: "string" }),
  version:                  integer("version").notNull().default(1),
  updatedByUserId:          text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:                timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:                timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("hr_people_manager_worker_idx").on(table.managerWorkerId).where(sql`${table.managerWorkerId} IS NOT NULL`),
  index("hr_people_manager_user_idx").on(table.managerUserId).where(sql`${table.managerUserId} IS NOT NULL`),
  check("hr_people_source_valid", sql`${table.absencesSource} IN ('talana', 'chome')`),
  check("hr_people_switched_has_date", sql`${table.absencesSource} <> 'chome' OR ${table.absencesSwitchedAt} IS NOT NULL`),
  check("hr_people_single_manager", sql`${table.managerWorkerId} IS NULL OR ${table.managerUserId} IS NULL`),
  check("hr_people_not_own_manager", sql`${table.managerWorkerId} IS NULL OR ${table.managerWorkerId} <> ${table.workerId}`),
  check("hr_people_prior_years_valid", sql`${table.priorYears} IS NULL OR ${table.priorYears} BETWEEN 0 AND 10`),
  check("hr_people_birth_date_valid", civilDate(table.birthDate)),
  check("hr_people_seniority_on_valid", civilDate(table.seniorityOn)),
  check("hr_people_base_valid", sql`jsonb_typeof(${table.talanaBase}) = 'object'`),
  check("hr_people_text_lengths_valid", sql`
    (${maxLength(table.personalEmail, 200)}) AND (${maxLength(table.mobile, 40)}) AND (${maxLength(table.phone, 40)})
    AND (${maxLength(table.address, 300)}) AND (${maxLength(table.commune, 120)}) AND (${maxLength(table.nationality, 80)})
  `),
])

/**
 * Contratos y anexos. En la entrega A sólo los escribe el traslado. Un contrato
 * que deja de aparecer en Talana queda con `missing_since`: no se borra.
 */
export const hrContracts = pgTable("hr_contracts", {
  id:              text("id").primaryKey(),
  workerId:        text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  kind:            text("kind").notNull().default("contrato"),
  contractType:    text("contract_type").notNull(),
  status:          text("status").notNull(),
  positionLabel:   text("position_label"),
  worksiteId:      text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  costCenterLabel: text("cost_center_label"),
  employerName:    text("employer_name"),
  scheduleLabel:   text("schedule_label"),
  hiredOn:         text("hired_on"),
  startsOn:        text("starts_on"),
  endsOn:          text("ends_on"),
  source:          text("source").notNull(),
  externalId:      text("external_id").unique(),
  fingerprint:     text("fingerprint"),
  lastSeenRunId:   text("last_seen_run_id"),
  missingSince:    timestamp("missing_since", { withTimezone: true, mode: "string" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("hr_contracts_worker_idx").on(table.workerId, table.startsOn),
  index("hr_contracts_ending_idx").on(table.endsOn).where(sql`${table.status} = 'vigente' AND ${table.endsOn} IS NOT NULL`),
  check("hr_contracts_kind_valid", sql`${table.kind} IN ('contrato', 'anexo')`),
  check("hr_contracts_type_valid", sql`${table.contractType} IN ('indefinido', 'plazo_fijo', 'otro')`),
  check("hr_contracts_status_valid", sql`${table.status} IN ('vigente', 'terminado', 'finiquitado')`),
  check("hr_contracts_source_valid", sql`${table.source} IN ('talana', 'chome')`),
  check("hr_contracts_external_id_valid", externalId(table.externalId, "con")),
  check("hr_contracts_talana_has_id", sql`${table.source} <> 'talana' OR ${table.externalId} IS NOT NULL`),
  check("hr_contracts_hired_on_valid", civilDate(table.hiredOn)),
  check("hr_contracts_starts_on_valid", civilDate(table.startsOn)),
  check("hr_contracts_ends_on_valid", civilDate(table.endsOn)),
  check("hr_contracts_text_lengths_valid", sql`
    (${maxLength(table.positionLabel, 300)}) AND (${maxLength(table.costCenterLabel, 200)})
    AND (${maxLength(table.employerName, 200)}) AND (${maxLength(table.scheduleLabel, 120)})
  `),
])

/**
 * Vacaciones, permisos y licencias. Una fila por ausencia; cambiarle las fechas a
 * una aprobada es anularla y crear otra (`replaces_absence_id`), para que el envío
 * a Talana y el registro cuenten la misma historia.
 */
export const hrAbsences = pgTable("hr_absences", {
  id:                 text("id").primaryKey(),
  workerId:           text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  type:               text("type").notNull(),
  /** Motivo del permiso. Los que da la ley no se rechazan (`LEGAL_KIND_RULES`, `lib/hr/catalog.ts`). */
  legalKind:          text("legal_kind"),
  /** Sólo en vacaciones: de qué saldo se descuentan. */
  vacationBucket:     text("vacation_bucket"),
  startsOn:           text("starts_on").notNull(),
  endsOn:             text("ends_on").notNull(),
  unit:               text("unit").notNull().default("dias"),
  halfDayPart:        text("half_day_part"),
  startTime:          text("start_time"),
  endTime:            text("end_time"),
  businessDays:       numeric("business_days", { precision: 6, scale: 2, mode: "number" }).notNull(),
  calendarDays:       integer("calendar_days").notNull(),
  status:             text("status").notNull(),
  /** A quién le toca resolver mientras está `solicitada`. Se recalcula si cambia la jefatura. */
  approverLevel:      text("approver_level"),
  approverUserId:     text("approver_user_id").references(() => users.id, { onDelete: "set null" }),
  /** Quién la ingresó. Distinto del trabajador cuando RR. HH. la registró por él. */
  requestedByUserId:  text("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
  requestedAt:        timestamp("requested_at", { withTimezone: true, mode: "string" }),
  decidedByUserId:    text("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  decidedAt:          timestamp("decided_at", { withTimezone: true, mode: "string" }),
  decisionReason:     text("decision_reason"),
  cancelledByUserId:  text("cancelled_by_user_id").references(() => users.id, { onDelete: "set null" }),
  cancelledAt:        timestamp("cancelled_at", { withTimezone: true, mode: "string" }),
  cancelReason:       text("cancel_reason"),
  /** Lo que escribió quien pidió. Nunca en licencias: ahí cabría un diagnóstico. */
  comment:            text("comment"),
  /** Motivo tal como venía de Talana en los permisos que no son de salud. */
  sourceReason:       text("source_reason"),
  /** Ya estaba descontada en el saldo inicial: no se vuelve a descontar. */
  inOpening:          boolean("in_opening").notNull().default(false),
  replacesAbsenceId:  text("replaces_absence_id"),
  source:             text("source").notNull(),
  externalId:         text("external_id").unique(),
  fingerprint:        text("fingerprint"),
  lastSeenRunId:      text("last_seen_run_id"),
  missingSince:       timestamp("missing_since", { withTimezone: true, mode: "string" }),
  version:            integer("version").notNull().default(1),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "hr_absences_replaces_fk", columns: [table.replacesAbsenceId], foreignColumns: [table.id] }).onDelete("restrict"),
  index("hr_absences_worker_dates_idx").on(table.workerId, table.startsOn, table.endsOn),
  index("hr_absences_dates_idx").on(table.startsOn, table.endsOn).where(sql`${table.status} = 'aprobada'`),
  index("hr_absences_pending_idx").on(table.approverLevel, table.approverUserId).where(sql`${table.status} = 'solicitada'`),
  uniqueIndex("hr_absences_replaces_unique").on(table.replacesAbsenceId).where(sql`${table.replacesAbsenceId} IS NOT NULL`),
  check("hr_absences_type_valid", sql`${table.type} IN ('vacaciones', 'permiso_con_goce', 'permiso_sin_goce', 'licencia_medica', 'licencia_maternal')`),
  check("hr_absences_legal_kind_valid", sql`${table.legalKind} IS NULL OR (
    ${table.type} IN ('permiso_con_goce', 'permiso_sin_goce') AND ${table.legalKind} IN (
      'muerte_hijo', 'muerte_conyuge', 'muerte_hijo_gestacion', 'muerte_padre_madre_hermano', 'muerte_familiar',
      'nacimiento', 'matrimonio', 'examenes_preventivos', 'vacunacion', 'administrativo', 'salud', 'otro'
    )
  )`),
  check("hr_absences_bucket_valid", sql`
    (${table.type} = 'vacaciones' AND ${table.vacationBucket} IS NOT NULL AND ${table.vacationBucket} IN ('normal', 'progresivo'))
    OR (${table.type} <> 'vacaciones' AND ${table.vacationBucket} IS NULL)
  `),
  check("hr_absences_dates_valid", sql`
    ${table.startsOn} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND ${table.endsOn} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND ${table.endsOn} >= ${table.startsOn}
  `),
  check("hr_absences_unit_valid", sql`${table.unit} IN ('dias', 'medio_dia', 'horas')`),
  check("hr_absences_partial_day_valid", sql`${table.unit} = 'dias' OR ${table.startsOn} = ${table.endsOn}`),
  check("hr_absences_half_day_valid", sql`${table.halfDayPart} IS NULL OR (${table.unit} = 'medio_dia' AND ${table.halfDayPart} IN ('manana', 'tarde'))`),
  check("hr_absences_times_valid", sql`
    (${table.startTime} IS NULL AND ${table.endTime} IS NULL)
    OR (${table.unit} = 'horas' AND ${table.startTime} IS NOT NULL AND ${table.endTime} IS NOT NULL AND ${table.startTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ${table.endTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ${table.endTime} > ${table.startTime})
  `),
  check("hr_absences_days_valid", sql`${table.businessDays} >= 0 AND ${table.calendarDays} >= 1`),
  check("hr_absences_status_valid", sql`${table.status} IN ('solicitada', 'aprobada', 'rechazada', 'anulada')`),
  check("hr_absences_approver_valid", sql`${table.approverLevel} IS NULL OR ${table.approverLevel} IN ('jefatura', 'faena', 'rrhh')`),
  check("hr_absences_pending_has_approver", sql`${table.status} <> 'solicitada' OR ${table.approverLevel} IS NOT NULL`),
  check("hr_absences_rejected_has_reason", sql`${table.status} <> 'rechazada' OR ${table.source} = 'talana' OR (${table.decisionReason} IS NOT NULL AND length(trim(${table.decisionReason})) >= 3)`),
  // Ley 19.628: de una licencia sólo se guardan el tipo y las fechas.
  check("hr_absences_health_without_text", sql`
    (${table.type} NOT IN ('licencia_medica', 'licencia_maternal') AND ${table.legalKind} IS DISTINCT FROM 'salud')
    OR (${table.comment} IS NULL AND ${table.sourceReason} IS NULL)
  `),
  check("hr_absences_source_valid", sql`${table.source} IN ('talana', 'chome')`),
  check("hr_absences_external_id_valid", sql`${table.externalId} IS NULL OR ${table.externalId} ~ '^(vac|aus):[0-9]+$'`),
  check("hr_absences_talana_has_id", sql`${table.source} <> 'talana' OR ${table.externalId} IS NOT NULL`),
  check("hr_absences_text_lengths_valid", sql`
    (${maxLength(table.comment, 500)}) AND (${maxLength(table.sourceReason, 160)})
    AND (${maxLength(table.decisionReason, 500)}) AND (${maxLength(table.cancelReason, 500)})
  `),
])

/**
 * Movimientos del saldo de vacaciones que no son vacaciones: el saldo inicial que
 * venía de Talana, los ajustes de RR. HH. y los días progresivos de cada año. El
 * devengo (1,25 días por mes de trabajo) se calcula, no se guarda.
 */
export const hrVacationEntries = pgTable("hr_vacation_entries", {
  id:              text("id").primaryKey(),
  workerId:        text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  bucket:          text("bucket").notNull(),
  kind:            text("kind").notNull(),
  days:            numeric("days", { precision: 8, scale: 4, mode: "number" }).notNull(),
  /** En la apertura, el día al que corresponde el saldo: el devengo corre desde ahí. */
  effectiveOn:     text("effective_on").notNull(),
  /** En la apertura, por qué parte en cero en vez de traer el saldo de Talana. */
  reason:          text("reason"),
  /** Ajuste nacido de anular vacaciones que el saldo inicial ya traía descontadas. */
  absenceId:       text("absence_id").references(() => hrAbsences.id, { onDelete: "restrict" }),
  runId:           text("run_id"),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("hr_vacation_entries_worker_idx").on(table.workerId, table.effectiveOn),
  uniqueIndex("hr_vacation_entries_opening_unique").on(table.workerId, table.bucket).where(sql`${table.kind} = 'apertura'`),
  // Un abono por año: corregir la fecha de ingreso mueve el aniversario, y no puede sumar otro.
  uniqueIndex("hr_vacation_entries_progressive_unique").on(table.workerId, sql`left(${table.effectiveOn}, 4)`).where(sql`${table.kind} = 'progresivo_anual'`),
  // Anular vacaciones ya descontadas en el saldo inicial devuelve los días una sola vez.
  uniqueIndex("hr_vacation_entries_refund_unique").on(table.absenceId).where(sql`${table.kind} = 'ajuste' AND ${table.absenceId} IS NOT NULL`),
  check("hr_vacation_entries_bucket_valid", sql`${table.bucket} IN ('normal', 'progresivo')`),
  check("hr_vacation_entries_kind_valid", sql`${table.kind} IN ('apertura', 'ajuste', 'progresivo_anual')`),
  check("hr_vacation_entries_progressive_bucket", sql`${table.kind} <> 'progresivo_anual' OR ${table.bucket} = 'progresivo'`),
  check("hr_vacation_entries_effective_valid", sql`${table.effectiveOn} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  check("hr_vacation_entries_adjustment_valid", sql`${table.kind} <> 'ajuste' OR (${table.days} <> 0 AND ${table.reason} IS NOT NULL AND length(trim(${table.reason})) BETWEEN 3 AND 500)`),
])

/** Documentos laborales. El archivo va cifrado en `prevention_sensitive_files` (dominio `hr`), que registra cada lectura. */
export const hrDocuments = pgTable("hr_documents", {
  id:               text("id").primaryKey(),
  workerId:         text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  kind:             text("kind").notNull(),
  title:            text("title").notNull(),
  /** `YYYY-MM` en lo que es de un mes (liquidaciones). */
  period:           text("period"),
  status:           text("status").notNull().default("vigente"),
  /** Certificado o comprobante de una ausencia. */
  absenceId:        text("absence_id").references(() => hrAbsences.id, { onDelete: "restrict" }),
  fileId:           text("file_id").notNull().references(() => preventionSensitiveFiles.id, { onDelete: "restrict" }),
  /** La persona lo ve en su teléfono. */
  visibleToWorker:  boolean("visible_to_worker").notNull().default(true),
  source:           text("source").notNull(),
  externalId:       text("external_id").unique(),
  uploadedByUserId: text("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  voidedAt:         timestamp("voided_at", { withTimezone: true, mode: "string" }),
  voidedByUserId:   text("voided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  voidReason:       text("void_reason"),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("hr_documents_worker_idx").on(table.workerId, table.createdAt),
  index("hr_documents_absence_idx").on(table.absenceId).where(sql`${table.absenceId} IS NOT NULL`),
  uniqueIndex("hr_documents_certificate_unique").on(table.absenceId)
    .where(sql`${table.kind} = 'certificado' AND ${table.status} = 'vigente' AND ${table.absenceId} IS NOT NULL`),
  check("hr_documents_kind_valid", sql`${table.kind} IN ('comprobante_vacaciones', 'certificado', 'contrato', 'anexo', 'liquidacion', 'otro')`),
  check("hr_documents_title_valid", sql`length(trim(${table.title})) BETWEEN 1 AND 200`),
  check("hr_documents_period_valid", sql`${table.period} IS NULL OR ${table.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check("hr_documents_status_valid", sql`${table.status} IN ('vigente', 'anulado')`),
  check("hr_documents_void_valid", sql`(${table.status} = 'anulado') = (${table.voidedAt} IS NOT NULL)`),
  check("hr_documents_source_valid", sql`${table.source} IN ('talana', 'chome')`),
  check("hr_documents_external_id_valid", externalId(table.externalId, "cvac")),
])

/** Una fila por corrida del traslado, sea simulación o aplicación, o de la descarga nocturna de comprobantes. */
export const hrTransferRuns = pgTable("hr_transfer_runs", {
  id:               text("id").primaryKey(),
  scope:            text("scope").notNull().default("datos"),
  trigger:          text("trigger").notNull(),
  mode:             text("mode").notNull(),
  status:           text("status").notNull().default("running"),
  actorUserId:      text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  errorCode:        text("error_code"),
  /** Por qué se bloqueó sin aplicar nada. Nulo salvo en `blocked`. */
  blockReason:      text("block_reason"),
  blockAcceptedAt:  timestamp("block_accepted_at", { withTimezone: true, mode: "string" }),
  blockAcceptedBy:  text("block_accepted_by").references(() => users.id, { onDelete: "set null" }),
  /** Conteos por dato (`HrTransferSummary`, `lib/hr/types.ts`). Nunca datos de personas. */
  summary:          jsonb("summary").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  startedAt:        timestamp("started_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  finishedAt:       timestamp("finished_at", { withTimezone: true, mode: "string" }),
}, (table) => [
  index("hr_transfer_runs_started_idx").on(table.scope, table.startedAt),
  check("hr_transfer_runs_scope_valid", sql`${table.scope} IN ('datos', 'comprobantes')`),
  check("hr_transfer_runs_trigger_valid", sql`${table.trigger} IN ('cron', 'manual')`),
  check("hr_transfer_runs_mode_valid", sql`${table.mode} IN ('simulate', 'apply')`),
  check("hr_transfer_runs_status_valid", sql`${table.status} IN ('running', 'success', 'partial', 'failed', 'blocked')`),
  check("hr_transfer_runs_error_code_valid", sql`${table.errorCode} IS NULL OR ${table.errorCode} ~ '^(TALANA|HR)_[A-Z_]+$'`),
  check("hr_transfer_runs_failed_has_code", sql`${table.status} <> 'failed' OR ${table.errorCode} IS NOT NULL`),
  check("hr_transfer_runs_blocked_has_reason", sql`(${table.status} = 'blocked') = (${table.blockReason} IS NOT NULL)`),
  check("hr_transfer_runs_summary_valid", sql`jsonb_typeof(${table.summary}) = 'object'`),
])

/**
 * Lo que una corrida cambió, rechazó o encontró distinto. Las filas sin cambio no
 * se guardan. `detail` lleva nombres de campos y cantidades, nunca un dato de contacto.
 */
export const hrTransferItems = pgTable("hr_transfer_items", {
  id:                text("id").primaryKey(),
  runId:             text("run_id").notNull().references(() => hrTransferRuns.id, { onDelete: "cascade" }),
  entity:            text("entity").notNull(),
  outcome:           text("outcome").notNull(),
  reasonCode:        text("reason_code"),
  workerId:          text("worker_id").references(() => workers.id, { onDelete: "set null" }),
  externalId:        text("external_id"),
  detail:            jsonb("detail").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  /** Identifica la misma diferencia entre corridas: la explicación de ayer vale hoy si nada cambió. */
  fingerprint:       text("fingerprint"),
  explanation:       text("explanation"),
  explainedAt:       timestamp("explained_at", { withTimezone: true, mode: "string" }),
  explainedByUserId: text("explained_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("hr_transfer_items_run_idx").on(table.runId, table.entity, table.outcome),
  index("hr_transfer_items_worker_idx").on(table.workerId),
  check("hr_transfer_items_entity_valid", sql`${table.entity} IN ('persona', 'contrato', 'saldo', 'vacaciones', 'ausencia', 'comprobante')`),
  check("hr_transfer_items_outcome_valid", sql`${table.outcome} IN ('creado', 'actualizado', 'anulado', 'rechazado', 'conflicto', 'diferencia', 'por_resolver')`),
  check("hr_transfer_items_explanation_valid", sql`(${table.explanation} IS NULL) = (${table.explainedAt} IS NULL) AND (${maxLength(table.explanation, 500)})`),
  check("hr_transfer_items_detail_valid", sql`jsonb_typeof(${table.detail}) = 'object'`),
])

/**
 * Ausencias resueltas en Chome que tienen que quedar también en Talana mientras
 * siga activo. Las cierra la revisión diaria cuando las encuentra allá.
 */
export const hrTalanaOutbox = pgTable("hr_talana_outbox", {
  id:                text("id").primaryKey(),
  absenceId:         text("absence_id").notNull().references(() => hrAbsences.id, { onDelete: "restrict" }),
  operation:         text("operation").notNull(),
  /** `manual` = RR. HH. dijo que ya la anotó y falta verla en Talana; `descartado` = dejó de hacer falta. */
  status:            text("status").notNull().default("pendiente"),
  externalId:        text("external_id"),
  attempts:          integer("attempts").notNull().default(0),
  lastError:         text("last_error"),
  handledByUserId:   text("handled_by_user_id").references(() => users.id, { onDelete: "set null" }),
  handledAt:         timestamp("handled_at", { withTimezone: true, mode: "string" }),
  confirmedAt:       timestamp("confirmed_at", { withTimezone: true, mode: "string" }),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:         timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("hr_talana_outbox_absence_operation_unique").on(table.absenceId, table.operation),
  index("hr_talana_outbox_open_idx").on(table.createdAt).where(sql`${table.status} IN ('pendiente', 'enviado', 'manual', 'fallido')`),
  check("hr_talana_outbox_operation_valid", sql`${table.operation} IN ('crear', 'anular')`),
  check("hr_talana_outbox_status_valid", sql`${table.status} IN ('pendiente', 'enviado', 'manual', 'confirmado', 'fallido', 'descartado')`),
  check("hr_talana_outbox_confirmed_has_date", sql`(${table.status} = 'confirmado') = (${table.confirmedAt} IS NOT NULL)`),
  check("hr_talana_outbox_attempts_valid", sql`${table.attempts} >= 0`),
  check("hr_talana_outbox_error_valid", maxLength(table.lastError, 300)),
])

export type HrPersonRow = typeof hrPeople.$inferSelect
export type HrContractRow = typeof hrContracts.$inferSelect
export type HrAbsenceRow = typeof hrAbsences.$inferSelect
export type HrVacationEntryRow = typeof hrVacationEntries.$inferSelect
export type HrDocumentRow = typeof hrDocuments.$inferSelect
export type HrTransferRunRow = typeof hrTransferRuns.$inferSelect
export type HrTransferItemRow = typeof hrTransferItems.$inferSelect
export type HrTalanaOutboxRow = typeof hrTalanaOutbox.$inferSelect
