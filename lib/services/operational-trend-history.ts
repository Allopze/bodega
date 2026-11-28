/**
 * Histórico de flujos operativos mensuales (últimos N meses).
 *
 * Proporciona datos de tendencia para el dashboard ejecutivo: solicitudes
 * creadas, OC emitidas, recepciones, entregas e inversión, agrupados
 * por mes calendario en timezone America/Santiago.
 *
 * A diferencia de `operational-period-metrics.ts` (que solo compara mes
 * actual vs anterior), este servicio retorna un array de N meses para
 * alimentar gráficos de tendencia con 6+ puntos de datos.
 */

import { and, count, eq, gte, lt, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { deliveries, purchaseOrders, purchaseRequests, receipts } from "@/db/schema"
import { worksiteScopeSql } from "@/lib/auth/scope"
import { issuedOrderPredicate, registeredReceiptPredicate } from "./operational-period-metrics"
import { chileDayStartInstant, MONTH_LABELS } from "@/lib/utils"

// ── Types ─────────────────────────────────────────────────────────────────────

export interface OperationalTrendPoint {
  /** Label corto del mes, e.g. "Ene", "Feb" */
  month: string
  /** ISO de inicio del mes (para ordenar) */
  monthStart: string
  requests: number
  orders: number
  receipts: number
  deliveries: number
  spend: number
}

// ── Constants ─────────────────────────────────────────────────────────────────

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Primer día del mes como fecha civil `YYYY-MM-DD` (`Date.UTC` normaliza el desborde de `month`). */
function plainStartOfMonth(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

interface MonthBound {
  label: string
  /** Inicio del mes civil chileno como instante (columnas `timestamptz`). */
  start: string
  end: string
  /** Lo mismo como fecha civil (columnas `date` o de texto). */
  startDay: string
  endDay: string
}

/**
 * Genera los límites de N meses hacia atrás desde el mes actual en Santiago.
 *
 * Las fronteras son el inicio del día civil chileno, no la medianoche UTC: con
 * esta última lo registrado el último día del mes entre las 21:00 y las 24:00
 * contaba en el mes siguiente (PAN-1).
 */
function getMonthBounds(months: number, now = new Date()): MonthBound[] {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago", year: "numeric", month: "2-digit",
  }).formatToParts(now)
  const currentYear = Number(dateParts.find((part) => part.type === "year")?.value)
  const currentMonth = Number(dateParts.find((part) => part.type === "month")?.value) - 1

  const result: MonthBound[] = []
  for (let i = months - 1; i >= 0; i--) {
    const startDay = plainStartOfMonth(currentYear, currentMonth - i)
    const endDay = plainStartOfMonth(currentYear, currentMonth - i + 1)
    const month = Number(startDay.slice(5, 7)) - 1
    result.push({
      label: MONTH_LABELS[month] ?? `M${month + 1}`,
      start: chileDayStartInstant(startDay),
      end: chileDayStartInstant(endDay),
      startDay,
      endDay,
    })
  }
  return result
}

// ── Main query ────────────────────────────────────────────────────────────────

/**
 * Últimos `months` meses de métricas operativas para gráficos de tendencia.
 *
 * Ejecuta una sola query agrupada por mes para cada métrica, en paralelo.
 * El resultado es un array ordenado cronológicamente con el mes más antiguo
 * primero, listo para pasar a un AreaChart / LineChart de Recharts.
 */
