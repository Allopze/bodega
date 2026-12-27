/**
 * Lo común a `rrhh-diario` y `rrhh-comprobantes`: quién puede llamarlas y qué responden, con el contrato de los otros cron.
 * Autentica sólo con `Authorization: Bearer CRON_SECRET`.
 */
import { NextResponse, type NextRequest } from "next/server"
import { cronRequestSource, verifyCronSecret } from "@/lib/security/cron-auth"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"

const CONTRACT = {
  success:      { ok: true,  code: "RRHH_CRON_SUCCESS",      health: "healthy",   httpStatus: 200 },
  disabled:     { ok: true,  code: "RRHH_CRON_DISABLED",     health: "healthy",   httpStatus: 200 },
  unauthorized: { ok: false, code: "RRHH_CRON_UNAUTHORIZED", health: "unhealthy", httpStatus: 401 },
  rate_limited: { ok: false, code: "RRHH_CRON_RATE_LIMITED", health: "degraded",  httpStatus: 429 },
  conflict:     { ok: false, code: "RRHH_CRON_ACTIVE_RUN",   health: "healthy",   httpStatus: 409 },
  partial:      { ok: false, code: "RRHH_CRON_PARTIAL",      health: "degraded",  httpStatus: 503 },
  failed:       { ok: false, code: "RRHH_CRON_FAILED",       health: "unhealthy", httpStatus: 503 },
} as const

type HrCronOutcome = keyof typeof CONTRACT

/** Por qué no corre, o `null` si puede correr. */
export async function hrCronGate(request: NextRequest, job: string): Promise<HrCronOutcome | null> {
  const source = cronRequestSource({ forwardedFor: request.headers.get("x-forwarded-for"), realIp: request.headers.get("x-real-ip") })
  const quota = await consumeFixedWindowLimit(`cron:${job}:${source ?? "unknown"}`, { maxAttempts: 10, lockMs: 60_000 })
  if (!quota.allowed) return "rate_limited"
  const secret = process.env.CRON_SECRET
  if (!secret || !verifyCronSecret(request.headers.get("authorization"), secret)) return "unauthorized"
  return await isRouteOperational(`/api/cron/${job}`) ? null : "disabled"
}

export function hrCronResponse(outcome: HrCronOutcome, extra?: Record<string, unknown>): NextResponse {
  const { ok, code, health, httpStatus } = CONTRACT[outcome]
  return NextResponse.json({ ok, outcome, code, health, ...extra }, { status: httpStatus })
}
