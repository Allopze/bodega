import { relations, sql } from "drizzle-orm"
import { boolean, check, foreignKey, index, integer, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workers, worksites } from "../worksites"
import { preventionHealthRecords } from "./privacy"
import { preventionRiskEntries } from "./risk-legal"

/* ── Agentes de exposición ────────────────────────────────────────────────
 * El límite permisible y el nivel de acción son parámetros normativos por
 * agente (DS 594 y protocolos aplicables), no constantes de código: se
 * declaran con su fuente para que Prevención pueda mantenerlos.
 */
export const preventionExposureAgents = pgTable("prevention_exposure_agents", {
  id:                 text("id").primaryKey(),
  code:               text("code").notNull().unique(),
  name:               text("name").notNull(),
  agentType:          text("agent_type").notNull(),
  unit:               text("unit").notNull(),
  permissibleLimit:   numeric("permissible_limit", { precision: 14, scale: 4 }),
  actionLevelFactor:  numeric("action_level_factor", { precision: 5, scale: 4 }).notNull().default("0.5"),
  /** RIE-18 (Tanda 3): nivel de acción escrito en la unidad del agente; si está, manda sobre el factor. */
  actionLevelValue:   numeric("action_level_value", { precision: 14, scale: 4 }),
  limitBasis:         text("limit_basis").notNull(),
  surveillanceProtocol: text("surveillance_protocol"),
  isActive:           boolean("is_active").notNull().default(true),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_exposure_agent_type_idx").on(table.agentType, table.isActive),
  check("prevention_exposure_agent_type_valid", sql`${table.agentType} IN ('chemical', 'physical', 'biological', 'ergonomic', 'psychosocial')`),
  check("prevention_exposure_agent_basis_valid", sql`length(${table.limitBasis}) >= 5`),
  check("prevention_exposure_agent_action_factor_valid", sql`${table.actionLevelFactor} > 0 AND ${table.actionLevelFactor} <= 1`),
  check("prevention_exposure_agent_limit_positive", sql`${table.permissibleLimit} IS NULL OR ${table.permissibleLimit} > 0`),
  check("prevention_exposure_agent_action_value_positive", sql`${table.actionLevelValue} IS NULL OR ${table.actionLevelValue} > 0`),
])

/* ── Grupo de exposición similar (GES) ────────────────────────────────────
 * Es la unidad de la higiene industrial: personas que comparten agente,
 * proceso y condiciones, de modo que una medición representa a todas.
 */
export const preventionExposureGroups = pgTable("prevention_exposure_groups", {
  id:               text("id").primaryKey(),
  code:             text("code").notNull().unique(),
  name:             text("name").notNull(),
  worksiteId:       text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  agentId:          text("agent_id").notNull().references(() => preventionExposureAgents.id, { onDelete: "restrict" }),
  processDescription: text("process_description").notNull(),
  riskEntryId:      text("risk_entry_id").references(() => preventionRiskEntries.id, { onDelete: "set null" }),
  surveillanceRequired: boolean("surveillance_required").notNull().default(false),
  surveillanceReason: text("surveillance_reason"),
  isActive:         boolean("is_active").notNull().default(true),
  version:          integer("version").notNull().default(1),
  createdByUserId:  text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_exposure_group_worksite_idx").on(table.worksiteId, table.isActive),
  index("prevention_exposure_group_agent_idx").on(table.agentId),
  check("prevention_exposure_group_surveillance_consistent", sql`${table.surveillanceRequired} = false OR length(${table.surveillanceReason}) >= 10`),
  check("prevention_exposure_group_version_positive", sql`${table.version} >= 1`),
])

