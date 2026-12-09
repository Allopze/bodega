import { sql } from "drizzle-orm"
import { check, foreignKey, index, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { users } from "../users"
import { workerPositions } from "../worker-positions"
import { workers } from "../worksites"
import { preventionExposureAgents, preventionExposureGroups } from "./hygiene"
import { preventionIncidents } from "./incidents"
import { preventionRiskEntries } from "./risk-legal"

/* ── Salud ocupacional (Tanda 3, RIE-18/RIE-19/INC-07) ─────────────────────
 * Archivo aparte para no cruzar imports entre `hygiene.ts` e `incidents.ts`.
 */

/**
 * Datos de la DIEP de un incidente que es una enfermedad profesional
 * sospechada (`event_type = 'suspected_occupational_disease'`): agente,
 * puesto, inicio de síntomas y exposición. Una fila por incidente.
 */
export const preventionIncidentDiep = pgTable("prevention_incident_diep", {
  incidentId:        text("incident_id").primaryKey().references(() => preventionIncidents.id, { onDelete: "cascade" }),
  causalAgent:       text("causal_agent").notNull(),
  exposureAgentId:   text("exposure_agent_id"),
  exposureGroupId:   text("exposure_group_id"),
  workerPositionId:  text("worker_position_id"),
  /** Cargo tal como estaba al declarar: el puesto puede cambiar después. */
  positionSnapshot:  text("position_snapshot"),
  symptomsStartedOn: text("symptoms_started_on"),
  exposureYears:     numeric("exposure_years", { precision: 5, scale: 1, mode: "number" }),
  riskEntryId:       text("risk_entry_id"),
  notes:             text("notes"),
  updatedByUserId:   text("updated_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:         timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:         timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.exposureAgentId], foreignColumns: [preventionExposureAgents.id], name: "incident_diep_exposure_agent_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.exposureGroupId], foreignColumns: [preventionExposureGroups.id], name: "incident_diep_exposure_group_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.workerPositionId], foreignColumns: [workerPositions.id], name: "incident_diep_worker_position_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.riskEntryId], foreignColumns: [preventionRiskEntries.id], name: "incident_diep_risk_entry_id_fk" }).onDelete("set null"),
  check("prevention_incident_diep_agent_valid", sql`length(trim(${table.causalAgent})) >= 3`),
  check("prevention_incident_diep_exposure_years_valid", sql`${table.exposureYears} IS NULL OR ${table.exposureYears} >= 0`),
])

/**
 * Solicitud al organismo administrador: evaluación ambiental o de puesto,
 * calificación de una enfermedad o ingreso a vigilancia. Sus prescripciones son
 * obligatorias (art. 70 DS 44); acá se sigue qué se pidió y qué respondió.
 */
export const preventionAdminOrgRequests = pgTable("prevention_admin_org_requests", {
  id:              text("id").primaryKey(),
  workerId:        text("worker_id").references(() => workers.id, { onDelete: "restrict" }),
  exposureGroupId: text("exposure_group_id"),
  incidentId:      text("incident_id"),
  kind:            text("kind").notNull(),
  requestedOn:     text("requested_on").notNull(),
  folio:           text("folio"),
  /** `enviada` | `en_curso` | `respondida` | `cerrada`. */
  status:          text("status").notNull().default("enviada"),
  response:        text("response"),
  respondedOn:     text("responded_on"),
  evidencePath:    text("evidence_path"),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.exposureGroupId], foreignColumns: [preventionExposureGroups.id], name: "admin_org_req_exposure_group_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.incidentId], foreignColumns: [preventionIncidents.id], name: "admin_org_req_incident_id_fk" }).onDelete("set null"),
  index("prevention_admin_org_requests_status_idx").on(table.status, table.requestedOn),
  check("prevention_admin_org_requests_kind_valid", sql`${table.kind} IN ('evaluacion_ambiental', 'evaluacion_puesto', 'calificacion_enfermedad', 'ingreso_vigilancia', 'otro')`),
  check("prevention_admin_org_requests_status_valid", sql`${table.status} IN ('enviada', 'en_curso', 'respondida', 'cerrada')`),
  check("prevention_admin_org_requests_subject_present", sql`${table.workerId} IS NOT NULL OR ${table.exposureGroupId} IS NOT NULL`),
  check("prevention_admin_org_requests_response_consistent", sql`${table.status} NOT IN ('respondida', 'cerrada') OR ${table.respondedOn} IS NOT NULL`),
])

/**
 * Traslado de puesto por enfermedad profesional (art. 69 DS 44, «Verificar» el
 * alcance exacto en la interfaz): de qué puesto a cuál, cuándo y por qué.
 */
export const preventionPositionTransfers = pgTable("prevention_position_transfers", {
  id:               text("id").primaryKey(),
  workerId:         text("worker_id").notNull().references(() => workers.id, { onDelete: "restrict" }),
  fromPositionId:   text("from_position_id"),
  toPositionId:     text("to_position_id"),
  fromPositionLabel: text("from_position_label").notNull(),
  toPositionLabel:  text("to_position_label").notNull(),
  transferredOn:    text("transferred_on").notNull(),
  reason:           text("reason").notNull(),
  incidentId:       text("incident_id"),
  adminOrgRequestId: text("admin_org_request_id"),
  createdByUserId:  text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:        timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.fromPositionId], foreignColumns: [workerPositions.id], name: "position_transfer_from_position_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.toPositionId], foreignColumns: [workerPositions.id], name: "position_transfer_to_position_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.incidentId], foreignColumns: [preventionIncidents.id], name: "position_transfer_incident_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.adminOrgRequestId], foreignColumns: [preventionAdminOrgRequests.id], name: "position_transfer_admin_org_request_id_fk" }).onDelete("set null"),
  index("prevention_position_transfers_worker_idx").on(table.workerId, table.transferredOn),
  uniqueIndex("prevention_position_transfers_worker_day_unique").on(table.workerId, table.transferredOn),
  check("prevention_position_transfers_reason_valid", sql`length(trim(${table.reason})) >= 10`),
])

export type PreventionIncidentDiep = typeof preventionIncidentDiep.$inferSelect
export type PreventionAdminOrgRequest = typeof preventionAdminOrgRequests.$inferSelect
export type PreventionPositionTransfer = typeof preventionPositionTransfers.$inferSelect
