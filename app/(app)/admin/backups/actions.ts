"use server"

import { safeActionMessage } from "@/lib/action-error"

import { z } from "zod"
import { db } from "@/db"
import { requirePermission } from "@/lib/auth/can"
import { recordAudit } from "@/lib/audit"
import { createBackupLog, completeBackupLog, getBackupConfig, updateBackupConfig } from "@/lib/services/backups"
import type { BackupConfig } from "@/lib/services/backups"
import { probeCloudreveBackupPath } from "@/lib/services/cloudreve/client"
import { normalizeBackupCloudrevePath } from "@/lib/services/cloudreve/backup"
import { formatBytes } from "@/lib/format-bytes"
import { revalidatePath } from "next/cache"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import path from "node:path"
import fs from "node:fs/promises"
import { todayInChile } from "@/lib/utils"
import { BUILD_ID } from "@/lib/build-info"
import { logger } from "@/lib/logger"
import {
  buildOrchestratorEnv,
  describeFailedStep,
  readBackupStatusForRun,
  successfulBackupCompletion,
} from "@/lib/services/backup-run"

const execFileAsync = promisify(execFile)

export interface BackupActionResult {
  ok: boolean
  message: string
}

export async function triggerManualBackupAction(): Promise<BackupActionResult> {
  let logId: string | null = null
  try {
    const session = await requirePermission("admin:backups")
    const today = todayInChile()

    // ── 1. Registrar inicio en la BD ──────────────────────────────────────
    const log = await createBackupLog({
      backupDate: today,
      trigger: "manual",
      triggeredByUserId: session.user.id,
    })
    logId = log.id

    // ── 2. Localizar el script orquestador ────────────────────────────────
    const scriptsPath = process.env.BACKUP_SCRIPTS_PATH || ""
    const cwd = process.cwd()

    const candidatePaths = [
      ...(scriptsPath ? [path.join(/*turbopackIgnore: true*/ scriptsPath, "backup-orchestrator.sh")] : []),
      path.resolve(/*turbopackIgnore: true*/ cwd, "scripts", "backup-orchestrator.sh"),
      "/srv/bodega/scripts/backup-orchestrator.sh",
    ]

    let orchestratorPath = ""
    for (const p of candidatePaths) {
      try {
        await fs.access(p, fs.constants.X_OK)
        orchestratorPath = p
        break
      } catch { /* not found at this path */ }
    }

    if (!orchestratorPath) {
      // Fallback: maybe the script exists but isn't executable
      for (const p of candidatePaths) {
        try {
          await fs.access(p, fs.constants.F_OK)
          // Make it executable
          await fs.chmod(p, 0o755)
          orchestratorPath = p
          break
        } catch { /* not found */ }
      }
    }

    if (!orchestratorPath) {
      await completeBackupLog(logId, {
        status: "failed",
        errorMessage: "Script backup-orchestrator.sh no encontrado en el servidor",
        errorCode: "SCRIPT_NOT_FOUND",
        appVersion: BUILD_ID,
        hostname: "manual-trigger",
      })
      revalidatePath("/admin/backups")
      return {
        ok: false,
        message:
          "Script de backup no encontrado. Verifica que los scripts estén desplegados " +
          "o configura BACKUP_SCRIPTS_PATH en el entorno.",
      }
    }

    // ── 3. Asegurar directorios ───────────────────────────────────────────
    // `BACKUP_DIR` es una ruta del host, no del almacenamiento de la app, así que estos
    // joins no pasan por `lib/storage`. Llevan el `turbopackIgnore` en línea —igual que
    // `lib/services/backups.ts`— porque sin él Turbopack los evalúa como patrón de archivo
    // y trazaba el proyecto entero: esta sola ruta metía los 10.230 archivos de `storage/`
    // en el artefacto de despliegue.
    const backupDir = process.env.BACKUP_DIR || "/srv/bodega/backups"
    await fs.mkdir(path.join(/*turbopackIgnore: true*/ backupDir, "snapshots"), { recursive: true })
    await fs.mkdir(path.join(/*turbopackIgnore: true*/ backupDir, "pg"), { recursive: true })

    // ── 4. Ejecutar el orquestador ────────────────────────────────────────
    // Leer configuración persistida para timeout y retención
    let backupCfg: BackupConfig = {
      backupHour: 3,
      retentionDays: 30,
      maxAgeHours: 36,
      manualTimeoutMinutes: 30,
      cloudreveBackupsEnabled: false,
      cloudreveBackupsPath: "backups/plataforma",
    }
    try {
      backupCfg = await getBackupConfig()
    } catch { /* usar defaults */ }

    // El mismo entorno que el respaldo diario: la whitelist completa (lo que
    // `env-config.tar.gz` guarda y la subida a Cloudreve necesita para abrir
    // sus credenciales) y no todo process.env.
    const env = buildOrchestratorEnv(process.env, {
      BACKUP_DIR: backupDir,
      BACKUP_RUN_ID: logId,
      APP_VERSION:
        BUILD_ID,
      RETENTION_DAYS: String(backupCfg.retentionDays),
      CLOUDREVE_BACKUP_ENABLED: String(backupCfg.cloudreveBackupsEnabled),
      CLOUDREVE_BACKUP_PATH: backupCfg.cloudreveBackupsPath,
    })

    try {
      await execFileAsync(orchestratorPath, [], {
        env: env as NodeJS.ProcessEnv,
        timeout: backupCfg.manualTimeoutMinutes * 60 * 1000,
        maxBuffer: 10 * 1024 * 1024, // 10 MB
      })
    } catch (err) {
      // El texto de `execFile` lleva la ruta del script y la pantalla lo
      // descarta: el motivo real está en el paso que el orquestador anotó.
      const failure = describeFailedStep(await readBackupStatusForRun(backupDir, logId))
      const { stdout = "", stderr = "" } = err as { stdout?: string; stderr?: string }
      // stderr también: ahí escriben mktemp, tar y node cuando fallan, y sin él
      // el log sólo mostraba el paso, no el motivo.
      logger.error("[admin/backups] el orquestador falló", {
        errorCode: failure.code,
        stdoutTail: stdout.split("\n").slice(-40).join("\n"),
        stderrTail: stderr.split("\n").slice(-20).join("\n"),
      })
      await completeBackupLog(logId, {
        status: "failed",
        errorMessage: failure.message,
        errorCode: failure.code,
        appVersion: BUILD_ID,
        hostname: "manual-trigger",
      })
      revalidatePath("/admin/backups")
      return { ok: false, message: failure.message }
    }

    // ── 5. Registrar las métricas reales del manifiesto ───────────────────
    const status = await readBackupStatusForRun(backupDir, logId)
    const result = await successfulBackupCompletion({
      backupDir,
      status: status ?? { BACKUP_DATE: today },
      cloudrevePath: backupCfg.cloudreveBackupsPath,
      appVersion: BUILD_ID,
    })

    await completeBackupLog(logId, result)

    const totalHuman = result.totalSizeBytes
      ? formatBytes(result.totalSizeBytes)
      : "desconocido"

    revalidatePath("/admin/backups")
    return { ok: true, message: `Backup completado (${totalHuman}).` }
  } catch (err) {
    // Si alcanzamos a crear el registro en BD, marcarlo como fallido
    if (logId) {
      try {
        await completeBackupLog(logId, {
          status: "failed",
          errorMessage:
            safeActionMessage(err, "Error desconocido"),
          errorCode: "BACKUP_FAILED",
          appVersion: BUILD_ID,
          hostname: "manual-trigger",
        })
      } catch { /* ignora error secundario */ }
    }

    revalidatePath("/admin/backups")
    return {
      ok: false,
      message: safeActionMessage(err, "Error al ejecutar backup"),
    }
  }
}

