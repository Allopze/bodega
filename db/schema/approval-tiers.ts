import { sql } from "drizzle-orm"
import { bigint, boolean, check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * Matriz de aprobación por monto.
 *
 * Hasta hoy «quién puede aprobar» se decidía sólo por permiso: el jefe de
 * faena aprueba toda solicitud que vea, sin importar el monto. La regla que
 * pide la jefatura es la de cualquier empresa: sobre cierto monto aprueba
 * alguien más arriba.
 *
 * Cada fila es un tramo: `[min_amount_clp, max_amount_clp]` —`max` nulo es «sin
 * tope»— que exige `required_permission`. `request_type` acota el tramo a un
 * tipo de solicitud y `*` lo aplica a todas. Gana el primer tramo activo que
 * calza por tipo y monto.
 *
 * Tabla vacía = conducta actual (sólo el permiso que ya existía). Por eso el
 * seed no siembra tramos: encenderla es una decisión, no un default.
 */
export const approvalTiers = pgTable("approval_tiers", {
  id:                 text("id").primaryKey(),
  /** `repuestos`, `servicios` o `*` (comodín de todos los tipos). */
  requestType:        text("request_type").notNull(),
  /** Desde qué monto (CLP) aplica el tramo, inclusive. */
  minAmountClp:       bigint("min_amount_clp", { mode: "number" }).notNull(),
  /** Hasta qué monto (CLP) aplica, inclusive. Null = sin tope. */
  maxAmountClp:       bigint("max_amount_clp", { mode: "number" }),
  /** Permiso que debe tener quien aprueba dentro del tramo (`repuestos:approve`, …). */
  requiredPermission: text("required_permission").notNull(),
  /** Un tramo se apaga sin borrarlo: la auditoría lo conserva y se puede reactivar. */
  active:             boolean("active").notNull().default(true),
  createdAt:          timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt:          timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (table) => [
  // La consulta es siempre «tramos activos de este tipo», ordenados por monto.
  index("approval_tiers_request_type_active_idx").on(table.requestType, table.active, table.minAmountClp),
  check("approval_tiers_request_type_nonempty", sql`length(trim(${table.requestType})) > 0`),
  check("approval_tiers_required_permission_nonempty", sql`length(trim(${table.requiredPermission})) > 0`),
  check("approval_tiers_min_amount_non_negative", sql`${table.minAmountClp} >= 0`),
  // Un tramo cuyo máximo queda bajo el mínimo no puede aprobar nada: es un
  // error de captura, no una configuración válida.
  check("approval_tiers_max_amount_range", sql`${table.maxAmountClp} IS NULL OR ${table.maxAmountClp} >= ${table.minAmountClp}`),
])