export const preventionExposureGroupMembers = pgTable("prevention_exposure_group_members", {
  id:        text("id").primaryKey(),
  groupId:   text("group_id").notNull().references(() => preventionExposureGroups.id, { onDelete: "cascade" }),
  workerId:  text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  joinedOn:  text("joined_on").notNull(),
  leftOn:    text("left_on"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_exposure_group_member_unique").on(table.groupId, table.workerId)
    .where(sql`${table.leftOn} IS NULL`),
  index("prevention_exposure_group_member_worker_idx").on(table.workerId),
  check("prevention_exposure_group_member_dates_valid", sql`${table.leftOn} IS NULL OR ${table.leftOn} >= ${table.joinedOn}`),
])

/* ── Mediciones ───────────────────────────────────────────────────────────
 * La comparación contra el límite se persiste junto al resultado: la decisión
 * de vigilancia no debe depender de recalcular límites que pudieron cambiar.
 */
export const preventionExposureMeasurements = pgTable("prevention_exposure_measurements", {
  id:                text("id").primaryKey(),
  groupId:           text("group_id").notNull().references(() => preventionExposureGroups.id, { onDelete: "cascade" }),
  measuredOn:        text("measured_on").notNull(),
  value:             numeric("value", { precision: 14, scale: 4 }).notNull(),
  unit:              text("unit").notNull(),
  permissibleLimitSnapshot: numeric("permissible_limit_snapshot", { precision: 14, scale: 4 }),
  actionLevelSnapshot: numeric("action_level_snapshot", { precision: 14, scale: 4 }),
  outcome:           text("outcome").notNull(),
  method:            text("method").notNull(),
  laboratoryName:    text("laboratory_name"),
  equipmentTag:      text("equipment_tag").notNull(),
  calibrationDate:   text("calibration_date"),
  sampleDurationMinutes: integer("sample_duration_minutes"),
  reportReference:   text("report_reference"),
  recordedByUserId:  text("recorded_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_exposure_measurement_group_idx").on(table.groupId, table.measuredOn),
  check("prevention_exposure_measurement_outcome_valid", sql`${table.outcome} IN ('below_action', 'above_action', 'above_limit', 'not_comparable')`),
  check("prevention_exposure_measurement_value_nonnegative", sql`${table.value} >= 0`),
  check("prevention_exposure_measurement_duration_valid", sql`${table.sampleDurationMinutes} IS NULL OR ${table.sampleDurationMinutes} > 0`),
])

/* ── Programas de vigilancia ──────────────────────────────────────────────
 * El resultado clínico NO vive aquí: la matrícula enlaza al registro de salud
 * cifrado que ya existe. Aquí sólo vive el control del proceso.
 */
export const preventionSurveillancePrograms = pgTable("prevention_surveillance_programs", {
  id:               text("id").primaryKey(),
  code:             text("code").notNull().unique(),
  name:             text("name").notNull(),
  protocol:         text("protocol").notNull(),
  agentId:          text("agent_id").references(() => preventionExposureAgents.id, { onDelete: "set null" }),
  worksiteId:       text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  periodicityMonths: integer("periodicity_months").notNull(),
  legalBasis:       text("legal_basis").notNull(),
  status:           text("status").notNull().default("active"),
  createdByUserId:  text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_surveillance_program_worksite_idx").on(table.worksiteId, table.status),
  check("prevention_surveillance_program_status_valid", sql`${table.status} IN ('active', 'suspended', 'closed')`),
  check("prevention_surveillance_program_periodicity_valid", sql`${table.periodicityMonths} > 0 AND ${table.periodicityMonths} <= 120`),
  check("prevention_surveillance_program_basis_valid", sql`length(${table.legalBasis}) >= 5`),
])

export const preventionSurveillanceEnrollments = pgTable("prevention_surveillance_enrollments", {
  id:               text("id").primaryKey(),
  programId:        text("program_id").notNull().references(() => preventionSurveillancePrograms.id, { onDelete: "cascade" }),
  workerId:         text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  groupId:          text("group_id").references(() => preventionExposureGroups.id, { onDelete: "set null" }),
  enrolledOn:       text("enrolled_on").notNull(),
  dueOn:            text("due_on").notNull(),
  status:           text("status").notNull().default("pending"),
  summonedAt:       timestamp("summoned_at", { withTimezone: true, mode: "string" }),
  attendedOn:       text("attended_on"),
  healthRecordId:   text("health_record_id").references(() => preventionHealthRecords.id, { onDelete: "set null" }),
  /**
   * Por qué la persona no se controla en este ciclo: el motivo de la ausencia
   * (`absent`, ≥5) o de la exención (`exempt`, ≥10). Es la misma columna para
   * los dos porque responde la misma pregunta —«¿por qué este ciclo no tiene
   * control?»— y sólo uno de los dos estados puede estar vigente a la vez.
   */
  absenceReason:    text("absence_reason"),
  /**
   * La matrícula cuyo control asistido abrió este ciclo. `null` en las que nacen
   * de matricular el grupo a mano. Es lo que permite retirar exactamente el
   * ciclo siguiente si ese control se corrige y deja de estar asistido, sin
   * adivinar por fecha cuál de las matrículas futuras fue la automática.
   */
  renewedFromEnrollmentId: text("renewed_from_enrollment_id"),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:        timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.renewedFromEnrollmentId], foreignColumns: [table.id], name: "surveillance_enrollment_renewed_from_fk" }).onDelete("set null"),
  uniqueIndex("prevention_surveillance_enrollment_unique").on(table.programId, table.workerId, table.dueOn),
  index("prevention_surveillance_enrollment_due_idx").on(table.dueOn, table.status),
  index("prevention_surveillance_enrollment_renewed_from_idx").on(table.renewedFromEnrollmentId),
  check("prevention_surveillance_enrollment_status_valid", sql`${table.status} IN ('pending', 'summoned', 'attended', 'absent', 'exempt')`),
  check("prevention_surveillance_enrollment_attended_consistent", sql`${table.status} <> 'attended' OR ${table.attendedOn} IS NOT NULL`),
  check("prevention_surveillance_enrollment_absent_consistent", sql`${table.status} <> 'absent' OR length(${table.absenceReason}) >= 5`),
  /* Eximir saca a la persona del padrón de expuestos de la N°50: sin motivo, el
   * indicador de cobertura podría subirse eximiendo. Diez caracteres y no los
   * cinco de la ausencia porque una exención se parece más a un «no aplica» que
   * a un «no vino»: es el umbral único de `reason-thresholds.ts`. */
  check("prevention_surveillance_enrollment_exempt_consistent", sql`${table.status} <> 'exempt' OR length(trim(COALESCE(${table.absenceReason}, ''))) >= 10`),
])