export async function verifyBackupsAction(): Promise<BackupActionResult> {
  try {
    await requirePermission("admin:backups")
    revalidatePath("/admin/backups")
    return { ok: true, message: "Estado actualizado." }
  } catch (err) {
    return {
      ok: false,
      message: safeActionMessage(err, "Error al verificar"),
    }
  }
}

export type BackupConfigUpdateResult =
  | { ok: true; config: BackupConfig; message: string }
  | { ok: false; message: string }

const BACKUP_CONFIG_FIELD_LABELS: Record<keyof BackupConfig, string> = {
  backupHour:              "hora del respaldo",
  retentionDays:           "días de retención",
  maxAgeHours:             "alerta de antigüedad",
  manualTimeoutMinutes:    "timeout manual",
  cloudreveBackupsEnabled: "respaldo en Cloudreve",
  cloudreveBackupsPath:    "carpeta de respaldo en Cloudreve",
}

/**
 * Lo que la acción acepta del cliente: sólo las claves de la política, con su
 * tipo. Una clave desconocida se rechaza (`strict`) en vez de llegar a la
 * bitácora como «Cambio de undefined». Los rangos los valida el servicio, que
 * comparten el cron y los scripts; aquí se traducen (`BACKUP_CONFIG_RANGE_HINTS`).
 */
