/**
 * Tarea de cada mañana de Recursos Humanos (`docs/rrhh/contrato.md`, § 8), después de la sincronización de trabajadores.
 * Cada paso corre aunque el anterior falle: que Talana no responda no puede dejar sin aviso un contrato que termina.
 */
import type { NextRequest } from "next/server"
import { db } from "@/db"
import { hrCronGate, hrCronResponse } from "@/lib/integrations/talana/hr/hr-cron"
import { errorCodeOf, HrTransferFailure } from "@/lib/integrations/talana/hr/hr-failure"
import { loadHrTransferSettings } from "@/lib/integrations/talana/hr/hr-settings"
import { HR_TRANSFER_JOB, runHrTransfer } from "@/lib/integrations/talana/hr/hr-transfer"
import { logger } from "@/lib/logger"
import { withCronLock } from "@/lib/services/cron-lock"
import { runHrDailyAlerts } from "@/lib/services/hr/alerts"
import { remindUnresolvedAbsences, reroutePendingAbsences } from "@/lib/services/hr/approvals"
import { grantProgressiveDays } from "@/lib/services/hr/balances"
import { todayInChile } from "@/lib/utils"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 600

const JOB = "rrhh-diario"

const STEPS: Array<[name: string, run: () => Promise<Record<string, unknown>>]> = [
  ["traslado", transfer],
  ["progresivos", () => grantProgressiveDays(todayInChile())],
  ["reasignar", reroute],
  ["recordar", () => remindUnresolvedAbsences(todayInChile())],
  ["avisos", () => runHrDailyAlerts()],
]

export async function GET(request: NextRequest) {
  const rejected = await hrCronGate(request, JOB)
  if (rejected) return hrCronResponse(rejected)

  const steps: Record<string, object> = {}
  const failed: string[] = []
  try {
    const run = await withCronLock(JOB, async () => {
      for (const [name, step] of STEPS) {
        try {
          const result = await step()
          // Con alguien sin hacer el paso falló, aunque el resto haya quedado hecho.
          steps[name] = { ok: !result.failed, ...result }
          if (result.failed) failed.push(name)
        } catch (error) {
          const code = errorCodeOf(error)
          logger.error("[cron/rrhh-diario]", { step: name, code })
          steps[name] = { ok: false, code }
          failed.push(name)
        }
      }
      // Lanzar deja la corrida como fallida en la bitácora. Los pasos que corrieron ya hicieron lo suyo.
      if (failed.length > 0) throw new Error(`Pasos que fallaron: ${failed.join(", ")}`)
      return steps
    })
    return "skipped" in run ? hrCronResponse("conflict") : hrCronResponse("success", { steps })
  } catch (error) {
    if (failed.length > 0) return hrCronResponse("partial", { failed, steps })
    logger.error("[cron/rrhh-diario]", { code: errorCodeOf(error) })
    return hrCronResponse("failed")
  }
}

/** Según la configuración. Si se detuvo o alguien no se pudo guardar, el paso falló aunque la corrida haya terminado. */
async function transfer() {
  const { mode } = await loadHrTransferSettings()
  if (mode === "off") return { mode }
  const result = await withCronLock(HR_TRANSFER_JOB, () => runHrTransfer({ trigger: "cron", mode }), { ledger: false })
  // Alguien lo está corriendo a mano.
  if ("skipped" in result) return { mode, skipped: true }
  if (result.status !== "success") throw new HrTransferFailure(result.status === "blocked" ? "HR_TRANSFER_BLOCKED" : "HR_TRANSFER_PARTIAL")
  return { mode, runId: result.runId }
}

async function reroute() {
  const { moved, failed, notify } = await reroutePendingAbsences(db)
  await notify()
  return { moved, failed }
}
