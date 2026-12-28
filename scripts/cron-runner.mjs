#!/usr/bin/env node
/**
 * Small internal cron client. It owns the transport boundary so crontab never
 * invokes wget with a bearer token in a command/log line.
 */

import { fileURLToPath } from "node:url"
import path from "node:path"

const MAX_RESPONSE_BYTES = 32 * 1024

// `codePrefix` por job (no uno global): los crons de Combustibles usan su
// propio contrato (FUEL_CRON_*, lib/combustibles/fuel-cron-contract.ts) y no
// deben fingir ser jobs DTE para que el runner los acepte.
const JOBS = Object.freeze({
  dte: {
    url: "http://app:3000/api/cron/dte-portal-sync",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "DTE_CRON_",
  },
  sales: {
    url: "http://app:3000/api/cron/billing-sales-sync",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "DTE_CRON_",
  },
  chipax: {
    url: "http://app:3000/api/cron/chipax-sync",
    timeoutMs: 10 * 60 * 1_000,
    kind: "sync",
    codePrefix: "DTE_CRON_",
  },
  health: {
    url: "http://app:3000/api/cron/dte-sync-health",
    timeoutMs: 20 * 1_000,
    kind: "health",
    codePrefix: "DTE_HEALTH_",
  },
  "fuel-anomaly-detection": {
    url: "http://app:3000/api/cron/fuel-anomaly-detection",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FUEL_CRON_",
  },
  "fuel-copec-sync": {
    url: "http://app:3000/api/cron/fuel-copec-sync",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FUEL_CRON_",
    internalSecretEnv: "FUEL_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fuel-Cron-Secret",
  },
  "fuel-visionlink-sync": {
    url: "http://app:3000/api/cron/fuel-visionlink-sync",
    // Diario + tramos por hora de 14 días (unas 120 llamadas a VisionLink).
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FUEL_CRON_",
    internalSecretEnv: "FUEL_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fuel-Cron-Secret",
  },
  "fuel-visionlink-hourly": {
    url: "http://app:3000/api/cron/fuel-visionlink-hourly",
    // Tramos por hora de ayer y hoy, más el paso de salud (la primera corrida baja 24 meses de fallas).
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FUEL_CRON_",
    internalSecretEnv: "FUEL_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fuel-Cron-Secret",
  },
  "fuel-statement-notifications": {
    url: "http://app:3000/api/cron/fuel-statement-notifications",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FUEL_CRON_",
  },
  "fleet-onway-sync": {
    url: "http://app:3000/api/cron/fleet-onway-sync",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FLEET_GPS_CRON_",
    internalSecretEnv: "FLEET_GPS_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fleet-Gps-Cron-Secret",
  },
  "fleet-tolls": {
    url: "http://app:3000/api/cron/fleet-tolls",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FLEET_GPS_CRON_",
    internalSecretEnv: "FLEET_GPS_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fleet-Gps-Cron-Secret",
  },
  "fleet-onway-retention": {
    url: "http://app:3000/api/cron/fleet-onway-retention",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FLEET_GPS_CRON_",
    internalSecretEnv: "FLEET_GPS_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fleet-Gps-Cron-Secret",
  },
  "fleet-wialon-sync": {
    url: "http://app:3000/api/cron/fleet-wialon-sync",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FLEET_GPS_CRON_",
    internalSecretEnv: "FLEET_GPS_CRON_INTERNAL_SECRET",
    internalSecretHeader: "X-Fleet-Gps-Cron-Secret",
  },
  // Informe diario de flota (07:00 America/Santiago). Contrato sync estándar
  // con prefijo propio; corre después de los sync GPS y de VisionLink.
  "fleet-daily-report": {
    url: "http://app:3000/api/cron/fleet-daily-report",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FLEET_DAILY_REPORT_",
  },
  // Talana (RR. HH.) → trabajadores: lectura diaria de contratos y ausencias.
  // Sólo `Authorization: Bearer CRON_SECRET`: la ruta no tiene camino de secreto
  // interno ni de origen, igual que los jobs DTE.
  "talana-workers-sync": {
    url: "http://app:3000/api/cron/talana-workers-sync",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "TALANA_CRON_",
  },
  // Recursos Humanos. La diaria espacia sus consultas a Talana; la nocturna baja hasta 100 comprobantes, unos 6 minutos.
  "rrhh-diario": {
    url: "http://app:3000/api/cron/rrhh-diario",
    timeoutMs: 10 * 60 * 1_000,
    kind: "sync",
    codePrefix: "RRHH_CRON_",
  },
  "rrhh-comprobantes": {
    url: "http://app:3000/api/cron/rrhh-comprobantes",
    timeoutMs: 10 * 60 * 1_000,
    kind: "sync",
    codePrefix: "RRHH_CRON_",
  },
  "feedback-sla-reminders": {
    url: "http://app:3000/api/cron/feedback-sla-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "FEEDBACK_CRON_",
  },
  "operational-integrity-scan": {
    url: "http://app:3000/api/cron/operational-integrity-scan",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "INTEGRITY_CRON_",
  },
  "ti-alerts": {
    url: "http://app:3000/api/cron/ti-alerts",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "TI_CRON_",
  },
  "generated-documents-archive": {
    url: "http://app:3000/api/cron/generated-documents-archive",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "GENDOCS_CRON_",
  },
  // PREV-C04: Prevención no tenía ningún job agendado. Comparten prefijo como
  // los tres de DTE: el runner sólo necesita saber qué contrato leer.
  "pdtp-weekly-reminders": {
    url: "http://app:3000/api/cron/pdtp-weekly-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // PRV-14 (auditoría 2026-09-28): la reconciliación del libro PDTP corre a
  // diario y aparte de los recordatorios; la vigilancia de jobs detenidos, cada hora.
  "pdtp-daily-reconcile": {
    url: "http://app:3000/api/cron/pdtp-daily-reconcile",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-cron-staleness": {
    url: "http://app:3000/api/cron/prevention-cron-staleness",
    timeoutMs: 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // PRV-14: el estado de los respaldos lo pedía sólo el propio scheduler de
  // respaldos; si ese contenedor no corría, nadie avisaba.
  "backup-health": {
    url: "http://app:3000/api/cron/backup-health",
    timeoutMs: 60 * 1_000,
    kind: "sync",
    codePrefix: "BACKUP_CRON_",
  },
  "prevention-capa-reminders": {
    url: "http://app:3000/api/cron/prevention-capa-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-training-reminders": {
    url: "http://app:3000/api/cron/prevention-training-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-cphs-alerts": {
    url: "http://app:3000/api/cron/prevention-cphs-alerts",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-incident-reminders": {
    url: "http://app:3000/api/cron/prevention-incident-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-inspection-programs": {
    url: "http://app:3000/api/cron/prevention-inspection-programs",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "prevention-document-ack-reminders": {
    url: "http://app:3000/api/cron/prevention-document-ack-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // F3 (MIPER §9.1): barrido diario del Programa de Trabajo — ocurrencias
  // vencidas y «No se hizo», que el flujo no puede ver en línea.
  "prevention-miper-daily-sweep": {
    url: "http://app:3000/api/cron/prevention-miper-daily-sweep",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // #18: suspende los permisos de trabajo vigentes cuya ventana venció.
  "prevention-permit-expiry": {
    url: "http://app:3000/api/cron/prevention-permit-expiry",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  "pdtp-evidence-integrity": {
    url: "http://app:3000/api/cron/pdtp-evidence-integrity",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // W5-GC (T7a, D13): agendado en modo de prueba. El borrado real lo decide la
  // ruta con `PDTP_EVIDENCE_GC_DELETE` en el servicio app, no este runner.
  "pdtp-evidence-gc": {
    url: "http://app:3000/api/cron/pdtp-evidence-gc",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
  // Auditoría Mantención 2026-11-11: borra las fotos de la app que nunca se
  // anclaron a un registro (más de 7 días con record_id nulo) y sus archivos.
  "mantencion-fotos-huerfanas": {
    url: "http://app:3000/api/cron/mantencion-fotos-huerfanas",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "MANTENCION_CRON_",
  },
  "sst-weekly-alerts": {
    url: "http://app:3000/api/cron/sst-weekly-alerts",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "SST_CRON_",
  },
  "deadline-reminders": {
    url: "http://app:3000/api/cron/deadline-reminders",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "DEADLINE_REMINDERS_",
  },
  // Ajustes de negocio (2026-12): OC atrasada, purga de notificaciones y
  // retención de evidencia PDTP. Los tres usan el contrato sync estándar.
  "purchase-orders-overdue": {
    url: "http://app:3000/api/cron/purchase-orders-overdue",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PURCHASE_ORDERS_OVERDUE_",
  },
  "notifications-retention": {
    url: "http://app:3000/api/cron/notifications-retention",
    timeoutMs: 2 * 60 * 1_000,
    kind: "sync",
    codePrefix: "NOTIFICATIONS_CRON_",
  },
  "pdtp-evidence-retention": {
    url: "http://app:3000/api/cron/pdtp-evidence-retention",
    timeoutMs: 5 * 60 * 1_000,
    kind: "sync",
    codePrefix: "PREVENTION_CRON_",
  },
})

// Mapa de sufijos: cada job combina esto con su propio `codePrefix`, así que
// dos contratos distintos (DTE_CRON_SUCCESS, FUEL_CRON_SUCCESS) comparten la
// misma tabla de exit codes sin que el runner tenga que conocer el prefijo.
const SYNC_OUTCOME_SUFFIXES = new Map([
  ["success", { status: 200, exitCode: 0, ok: true, suffix: "SUCCESS" }],
  ["disabled", { status: 200, exitCode: 0, ok: true, suffix: "DISABLED" }],
  // Un disparo que encontró el candado tomado (`withCronLock` → `skipped`) no
  // es una falla: la corrida anterior sigue haciendo el trabajo. Es el caso de
  // los recordatorios, que no distinguen "conflicto" de "ya lo hizo otro".
  ["skipped", { status: 200, exitCode: 0, ok: true, suffix: "SKIPPED" }],
  ["conflict", { status: 409, exitCode: 2, ok: false, suffix: "ACTIVE_RUN" }],
  ["partial", { status: 503, exitCode: 1, ok: false, suffix: "PARTIAL" }],
  ["failed", { status: 503, exitCode: 1, ok: false, suffix: "FAILED" }],
  ["unauthorized", { status: 401, exitCode: 1, ok: false, suffix: "UNAUTHORIZED" }],
  ["rate_limited", { status: 429, exitCode: 1, ok: false, suffix: "RATE_LIMITED" }],
])

const HEALTH_OUTCOMES = new Map([
  ["healthy", "DTE_HEALTH_OK"],
  ["disabled", "DTE_HEALTH_DISABLED"],
  ["degraded", "DTE_HEALTH_DEGRADED"],
  ["critical", "DTE_HEALTH_CRITICAL"],
])

export async function runCronJob(jobName, options = {}) {
  const job = JOBS[jobName]
  const secret = options.secret ?? process.env.CRON_SECRET
  const fetchImpl = options.fetchImpl ?? fetch
  const log = options.log ?? console.info

  if (!job || !secret) {
    log(JSON.stringify({ job: jobName, code: "DTE_CRON_RUNNER_CONFIGURATION", exitCode: 1 }))
    return 1
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), job.timeoutMs)
  try {
    const headers = { Authorization: `Bearer ${secret}`, Accept: "application/json" }
    const internalSecret = job.internalSecretEnv ? options.internalSecret ?? process.env[job.internalSecretEnv] : undefined
    if (internalSecret && job.internalSecretHeader) headers[job.internalSecretHeader] = internalSecret
    const response = await fetchImpl(job.url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: controller.signal,
    })
    const body = await readBoundedBody(response, MAX_RESPONSE_BYTES)
    const payload = parseJsonContract(body, job.kind, job.codePrefix)
    const exitCode = job.kind === "health"
      ? healthExitCode(response.status, payload)
      : syncExitCode(response.status, payload, job.codePrefix)
    log(JSON.stringify({
      job: jobName,
      status: response.status,
      outcome: payload.outcome,
      code: payload.code,
      exitCode,
    }))
    return exitCode
  } catch (error) {
    const code = error instanceof RunnerContractError
      ? error.code
      : error instanceof DOMException && error.name === "AbortError"
        ? "DTE_CRON_RUNNER_TIMEOUT"
        : "DTE_CRON_RUNNER_TRANSPORT"
    log(JSON.stringify({ job: jobName, code, exitCode: 1 }))
    return 1
  } finally {
    clearTimeout(timer)
  }
}

function syncExitCode(status, payload, codePrefix) {
  const expected = SYNC_OUTCOME_SUFFIXES.get(payload.outcome)
  if (
    !expected ||
    expected.status !== status ||
    payload.ok !== expected.ok ||
    payload.code !== `${codePrefix}${expected.suffix}`
  ) {
    throw new RunnerContractError("DTE_CRON_RUNNER_CONTRACT")
  }
  return expected.exitCode
}

function healthExitCode(status, payload) {
  const expectedCode = HEALTH_OUTCOMES.get(payload.status)
  if (
    status !== 200 ||
    payload.ok !== true ||
    typeof payload.status !== "string" ||
    payload.outcome !== payload.status ||
    !expectedCode ||
    payload.code !== expectedCode
  ) {
    throw new RunnerContractError("DTE_CRON_RUNNER_CONTRACT")
  }
  // A degraded data state is alertable but must not cause Docker to restart a
  // live scheduler. Only transport/auth/schema failure returns non-zero here.
  return 0
}

function parseJsonContract(body, kind, codePrefix) {
  let payload
  try {
    payload = JSON.parse(body)
  } catch {
    throw new RunnerContractError("DTE_CRON_RUNNER_INVALID_JSON")
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.outcome !== "string" || typeof payload.code !== "string") {
    throw new RunnerContractError("DTE_CRON_RUNNER_CONTRACT")
  }
  // Prefijo por job, no un `DTE_CRON_` fijo: los crons de Combustibles usan su
  // propio contrato y no deben fingir ser jobs DTE para que esto los acepte.
  if (kind === "sync" && !payload.code.startsWith(codePrefix)) {
    throw new RunnerContractError("DTE_CRON_RUNNER_CONTRACT")
  }
  return payload
}

async function readBoundedBody(response, limit) {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new RunnerContractError("DTE_CRON_RUNNER_BODY_TOO_LARGE")
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return new TextDecoder().decode(concatChunks(chunks, size))
}

function concatChunks(chunks, size) {
  const output = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

class RunnerContractError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

async function main() {
  const job = process.argv[2]
  const exitCode = await runCronJob(job)
  process.exitCode = exitCode
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main()
}
