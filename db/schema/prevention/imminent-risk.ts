import { sql } from "drizzle-orm"
import { check, foreignKey, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { users } from "../users"
import { worksites } from "../worksites"
import { preventionCapaActions } from "./capa"
import { preventionCommitteeMeetingSuggestions } from "./cphs"
import { preventionEquipmentHolds } from "./equipment-holds"
import { preventionRiskEntries, preventionRiskReviewTriggers } from "./risk-legal"

/* ── Riesgo grave e inminente (Tanda 3, RIE-15) ────────────────────────────
 * Quien detecta un riesgo grave e inminente interrumpe la labor; la empresa lo
 * comunica y no reanuda hasta controlarlo. Declararlo deja en una sola fila lo
 * que dispara: la revisión de la MIPER (art. 7 DS 44, disparador
 * `grave_imminent`), la acción correctiva y la sugerencia de reunión
 * extraordinaria del CPHS (art. 39 DS 44). La obligación exacta de
 * interrumpir se rotula «Verificar» en la interfaz.
 */
export const preventionImminentRiskEvents = pgTable("prevention_imminent_risk_events", {
  id:                 text("id").primaryKey(),
  worksiteId:         text("worksite_id").notNull().references(() => worksites.id, { onDelete: "restrict" }),
  hazard:             text("hazard").notNull(),
  task:               text("task"),
  location:           text("location"),
  interruptedByUserId: text("interrupted_by_user_id"),
  interruptedByName:  text("interrupted_by_name").notNull(),
  interruptedAt:      timestamp("interrupted_at", { withTimezone: true, mode: "string" }).notNull(),
  /** A quiénes se comunicó y cuándo. */
  committeeNotifiedAt: timestamp("committee_notified_at", { withTimezone: true, mode: "string" }),
  mandanteNotifiedAt: timestamp("mandante_notified_at", { withTimezone: true, mode: "string" }),
  /** Riesgo de la MIPER al que corresponde, si ya está identificado. */
  riskEntryId:        text("risk_entry_id"),
  /** Lo que dispara la declaración. */
  riskTriggerId:      text("risk_trigger_id"),
  capaActionId:       text("capa_action_id"),
  committeeSuggestionId: text("committee_suggestion_id"),
  equipmentHoldId:    text("equipment_hold_id"),
  /** Reanudación: quién la autorizó y con qué control. */
  resumedAt:          timestamp("resumed_at", { withTimezone: true, mode: "string" }),
  resumedByUserId:    text("resumed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  resumeAuthorization: text("resume_authorization"),
  createdByUserId:    text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ columns: [table.interruptedByUserId], foreignColumns: [users.id], name: "imminent_risk_interrupted_by_user_id_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.riskEntryId], foreignColumns: [preventionRiskEntries.id], name: "imminent_risk_risk_entry_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.riskTriggerId], foreignColumns: [preventionRiskReviewTriggers.id], name: "imminent_risk_risk_trigger_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.capaActionId], foreignColumns: [preventionCapaActions.id], name: "imminent_risk_capa_action_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.committeeSuggestionId], foreignColumns: [preventionCommitteeMeetingSuggestions.id], name: "imminent_risk_committee_suggestion_id_fk" }).onDelete("set null"),
  foreignKey({ columns: [table.equipmentHoldId], foreignColumns: [preventionEquipmentHolds.id], name: "imminent_risk_equipment_hold_id_fk" }).onDelete("set null"),
  index("prevention_imminent_risk_events_worksite_idx").on(table.worksiteId, table.interruptedAt),
  check("prevention_imminent_risk_events_hazard_valid", sql`length(trim(${table.hazard})) >= 5`),
  check("prevention_imminent_risk_events_resume_consistent", sql`(${table.resumedAt} IS NULL AND ${table.resumedByUserId} IS NULL) OR (${table.resumedAt} IS NOT NULL AND ${table.resumedByUserId} IS NOT NULL AND length(trim(coalesce(${table.resumeAuthorization}, ''))) >= 10)`),
  check("prevention_imminent_risk_events_resume_after", sql`${table.resumedAt} IS NULL OR ${table.resumedAt} >= ${table.interruptedAt}`),
])

export type PreventionImminentRiskEvent = typeof preventionImminentRiskEvents.$inferSelect