/* ── Aplicabilidad de los protocolos MINSAL por faena ─────────────────────
 * El catálogo de protocolos (PREXOR, psicosocial, sílice, hiperbaria,
 * frío/calor, citostáticos, UV, TMERT) es una constante de código —
 * `lib/prevention/minsal-protocols.ts` — porque sólo cambia cuando cambia una
 * resolución del MINSAL. Lo que sí es dato de la empresa es el pronunciamiento
 * de cada faena: aplica, no aplica y por qué, y cuándo toca reevaluarlo.
 *
 * Hasta ahora el protocolo era texto libre en `preventionExposureAgents
 * .surveillanceProtocol` y `preventionSurveillancePrograms.protocol`. Esas
 * columnas se conservan y siguen sin `check` SQL a propósito: hay datos
 * legados con texto libre, y la validación contra el catálogo vive en Zod.
 */
export const preventionProtocolApplicabilities = pgTable("prevention_protocol_applicabilities", {
  id:                text("id").primaryKey(),
  protocolCode:      text("protocol_code").notNull(),
  worksiteId:        text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  status:            text("status").notNull().default("pending_assessment"),
  /** Por qué se descarta. Obligatoria si `status = 'not_applicable'`. */
  justification:     text("justification"),
  periodicityMonths: integer("periodicity_months"),
  lastAssessedOn:    text("last_assessed_on"),
  nextAssessmentOn:  text("next_assessment_on"),
  assessedByUserId:  text("assessed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  version:           integer("version").notNull().default(1),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:         timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_protocol_applicability_unique").on(table.worksiteId, table.protocolCode),
  index("prevention_protocol_applicability_due_idx").on(table.nextAssessmentOn),
  check("prevention_protocol_applicability_status_valid", sql`${table.status} IN ('applicable', 'not_applicable', 'pending_assessment')`),
  // Descartar un protocolo obligatorio sin decir por qué es exactamente lo que
  // se sanciona en una fiscalización.
  check("prevention_protocol_applicability_justification_required", sql`${table.status} <> 'not_applicable' OR length(trim(COALESCE(${table.justification}, ''))) >= 10`),
  check("prevention_protocol_applicability_version_positive", sql`${table.version} >= 1`),
])

