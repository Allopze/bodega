import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { purgeOnwayRetention } from "@/lib/integrations/onway/onway-retention"
import { onwayCronContractFor, type OnwayCronOutcome } from "@/lib/integrations/onway/onway-cron-contract"
import { cronRequestSource, parseCronAllowedSources, verifyCronInternalRequest, verifyCronRequest } from "@/lib/security/cron-auth"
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
  const authorizedInternally = !!secret && verifyCronInternalRequest({
    authorization: requestHeaders.authorization,
    internalSecret: request.headers.get("x-fleet-gps-cron-secret"),
  }, secret, process.env.FLEET_GPS_CRON_INTERNAL_SECRET)
  if (!secret || (!authorizedBySource && !authorizedInternally)) return respond("unauthorized")
  // Mismo href que `fleet-onway-sync`: apagar Monitoreo GPS tiene que detener
  // también la purga, o el módulo apagado sigue borrando datos por su cuenta.
  if (!await isRouteOperational("/flota/monitoreo")) return respond("disabled")
  const source = cronRequestSource({ forwardedFor: request.headers.get("x-forwarded-for"), realIp: request.headers.get("x-real-ip") })
  // FLO-6: sin `try`, una purga fallida (la transacción borra puntos, alertas, viajes y últimas
  // posiciones) daba un 500 genérico sin log ni el contrato `failed` que el runner reconoce.
  try {
    const result = await withCronLock("fleet-onway-retention", () => purgeOnwayRetention())
    if ("skipped" in result) return respond("conflict", { source })
    logger.info("[cron/fleet-onway-retention] completed", result)
    return respond("success", { ...result })
  } catch (error) {
    logger.error("[cron/fleet-onway-retention] la purga de retención falló", error)
    return respond("failed", { errorCode: "ONWAY_RETENTION_FAILED" })
  }
}

function respond(outcome: OnwayCronOutcome, extra?: Record<string, unknown>) {
  const contract = onwayCronContractFor(outcome)
  return NextResponse.json({
    ok: contract.ok,
    outcome: contract.outcome,
    code: contract.code,
    health: contract.health,
    ...extra,
  }, { status: contract.httpStatus })
}
