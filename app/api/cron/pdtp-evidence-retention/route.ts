/**
 * GET /api/cron/pdtp-evidence-retention
 *
 * Job **mensual** de retención de la evidencia PDTP. Lee
 * `ops.pdtp.evidence_retention_days`, calcula los registros de
 * `pdtp_evidence_uploads` más viejos que ese plazo y separa los que alguna
 * fila referencia (`expiredLinked`) de los que nadie referencia
 * (`expiredUnlinked`).
 *
 * **Modo de prueba por defecto**, igual que el GC de huérfanos: no borra nada
 * salvo que el servicio `app` tenga `PDTP_EVIDENCE_RETENTION_DELETE=true`.
 * `?dryRun=true` fuerza el modo seguro aunque la variable esté encendida. La
 * evidencia vinculada —y en particular la de una CAPA u ocurrencia abierta—
 * nunca se borra: queda en el informe para disposición manual.
 *
 * La lógica vive en `lib/services/pdtp/evidence-retention.ts`; acá sólo se
 * resuelve el modo, se toma el lock y se responde con el contrato del runner
 * (`outcome` + `code`, prefijo `PREVENTION_CRON_`).
 */
export const dynamic = "force-dynamic"
// Recorre el registro de subidas completo y borra archivos: sin cota, un corte
// por timeout de plataforma dejaría la corrida a medias sin señal accionable.
export const maxDuration = 300
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { withCronLock } from "@/lib/services/cron-lock"
import { runPdtpEvidenceRetention } from "@/lib/services/pdtp/evidence-retention"

const JOB = "pdtp-evidence-retention"
const DELETE_ENV_FLAG = "PDTP_EVIDENCE_RETENTION_DELETE"

/** Borrado real sólo con la variable encendida y sin `?dryRun=true`. */
function resolveMode(req: NextRequest): { dryRun: boolean; deleteUnlinked: boolean } {
  const deleteUnlinked = process.env[DELETE_ENV_FLAG] === "true"
  const forcedDryRun = req.nextUrl.searchParams.get("dryRun") === "true"
  return { dryRun: forcedDryRun || !deleteUnlinked, deleteUnlinked }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    logger.error(`[cron/${JOB}] CRON_SECRET is not configured`)
    return NextResponse.json({ ok: false, outcome: "failed", code: "PREVENTION_CRON_CONFIGURATION", error: "Cron secret not configured" }, { status: 500 })
  }
  if (!verifyCronSecret(req.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, outcome: "unauthorized", code: "PREVENTION_CRON_UNAUTHORIZED", error: "Unauthorized" }, { status: 401 })
  }

  const { dryRun, deleteUnlinked } = resolveMode(req)
  try {
    const outcome = await withCronLock(JOB, () => runPdtpEvidenceRetention({ dryRun, deleteUnlinked }))
    if ("skipped" in outcome) {
      return NextResponse.json({ ok: true, outcome: "skipped", code: "PREVENTION_CRON_SKIPPED", reason: outcome.reason })
    }
    logger.info(`[cron/${JOB}] completado`, { ...outcome, sample: outcome.sample.length })
    return NextResponse.json({
      ok: true,
      outcome: "success",
      code: "PREVENTION_CRON_SUCCESS",
      dryRun: outcome.dryRun,
      deleteUnlinked: outcome.deleteUnlinked,
      retentionDays: outcome.retentionDays,
      cutoff: outcome.cutoff,
      scanned: outcome.scanned,
      expiredLinked: outcome.expiredLinked,
      expiredUnlinked: outcome.expiredUnlinked,
      retainedOpen: outcome.retainedOpen,
      deleted: outcome.deleted,
      failed: outcome.failed,
      sample: outcome.sample,
    })
  } catch (err) {
    logger.error(`[cron/${JOB}] failed`, err)
    return NextResponse.json({ ok: false, outcome: "failed", code: "PREVENTION_CRON_FAILED", error: "Internal cron error" }, { status: 503 })
  }
}