/* ── Relations ────────────────────────────────────────────────────────────── */
export const preventionExposureGroupsRelations = relations(preventionExposureGroups, ({ one, many }) => ({
  agent: one(preventionExposureAgents, { fields: [preventionExposureGroups.agentId], references: [preventionExposureAgents.id] }),
  worksite: one(worksites, { fields: [preventionExposureGroups.worksiteId], references: [worksites.id] }),
  members: many(preventionExposureGroupMembers),
  measurements: many(preventionExposureMeasurements),
}))

export const preventionExposureGroupMembersRelations = relations(preventionExposureGroupMembers, ({ one }) => ({
  group: one(preventionExposureGroups, { fields: [preventionExposureGroupMembers.groupId], references: [preventionExposureGroups.id] }),
  worker: one(workers, { fields: [preventionExposureGroupMembers.workerId], references: [workers.id] }),
}))

/**
 * Evidencia de la medición: el informe del laboratorio, 1:N y con estados.
 *
 * Antes lo más cercano era `reportReference`, un texto libre. Con eso la N°45
 * se acreditaba con el folio escrito a mano, que no es el documento: un folio
 * no se puede abrir en una fiscalización. `reportReference` se conserva porque
 * sigue siendo el dato del laboratorio, distinto del archivo.
 *
 * Copia literal del contrato que ya usan capacitación, simulacros y alcotest:
 * sha256 con formato validado, anulación con motivo, y el archivo que no se
 * borra al corregir nada.
 */
