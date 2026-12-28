/** Descarga nocturna de los comprobantes de vacaciones de Talana (`docs/rrhh/contrato.md`, § 8). */
import type { NextRequest } from "next/server"
import { hrCronGate, hrCronResponse } from "@/lib/integrations/talana/hr/hr-cron"
import { errorCodeOf } from "@/lib/integrations/talana/hr/hr-failure"
import { HR_RECEIPTS_JOB, runHrReceipts } from "@/lib/integrations/talana/hr/hr-receipts"
import { loadHrTransferSettings } from "@/lib/integrations/talana/hr/hr-settings"
import { logger } from "@/lib/logger"
import { withCronLock } from "@/lib/services/cron-lock"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 600

export async function GET(request: NextRequest) {
  const rejected = await hrCronGate(request, HR_RECEIPTS_JOB)
  if (rejected) return hrCronResponse(rejected)
  try {
    const result = await withCronLock(HR_RECEIPTS_JOB, async () => (
      // Apagado también queda anotado que corrió: si no, la revisión de salud daría la tarea por caída.
      (await loadHrTransferSettings()).mode === "apply" ? runHrReceipts() : { off: true as const }
    ))
    if ("skipped" in result) return hrCronResponse("conflict")
    return "off" in result ? hrCronResponse("disabled", { reason: "el traslado no está aplicando" }) : hrCronResponse("success", { ...result })
  } catch (error) {
    const errorCode = errorCodeOf(error)
    logger.error("[cron/rrhh-comprobantes]", { code: errorCode })
    return hrCronResponse("failed", { errorCode })
  }
}
