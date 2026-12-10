/**
 * lib/services/pdtp/evidence-retention.ts
 *
 * Retención de la evidencia PDTP (`storage/pdtp-evidence/`), pedida por el
 * ajuste `ops.pdtp.evidence_retention_days`.
 *
 * El GC (`evidence-gc.ts`) ya barre archivos **huérfanos** —los que ninguna
 * fila referencia—. Esto es otra cosa: una política de retención sobre archivos
 * con dueño. Por eso los candidatos se calculan desde `pdtp_evidence_uploads`
 * (el registro que deja cada subida), no desde el directorio.
 *
 * Dos reglas que no se negocian:
 *
 *  1. **Modo de prueba por defecto.** La corrida informa cuántas evidencias
 *     vencieron y no borra nada. El borrado real exige dos condiciones a la
 *     vez: `dryRun: false` y `deleteUnlinked: true`; la ruta sólo pasa la
 *     segunda con `PDTP_EVIDENCE_RETENTION_DELETE=true` en el servidor.
 *  2. **La evidencia vinculada no se borra, nunca.** Una ruta referenciada por
 *     una ejecución, una CAPA, una ocurrencia programada, una solicitud de
 *     resultado o el historial de envíos queda en el informe
 *     (`expiredLinked`) para disposición manual. Si además su referencia
 *     pertenece a una CAPA u ocurrencia **abierta**, se cuenta aparte
 *     (`retainedOpen`): ese archivo es prueba de un caso vivo y borrarlo
 *     destruiría el respaldo de una acción en curso.
 *
 * Cada corrida deja una fila `pdtp_evidence_retention` en `audit_log` —incluso
 * en seco y aunque no haya vencidos—: es la constancia de que la revisión se
 * hizo, que es lo que una política de retención tiene que poder demostrar.
 */
import { and, eq, inArray, lt, notInArray } from "drizzle-orm"
import { db } from "@/db"
import {
  pdtpEvidenceUploads,
  pdtpExecutions,
  pdtpScheduledInstanceOutcomeRequests,
  pdtpScheduledInstances,
  preventionCapaActions,
  preventionCapaEvidence,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { logger } from "@/lib/logger"
import { removeFile } from "@/lib/storage/helpers"
import { resolvePdtpEvidenceFile } from "@/lib/storage/config"
import { getPdtpEvidenceRetentionDays } from "@/lib/services/system-settings"
import { collectPdtpEvidenceReferences, isPdtpEvidencePath, type PdtpEvidenceReference } from "./evidence-references"
import { deletePdtpEvidenceUploads } from "./evidence-uploads"

/** Estados en que una CAPA ya no es un caso vivo. */
const CAPA_TERMINAL_STATUSES = ["closed", "cancelled"] as const
/** Estados en que una ocurrencia programada (la «inspección» del PDTP) terminó. */
const INSTANCE_TERMINAL_STATUSES = ["completed", "cancelled", "not_applicable"] as const

/** `inArray` viaja como parámetros: se consulta por tandas para no pasarse del límite. */
const QUERY_CHUNK = 500
/** Nombres que guarda la fila de auditoría; el resto se cuenta. */
const AUDIT_PATH_LIMIT = 200
/** Nombres que devuelve la ruta del cron: el runner lee como máximo 32 KiB. */
const RESPONSE_SAMPLE_LIMIT = 20

export interface RunPdtpEvidenceRetentionOptions {
  /**
   * `true` (default) sólo informa. El borrado real exige además
   * `deleteUnlinked: true`: dos llaves para una acción destructiva.
   */
  dryRun?: boolean
  /** Sólo la ruta del cron lo enciende, y sólo con `PDTP_EVIDENCE_RETENTION_DELETE=true`. */
  deleteUnlinked?: boolean
  /** Días de retención. Sin valor se lee `ops.pdtp.evidence_retention_days`. */
  retentionDays?: number
  /** Instante de corte; existe para que las pruebas no dependan del reloj. */
  now?: Date
  /** Quién pidió la corrida. `null`/ausente = el cron. */
  actorUserId?: string | null
}

export interface PdtpEvidenceRetentionResult {
  dryRun: boolean
  deleteUnlinked: boolean
  retentionDays: number
  cutoff: string
  /** Registros de subida vencidos (anteriores al corte). */
  scanned: number
  /** Vencidos que alguna fila referencia: se informan, no se borran. */
  expiredLinked: number
  /** Vencidos sin ninguna referencia: los únicos candidatos a borrado. */
  expiredUnlinked: number
  /**
   * Subconjunto de `expiredLinked` cuya referencia es una CAPA u ocurrencia
   * abierta (o una ejecución todavía en borrador). Queda en el informe para
   * disposición manual.
   */
  retainedOpen: number
  /** Archivos/registros efectivamente borrados. Siempre 0 en modo de prueba. */
  deleted: number
  failed: number
  /** Muestra acotada de rutas afectadas; la lista completa va a la auditoría. */
  sample: string[]
}

function chunked<T>(items: readonly T[], size = QUERY_CHUNK): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))
  return chunks
}

