import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { alertTolls } from "@/lib/fleet/tolls/alerts"
import { enqueueAutomatic } from "@/lib/fleet/tolls/queries"
import { syncTolls } from "@/lib/fleet/tolls/sync"
import { checkTariffs } from "@/lib/fleet/tolls/watch"
import { onwayCronContractFor, type OnwayCronOutcome } from "@/lib/integrations/onway/onway-cron-contract"
import {
  cronRequestSource,
  parseCronAllowedSources,
  verifyCronInternalRequest,
  verifyCronRequest,
} from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { isRouteOperational } from "@/lib/services/module-toggles"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  const allowedSources = parseCronAllowedSources(process.env.CRON_ALLOWED_SOURCES)
  const enforceSource = process.env.NODE_ENV === "production" || allowedSources.length > 0
  const requestHeaders = {
    authorization: request.headers.get("authorization"),
    forwardedFor: request.headers.get("x-forwarded-for"),
    realIp: request.headers.get("x-real-ip"),
  }
  const authorizedBySource = !!secret && verifyCronRequest(requestHeaders, secret, allowedSources, enforceSource)
  const authorizedInternally =
    !!secret &&
    verifyCronInternalRequest(
      {
        authorization: requestHeaders.authorization,
        internalSecret: request.headers.get("x-fleet-gps-cron-secret"),
      },
      secret,
      process.env.FLEET_GPS_CRON_INTERNAL_SECRET,
    )
  if (!secret || (!authorizedBySource && !authorizedInternally)) return respond("unauthorized")
  if (!(await isRouteOperational("/api/cron/fleet-tolls"))) return respond("disabled")
  const source = cronRequestSource({
    forwardedFor: request.headers.get("x-forwarded-for"),
    realIp: request.headers.get("x-real-ip"),
  })
  try {
    const result = await withCronLock("fleet-tolls", async () => {
      // Primero las tarifas: si cambian, esta misma corrida recalcula los cruces con ellas.
      // Una falla ahí no detiene la detección.
      const { loaded } = await checkTariffs().catch((error) => {
        logger.error("[cron/fleet-tolls] falló la revisión de tarifas", error)
        return { loaded: null }
      })
      const result = await syncTolls()
      return { ...result, tariffs: loaded, queries: await enqueueAutomatic(), alerts: await alertTolls() }
    })
    if ("skipped" in result) return respond("conflict", { source })
    logger.info("[cron/fleet-tolls] completed", result)
    return respond("success", { ...result })
  } catch (error) {
    logger.error("[cron/fleet-tolls] falló la detección", error)
    return respond("failed", { errorCode: "TOLLS_SYNC_FAILED" })
  }
}

function respond(outcome: OnwayCronOutcome, extra?: Record<string, unknown>) {
  const contract = onwayCronContractFor(outcome)
  return NextResponse.json(
    {
      ok: contract.ok,
      outcome: contract.outcome,
      code: contract.code,
      health: contract.health,
      ...extra,
    },
    { status: contract.httpStatus },
  )
}
