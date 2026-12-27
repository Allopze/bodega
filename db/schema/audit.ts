import { pgTable, text, integer, boolean, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core"
import { relations, sql } from "drizzle-orm"
import { users } from "./users"
import { worksites } from "./worksites"

/* ── Audit Log ────────────────────────────────────────────────────────────── */
export const auditLog = pgTable("audit_log", {
  id:           text("id").primaryKey(),
  userId:       text("user_id").references(() => users.id),
  userEmail:    text("user_email"),       // denormalized in case user is deleted
  action:       text("action").notNull(), // 'create' | 'update' | 'status_change' | 'delete'
  entityType:   text("entity_type").notNull(),  // 'purchase_request' | 'purchase_order' | etc.
  entityId:     text("entity_id").notNull(),
  entityCode:   text("entity_code"),      // human-readable code (SOL-0001)
  oldState:     text("old_state"),        // JSON of relevant old values
  newState:     text("new_state"),        // JSON of relevant new values
  reason:       text("reason"),           // mandatory for rejections/postponements/cancellations
  /**
   * La faena del hecho, cuando el hecho tiene una.
   *
   * Nace con la consolidación de los historiales por módulo de prevención
   * (2026-09-20): doce de esas tablas llevaban `worksite_id` propio y el alcance
   * por faena se filtra con él. Sin esta columna, la traza migrada perdería el
   * scoping y habría que derivarlo con un JOIN a una entidad que puede estar
   * borrada.
   *
   * `set null` y no `restrict`: la bitácora sobrevive a la faena, igual que
   * sobrevive al usuario —por eso `user_email` está denormalizado—. Una
   * auditoría que impide dar de baja una faena es una auditoría que alguien va
   * a querer borrar.
   */
  worksiteId:   text("worksite_id").references(() => worksites.id, { onDelete: "set null" }),
  ipAddress:    text("ip_address"),
  createdAt:    timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("audit_log_created_at_idx").on(table.createdAt),
  /* `created_at` entra en el índice de entidad: la línea de tiempo de una
   * entidad se lee ordenada, y todas las tablas `*_history` que este log
   * reemplaza lo incluían. Sin él, el orden se resuelve en memoria. */
  index("audit_log_entity_idx").on(table.entityType, table.entityId, table.createdAt),
  index("audit_log_worksite_idx").on(table.worksiteId, table.createdAt),
])

/* ── Status History ───────────────────────────────────────────────────────── */
export const statusHistory = pgTable("status_history", {
  id:           text("id").primaryKey(),
  entityType:   text("entity_type").notNull(),
  entityId:     text("entity_id").notNull(),
  fromStatus:   text("from_status"),
  toStatus:     text("to_status").notNull(),
  changedBy:    text("changed_by").references(() => users.id),
  reason:       text("reason"),
  changedAt:    timestamp("changed_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("status_history_entity_idx").on(table.entityType, table.entityId, table.changedAt),
])

/* ── Attachments ─────────────────────────────────────────────────────────── */
export const attachments = pgTable("attachments", {
  id:           text("id").primaryKey(),
  entityType:   text("entity_type").notNull(),
  entityId:     text("entity_id").notNull(),
  fileName:     text("file_name").notNull(),
  filePath:     text("file_path").notNull(),
  fileSize:     integer("file_size"),
  mimeType:     text("mime_type"),
  uploadedBy:   text("uploaded_by").notNull().references(() => users.id),
  uploadedAt:   timestamp("uploaded_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
})

/* ── Notifications ───────────────────────────────────────────────────────── */
export type NotificationType =
  | "request_submitted"
  | "request_approved"
  | "request_rejected"
  | "oc_created"
  | "oc_sent"
  | "receipt_done"
  // `E2E-001` (auditoría 2026-09-14): la cadena tiene tres puntos donde el saldo
  // se recorta (cierre parcial de OC, rechazo/daño en recepción, diferencia al
  // cotejar una GDI) y ninguno se lo decía al solicitante, que sólo recibía
  // `receipt_done` cuando su ítem llegaba —completo— a oficina o a faena.
  | "request_item_shortfall"
  | "dispatch_done"
  // OC atrasada (2026-12): el proveedor no entregó en la fecha estimada y la
  // orden sigue abierta. Un aviso por OC y por día a quien ve las compras de la
  // faena; ver `lib/services/purchasing-module/oc-overdue.ts`.
  | "purchase_order_overdue"
  | "ppa_stopped"
  | "ppa_pending_review"
  | "ppa_authorized"
  | "ppa_rejected"
  | "feedback_submitted"
  | "feedback_status_updated"
  | "feedback_sla_due_soon"
  | "feedback_sla_overdue"
  | "system_alert"
  | "fuel_statement_due_soon"
  | "fuel_statement_overdue"
  | "fuel_loads_unassigned"
  | "sst_document_expiring"
  | "sst_document_expired"
  // Patrón P3 (auditoría 2026-09-14): tres vencimientos con consecuencia legal
  // que hasta entonces sólo se veían abriendo su pantalla.
  | "fleet_document_due_soon"
  | "fleet_document_overdue"
  // Licencias de conducir (2026-11): vencimiento por tramo, y «sin licencia o
  // clase insuficiente para el cargo» una sola vez por trabajador y cargo.
  | "driver_license_due_soon"
  | "driver_license_overdue"
  | "driver_license_missing"
  | "risk_review_due_soon"
  | "risk_review_overdue"
  | "privacy_request_due_soon"
  | "privacy_request_overdue"
  | "ti_warranty_expiring"
  | "ti_license_renewal"
  | "ti_repair_stuck"
  | "ti_ticket_stale"
  // TIT-001 (auditoría 2026-09-14): la prioridad del ticket TI ahora gobierna
  // un plazo, y el plazo avisa por tramo como ya hacía Soporte.
  | "ti_ticket_sla_due_soon"
  | "ti_ticket_sla_overdue"
  | "ti_ticket_created"
  | "ti_ticket_assigned"
  | "ti_ticket_resolved"
  // TIUX-31: el solicitante se entera cuando TI le devuelve la pelota (espera
  // su respuesta) o le escribe un comentario público.
  | "ti_ticket_waiting_user"
  | "ti_ticket_comment"
  // Cierre mensual del Programa de Trabajo Preventivo por faena (Fase 4, G7):
  // la foto congelada del mes se distribuye a jefatura y responsables por
  // notificación y correo, con enlace al detalle del cierre y su descarga.
  | "pdtp_period_closed"
  | "pdtp_execution_rejected"    // ejecución del programa rechazada → quien la registró (sólo campana)
  // Avisos del flujo MIPER y de su barrido diario (§9.1 del rediseño, F3). El
  // destinatario siempre es una persona con una acción concreta, y cada aviso
  // es deduplicado (por fila, por ronda o por ocurrencia) con el índice único
  // parcial `notifications_user_dedupe_unique` de más abajo.
  | "miper_row_intolerable"      // fila que pasa a Intolerable → prevencionista de la faena + Jefa
  | "miper_review_pending"       // enviado a revisión → siguiente revisor (Jefatura)
  | "miper_review_returned"      // devuelto con observaciones → quien editó
  | "miper_signature_pending"    // aprobado técnicamente → Legal y RRHH
  | "miper_signature_overdue"    // firma pendiente > 5 días hábiles → revisor o firmante
  | "miper_occurrence_overdue"   // ocurrencia vencida por el barrido → responsable + prevencionista
  | "miper_occurrence_not_done"  // ocurrencia «No se hizo» → Jefa
  // Órdenes de trabajo de mantención (2026-11). Destinatarios por permiso y
  // faena; dedupe `mant-ot:<id>:<evento>:<versión>`.
  | "mant_ot_created"            // OT nueva → jefatura de mantención (mant:ot:manage)
  | "mant_ot_assigned"           // asignada → el mecánico
  | "mant_ot_finished"           // salida de taller → quien solicitó + quienes reciben
  | "mant_ot_received"           // recepcionada → quienes dan conformidad en la faena
  | "mant_ot_rejected"           // devuelta a taller → jefatura + el mecánico
  | "mant_ot_closed"             // conformidad → quien solicitó + jefatura
  | "mant_ot_unassigned"         // devuelta a «por asignar» → el mecánico que la tenía
  | "mant_ot_voided"             // anulada → el mecánico asignado + quien la solicitó
  | "mant_ot_parts_received"     // repuestos de la OT completos en faena → mecánico + jefatura (dedupe por recepción)
  // Notas de pedido de repuestos (2026-11-26, ADR mantención 0001). Sin migración: `type` es texto.
  | "mant_np_created"            // NP nueva → quienes la resuelven (mant:np:manage) y quienes la aprueban (mant:np:approve) en la faena
  | "mant_np_rejected"           // línea rechazada → el mecánico que la pidió
  | "mant_np_stock_pending"      // faltó stock al sincronizar un registro → quienes concilian (mant:np:manage)
  | "mant_np_arrived"           // línea de una NP SIN OT llegó a la faena → quien la pidió (dedupe por recepción y nota)
  // Avisos por traspaso (B-AV, 2026-12). Sin migración: `type` es texto. Los emiten los paquetes MEC-*/SRE-*.
  | "mant_record_observed"       // el supervisor observó un registro → el mecánico que lo firmó
  | "mant_record_replied"        // el mecánico respondió la observación → quien observó
  | "mant_record_voided"         // registro anulado → el mecánico que lo firmó
  | "mant_record_void_requested" // la supervisión pide anular un registro → quien anula en la faena (mant_records_void)
  | "mant_np_status"             // la nota de pedido cambió de estado → quien la pidió
  | "mant_sync_rejected"         // la sincronización rechazó un envío del teléfono → el mecánico que lo mandó y quien asigna OT en la faena (ot_manage); dedupe `mant-sync-rejected:<clase>:<envío>`
  | "mant_correction_requested"  // piden corregir un registro, el ingreso de una OT o una nota → quien lo corrige en la faena (mant_records_void / ot_manage / np_manage)
  | "request_item_stock_covered" // el stock cubrió una línea de solicitud → quien la pidió
  | "mant_np_request_cancelled"   // se canceló la solicitud que compraba líneas de una nota → quien la pidió, el autor de la nota y, si no es quien resuelve, jefatura
  | "request_stock_delivery_asked" // piden una entrega desde bodega para cubrir una solicitud → quienes entregan (deliveries:create) en la faena
  // Recursos Humanos (2026-12-26). Sin migración: `type` es texto. El texto de un aviso a la jefatura nunca dice que una ausencia es de salud.
  | "hr_absence_requested"       // piden vacaciones o un permiso → a quien le toca resolver
  | "hr_absence_approved"        // aprobada → quien la pidió
  | "hr_absence_rejected"        // rechazada, con motivo → quien la pidió
  | "hr_absence_cancelled"       // anulada → la persona y quien la había aprobado
  | "hr_absence_registered"      // RR. HH. registró una ausencia → la persona y su jefatura
  | "hr_certificate_missing"     // falta el certificado de un permiso legal → la persona
  | "hr_contract_ending"         // contrato que termina en 30, 15 o 5 días → RR. HH.
  | "hr_vacation_accumulated"    // más de dos períodos de vacaciones pendientes (art. 70) → RR. HH.
  | "hr_transfer_problem"        // el traslado desde Talana falló o quedó bloqueado → RR. HH.

export const notifications = pgTable("notifications", {
  id:           text("id").primaryKey(),
  userId:       text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type:         text("type").notNull(),  // NotificationType
  title:        text("title").notNull(),
  body:         text("body"),            // nullable — not all notifications have body text
  entityType:   text("entity_type"),
  entityId:     text("entity_id"),
  entityHref:   text("entity_href"),     // direct navigation link (e.g. /solicitudes/{id})
  isRead:       boolean("is_read").notNull().default(false),
  createdAt:    timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  /**
   * Llave opcional para deduplicación. Cuando se setea, sólo puede
   * existir una notificación con esa llave por (userId). Útil para
   * recordatorios recurrentes (cron PDTP) que no deben spamear al
   * destinatario. Índice único parcial al final.
   */
  dedupeKey:    text("dedupe_key"),
}, (table) => [
  index("notifications_user_read_idx").on(table.userId, table.isRead, table.createdAt),
  uniqueIndex("notifications_user_dedupe_unique").on(table.userId, table.dedupeKey).where(sql`${table.dedupeKey} IS NOT NULL`),
])

/* ── Relations ───────────────────────────────────────────────────────────── */
export const auditLogRelations = relations(auditLog, ({ one }) => ({
  user: one(users, { fields: [auditLog.userId], references: [users.id] }),
}))

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}))