type OwnerIdsBySource = {
  capa: Set<string>
  instance: Set<string>
  outcomeRequest: Set<string>
  execution: Set<string>
}

/**
 * Qué referencias del universo vencido pertenecen a un caso todavía abierto.
 * Se consulta por id de la fila dueña —las referencias ya traen `ownerId`—, así
 * que son búsquedas por clave primaria y no un escaneo de cada tabla.
 */
async function loadOpenOwnerIds(references: readonly PdtpEvidenceReference[]): Promise<OwnerIdsBySource> {
  const ids: Record<keyof OwnerIdsBySource, Set<string>> = {
    capa: new Set(),
    instance: new Set(),
    outcomeRequest: new Set(),
    execution: new Set(),
  }
  for (const reference of references) {
    if (reference.source === "capa") ids.capa.add(reference.ownerId)
    else if (reference.source === "instance") ids.instance.add(reference.ownerId)
    else if (reference.source === "outcome_request") ids.outcomeRequest.add(reference.ownerId)
    else if (reference.source === "execution") ids.execution.add(reference.ownerId)
  }

  const open: OwnerIdsBySource = {
    capa: new Set(),
    instance: new Set(),
    outcomeRequest: new Set(),
    execution: new Set(),
  }

  for (const chunk of chunked([...ids.capa])) {
    const rows = await db
      .select({ id: preventionCapaEvidence.id })
      .from(preventionCapaEvidence)
      .innerJoin(preventionCapaActions, eq(preventionCapaActions.id, preventionCapaEvidence.actionId))
      .where(and(
        inArray(preventionCapaEvidence.id, chunk),
        notInArray(preventionCapaActions.status, [...CAPA_TERMINAL_STATUSES]),
      ))
    for (const row of rows) open.capa.add(row.id)
  }

  for (const chunk of chunked([...ids.instance])) {
    const rows = await db
      .select({ id: pdtpScheduledInstances.id })
      .from(pdtpScheduledInstances)
      .where(and(
        inArray(pdtpScheduledInstances.id, chunk),
        notInArray(pdtpScheduledInstances.status, [...INSTANCE_TERMINAL_STATUSES]),
      ))
    for (const row of rows) open.instance.add(row.id)
  }

  for (const chunk of chunked([...ids.outcomeRequest])) {
    const rows = await db
      .select({ id: pdtpScheduledInstanceOutcomeRequests.id })
      .from(pdtpScheduledInstanceOutcomeRequests)
      .innerJoin(
        pdtpScheduledInstances,
        eq(pdtpScheduledInstances.id, pdtpScheduledInstanceOutcomeRequests.instanceId),
      )
      .where(and(
        inArray(pdtpScheduledInstanceOutcomeRequests.id, chunk),
        notInArray(pdtpScheduledInstances.status, [...INSTANCE_TERMINAL_STATUSES]),
      ))
    for (const row of rows) open.outcomeRequest.add(row.id)
  }

  // Una ejecución todavía en borrador no se envió: su evidencia es de un caso
  // abierto. Las enviadas/aprobadas/rechazadas ya son registro histórico.
  for (const chunk of chunked([...ids.execution])) {
    const rows = await db
      .select({ id: pdtpExecutions.id })
      .from(pdtpExecutions)
      .where(and(inArray(pdtpExecutions.id, chunk), eq(pdtpExecutions.status, "draft")))
    for (const row of rows) open.execution.add(row.id)
  }

  return open
}

