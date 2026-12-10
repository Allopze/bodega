/**
 * GET /api/cron/notifications-retention
 *
 * Purga diaria de las notificaciones **leídas** más viejas que
 * `ops.notifications.retention_days`.
 *
 * Antes de este job el plazo se configuraba en Parámetros operativos y sólo lo
 * aplicaba el botón «Limpiar» de /admin/notificaciones: sin que nadie entrara a
 * esa pantalla, la tabla crecía para siempre y el ajuste no gobernaba nada
 * (WS7, 2026-12). Ahora la corrida programada lee el mismo ajuste y llama
 * `cleanupOldNotifications(days)` bajo `withCronLock`, con bitácora en
 * `cron_runs` igual que el resto.
 *
 * `cleanupOldNotifications` sólo borra filas con `is_read = true`, así que una
 * notificación sin leer nunca se pierde por antigüedad.
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/notifications-retention
 */
import { type NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { cleanupOldNotifications } from "@/lib/services/notification-read"
import { getNotificationRetentionDays } from "@/lib/services/system-settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

const JOB = "notifications-retention"

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    logger.error(`[cron/${JOB}] CRON_SECRET no está configurado`)
    return NextResponse.json({ ok: false, outcome: "failed", code: "NOTIFICATIONS_CRON_CONFIGURATION" }, { status: 500 })
  }
  if (!verifyCronSecret(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, outcome: "unauthorized", code: "NOTIFICATIONS_CRON_UNAUTHORIZED" }, { status: 401 })
  }

  try {
    const outcome = await withCronLock(JOB, async () => {
      // Dentro del lock: dos disparos solapados no deben leer y borrar dos veces.
      const retentionDays = await getNotificationRetentionDays()
      const deleted = await cleanupOldNotifications(retentionDays)
      return { retentionDays, deleted }
    })
    if ("skipped" in outcome) {
      logger.warn(`[cron/${JOB}] otra corrida en curso`)
      return NextResponse.json({ ok: true, outcome: "skipped", code: "NOTIFICATIONS_CRON_SKIPPED", reason: outcome.reason })
    }
    logger.info(`[cron/${JOB}] completado`, outcome)
    return NextResponse.json({ ok: true, outcome: "success", code: "NOTIFICATIONS_CRON_SUCCESS", ...outcome })
  } catch (error) {
    logger.error(`[cron/${JOB}] error fatal`, error)
    return NextResponse.json({ ok: false, outcome: "failed", code: "NOTIFICATIONS_CRON_FAILED" }, { status: 503 })
  }
}
