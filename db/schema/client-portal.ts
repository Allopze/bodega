/**
 * db/schema/client-portal.ts
 *
 * Portal de mandantes: qué personas de afuera entran, qué informes se les
 * publican y qué abrieron. El mandante es el mismo `clients` de Facturación y lo
 * que ve sale de sus `contracts`; aquí no hay otro concepto de «mandante».
 *
 * Una cuenta con fila en `client_portal_users` es de alguien de OTRA empresa.
 * Esa fila, y no un rol, es lo que la hace externa: `getUserRbacById` le quita
 * todo rol, permiso y faena aunque alguien se los asigne. Por eso quitar el
 * acceso desactiva la cuenta y conserva la fila: sin ella, la misma cuenta
 * volvería como una interna sin roles.
 *
 * Diseño: docs/mandantes/diseno.md
 */

import { relations, sql } from "drizzle-orm"
import { check, date, index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"
import { clients, contracts } from "./clients"
import { users } from "./users"
import { worksites } from "./worksites"

/** Persona de un mandante con cuenta en el portal. Una cuenta pertenece a un solo mandante. */
export const clientPortalUsers = pgTable("client_portal_users", {
  userId:          text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  clientId:        text("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  /** Cargo en su empresa («Planificador de transporte»). */
  jobTitle:        text("job_title"),
  invitedByUserId: text("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt:       timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  index("client_portal_users_client_idx").on(table.clientId),
  check("client_portal_users_job_title_length", sql`${table.jobTitle} IS NULL OR length(${table.jobTitle}) BETWEEN 2 AND 120`),
])

/**
 * Qué bloques de información ve cada mandante (`lib/client-portal/blocks.ts`). Sin fila = los de partida
 * (`DEFAULT_PORTAL_BLOCKS`); una lista vacía = ninguno.
 */
export const clientPortalSettings = pgTable("client_portal_settings", {
  clientId:        text("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  blocks:          text("blocks").array().notNull(),
  updatedByUserId: text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt:       timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  check("client_portal_settings_blocks_valid", sql`${table.blocks} <@ ARRAY['equipos', 'documentos', 'mantencion', 'disponibilidad', 'uso', 'accidentes', 'capacitaciones', 'inspecciones', 'dotacion', 'licencias', 'cursos', 'informes']::text[]`),
])

/**
 * Informe o documento que Chome publica a un mandante. Publicar es crearlo: no
 * hay borrador mientras sólo se suban archivos ya terminados. Retirarlo lo saca
 * del portal y conserva la fila y el archivo.
 */
export const clientReports = pgTable("client_reports", {
  id:                text("id").primaryKey(),
  clientId:          text("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  /** Faena del informe. Null = todas las faenas del mandante; sólo lo ven y lo publican los roles globales. */
  worksiteId:        text("worksite_id").references(() => worksites.id, { onDelete: "restrict" }),
  /** Contrato dentro de esa faena. Null = toda la faena. */
  contractId:        text("contract_id").references(() => contracts.id, { onDelete: "restrict" }),
  title:             text("title").notNull(),
  /** Ruta bajo `storage/client-reports/` (`lib/storage/config.ts`). */
  filePath:          text("file_path").notNull(),
  fileName:          text("file_name").notNull(),
  fileSize:          integer("file_size").notNull(),
  mimeType:          text("mime_type").notNull(),
  publishedByUserId: text("published_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  publishedAt:       timestamp("published_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  withdrawnByUserId: text("withdrawn_by_user_id").references(() => users.id, { onDelete: "restrict" }),
  withdrawnAt:       timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
}, (table) => [
  index("client_reports_client_idx").on(table.clientId, table.publishedAt),
  index("client_reports_worksite_idx").on(table.worksiteId),
  check("client_reports_title_length", sql`length(trim(${table.title})) BETWEEN 3 AND 160`),
  check("client_reports_file_size_positive", sql`${table.fileSize} > 0`),
  check("client_reports_contract_needs_worksite", sql`${table.contractId} IS NULL OR ${table.worksiteId} IS NOT NULL`),
  check("client_reports_withdrawal_complete", sql`(${table.withdrawnAt} IS NULL) = (${table.withdrawnByUserId} IS NULL)`),
])

/**
 * Qué abrió cada persona del mandante: una fila por persona, pantalla y día
 * civil de Chile, con contador. `target_id` es el equipo o el informe; vacío en
 * las listas (parte de la llave, por eso no es null).
 */
export const clientPortalVisits = pgTable("client_portal_visits", {
  userId:   text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  clientId: text("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  page:     text("page").notNull(),
  targetId: text("target_id").notNull().default(""),
  day:      date("day", { mode: "string" }).notNull(),
  views:    integer("views").notNull().default(1),
  lastAt:   timestamp("last_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.page, table.targetId, table.day] }),
  index("client_portal_visits_client_idx").on(table.clientId, table.lastAt),
  index("client_portal_visits_target_idx").on(table.page, table.targetId),
  check("client_portal_visits_page_valid", sql`${table.page} IN ('equipos', 'equipo', 'operacion', 'seguridad', 'personal', 'informes', 'informe')`),
  check("client_portal_visits_target_consistent", sql`(${table.page} IN ('equipo', 'informe')) = (${table.targetId} <> '')`),
  check("client_portal_visits_views_positive", sql`${table.views} >= 1`),
])

/* ── Relations ───────────────────────────────────────────────────────────── */

export const clientPortalUsersRelations = relations(clientPortalUsers, ({ one }) => ({
  user:      one(users, { fields: [clientPortalUsers.userId], references: [users.id], relationName: "client_portal_user" }),
  client:    one(clients, { fields: [clientPortalUsers.clientId], references: [clients.id] }),
  invitedBy: one(users, { fields: [clientPortalUsers.invitedByUserId], references: [users.id], relationName: "client_portal_inviter" }),
}))

export const clientReportsRelations = relations(clientReports, ({ one }) => ({
  client:      one(clients, { fields: [clientReports.clientId], references: [clients.id] }),
  worksite:    one(worksites, { fields: [clientReports.worksiteId], references: [worksites.id] }),
  contract:    one(contracts, { fields: [clientReports.contractId], references: [contracts.id] }),
  publishedBy: one(users, { fields: [clientReports.publishedByUserId], references: [users.id], relationName: "client_report_publisher" }),
  withdrawnBy: one(users, { fields: [clientReports.withdrawnByUserId], references: [users.id], relationName: "client_report_withdrawer" }),
}))