function referencesOpenCase(references: readonly PdtpEvidenceReference[], open: OwnerIdsBySource): boolean {
  return references.some((reference) => {
    if (reference.source === "capa") return open.capa.has(reference.ownerId)
    if (reference.source === "instance") return open.instance.has(reference.ownerId)
    if (reference.source === "outcome_request") return open.outcomeRequest.has(reference.ownerId)
    if (reference.source === "execution") return open.execution.has(reference.ownerId)
    // El historial de envíos no es un caso abierto: sólo conserva la traza.
    return false
  })
}

/**
 * Corre la revisión de retención. Ver el docblock del módulo para las reglas.
 *
 * No lanza por un archivo que no se puede borrar: lo cuenta en `failed` y sigue
 * con el resto, porque una corrida mensual que aborta en el primer error deja
 * los demás vencidos sin tratar hasta el mes siguiente.
 */
export async function runPdtpEvidenceRetention(
  options: RunPdtpEvidenceRetentionOptions = {},
): Promise<PdtpEvidenceRetentionResult> {
  const dryRun = options.dryRun ?? true
  const deleteUnlinked = options.deleteUnlinked ?? false
  const retentionDays = options.retentionDays ?? await getPdtpEvidenceRetentionDays()
  const now = options.now ?? new Date()
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()

  const expired = await db
    .select({ path: pdtpEvidenceUploads.path })
    .from(pdtpEvidenceUploads)
    .where(lt(pdtpEvidenceUploads.createdAt, cutoff))

  const result: PdtpEvidenceRetentionResult = {
    dryRun,
    deleteUnlinked,
    retentionDays,
    cutoff,
    scanned: expired.length,
    expiredLinked: 0,
    expiredUnlinked: 0,
    retainedOpen: 0,
    deleted: 0,
    failed: 0,
    sample: [],
  }

  if (expired.length === 0) {
    await auditRetention(result, options.actorUserId ?? null)
    logger.info("[pdtp/evidence-retention] sin evidencias vencidas", { retentionDays, cutoff, dryRun })
    return result
  }

  // Las referencias se resuelven ANTES de tocar un archivo: si la consulta
  // falla, la corrida falla y no se borra nada. Frente a la duda, se conserva.
  const referencesByPath = new Map<string, PdtpEvidenceReference[]>()
  for (const reference of await collectPdtpEvidenceReferences()) {
    if (!isPdtpEvidencePath(reference.path)) continue
    const list = referencesByPath.get(reference.path)
    if (list) list.push(reference)
    else referencesByPath.set(reference.path, [reference])
  }

  const expiredPaths = expired.map((row) => row.path)
  const expiredReferences = expiredPaths.flatMap((path) => referencesByPath.get(path) ?? [])
  const openOwners = expiredReferences.length > 0
    ? await loadOpenOwnerIds(expiredReferences)
    : { capa: new Set<string>(), instance: new Set<string>(), outcomeRequest: new Set<string>(), execution: new Set<string>() }

  const unlinked: string[] = []
  for (const path of expiredPaths) {
    const references = referencesByPath.get(path) ?? []
    if (references.length === 0) {
      unlinked.push(path)
      continue
    }
    result.expiredLinked += 1
    if (referencesOpenCase(references, openOwners)) result.retainedOpen += 1
    result.sample.push(path)
  }
  result.expiredUnlinked = unlinked.length

  if (dryRun || !deleteUnlinked) {
    // El modo seguro también lista los no vinculados: son los que se borrarían
    // al encender `PDTP_EVIDENCE_RETENTION_DELETE`.
    result.sample.push(...unlinked)
    result.sample = result.sample.slice(0, RESPONSE_SAMPLE_LIMIT)
    await auditRetention(result, options.actorUserId ?? null)
    logger.info("[pdtp/evidence-retention] revisión sin borrado", {
      ...result,
      sample: undefined,
      retentionDays,
      cutoff,
    })
    return result
  }

  const deletedPaths: string[] = []
  for (const path of unlinked) {
    const absolutePath = resolvePdtpEvidenceFile(path)
    if (!absolutePath) {
      // Una ruta que no es del directorio PDTP no se toca desde este job.
      result.failed += 1
      logger.warn("[pdtp/evidence-retention] ruta no resoluble; se conserva", { path })
      continue
    }
    try {
      await removeFile(absolutePath)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        result.failed += 1
        logger.warn("[pdtp/evidence-retention] no se pudo borrar el archivo", { path, err })
        continue
      }
      // El archivo ya no estaba: el registro de subida es lo que sobra.
    }
    deletedPaths.push(path)
  }

  if (deletedPaths.length > 0) {
    try {
      await deletePdtpEvidenceUploads(deletedPaths)
    } catch (err) {
      // Los archivos ya se borraron: una fila de registro huérfana no autoriza
      // nada (la ruta no existe), así que se registra y la corrida sigue.
      logger.error("[pdtp/evidence-retention] no se pudo limpiar el registro de subidas", {
        err,
        count: deletedPaths.length,
      })
    }
  }

  result.deleted = deletedPaths.length
  result.sample.push(...deletedPaths)
  result.sample = result.sample.slice(0, RESPONSE_SAMPLE_LIMIT)

  await auditRetention(result, options.actorUserId ?? null)
  if (result.deleted > 0) await notifyBackupAdmins(result)
  logger.info("[pdtp/evidence-retention] borrado aplicado", {
    ...result,
    sample: undefined,
    retentionDays,
    cutoff,
  })
  return result
}

