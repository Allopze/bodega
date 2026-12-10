import { sql } from "drizzle-orm"
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { users } from "../users"
import { worksites } from "../worksites"
import { preventionCommitteeMeetings } from "./cphs"
import { preventionCapaActions } from "./capa"
import { pdtpActivities, pdtpPrograms } from "./pdtp"
import { sstDocuments } from "./library"

export const preventionRiskMethodologies = pgTable("prevention_risk_methodologies", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  versionLabel: text("version_label").notNull(),
  kind: text("kind").notNull(),
  authoritySource: text("authority_source").notNull(),
  configuration: jsonb("configuration").notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_methodologies_code_version_unique").on(table.code, table.versionLabel),
  check("prevention_risk_methodologies_kind_valid", sql`${table.kind} IN ('primary', 'special')`),
])

/* ── Catálogo de factores de riesgo (RE-04) ─────────────────────────────── */
export const preventionRiskFactors = pgTable("prevention_risk_factors", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_factors_code_unique").on(table.code),
  uniqueIndex("prevention_risk_factors_name_unique").on(table.name),
])

/* ── Diccionario: lugar de trabajo específico ───────────────────────────── */
export const preventionRiskLocations = pgTable("prevention_risk_locations", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_locations_scope_name_unique").on(table.worksiteId, table.normalizedName),
])

export const preventionRiskProcesses = pgTable("prevention_risk_processes", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  /* Clave de igualdad del diccionario de actividades (lib/prevention/miper/names).
   * Nula en filas de la metodología anterior: esas no participan del
   * autocompletado y no chocan con el índice. */
  normalizedName: text("normalized_name"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_processes_scope_code_unique").on(table.worksiteId, table.code),
  uniqueIndex("prevention_risk_processes_scope_name_unique").on(table.worksiteId, table.normalizedName),
  index("prevention_risk_processes_scope_active_idx").on(table.worksiteId, table.isActive),
])