export const preventionHygieneMeasurementEvidence = pgTable("prevention_hygiene_measurement_evidence", {
  id:                text("id").primaryKey(),
  measurementId:     text("measurement_id").notNull(),
  fileName:          text("file_name").notNull(),
  storagePath:       text("storage_path").notNull().unique(),
  mimeType:          text("mime_type").notNull(),
  fileSizeBytes:     integer("file_size_bytes").notNull(),
  sha256:            text("sha256").notNull(),
  state:             text("state").notNull().default("active"),
  uploadedByUserId:  text("uploaded_by_user_id"),
  uploadedAt:        timestamp("uploaded_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  annulledByUserId:  text("annulled_by_user_id"),
  annulledAt:        timestamp("annulled_at", { withTimezone: true, mode: "string" }),
  annulledReason:    text("annulled_reason"),
}, (table) => [
  /* `cascade` y no `restrict`, a diferencia de las casillas: la medición ya
   * cuelga del grupo de exposición con `cascade`, así que borrar el grupo tiene
   * que poder arrastrar la cadena completa. Una evidencia que sobreviviera a su
   * medición no tendría a qué referirse. */
  foreignKey({ columns: [table.measurementId], foreignColumns: [preventionExposureMeasurements.id], name: "hygiene_measurement_evidence_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.uploadedByUserId], foreignColumns: [users.id], name: "hygiene_measurement_ev_uploader_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.annulledByUserId], foreignColumns: [users.id], name: "hygiene_measurement_ev_annuller_fk" }).onDelete("restrict"),
  index("prevention_hygiene_measurement_evidence_idx").on(table.measurementId, table.state, table.uploadedAt),
  check("prevention_hygiene_meas_ev_name_check", sql`length(${table.fileName}) BETWEEN 1 AND 255`),
  check("prevention_hygiene_meas_ev_size_check", sql`${table.fileSizeBytes} > 0`),
  check("prevention_hygiene_meas_ev_sha_check", sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
  check("prevention_hygiene_meas_ev_state_check", sql`${table.state} IN ('active', 'replaced', 'annulled')`),
  check("prevention_hygiene_meas_ev_annul_check", sql`(${table.state} IN ('active', 'replaced') AND ${table.annulledAt} IS NULL AND ${table.annulledByUserId} IS NULL AND ${table.annulledReason} IS NULL) OR (${table.state} = 'annulled' AND ${table.annulledAt} IS NOT NULL AND ${table.annulledByUserId} IS NOT NULL AND length(${table.annulledReason}) >= 5)`),
])

/* ── Casillas del programa: N°45 ──────────────────────────────────────────
 * Lo que el PDTP espera de la higiene cuantitativa: una evaluación por faena y
 * año («Evaluación cuantitativas por mutual», febrero semana 2). Se pre-genera
 * al activar la faena junto a las demás casillas del programa
 * (`ensurePreventionProgramSlotsForWorksiteTx`), por el mismo motivo que los
 * simulacros: sin una fila que exista antes de que pase nada, "no se hizo" es
 * indistinguible de "nadie lo cargó".
 *
 * La casilla NO es la medición. `measurementId` apunta a la que la cumplió —la
 * primera del año en la faena— y es nullable porque la casilla puede quedar sin
 * hacerse o declararse no aplicable. Las mediciones siguientes del año existen
 * sin casilla y se acreditan por su propia fecha, igual que un simulacro
 * extraordinario.
 */
export const preventionHygieneMeasurementSlots = pgTable("prevention_hygiene_measurement_slots", {
  id:                    text("id").primaryKey(),
  worksiteId:            text("worksite_id").notNull(),
  year:                  integer("year").notNull(),
  slotKey:               text("slot_key").notNull(),
  scheduledMonth:        integer("scheduled_month").notNull(),
  scheduledWeek:         integer("scheduled_week").notNull(),
  status:                text("status").notNull().default("pending"),
  measurementId:         text("measurement_id"),
  completedAt:           timestamp("completed_at", { withTimezone: true, mode: "string" }),
  completedByUserId:     text("completed_by_user_id"),
  notApplicableAt:       timestamp("not_applicable_at", { withTimezone: true, mode: "string" }),
  notApplicableByUserId: text("not_applicable_by_user_id"),
  notApplicableReason:   text("not_applicable_reason"),
  observation:           text("observation"),
  version:               integer("version").notNull().default(1),
  createdAt:             timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:             timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.worksiteId], foreignColumns: [worksites.id], name: "hygiene_meas_slot_worksite_fk" }).onDelete("restrict"),
  /* `restrict` y no `set null`, igual que la casilla de simulacro: con `set
   * null`, borrar la medición dejaría la casilla cumplida apuntando a nada y el
   * CHECK de consistencia rechazaría el borrado con un error de driver. Hoy
   * ninguna vía de la aplicación borra mediciones: es un registro de
   * fiscalización. */
  foreignKey({ columns: [table.measurementId], foreignColumns: [preventionExposureMeasurements.id], name: "hygiene_meas_slot_measurement_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.completedByUserId], foreignColumns: [users.id], name: "hygiene_meas_slot_completer_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.notApplicableByUserId], foreignColumns: [users.id], name: "hygiene_meas_slot_na_actor_fk" }).onDelete("restrict"),
  uniqueIndex("prevention_hygiene_measurement_slot_unique").on(table.worksiteId, table.year, table.slotKey),
  index("prevention_hygiene_measurement_slot_period_idx").on(table.worksiteId, table.year, table.status),
  check("prevention_hygiene_measurement_slot_year_check", sql`${table.year} BETWEEN 2020 AND 2100`),
  check("prevention_hygiene_measurement_slot_status_check", sql`${table.status} IN ('pending', 'completed', 'not_completed', 'not_applicable')`),
  check("prevention_hygiene_measurement_slot_period_check", sql`${table.scheduledMonth} BETWEEN 1 AND 12 AND ${table.scheduledWeek} BETWEEN 1 AND 4`),
  // Una casilla hecha sin la medición que la cumple sería una marca sin hecho.
  check("prevention_hygiene_measurement_slot_done_check", sql`(${table.status} = 'completed' AND ${table.measurementId} IS NOT NULL AND ${table.completedAt} IS NOT NULL AND ${table.completedByUserId} IS NOT NULL) OR (${table.status} <> 'completed' AND ${table.completedAt} IS NULL AND ${table.completedByUserId} IS NULL)`),
  check("prevention_hygiene_measurement_slot_na_check", sql`(${table.status} = 'not_applicable' AND ${table.notApplicableAt} IS NOT NULL AND ${table.notApplicableByUserId} IS NOT NULL AND length(trim(COALESCE(${table.notApplicableReason}, ''))) >= 10) OR (${table.status} <> 'not_applicable' AND ${table.notApplicableAt} IS NULL AND ${table.notApplicableByUserId} IS NULL AND ${table.notApplicableReason} IS NULL)`),
  check("prevention_hygiene_measurement_slot_version_check", sql`${table.version} >= 1`),
])