const backupConfigInputSchema = z.object({
  backupHour:              z.number().int(),
  retentionDays:           z.number().int(),
  maxAgeHours:             z.number().int(),
  manualTimeoutMinutes:    z.number().int(),
  cloudreveBackupsEnabled: z.boolean(),
  cloudreveBackupsPath:    z.string().max(500),
}).partial().strict()

/**
 * UIUX-71: el cambio de política se audita y el error se dice en español.
 *
 * Antes la excepción del servicio (`retentionDays must be 1-365`) llegaba tal
 * cual al navegador —en inglés— y bajar la retención, que borra respaldos, no
 * dejaba rastro en la bitácora.
 *
 * Revisión 2026-12-08: la entrada se valida con zod, se audita sólo lo que
 * cambió y la auditoría va en la misma transacción que el cambio (antes, si la
 * bitácora fallaba, la política quedaba cambiada sin rastro).
 */
export async function updateBackupConfigAction(
  input: unknown,
): Promise<BackupConfigUpdateResult> {
  let session
  try {
    session = await requirePermission("admin:backups")
  } catch {
    return { ok: false, message: "No tiene permisos para cambiar la configuración de respaldos." }
  }
  const parsed = backupConfigInputSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, message: "La configuración de respaldos recibida no es válida. Recarga la página e inténtalo de nuevo." }
  }
  const data = parsed.data
  const keys = (Object.keys(data) as (keyof BackupConfig)[]).filter((key) => data[key] !== undefined)
  const labelFor = (fields: (keyof BackupConfig)[]) =>
    fields.length === 1 ? BACKUP_CONFIG_FIELD_LABELS[fields[0]!] : "configuración de respaldos"
  const actor = { userId: session.user.id, userEmail: session.user.email ?? undefined }
  try {
    const { after, changed } = await db.transaction(async (tx) => {
      const before = await getBackupConfig(tx)
      const after = await updateBackupConfig(data, tx)
      const changed = keys.filter((key) => before[key] !== after[key])
      if (changed.length > 0) {
        await recordAudit({
          ...actor,
          action:     "update",
          entityType: "backup_settings",
          entityId:   "default",
          oldState:   Object.fromEntries(changed.map((key) => [key, before[key]])),
          newState:   Object.fromEntries(changed.map((key) => [key, after[key]])),
          reason:     `Cambio de ${labelFor(changed)}`,
        }, tx)
      }
      return { after, changed }
    })

    revalidatePath("/admin/backups")
    if (changed.length === 0) {
      return { ok: true, config: after, message: `Sin cambios: ${labelFor(keys)} ya tenía ese valor.` }
    }
    return { ok: true, config: after, message: `Guardado: ${labelFor(changed)} actualizado.` }
  } catch (err) {
    return { ok: false, message: backupConfigErrorMessage(err, labelFor(keys)) }
  }
}

/**
 * El servicio valida en inglés (`retentionDays must be 1-365`) porque lo
 * comparten el cron y los scripts. El texto que lee el administrador se arma
 * acá: rango fuera de límites → frase en español; cualquier otra causa, el
 * mensaje seguro de la acción.
 */
const BACKUP_CONFIG_RANGE_HINTS: Record<string, string> = {
  backupHour:           "La hora del respaldo debe estar entre 0 y 23.",
  retentionDays:        "Los días de retención deben estar entre 1 y 365.",
  maxAgeHours:          "La alerta de antigüedad debe estar entre 1 y 168 horas.",
  manualTimeoutMinutes: "El timeout manual debe estar entre 5 y 120 minutos.",
}

function backupConfigErrorMessage(err: unknown, fieldLabel: string): string {
  const raw = safeActionMessage(err, "")
  const field = Object.keys(BACKUP_CONFIG_RANGE_HINTS).find((key) => raw.includes(`${key} must be`))
  if (field) return BACKUP_CONFIG_RANGE_HINTS[field]!
  return safeActionMessage(err, `No se pudo guardar ${fieldLabel}. Revisa el valor e inténtalo de nuevo.`)
}

/** Prueba la conexión a la carpeta de respaldos de Cloudreve con la config vigente. */
export async function probeCloudreveBackupAction(): Promise<{ ok: boolean; message: string }> {
  try {
    await requirePermission("admin:backups")
  } catch {
    return { ok: false, message: "No tiene permisos para probar la conexión." }
  }
  try {
    const config = await getBackupConfig()
    return await probeCloudreveBackupPath(normalizeBackupCloudrevePath(config.cloudreveBackupsPath))
  } catch (error) {
    return { ok: false, message: safeActionMessage(error, "No fue posible probar la conexión con Cloudreve.") }
  }
}