export const preventionRiskTasks = pgTable("prevention_risk_tasks", {
  id: text("id").primaryKey(),
  /* Nulo en el modelo RE-04: tarea y puesto cuelgan de la faena, no uno del otro
   * (en el RE-04 real la misma tarea aparece con varios puestos). */
  processId: text("process_id").references(() => preventionRiskProcesses.id, { onDelete: "cascade" }),
  worksiteId: text("worksite_id").references(() => worksites.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name"),
  isRoutine: boolean("is_routine").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_tasks_process_code_unique").on(table.processId, table.code),
  uniqueIndex("prevention_risk_tasks_scope_name_unique").on(table.worksiteId, table.normalizedName),
])

export const preventionRiskPositions = pgTable("prevention_risk_positions", {
  id: text("id").primaryKey(),
  taskId: text("task_id").references(() => preventionRiskTasks.id, { onDelete: "cascade" }),
  worksiteId: text("worksite_id").references(() => worksites.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name"),
  workerPositionKey: text("worker_position_key"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_positions_task_code_unique").on(table.taskId, table.code),
  uniqueIndex("prevention_risk_positions_scope_name_unique").on(table.worksiteId, table.normalizedName),
])

export const preventionRiskMatrices = pgTable("prevention_risk_matrices", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  matrixVersion: integer("matrix_version").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("draft"),
  /* Revisión en curso (§6 del spec). `status` es el ciclo de vida y aquí
   * `published` significa VIGENTE; se conserva el valor para que los
   * consumidores que filtran `status = 'published'` sigan funcionando. */
  reviewState: text("review_state").notNull().default("none"),
  period: integer("period"),
  /** Matriz creada con la metodología anterior (inherente/residual): sólo lectura. */
  isLegacy: boolean("is_legacy").notNull().default(false),
  methodologyId: text("methodology_id").notNull().references(() => preventionRiskMethodologies.id, { onDelete: "restrict" }),
  methodologySnapshot: jsonb("methodology_snapshot").notNull(),
  revisionReason: text("revision_reason").notNull(),
  participationSummary: text("participation_summary").notNull(),
  /* Sesión del comité paritario donde se revisó esta matriz. `participation_summary`
   * es texto libre y sirve para describir; esto la vuelve verificable, que es lo
   * que exige la certificación Mutual para acreditar participación del CPHS. */
  committeeMeetingId: text("committee_meeting_id").references(() => preventionCommitteeMeetings.id, { onDelete: "set null" }),
  consultationEvidenceReference: text("consultation_evidence_reference").notNull(),
  effectiveFrom: text("effective_from"),
  reviewDueAt: text("review_due_at"),
  // Un lote de importación genera a lo más una matriz (unique parcial más
  // abajo). Sin FK ni unique, dos activaciones concurrentes podían dejar dos
  // matrices apuntando al mismo lote, cada una con parte de las filas.
  sourceImportBatchId: text("source_import_batch_id").references((): AnyPgColumn => preventionRiskImportBatches.id, { onDelete: "restrict" }),
  // Auto-FK con `restrict`, mismo criterio que `supersedesRequirementId`: la
  // cadena de supersesión es la evidencia de qué matriz reemplazó a cuál
  // (DS 44 art. 62) y no puede quedar apuntando a un id inexistente.
  supersedesMatrixId: text("supersedes_matrix_id").references((): AnyPgColumn => preventionRiskMatrices.id, { onDelete: "restrict" }),
  publishedHashSha256: text("published_hash_sha256"),
  // ── Encabezado RE-04 (prellenado desde faena y empresa; editable) ──
  iperCode: text("iper_code"),
  elaboratedOn: text("elaborated_on"),
  updatedOn: text("updated_on"),
  companyName: text("company_name"),
  companyRut: text("company_rut"),
  companyAddress: text("company_address"),
  companyCommune: text("company_commune"),
  economicActivity: text("economic_activity"),
  adherentNumber: text("adherent_number"),
  worksiteName: text("worksite_name"),
  /* Representante de CHOME en la faena (Administrador de contrato). NO el
   * representante legal corporativo: ver spec §4.8. */
  siteRepresentativeUserId: text("site_representative_user_id").references(() => users.id),
  siteRepresentativeName: text("site_representative_name"),
  headcountTotal: integer("headcount_total"),
  headcountMale: integer("headcount_male"),
  headcountFemale: integer("headcount_female"),
  headcountOther: integer("headcount_other"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id),
  reviewedByUserId: text("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  approvedByUserId: text("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true, mode: "string" }),
  publishedByUserId: text("published_by_user_id").references(() => users.id),
  publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_matrices_scope_version_unique").on(table.worksiteId, table.matrixVersion),
  index("prevention_risk_matrices_scope_status_idx").on(table.worksiteId, table.status),
  uniqueIndex("prevention_risk_matrices_one_published_scope_unique").on(table.worksiteId).where(sql`${table.status} = 'published'`),
  // Un lote de importación genera a lo más una matriz: es el invariante que
  // `activateRiskImportBatch` comprobaba sólo en aplicación.
  uniqueIndex("prevention_risk_matrices_source_batch_unique").on(table.sourceImportBatchId).where(sql`${table.sourceImportBatchId} IS NOT NULL`),
  // Un MIPER no reemplazado por (faena, período): el período nuevo copia al
  // vigente y lo reemplaza al aprobarse (§3 del spec).
  uniqueIndex("prevention_risk_matrices_scope_period_open_unique").on(table.worksiteId, table.period)
    .where(sql`${table.status} <> 'superseded' AND ${table.period} IS NOT NULL`),
  check("prevention_risk_matrices_status_valid", sql`${table.status} IN ('draft', 'published', 'superseded')`),
  check("prevention_risk_matrices_version_positive", sql`${table.matrixVersion} > 0 AND ${table.version} > 0`),
  check("prevention_risk_matrices_publish_evidence", sql`${table.status} NOT IN ('published', 'superseded') OR (${table.reviewedByUserId} IS NOT NULL AND ${table.approvedByUserId} IS NOT NULL)`),
  check("prevention_risk_matrices_superseded_idle", sql`${table.status} <> 'superseded' OR ${table.reviewState} = 'none'`),
  check("prevention_risk_matrices_review_state_valid", sql`${table.reviewState} IN ('none', 'in_review', 'observed', 'pending_approval')`),
  check("prevention_risk_matrices_dates_order", sql`${table.elaboratedOn} IS NULL OR ${table.updatedOn} IS NULL OR ${table.updatedOn} >= ${table.elaboratedOn}`),
  check("prevention_risk_matrices_headcount_sum", sql`${table.headcountTotal} IS NULL OR ${table.headcountMale} IS NULL OR ${table.headcountFemale} IS NULL OR ${table.headcountOther} IS NULL OR ${table.headcountMale} + ${table.headcountFemale} + ${table.headcountOther} = ${table.headcountTotal}`),
  check("prevention_risk_matrices_headcount_non_negative", sql`coalesce(${table.headcountTotal}, 0) >= 0 AND coalesce(${table.headcountMale}, 0) >= 0 AND coalesce(${table.headcountFemale}, 0) >= 0 AND coalesce(${table.headcountOther}, 0) >= 0`),
  check("prevention_risk_matrices_period_valid", sql`${table.period} IS NULL OR ${table.period} BETWEEN 2000 AND 2100`),
])

export const preventionRiskEntries = pgTable("prevention_risk_entries", {
  id: text("id").primaryKey(),
  matrixId: text("matrix_id").notNull().references(() => preventionRiskMatrices.id, { onDelete: "cascade" }),
  /** N° visible del RE-04. Orden, no identidad: sin índice único (se renumera al insertar/borrar). */
  rowNumber: integer("row_number"),
  // Nulos mientras la fila se completa en la grilla.
  processId: text("process_id").references(() => preventionRiskProcesses.id, { onDelete: "restrict" }),
  taskId: text("task_id").references(() => preventionRiskTasks.id, { onDelete: "restrict" }),
  positionId: text("position_id").references(() => preventionRiskPositions.id, { onDelete: "restrict" }),
  locationId: text("location_id").references(() => preventionRiskLocations.id, { onDelete: "restrict" }),
  hazardCode: text("hazard_code").notNull(),
  hazard: text("hazard"),
  riskFactorId: text("risk_factor_id").references(() => preventionRiskFactors.id, { onDelete: "restrict" }),
  isRoutine: boolean("is_routine"),
  risk: text("risk"),
  probableDamage: text("probable_damage"),
  exposedFemale: integer("exposed_female").notNull().default(0),
  exposedMale: integer("exposed_male").notNull().default(0),
  exposedOther: integer("exposed_other").notNull().default(0),
  probability: integer("probability"),
  consequence: integer("consequence"),
  /* MR y clasificación RE-04 (lib/prevention/miper/methodology.ts#classify).
   * Generadas: ningún camino —UI, seed, script— puede guardar una clasificación
   * incoherente con P×C. */
  magnitude: integer("magnitude").generatedAlwaysAs(sql`"probability" * "consequence"`),
  classification: text("classification").generatedAlwaysAs(sql`CASE WHEN "probability" IS NULL OR "consequence" IS NULL THEN NULL WHEN "probability" * "consequence" <= 2 THEN 'tolerable' WHEN "probability" * "consequence" = 4 THEN 'moderate' WHEN "probability" * "consequence" = 8 THEN 'important' ELSE 'intolerable' END`),
  controlledStatus: text("controlled_status"),
  // ── Metodología anterior (filas legacy). Nulas en el modelo RE-04; se eliminan
  //    en una migración posterior, cuando no quede ninguna fila legacy. ──
  riskFactor: text("risk_factor"),
  expectedEventOrDamage: text("expected_event_or_damage"),
  exposedPeopleDescription: text("exposed_people_description"),
  exposedPeopleCount: integer("exposed_people_count"),
  genderConsiderations: text("gender_considerations"),
  sensitiveWorkerConsiderations: text("sensitive_worker_considerations"),
  /** RIE-05 (Tanda 2): grupos especialmente sensibles expuestos y la medida diferenciada para ellos. */
  sensitiveGroups: text("sensitive_groups").array().notNull().default(sql`'{}'::text[]`),
  differentiatedMeasure: text("differentiated_measure"),
  /** RIE-05: código del riesgo según la guía del ISP (Res. Ex. E668/2025) y su tipo. */
  ispRiskCode: text("isp_risk_code"),
  riskKind: text("risk_kind"),
  specialMethodologyReference: text("special_methodology_reference"),
  inherentDimensions: jsonb("inherent_dimensions"),
  inherentScore: numeric("inherent_score", { precision: 12, scale: 4, mode: "number" }),
  inherentLevel: text("inherent_level"),
  residualDimensions: jsonb("residual_dimensions"),
  residualScore: numeric("residual_score", { precision: 12, scale: 4, mode: "number" }),
  residualLevel: text("residual_level"),
  isCritical: boolean("is_critical").notNull().default(false),
  responsibleUserId: text("responsible_user_id").references(() => users.id),
  responsibleSnapshot: text("responsible_snapshot"),
  evidenceReference: text("evidence_reference"),
  sourceRowNumber: integer("source_row_number"),
  sourceOriginal: jsonb("source_original"),
  sourceNormalized: jsonb("source_normalized"),
  normalizationDecision: text("normalization_decision"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_risk_entries_matrix_row_idx").on(table.matrixId, table.rowNumber),
  index("prevention_risk_entries_matrix_level_idx").on(table.matrixId, table.residualLevel),
  /* MIPER-01: el nivel era texto libre al escribir y un enum inglés al leer, así
   * que convivían "Alto", "critico", "moderate" y "high" en la misma columna y la
   * UI pintaba en gris todo lo que no fuera inglés. La fuente de verdad es
   * lib/prevention/risk-levels (`RISK_LEVELS`); esto la vuelve exigible también
   * para lo que entra por seeds y scripts, que no pasan por Zod. Ahora la columna
   * es nula en las filas RE-04, de modo que el CHECK admite el nulo. */
  check("prevention_risk_entries_inherent_level_valid", sql`${table.inherentLevel} IN ('low', 'medium', 'high', 'critical') OR ${table.inherentLevel} IS NULL`),
  check("prevention_risk_entries_residual_level_valid", sql`${table.residualLevel} IN ('low', 'medium', 'high', 'critical') OR ${table.residualLevel} IS NULL`),
  check("prevention_risk_entries_exposed_count_valid", sql`${table.exposedPeopleCount} IS NULL OR ${table.exposedPeopleCount} >= 0`),
  check("prevention_risk_entries_version_positive", sql`${table.version} > 0`),
  check("prevention_risk_entries_probability_valid", sql`${table.probability} IS NULL OR ${table.probability} IN (1, 2, 4)`),
  check("prevention_risk_entries_consequence_valid", sql`${table.consequence} IS NULL OR ${table.consequence} IN (1, 2, 4)`),
  check("prevention_risk_entries_controlled_valid", sql`${table.controlledStatus} IS NULL OR ${table.controlledStatus} IN ('yes', 'partial', 'no')`),
  check("prevention_risk_entries_exposed_non_negative", sql`${table.exposedFemale} >= 0 AND ${table.exposedMale} >= 0 AND ${table.exposedOther} >= 0`),
  check("prevention_risk_entries_row_number_positive", sql`${table.rowNumber} IS NULL OR ${table.rowNumber} >= 1`),
  check("prevention_risk_entries_risk_kind_valid", sql`${table.riskKind} IS NULL OR ${table.riskKind} IN ('seguridad', 'higienico', 'emergencia', 'psicosocial')`),
])

/* ── Mapa de riesgos espacial ─────────────────────────────────────────────
 * Plano de planta por faena con marcadores ubicados sobre la imagen (no una
 * matriz tabular ni un heatmap): requisito Oro de la certificación Mutual.
 * No hay librería de mapas en el repo; el marcador se guarda como porcentaje
 * de la imagen (0-100), y el overlay se dibuja con CSS puro en el cliente.
 */
export const preventionRiskMapLayouts = pgTable("prevention_risk_map_layouts", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  imagePath: text("image_path").notNull(),
  imageMimeType: text("image_mime_type").notNull(),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  /**
   * RIE-10/RIE-11 (Tanda 3): versión sellada de la MIPER sobre la que se armó
   * el mapa. Sin FK para no cruzar imports con `miper.ts`; las versiones son
   * inmutables (trigger) y nunca se borran. Nula en los mapas anteriores.
   */
  miperVersionId: text("miper_version_id"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_map_layout_active_unique").on(table.worksiteId)
    .where(sql`${table.status} = 'active'`),
  check("prevention_risk_map_layout_status_valid", sql`${table.status} IN ('active', 'archived')`),
  check("prevention_risk_map_layout_version_positive", sql`${table.version} >= 1`),
])

export const preventionRiskMapMarkers = pgTable("prevention_risk_map_markers", {
  id: text("id").primaryKey(),
  layoutId: text("layout_id").notNull().references(() => preventionRiskMapLayouts.id, { onDelete: "cascade" }),
  riskEntryId: text("risk_entry_id").notNull().references(() => preventionRiskEntries.id, { onDelete: "restrict" }),
  xPct: numeric("x_pct", { precision: 5, scale: 2, mode: "number" }).notNull(),
  yPct: numeric("y_pct", { precision: 5, scale: 2, mode: "number" }).notNull(),
  label: text("label"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_risk_map_marker_layout_idx").on(table.layoutId),
  check("prevention_risk_map_marker_x_valid", sql`${table.xPct} BETWEEN 0 AND 100`),
  check("prevention_risk_map_marker_y_valid", sql`${table.yPct} BETWEEN 0 AND 100`),
])

export const preventionRiskControls = pgTable("prevention_risk_controls", {
  id: text("id").primaryKey(),
  riskEntryId: text("risk_entry_id").notNull().references(() => preventionRiskEntries.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  hierarchy: text("hierarchy").notNull(),
  isExisting: boolean("is_existing").notNull().default(false),
  isCritical: boolean("is_critical").notNull().default(false),
  performanceStandard: text("performance_standard"),
  verificationFrequency: text("verification_frequency"),
  responsibleUserId: text("responsible_user_id").references(() => users.id),
  responsibleSnapshot: text("responsible_snapshot"),
  dueDate: text("due_date"),
  status: text("status").notNull().default("proposed"),
  evidenceReference: text("evidence_reference"),
  /** RIE-24: archivo de la última verificación (storage/prevention-evidence/miper/…). */
  verificationEvidencePath: text("verification_evidence_path"),
  lastVerifiedByUserId: text("last_verified_by_user_id").references(() => users.id),
  lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true, mode: "string" }),
  effectivenessStatus: text("effectiveness_status").notNull().default("not_assessed"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_risk_controls_entry_idx").on(table.riskEntryId),
  check("prevention_risk_controls_hierarchy_valid", sql`${table.hierarchy} IN ('elimination', 'substitution', 'engineering', 'administrative', 'ppe')`),
  check("prevention_risk_controls_status_valid", sql`${table.status} IN ('proposed', 'implemented', 'verified', 'ineffective', 'retired')`),
  check("prevention_risk_controls_effectiveness_valid", sql`${table.effectivenessStatus} IN ('not_assessed', 'effective', 'ineffective')`),
  check("prevention_risk_controls_critical_standard", sql`${table.isCritical} = false OR (length(coalesce(${table.performanceStandard}, '')) >= 5 AND length(coalesce(${table.verificationFrequency}, '')) >= 2)`),
])

export const preventionRiskReviewTriggers = pgTable("prevention_risk_review_triggers", {
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  matrixId: text("matrix_id").references(() => preventionRiskMatrices.id, { onDelete: "set null" }),
  triggerType: text("trigger_type").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("pending"),
  assignedToUserId: text("assigned_to_user_id").references(() => users.id),
  dueAt: text("due_at").notNull(),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  resolvedByUserId: text("resolved_by_user_id").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
  resolution: text("resolution"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_risk_review_triggers_scope_status_due_idx").on(table.worksiteId, table.status, table.dueAt),
  check("prevention_risk_review_triggers_type_valid", sql`${table.triggerType} IN ('annual', 'work_change', 'work_accident', 'occupational_disease', 'grave_imminent', 'new_material_process', 'audit_finding', 'critical_control_failure', 'legal_change', 'manual')`),
  check("prevention_risk_review_triggers_status_valid", sql`${table.status} IN ('pending', 'in_progress', 'completed', 'cancelled')`),
])

export const preventionRiskImportBatches = pgTable("prevention_risk_import_batches", {
  id: text("id").primaryKey(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  sourceFileName: text("source_file_name").notNull(),
  sourceFilePath: text("source_file_path").notNull(),
  sourceChecksumSha256: text("source_checksum_sha256").notNull(),
  sourceSizeBytes: integer("source_size_bytes").notNull(),
  sourceSheetName: text("source_sheet_name").notNull(),
  status: text("status").notNull().default("staged"),
  totalRows: integer("total_rows").notNull().default(0),
  readyRows: integer("ready_rows").notNull().default(0),
  reviewRows: integer("review_rows").notNull().default(0),
  activatedMatrixId: text("activated_matrix_id").references(() => preventionRiskMatrices.id, { onDelete: "set null" }),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id),
  approvedByUserId: text("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true, mode: "string" }),
  activatedByUserId: text("activated_by_user_id").references(() => users.id),
  activatedAt: timestamp("activated_at", { withTimezone: true, mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_import_batches_scope_checksum_unique").on(table.worksiteId, table.sourceChecksumSha256),
  check("prevention_risk_import_batches_status_valid", sql`${table.status} IN ('staged', 'reviewed', 'approved', 'activated', 'rejected')`),
  check("prevention_risk_import_batches_size_positive", sql`${table.sourceSizeBytes} > 0`),
])

export const preventionRiskImportRows = pgTable("prevention_risk_import_rows", {
  id: text("id").primaryKey(),
  batchId: text("batch_id").notNull().references(() => preventionRiskImportBatches.id, { onDelete: "cascade" }),
  rowNumber: integer("row_number").notNull(),
  original: jsonb("original").notNull(),
  normalized: jsonb("normalized").notNull(),
  fingerprintSha256: text("fingerprint_sha256").notNull(),
  status: text("status").notNull(),
  issues: jsonb("issues").notNull().default([]),
  resolution: text("resolution"),
  resolvedByUserId: text("resolved_by_user_id").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
  riskEntryId: text("risk_entry_id").references(() => preventionRiskEntries.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_risk_import_rows_batch_row_unique").on(table.batchId, table.rowNumber),
  check("prevention_risk_import_rows_status_valid", sql`${table.status} IN ('ready', 'needs_review', 'duplicate', 'rejected', 'activated')`),
])

export const preventionLegalRequirements = pgTable("prevention_legal_requirements", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  requirementVersion: integer("requirement_version").notNull(),
  sourceType: text("source_type").notNull(),
  authority: text("authority").notNull(),
  sourceTitle: text("source_title").notNull(),
  sourceReference: text("source_reference").notNull(),
  sourceUrl: text("source_url"),
  article: text("article").notNull(),
  requirement: text("requirement").notNull(),
  versionLabel: text("version_label").notNull(),
  validFrom: text("valid_from").notNull(),
  validTo: text("valid_to"),
  topic: text("topic").notNull(),
  chomeRole: text("chome_role").notNull(),
  evidenceRequired: text("evidence_required").notNull(),
  frequency: text("frequency").notNull(),
  status: text("status").notNull().default("draft"),
  /* Registro —no control— de qué requisito reemplazó este al publicarse. El
   * control es la supersesión por código de `transitionLegalRequirement`
   * (LEGAL-02) más el índice parcial de un solo publicado por código; esta
   * columna deja el enlace consultable en la fila.
   *
   * A propósito NO exige el mismo código: el enlace explícito existe para la
   * renumeración normativa, donde el artículo nuevo lleva otro código y es el
   * único modo de retirar el antiguo. `restrict` porque el registro legal es
   * oponible: no se borra un requisito que otro declara haber reemplazado.
   *
   * El nombre que Drizzle le genera a esta FK mide 90 caracteres y Postgres lo
   * guarda truncado a 63 —`prevention_legal_requirements_supersedes_requirement_id_prevent`—
   * emitiendo un NOTICE 42622 al aplicar la migración 0176. No se renombra a
   * propósito: Postgres trunca los identificadores también al LEERLOS, así que
   * un `DROP CONSTRAINT` escrito con el nombre largo encuentra igual la
   * constraint (verificado con ALTER TABLE ... DROP CONSTRAINT + ROLLBACK
   * contra una base real). Renombrarla costaría una migración de puro
   * cosmético sobre una tabla ya desplegada. */
  supersedesRequirementId: text("supersedes_requirement_id").references((): AnyPgColumn => preventionLegalRequirements.id, { onDelete: "restrict" }),
  publishedHashSha256: text("published_hash_sha256"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id),
  reviewedByUserId: text("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
  approvedByUserId: text("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true, mode: "string" }),
  publishedByUserId: text("published_by_user_id").references(() => users.id),
  publishedAt: timestamp("published_at", { withTimezone: true, mode: "string" }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_legal_requirements_code_version_unique").on(table.code, table.requirementVersion),
  index("prevention_legal_requirements_status_topic_idx").on(table.status, table.topic),
  /* Un solo texto vigente por código, igual que la MIPER
   * (`prevention_risk_matrices_one_published_scope_unique`): dos versiones
   * publicadas del mismo artículo son dos obligaciones contradictorias y el
   * registro legal deja de ser oponible. La supersesión automática al publicar
   * (`transitionLegalRequirement`) es lo que evita chocar contra este índice. */
  uniqueIndex("prevention_legal_requirements_one_published_code_unique").on(table.code).where(sql`${table.status} = 'published'`),
  check("prevention_legal_requirements_source_type_valid", sql`${table.sourceType} IN ('legal', 'regulatory', 'contractual', 'standard', 'internal')`),
  check("prevention_legal_requirements_status_valid", sql`${table.status} IN ('draft', 'in_review', 'reviewed', 'approved', 'published', 'superseded')`),
  check("prevention_legal_requirements_publish_evidence", sql`${table.status} NOT IN ('approved', 'published', 'superseded') OR (${table.reviewedByUserId} IS NOT NULL AND ${table.approvedByUserId} IS NOT NULL)`),
])

export const preventionLegalApplicabilities = pgTable("prevention_legal_applicabilities", {
  id: text("id").primaryKey(),
  requirementId: text("requirement_id").notNull().references(() => preventionLegalRequirements.id, { onDelete: "cascade" }),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  processId: text("process_id").references(() => preventionRiskProcesses.id, { onDelete: "set null" }),
  activityReference: text("activity_reference"),
  applicabilityStatus: text("applicability_status").notNull().default("pending"),
  rationale: text("rationale").notNull(),
  responsibleUserId: text("responsible_user_id").references(() => users.id),
  responsibleSnapshot: text("responsible_snapshot").notNull(),
  evidenceReference: text("evidence_reference"),
  evidenceDueAt: text("evidence_due_at"),
  complianceStatus: text("compliance_status").notNull().default("not_assessed"),
  assessedByUserId: text("assessed_by_user_id").references(() => users.id),
  assessedAt: timestamp("assessed_at", { withTimezone: true, mode: "string" }),
  approvedByUserId: text("approved_by_user_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true, mode: "string" }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_legal_applicabilities_requirement_scope_unique").on(table.requirementId, table.worksiteId, table.processId),
  /* LEGAL-04: el índice de arriba no cubre el caso más común. En SQL
   * `NULL != NULL`, así que con proceso nulo —"toda la faena", lo que envía el
   * formulario por defecto— no restringe nada: dos `proposeLegalApplicability`
   * simultáneos leen "no existe" y ambos insertan, y la faena queda con dos
   * pronunciamientos sobre el mismo requisito. Se agrega el índice parcial en
   * vez de `NULLS NOT DISTINCT` (Postgres 15+, y sólo lo expone
   * `unique()`, no `uniqueIndex()`) o de `COALESCE`: es el mismo efecto sin
   * reescribir el índice existente ni depender de la versión del motor.
   * `scripts/migration-preflight.mjs` bloquea el despliegue si la base ya
   * traía duplicados, porque un índice que falla al crearse rompe la migración. */
  uniqueIndex("prevention_legal_applicabilities_requirement_scope_null_process_unique")
    .on(table.requirementId, table.worksiteId)
    .where(sql`${table.processId} IS NULL`),
  index("prevention_legal_applicabilities_scope_status_idx").on(table.worksiteId, table.applicabilityStatus, table.complianceStatus),
  check("prevention_legal_applicabilities_status_valid", sql`${table.applicabilityStatus} IN ('pending', 'proposed_applicable', 'proposed_not_applicable', 'applicable', 'not_applicable')`),
  check("prevention_legal_applicabilities_compliance_valid", sql`${table.complianceStatus} IN ('not_assessed', 'compliant', 'partial', 'noncompliant', 'not_applicable')`),
  check("prevention_legal_applicabilities_non_applicable_evidence", sql`${table.applicabilityStatus} <> 'not_applicable' OR (length(${table.rationale}) >= 10 AND ${table.approvedByUserId} IS NOT NULL)`),
])

export const preventionLegalAssessments = pgTable("prevention_legal_assessments", {
  id: text("id").primaryKey(),
  applicabilityId: text("applicability_id").notNull().references(() => preventionLegalApplicabilities.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  finding: text("finding"),
  evidenceReference: text("evidence_reference"),
  capaActionId: text("capa_action_id").references(() => preventionCapaActions.id, { onDelete: "restrict" }),
  assessedByUserId: text("assessed_by_user_id").notNull().references(() => users.id),
  assessedAt: timestamp("assessed_at", { withTimezone: true, mode: "string" }).notNull(),
  nextAssessmentAt: text("next_assessment_at"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_legal_assessments_applicability_date_idx").on(table.applicabilityId, table.assessedAt),
  check("prevention_legal_assessments_status_valid", sql`${table.status} IN ('compliant', 'partial', 'noncompliant', 'not_applicable')`),
  check("prevention_legal_assessments_gap_capa", sql`${table.status} NOT IN ('partial', 'noncompliant') OR (${table.capaActionId} IS NOT NULL AND length(coalesce(${table.finding}, '')) >= 5)`),
])

export const preventionPdtpSourceLinks = pgTable("prevention_pdtp_source_links", {
  id: text("id").primaryKey(),
  activityId: text("activity_id").notNull().references(() => pdtpActivities.id, { onDelete: "cascade" }),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  sourceVersionSnapshot: text("source_version_snapshot").notNull(),
  justification: text("justification").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id),
  retiredByUserId: text("retired_by_user_id").references(() => users.id),
  retiredAt: timestamp("retired_at", { withTimezone: true, mode: "string" }),
  retirementReason: text("retirement_reason"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("prevention_pdtp_source_links_active_unique").on(table.activityId, table.worksiteId, table.sourceType, table.sourceId).where(sql`${table.isActive} = true`),
  index("prevention_pdtp_source_links_source_idx").on(table.sourceType, table.sourceId),
  // 'incident' se retiró: era inalcanzable desde la aplicación (nunca estuvo en
  // el zod enum) y duplicaba a 'incident_capa', que es el vínculo con sentido —
  // lo que cubre una actividad del programa es la acción correctiva del
  // incidente, no el incidente en sí. Ninguna fila puede tenerlo.
  check("prevention_pdtp_source_links_type_valid", sql`${table.sourceType} IN ('risk_control', 'legal_requirement', 'incident_capa', 'audit', 'contractual_obligation', 'capacitacion', 'inspeccion', 'cphs', 'epp', 'emergencia', 'campana', 'protocolo_minsal', 'cgrd')`),
])

export const preventionPdtpUpdateObligations = pgTable("prevention_pdtp_update_obligations", {
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  worksiteId: text("worksite_id").notNull().references(() => worksites.id, { onDelete: "cascade" }),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  sourceVersionSnapshot: text("source_version_snapshot").notNull(),
  dueAt: text("due_at").notNull(),
  status: text("status").notNull().default("pending"),
  addressedByProgramId: text("addressed_by_program_id").references(() => pdtpPrograms.id, { onDelete: "set null" }),
  addressedByUserId: text("addressed_by_user_id").references(() => users.id),
  addressedAt: timestamp("addressed_at", { withTimezone: true, mode: "string" }),
  resolution: text("resolution"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("prevention_pdtp_update_obligations_scope_status_due_idx").on(table.worksiteId, table.status, table.dueAt),
  check("prevention_pdtp_update_obligations_source_valid", sql`${table.sourceType} IN ('risk_matrix', 'legal_requirement')`),
  check("prevention_pdtp_update_obligations_status_valid", sql`${table.status} IN ('pending', 'addressed', 'overdue', 'waived')`),
])


/**
 * GOB-25 (Tanda 2): riesgos de la MIPER que controla un PTS. La N°43 del PDTP
 * sólo se acredita con un PTS que declare al menos uno.
 */
export const sstDocumentRiskLinks = pgTable("sst_document_risk_links", {
  id:              text("id").primaryKey(),
  documentId:      text("document_id").notNull().references(() => sstDocuments.id, { onDelete: "cascade" }),
  riskEntryId:     text("risk_entry_id").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  // Nombre explícito: el que arma drizzle pasa de 63 caracteres.
  foreignKey({ columns: [table.riskEntryId], foreignColumns: [preventionRiskEntries.id], name: "sst_doc_risk_link_entry_fk" }).onDelete("cascade"),
  uniqueIndex("sst_document_risk_links_unique").on(table.documentId, table.riskEntryId),
  index("sst_document_risk_links_entry_idx").on(table.riskEntryId),
])
