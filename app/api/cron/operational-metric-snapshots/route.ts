import { type NextRequest, NextResponse } from "next/server"
import { captureOperationalMetricSnapshots } from "@/lib/services/operational-metric-snapshots"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { logger } from "@/lib/logger"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Ejecutar diariamente con Authorization: Bearer $CRON_SECRET.
 *
 * Corre bajo `withCronLock`: deja su corrida en `cron_runs` (sin eso TI › Integraciones la mostraba
 * «nunca» aunque corriera a diario) y dos disparos solapados no capturan a la vez. La captura sigue
 * siendo idempotente por día y faena.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: "Cron secret not configured" }, { status: 500 })
  if (!verifyCronSecret(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const outcome = await withCronLock("operational-metric-snapshots", () => captureOperationalMetricSnapshots())
    if ("skipped" in outcome) {
      logger.warn("[cron/operational-metric-snapshots] Skipped: otra corrida en curso")
      return NextResponse.json({ ok: false, outcome: "conflict", reason: outcome.reason }, { status: 409 })
    }
    logger.info("[cron/operational-metric-snapshots] completed", outcome)
    return NextResponse.json({ ok: true, ...outcome })
  } catch (error) {
    logger.error("[cron/operational-metric-snapshots] failed", error)
    return NextResponse.json({ error: process.env.NODE_ENV === "production" ? "Internal cron error" : (error instanceof Error ? error.message : "Unknown error") }, { status: 500 })
  }
}
