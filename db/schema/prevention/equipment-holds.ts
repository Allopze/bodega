import { sql } from "drizzle-orm"
import { check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { fuelVehicles } from "../fuel-vehicles"
import { users } from "../users"
import { worksites } from "../worksites"

/* ── «No operar» de un equipo (Tanda 3, CTL-02/CTL-03) ─────────────────────
 * Una falla vital del chequeo preuso, o un riesgo grave e inminente, deja el
 * equipo en «No operar» hasta que alguien lo libere con firma. Es un paro
 * PREVENTIVO, aparte del estado operacional de la flota: ese sale de la OT y su
 * CHECK no se toca. Tampoco cambia la faena del equipo (`fuel_vehicles.worksite_id`
 * sólo cambia por traslado).
 *
 * La firma de quien libera va en `prevention_signatures` con
 * `subject_type = 'equipment_release'` y `subject_id` = id del paro.
 */
export const preventionEquipmentHolds = pgTable("prevention_equipment_holds", {
  id:             text("id").primaryKey(),
  vehicleId:      text("vehicle_id").notNull().references(() => fuelVehicles.id, { onDelete: "restrict" }),
  /** Faena donde se detectó (copia del momento): el aviso va a su jefatura. */
  worksiteId:     text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  /** `inspection_finding` (chequeo preuso o inspección) | `imminent_risk` | `manual`. */
  source:         text("source").notNull(),
  /** Id del hallazgo, de la inspección o del evento de riesgo grave e inminente que lo originó. */
  sourceRef:      text("source_ref"),
  reason:         text("reason").notNull(),
  heldAt:         timestamp("held_at", { withTimezone: true, mode: "string" }).notNull(),
  heldByUserId:   text("held_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  releasedAt:     timestamp("released_at", { withTimezone: true, mode: "string" }),
  releasedByUserId: text("released_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  releaseNote:    text("release_note"),
  createdAt:      timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  // Un solo paro abierto por equipo: el segundo hallazgo se suma al mismo paro.
  uniqueIndex("prevention_equipment_holds_open_unique").on(table.vehicleId).where(sql`${table.releasedAt} IS NULL`),
  index("prevention_equipment_holds_worksite_idx").on(table.worksiteId, table.heldAt),
  check("prevention_equipment_holds_source_valid", sql`${table.source} IN ('inspection_finding', 'imminent_risk', 'manual')`),
  check("prevention_equipment_holds_reason_valid", sql`length(trim(${table.reason})) >= 5`),
  check("prevention_equipment_holds_release_consistent", sql`(${table.releasedAt} IS NULL AND ${table.releasedByUserId} IS NULL) OR (${table.releasedAt} IS NOT NULL AND ${table.releasedByUserId} IS NOT NULL AND length(trim(coalesce(${table.releaseNote}, ''))) >= 5)`),
])

export type PreventionEquipmentHold = typeof preventionEquipmentHolds.$inferSelect
