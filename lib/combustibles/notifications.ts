/**
 * Avisos del módulo de Combustible, con el vocabulario del rediseño
 * («estado de cuenta», no «cartola» ni «cuenta corriente»):
 * - estados de cuenta que vencen pronto (dentro de `fuel.statement.warning_days`);
 * - estados de cuenta vencidos;
 * - cargas del mes pasado que todavía no están en ningún estado de cuenta.
 */

import { db } from "@/db"
import { fuelMonthlyStatements, fuelLoads } from "@/db/schema"
import { eq, and, sql, lte } from "drizzle-orm"
import { notifyManyUser } from "@/lib/services/notifications"
import { getGlobalUserIdsWithAllPermissions } from "@/lib/services/notification-targeting"
import { logger } from "@/lib/logger"
import { chileDateParts, todayInChile, addDaysToPlainDate, formatCLP, formatDate } from "@/lib/utils"
import { FUEL_PATHS, fuelStatementHref } from "@/lib/combustibles/routes"
import { accountableFuelLoadsWhere } from "@/lib/combustibles/load-status"
import { fuelMonthLabel, statementPendingAmount } from "@/lib/combustibles/calculations"
import { getFuelStatementWarningDays } from "@/lib/settings/fuel"

/**
 * Mes anterior a `year`-`month` (mes 1-based) como "YYYY-MM".
 *
 * Se normaliza sobre el día 1, que siempre existe: `setMonth` sobre la fecha de
 * hoy desborda los días 29-31 cuando el mes destino es más corto y devuelve el
 * mes en curso (2026-03-31 → "2026-03").
 */
export function previousMonth(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7)
}

export interface FuelStatementNotificationsResult {
  dueSoon: number
  overdue: number
  unassignedLoads: number
  /** Avisos que llegaron a emitirse. */
  notified: number
  /** Avisos que no se pudieron emitir; el cron los reporta como corrida degradada. */
  failed: number
}

/**
 * Check for overdue and soon-due monthly statements.
 * Should be called periodically (e.g., daily via cron or on login).
 *
 * Devuelve lo que hizo, o lanza si no pudo ni consultar (base caída): antes el
 * `catch` sólo dejaba un log y el cron respondía «success» sin haber avisado de nada.
 * Un aviso que falla no corta los demás: se cuenta en `failed`.
 */
export async function checkFuelStatementNotifications(): Promise<FuelStatementNotificationsResult> {
  const result: FuelStatementNotificationsResult = { dueSoon: 0, overdue: 0, unassignedLoads: 0, notified: 0, failed: 0 }
  const send = async (payload: Parameters<typeof notifyManyUser>[1], adminUserIds: string[]) => {
    try {
      await notifyManyUser(adminUserIds, payload)
      result.notified += 1
    } catch (err) {
      result.failed += 1
      logger.error("[fuel-notifications] No se pudo emitir un aviso", err)
    }
  }
  // Fecha civil chilena, no UTC: entre las 21:00 y la medianoche de Chile
  // `toISOString()` ya está en el día siguiente y un estado de cuenta que vence hoy
  // se notificaba VENCIDO con horas de anticipación.
  const today = todayInChile()
  // Días de anticipación configurables (`fuel.statement.warning_days`, 5 por
  // defecto): el aviso de «vence pronto» y la definición de «pronto» son el
  // mismo número para que la pantalla y el aviso no se contradigan.
  const warningDays = await getFuelStatementWarningDays()
  const soonDeadline = addDaysToPlainDate(today, warningDays)

  // Find open/partial statements due soon or overdue
  const dueSoon = await db.query.fuelMonthlyStatements.findMany({
    where: and(
      sql`${fuelMonthlyStatements.status} IN ('open', 'partial')`,
      lte(fuelMonthlyStatements.dueDate, soonDeadline),
      sql`${fuelMonthlyStatements.dueDate} >= ${today}`,
    ),
    with: { supplier: true },
  })

  const overdue = await db.query.fuelMonthlyStatements.findMany({
    where: and(
      sql`${fuelMonthlyStatements.status} IN ('open', 'partial')`,
      sql`${fuelMonthlyStatements.dueDate} < ${today}`,
    ),
    with: { supplier: true },
  })

  // La notificación lleva monto y enlace a un estado de cuenta global:
  // su audiencia replica exactamente el guard de la pantalla destino.
  const adminUserIds = await getGlobalUserIdsWithAllPermissions(
    "combustibles:view",
    "combustibles:view_costs",
  )

  // Notify about due soon
  for (const stmt of dueSoon) {
    const supplierName = stmt.supplier?.name ?? "Proveedor"
    const pending = statementPendingAmount(stmt)
    if (pending <= 0) continue

    result.dueSoon += 1
    await send({
      type: "fuel_statement_due_soon",
      title: `El estado de cuenta de ${supplierName} de ${fuelMonthLabel(stmt.month)} vence pronto`,
      body: `Por pagar: ${formatCLP(pending)} · Vence el ${formatDate(stmt.dueDate ?? "")}`,
      entityType: "fuel_monthly_statement",
      entityId: stmt.id,
      entityHref: fuelStatementHref(stmt.id),
    }, adminUserIds)
  }

  // Notify about overdue
  for (const stmt of overdue) {
    const supplierName = stmt.supplier?.name ?? "Proveedor"
    const pending = statementPendingAmount(stmt)
    if (pending <= 0) continue

    result.overdue += 1
    await send({
      type: "fuel_statement_overdue",
      title: `El estado de cuenta de ${supplierName} de ${fuelMonthLabel(stmt.month)} está vencido`,
      body: `Por pagar: ${formatCLP(pending)} · Venció el ${formatDate(stmt.dueDate ?? "")}`,
      entityType: "fuel_monthly_statement",
      entityId: stmt.id,
      entityHref: fuelStatementHref(stmt.id),
    }, adminUserIds)
  }

  // Cargas del mes pasado que todavía no están en un estado de cuenta. Sólo
  // las contabilizables: un borrador o una carga anulada no entra nunca a un
  // estado de cuenta, así que contarlas avisaba para siempre de algo que no
  // se puede resolver.
  const { year, month } = chileDateParts()
  const prevMonthStr = previousMonth(year, month)

  const unassignedCount = await db.select({ count: sql<number>`count(*)` })
    .from(fuelLoads)
    .where(and(
      accountableFuelLoadsWhere(),
      eq(fuelLoads.month, prevMonthStr),
      sql`${fuelLoads.statementId} IS NULL`,
    ))

  const count = Number(unassignedCount[0]?.count ?? 0)
  if (count > 0) {
    result.unassignedLoads = count
    await send({
      type: "fuel_loads_unassigned",
      title: `${count} ${count === 1 ? "carga" : "cargas"} de ${fuelMonthLabel(prevMonthStr)} sin estado de cuenta`,
      body: "Hay cargas del mes pasado que todavía no están en un estado de cuenta. Créalo para dejar el mes cerrado.",
      // Abre el mes pasado, que es donde está el botón «Crear».
      entityHref: `${FUEL_PATHS.estados}?periodo=${prevMonthStr}`,
    }, adminUserIds)
  }
  return result
}
