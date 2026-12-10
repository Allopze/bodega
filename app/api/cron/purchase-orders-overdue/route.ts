/**
 * GET /api/cron/purchase-orders-overdue
 *
 * Barrido diario de órdenes de compra atrasadas: avisa a quienes ven las compras
 * de la faena cuando la entrega prometida por el proveedor ya venció por más de
 * `purchasing.oc.overdue_days` (7 por defecto) y la OC sigue abierta.
 *
 * La agenda la pone el scheduler (integración: `10 7 * * *`, TZ America/Santiago):
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/purchase-orders-overdue
 *
 * Contrato estable (`{ ok, outcome, code }`) como el resto de los crons: el
 * runner decide el éxito por `outcome`/`code`, no por el HTTP a secas.
 */
import { type NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { safeActionMessage } from "@/lib/action-error"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { runPurchaseOrdersOverdue } from "@/lib/services/purchasing-module/oc-overdue"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
/** El barrido notifica por OC y por faena; con muchas órdenes puede tardar. */
export const maxDuration = 300

export type PurchaseOrdersOverdueOutcome = "success" | "conflict" | "failed" | "unauthorized" | "disabled"

interface CronContract {
  outcome: PurchaseOrdersOverdueOutcome
  code: `PURCHASE_ORDERS_OVERDUE_${string}`
  ok: boolean
  httpStatus: 200 | 401 | 409 | 503
  health: "healthy" | "critical" | "waiting" | "disabled"
}

function contractFor(outcome: PurchaseOrdersOverdueOutcome): CronContract {
  switch (outcome) {
    case "unauthorized":
      return { outcome, code: "PURCHASE_ORDERS_OVERDUE_UNAUTHORIZED", ok: false, httpStatus: 401, health: "critical" }
    case "disabled":
      return { outcome, code: "PURCHASE_ORDERS_OVERDUE_DISABLED", ok: true, httpStatus: 200, health: "disabled" }
    case "conflict":
      // Otra corrida en curso: se salta en vez de encolarse.
      return { outcome, code: "PURCHASE_ORDERS_OVERDUE_ACTIVE_RUN", ok: false, httpStatus: 409, health: "waiting" }
    case "failed":
      return { outcome, code: "PURCHASE_ORDERS_OVERDUE_FAILED", ok: false, httpStatus: 503, health: "critical" }
    case "success":
      return { outcome, code: "PURCHASE_ORDERS_OVERDUE_SUCCESS", ok: true, httpStatus: 200, health: "healthy" }
  }
}

function respond(outcome: PurchaseOrdersOverdueOutcome, extra?: Record<string, unknown>) {
  const contract = contractFor(outcome)
  return NextResponse.json({
    ok: contract.ok,
    outcome: contract.outcome,
    code: contract.code,
    health: contract.health,
    ...extra,
  }, { status: contract.httpStatus })
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    logger.error("[cron/purchase-orders-overdue] CRON_SECRET is not configured")
    return NextResponse.json({ ok: false, outcome: "failed", code: "PURCHASE_ORDERS_OVERDUE_NO_SECRET" }, { status: 500 })
  }
  if (!verifyCronSecret(req.headers.get("authorization"), secret)) return respond("unauthorized")
  // Compras apagado desde Módulos: el aviso tampoco corre.
  if (!await isRouteOperational("/compras")) return respond("disabled")

  try {
    const result = await withCronLock("purchase-orders-overdue", () => runPurchaseOrdersOverdue())
    if (result && typeof result === "object" && "skipped" in result) {
      logger.warn("[cron/purchase-orders-overdue] otra corrida está en curso; se omite este disparo")
      return respond("conflict")
    }
    return respond("success", {
      today: result.today,
      overdueDays: result.overdueDays,
      overdue: result.overdue,
      notified: result.notified,
      withoutRecipients: result.withoutRecipients,
      truncated: result.truncated,
    })
  } catch (error) {
    logger.error("[cron/purchase-orders-overdue] el barrido falló", error)
    return respond("failed", { error: safeActionMessage(error, "Error al buscar OC atrasadas") })
  }
}