export const preventionExposureMeasurementsRelations = relations(preventionExposureMeasurements, ({ one, many }) => ({
  group: one(preventionExposureGroups, { fields: [preventionExposureMeasurements.groupId], references: [preventionExposureGroups.id] }),
  evidence: many(preventionHygieneMeasurementEvidence),
}))

export const preventionHygieneMeasurementSlotsRelations = relations(preventionHygieneMeasurementSlots, ({ one }) => ({
  worksite: one(worksites, { fields: [preventionHygieneMeasurementSlots.worksiteId], references: [worksites.id] }),
  measurement: one(preventionExposureMeasurements, {
    fields: [preventionHygieneMeasurementSlots.measurementId],
    references: [preventionExposureMeasurements.id],
  }),
}))

export const preventionHygieneMeasurementEvidenceRelations = relations(preventionHygieneMeasurementEvidence, ({ one }) => ({
  measurement: one(preventionExposureMeasurements, {
    fields: [preventionHygieneMeasurementEvidence.measurementId],
    references: [preventionExposureMeasurements.id],
  }),
}))

export const preventionSurveillanceProgramsRelations = relations(preventionSurveillancePrograms, ({ one, many }) => ({
  agent: one(preventionExposureAgents, { fields: [preventionSurveillancePrograms.agentId], references: [preventionExposureAgents.id] }),
  worksite: one(worksites, { fields: [preventionSurveillancePrograms.worksiteId], references: [worksites.id] }),
  enrollments: many(preventionSurveillanceEnrollments),
}))

export const preventionSurveillanceEnrollmentsRelations = relations(preventionSurveillanceEnrollments, ({ one }) => ({
  program: one(preventionSurveillancePrograms, { fields: [preventionSurveillanceEnrollments.programId], references: [preventionSurveillancePrograms.id] }),
  worker: one(workers, { fields: [preventionSurveillanceEnrollments.workerId], references: [workers.id] }),
  healthRecord: one(preventionHealthRecords, { fields: [preventionSurveillanceEnrollments.healthRecordId], references: [preventionHealthRecords.id] }),
}))

export type PreventionExposureAgent = typeof preventionExposureAgents.$inferSelect
export type PreventionExposureGroup = typeof preventionExposureGroups.$inferSelect
export type PreventionExposureMeasurement = typeof preventionExposureMeasurements.$inferSelect
export type PreventionSurveillanceProgram = typeof preventionSurveillancePrograms.$inferSelect
export type PreventionSurveillanceEnrollment = typeof preventionSurveillanceEnrollments.$inferSelect
export type PreventionProtocolApplicability = typeof preventionProtocolApplicabilities.$inferSelect
export type PreventionHygieneMeasurementEvidence = typeof preventionHygieneMeasurementEvidence.$inferSelect
export type PreventionHygieneMeasurementSlot = typeof preventionHygieneMeasurementSlots.$inferSelect
