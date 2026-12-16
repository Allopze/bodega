/**
 * GET /api/cron/fleet-daily-report
 *
 * Dispara el informe diario de flota (07:00 America/Santiago). Sigue el patrón
 * de `app/api/cron/deadline-reminders/route.ts`: secreto de cron, lock de
 * corrida y mapeo explícito de desenlaces hacia el contrato del runner.
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/fleet-daily-report
 */
import { type NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { safeActionMessage } from "@/lib/action-error"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { runFleetDailyReport } from "@/lib/services/fleet-daily-report"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

const JOB = "fleet-daily-report"

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    logger.error(`[cron/${JOB}] CRON_SECRET no está configurado`)
    return NextResponse.json({ ok: false, outcome: "failed", code: "FLEET_DAILY_REPORT_CONFIGURATION" }, { status: 500 })
  }
  if (!verifyCronSecret(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, outcome: "unauthorized", code: "FLEET_DAILY_REPORT_UNAUTHORIZED" }, { status: 401 })
  }

  try {
    const result = await withCronLock(JOB, () => runFleetDailyReport())
    if ("skipped" in result && result.skipped === true) {
      logger.warn(`[cron/${JOB}] otra corrida en curso`)
      // `_SKIPPED` y no `_CONFLICT`: el runner arma el código esperado como
      // prefijo + sufijo del desenlace.
      return NextResponse.json({ ok: true, outcome: "skipped", code: "FLEET_DAILY_REPORT_SKIPPED", reason: result.reason }, { status: 200 })
    }

    switch (result.outcome) {
      case "success":
        logger.info(`[cron/${JOB}] completado`, result)
        return NextResponse.json({ ...result, ok: true, code: "FLEET_DAILY_REPORT_SUCCESS" }, { status: 200 })
      case "disabled":
        logger.info(`[cron/${JOB}] deshabilitado`, result)
        return NextResponse.json({ ...result, ok: true, code: "FLEET_DAILY_REPORT_DISABLED" }, { status: 200 })
      case "partial":
        logger.warn(`[cron/${JOB}] entrega parcial`, result)
        return NextResponse.json({ ...result, ok: false, code: "FLEET_DAILY_REPORT_PARTIAL" }, { status: 503 })
      case "failed":
        logger.error(`[cron/${JOB}] reporte fallido`, result)
        return NextResponse.json({ ...result, ok: false, code: "FLEET_DAILY_REPORT_FAILED" }, { status: 503 })
      default:
        logger.error(`[cron/${JOB}] desenlace desconocido`, result)
        return NextResponse.json({ ok: false, outcome: "failed", code: "FLEET_DAILY_REPORT_FAILED" }, { status: 503 })
    }
  } catch (error) {
    logger.error(`[cron/${JOB}] error fatal`, error)
    return NextResponse.json({
      ok: false, outcome: "failed", code: "FLEET_DAILY_REPORT_FAILED",
      error: safeActionMessage(error, "No fue posible generar el reporte diario de flota"),
    }, { status: 503 })
  }
}