/**
 * La constancia de la corrida. Se audita incluso cuando no hubo nada vencido:
 * con una cadencia mensual, una fila al mes es exactamente lo que permite
 * responder «esta política se revisó y no había nada que retirar». La auditoría
 * no puede tumbar un borrado ya hecho; en ese caso el log lleva los mismos datos.
 */
async function auditRetention(result: PdtpEvidenceRetentionResult, actorUserId: string | null): Promise<void> {
  const at = new Date().toISOString()
  try {
    await recordAudit({
      userId: actorUserId,
      action: "delete",
      entityType: "pdtp_evidence_retention",
      entityId: `${result.dryRun || !result.deleteUnlinked ? "dry-run" : "apply"}@${at}`,
      entityCode: result.dryRun || !result.deleteUnlinked ? "dry-run" : "apply",
      newState: {
        dryRun: result.dryRun,
        deleteUnlinked: result.deleteUnlinked,
        retentionDays: result.retentionDays,
        cutoff: result.cutoff,
        scanned: result.scanned,
        expiredLinked: result.expiredLinked,
        expiredUnlinked: result.expiredUnlinked,
        retainedOpen: result.retainedOpen,
        deleted: result.deleted,
        failed: result.failed,
        sample: result.sample.slice(0, AUDIT_PATH_LIMIT),
      },
      reason: result.dryRun || !result.deleteUnlinked
        ? `Revisión de retención de evidencia PDTP (${result.retentionDays} días) en modo de prueba: no se borró nada; los conteos son lo que se habría borrado.`
        : `Retención de evidencia PDTP (${result.retentionDays} días): se borraron ${result.deleted} archivos sin referencia. La evidencia vinculada se conservó.`,
    })
  } catch (err) {
    logger.error("[pdtp/evidence-retention] no se pudo auditar la corrida", { err, ...result, sample: undefined })
  }
}

/**
 * Aviso a quien administra respaldos (`admin:backups`) cuando hubo borrado
 * real. Sin destinatarios —o sin la tabla de permisos sembrada— no hace nada:
 * `notifyManyUser` es de disparo y olvido y nunca tumba la corrida.
 */
async function notifyBackupAdmins(result: PdtpEvidenceRetentionResult): Promise<void> {
  try {
    const [{ getUserIdsWithPermission }, { notifyManyUser }] = await Promise.all([
      import("@/lib/services/notification-targeting"),
      import("@/lib/services/notification-create"),
    ])
    const userIds = await getUserIdsWithPermission("admin:backups")
    if (userIds.length === 0) return
    await notifyManyUser(userIds, {
      type: "system_alert",
      title: `Retención de evidencia PDTP: ${result.deleted} archivos borrados`,
      body: `Se retiraron ${result.deleted} archivos no vinculados con más de ${result.retentionDays} días. ` +
        `${result.expiredLinked} evidencias vencidas siguen vinculadas y se conservaron` +
        `${result.retainedOpen > 0 ? ` (${result.retainedOpen} de casos abiertos)` : ""}. Revisa la bitácora «pdtp_evidence_retention».`,
      entityType: "pdtp_evidence_retention",
      entityId: result.cutoff,
      entityHref: "/admin/auditoria",
    })
  } catch (err) {
    logger.warn("[pdtp/evidence-retention] no se pudo avisar a admin:backups", err)
  }
}