export async function getOperationalTrendHistory(
  session: Session,
  months = 6,
  now = new Date(),
  /** Faena del alcance global del dashboard; sin ella, todas las autorizadas. */
  worksiteId?: string,
): Promise<OperationalTrendPoint[]> {
  const bounds = getMonthBounds(months, now)
  const requestScope = worksiteScopeSql(session, purchaseRequests.worksiteId, worksiteId)
  const orderScope = worksiteScopeSql(session, purchaseOrders.worksiteId, worksiteId)
  const deliveryScope = worksiteScopeSql(session, deliveries.worksiteId, worksiteId)

  const globalStart = bounds[0]!.start
  const globalEnd = bounds[bounds.length - 1]!.end
  const globalStartDay = bounds[0]!.startDay
  const globalEndDay = bounds[bounds.length - 1]!.endDay

  // SQL para extraer año-mes en timezone Santiago
  const requestMonth = sql<string>`to_char(${purchaseRequests.createdAt}::timestamptz AT TIME ZONE 'America/Santiago', 'YYYY-MM')`
  const orderMonth = sql<string>`to_char(${purchaseOrders.issuedAt}::date, 'YYYY-MM')`
  const receiptMonth = sql<string>`to_char(${receipts.receivedAt}::timestamptz AT TIME ZONE 'America/Santiago', 'YYYY-MM')`
  const deliveryMonth = sql<string>`to_char(${deliveries.deliveredAt}::timestamptz AT TIME ZONE 'America/Santiago', 'YYYY-MM')`

  const [requestRows, orderRows, receiptRows, deliveryRows, spendRows] = await Promise.all([
    // Solicitudes creadas por mes
    db
      .select({ month: requestMonth, value: count() })
      .from(purchaseRequests)
      .where(and(
        requestScope,
        gte(purchaseRequests.createdAt, globalStart),
        lt(purchaseRequests.createdAt, globalEnd),
      ))
      .groupBy(requestMonth),

    // OC emitidas por mes
    db
      .select({ month: orderMonth, value: count() })
      .from(purchaseOrders)
      .where(and(
        orderScope,
        // INI-01: misma definición de "OC emitida" que el resto del tablero.
        issuedOrderPredicate(),
        gte(purchaseOrders.issuedAt, globalStartDay),
        lt(purchaseOrders.issuedAt, globalEndDay),
      ))
      .groupBy(orderMonth),

    // Recepciones por mes
    db
      .select({ month: receiptMonth, value: count() })
      .from(receipts)
      .innerJoin(purchaseOrders, eq(receipts.purchaseOrderId, purchaseOrders.id))
      .where(and(
        orderScope,
        // P-8: una recepción anulada no cuenta; el mismo criterio que el tile del Resumen y /reportes.
        registeredReceiptPredicate(),
        gte(receipts.receivedAt, globalStart),
        lt(receipts.receivedAt, globalEnd),
      ))
      .groupBy(receiptMonth),

    // Entregas por mes
    db
      .select({ month: deliveryMonth, value: count() })
      .from(deliveries)
      .where(and(
        deliveryScope,
        gte(deliveries.deliveredAt, globalStart),
        lt(deliveries.deliveredAt, globalEnd),
      ))
      .groupBy(deliveryMonth),

    // Inversión emitida por mes
    db
      .select({
        month: orderMonth,
        value: sql<number>`COALESCE(SUM(${purchaseOrders.totalAmount}), 0)`,
      })
      .from(purchaseOrders)
      .where(and(
        orderScope,
        // INI-01: misma definición de "OC emitida" que el resto del tablero.
        issuedOrderPredicate(),
        gte(purchaseOrders.issuedAt, globalStartDay),
        lt(purchaseOrders.issuedAt, globalEndDay),
      ))
      .groupBy(orderMonth),
  ])

  // Indexar los resultados por clave YYYY-MM
  const toMap = (rows: Array<{ month: string; value: number }>) =>
    new Map(rows.map((r) => [r.month, r.value]))

  const requestMap = toMap(requestRows)
  const orderMap = toMap(orderRows)
  const receiptMap = toMap(receiptRows)
  const deliveryMap = toMap(deliveryRows)
  const spendMap = toMap(spendRows)

  // Construir el array final, asegurando que cada mes tiene una entrada
  return bounds.map((bound) => {
    // Extraer YYYY-MM desde el ISO start
    const key = bound.startDay.slice(0, 7) // "2026-01"
    return {
      month: bound.label,
      monthStart: bound.start,
      requests: requestMap.get(key) ?? 0,
      orders: orderMap.get(key) ?? 0,
      receipts: receiptMap.get(key) ?? 0,
      deliveries: deliveryMap.get(key) ?? 0,
      spend: spendMap.get(key) ?? 0,
    }
  })
}
