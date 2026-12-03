import { NextRequest, NextResponse } from "next/server"
import { cronRequestSource, parseCronAllowedSources, verifyCronInternalRequest, verifyCronRequest } from "@/lib/security/cron-auth"
import { fuelCronContractFor } from "@/lib/combustibles/fuel-cron-contract"
import { HOURLY_LOOKBACK_DAYS } from "@/lib/fleet/shifts/constants"
import { VisionLinkClientError } from "@/lib/integrations/visionlink/visionlink-client"
import { syncVisionLinkHealth, type SyncVisionLinkHealthResult } from "@/lib/integrations/visionlink/visionlink-health-sync"
import { syncVisionLinkHourly } from "@/lib/integrations/visionlink/visionlink-hourly-sync"
import { loadVisionLinkConfig } from "@/lib/integrations/visionlink/visionlink-settings"
import { logger } from "@/lib/logger"
import { withCronLock } from "@/lib/services/cron-lock"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"
import { FUEL_PATHS } from "@/lib/combustibles/routes"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// El paso de salud, en su primera corrida, baja 24 meses de fallas (unas 9 consultas paginadas).
export const maxDuration = 300

/**
 * Corrida liviana cada hora: los tramos por hora de ayer y hoy (unas 24
 * llamadas), para que los turnos de la tarde y la noche de ayer no queden
 * «Pendiente de datos» hasta la mañana siguiente, y después las fallas y la foto
 * actual de cada equipo (`syncVisionLinkHealth`). La reescritura de 14 días la
 * hace el cron de las 06:00 (`fuel-visionlink-sync`).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  const source = cronRequestSource({ forwardedFor: request.headers.get("x-forwarded-for"), realIp: request.headers.get("x-real-ip") })
  const quota = await consumeFixedWindowLimit(`cron:fuel:${source ?? "unknown"}`, { maxAttempts: 10, lockMs: 60_000 })
  if (!quota.allowed) return respond(fuelCronContractFor({ rateLimited: true }))
  const allowedSources = parseCronAllowedSources(process.env.CRON_ALLOWED_SOURCES)
  const enforceSource = process.env.NODE_ENV === "production" || allowedSources.length > 0
  const authorization = request.headers.get("authorization")
  const authorizedBySource = !!secret && verifyCronRequest({
    authorization,
    forwardedFor: request.headers.get("x-forwarded-for"),
    realIp: request.headers.get("x-real-ip"),
  }, secret, allowedSources, enforceSource)
  // El scheduler interno llama a `http://app:3000` sin pasar por el proxy: mismo
  // camino que Copec y la corrida diaria de VisionLink.
  const authorizedInternally = !!secret && verifyCronInternalRequest({
    authorization,
    internalSecret: request.headers.get("x-fuel-cron-secret"),
  }, secret, process.env.FUEL_CRON_INTERNAL_SECRET)
  if (!secret || (!authorizedBySource && !authorizedInternally)) {
    return respond(fuelCronContractFor({ unauthorized: true }))
  }
  // Misma ruta que la corrida diaria: un solo interruptor para las dos.
  if (!await isRouteOperational(FUEL_PATHS.fuentes)) {
    return respond(fuelCronContractFor({ disabled: true }))
  }

  // Sin credenciales o apagado no es una falla: la integración no está en uso.
  const config = await loadVisionLinkConfig()
  if (!config.hasCredentials || !config.syncEnabled) {
    return respond(fuelCronContractFor({ disabled: true }), {
      reason: config.hasCredentials ? "sync deshabilitado" : "sin credenciales",
    })
  }

  try {
    const outcome = await withCronLock("fuel-visionlink-hourly", () => syncVisionLinkHourly(config, { lookbackDays: HOURLY_LOOKBACK_DAYS }))
    if ("skipped" in outcome) {
      logger.warn("[cron/fuel-visionlink-hourly] Skipped: otra corrida en curso")
      return respond(fuelCronContractFor({ conflict: true }))
    }
    if (outcome.failedVehicles.length > 0) {
      logger.warn("[cron/fuel-visionlink-hourly] Equipos con falla", { failedVehicles: outcome.failedVehicles })
    }
    // El paso de salud va DESPUÉS de los tramos y aislado de ellos: si cae, los tramos ya quedaron
    // guardados y no se deshacen, pero el scheduler tiene que verlo. Es una unidad de trabajo más;
    // si falla, suma una falla y la corrida queda `partial`/`degraded` con los tramos sanos.
    const healthSync = await runHealthStep(config)
    return respond(fuelCronContractFor({
      failed: outcome.failedVehicles.length + (healthStepFailed(healthSync) ? 1 : 0),
      total: outcome.vehicles + 1,
    }), { ...outcome, healthSync })
  } catch (error) {
    const code = error instanceof VisionLinkClientError ? error.code : "VISIONLINK_HOURLY_SYNC_FAILED"
    logger.error("[cron/fuel-visionlink-hourly] Fatal error", { code })
    return respond(fuelCronContractFor({ failed: 1, total: 1 }), { errorCode: code })
  }
}

type HealthStepResult = SyncVisionLinkHealthResult | { skipped: true } | { errorCode: string }

/**
 * El paso de salud falló si lanzó, o si alguna ventana de fallas fue rechazada: un tramo sin traer es un hueco
 * en las fallas y el scheduler tiene que verlo (se recupera solo en la corrida siguiente, pero no en silencio).
 * La única ventana que no cuenta es la más antigua de una carga histórica rechazada con 400 por pasar el tope
 * de 24 meses de Cat (`beyondRetention`): ahí no hay nada más que pedir.
 */
function healthStepFailed(result: HealthStepResult): boolean {
  if ("errorCode" in result) return true
  return "failedWindows" in result && result.failedWindows.some((window) => !window.beyondRetention)
}

async function runHealthStep(config: Awaited<ReturnType<typeof loadVisionLinkConfig>>): Promise<HealthStepResult> {
  try {
    const result = await withCronLock("fuel-visionlink-health", () => syncVisionLinkHealth(config))
    if ("skipped" in result) {
      logger.warn("[cron/fuel-visionlink-hourly] Salud omitida: otra corrida en curso")
      return { skipped: true }
    }
    if (result.failedWindows.length > 0) {
      logger.warn("[cron/fuel-visionlink-hourly] Salud: ventanas de fallas rechazadas", { failedWindows: result.failedWindows })
    }
    return result
  } catch (error) {
    const errorCode = error instanceof VisionLinkClientError ? error.code : "VISIONLINK_HEALTH_SYNC_FAILED"
    logger.error("[cron/fuel-visionlink-hourly] Falló el paso de salud", { errorCode })
    return { errorCode }
  }
}

function respond(contract: ReturnType<typeof fuelCronContractFor>, extra?: object) {
  return NextResponse.json({
    ok: contract.ok,
    outcome: contract.outcome,
    code: contract.code,
    health: contract.health,
    ...extra,
  }, { status: contract.httpStatus })
}
