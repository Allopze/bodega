import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import {
  preventionHealthClinicalPayloads,
  preventionHealthRecords,
  preventionSensitiveAccessAudit,
  preventionSurveillanceEnrollments,
  preventionSurveillancePrograms,
  worksites,
  workers,
} from "@/db/schema"
import { worksiteScopeSqlFor, type WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import {
  decryptPreventionPayload,
  encryptPreventionPayload,
} from "@/lib/security/prevention-field-encryption"
import type { RequestContext } from "@/lib/services/prevention-documents/utils"
import { addDaysToPlainDate, formatDate, todayInChile } from "@/lib/utils"

const healthRecordCreateSchema = z.object({
  workerId: z.string().min(1),
  worksiteId: z.string().min(1),
  recordType: z.enum(["aptitud", "vigilancia", "examen_ocupacional", "evaluacion_exposicion"]),
  fitnessStatus: z.enum(["pendiente", "apto", "apto_con_restricciones", "no_apto"]),
  restrictionsSummary: z.string().trim().max(1000).optional().nullable(),
  validFrom: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
  issuerName: z.string().trim().max(200).optional().nullable(),
  providerName: z.string().trim().max(200).optional().nullable(),
  clinicalPayload: z.record(z.string(), z.unknown()),
})

interface SensitiveAccessContext {
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
  purpose: string
}

export interface HealthRestrictionProjection {
  id: string
  workerId: string
  worksiteId: string
  recordType: string
  status: string
  fitnessStatus: string
  restrictionsSummary: string | null
  validFrom: string | null
  validUntil: string | null
  issuerName: string | null
  providerName: string | null
}

function hasPermission(permissions: readonly string[], permission: string) {
  return permissions.includes(permission)
}

function validatePurpose(purpose: string) {
  const normalized = purpose.trim()
  if (normalized.length < 3 || normalized.length > 300) {
    throw new Error("Debes indicar un propósito válido para el acceso sensible.")
  }
  return normalized
}

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

async function auditSensitiveAccess(args: {
  recordId: string
  workerId: string
  worksiteId: string
  ctx: RequestContext
  action: "create" | "read_restrictions" | "read_clinical" | "export"
  purpose: string
  outcome: "granted" | "denied"
  reasonCode?: string
}) {
  await db.insert(preventionSensitiveAccessAudit).values({
    id: `psa-${nanoid()}`,
    domain: "health",
    entityId: args.recordId,
    subjectWorkerId: args.workerId,
    worksiteId: args.worksiteId,
    actorUserId: args.ctx.userId,
    action: args.action,
    purpose: args.purpose,
    outcome: args.outcome,
    reasonCode: args.reasonCode ?? null,
    ip: args.ctx.ip ?? null,
    userAgent: args.ctx.userAgent ?? null,
    createdAt: new Date().toISOString(),
  })
}

function toRestrictionProjection(record: typeof preventionHealthRecords.$inferSelect): HealthRestrictionProjection {
  return {
    id: record.id,
    workerId: record.workerId,
    worksiteId: record.worksiteId,
    recordType: record.recordType,
    status: record.status,
    fitnessStatus: record.fitnessStatus,
    restrictionsSummary: record.restrictionsSummary,
    validFrom: record.validFrom,
    validUntil: record.validUntil,
    issuerName: record.issuerName,
    providerName: record.providerName,
  }
}

export async function createPreventionHealthRecord(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  if (!hasPermission(args.permissions, "prevention:health:upload_clinical")) {
    throw new Error("No tienes autorización clínica nominativa.")
  }
  const input = healthRecordCreateSchema.parse(args.input)
  if (!scopeAllows(args.scope, input.worksiteId)) throw new Error("Registro no encontrado o fuera de alcance.")
  const [worker] = await db.select({ id: workers.id, worksiteId: workers.worksiteId, isActive: workers.isActive })
    .from(workers).where(and(eq(workers.id, input.workerId), eq(workers.worksiteId, input.worksiteId)))
  if (!worker?.isActive) throw new Error("Trabajador no encontrado o fuera de alcance.")
  const serializedLength = Buffer.byteLength(JSON.stringify(input.clinicalPayload), "utf8")
  if (serializedLength > 100_000) throw new Error("El payload clínico supera el máximo permitido.")

  const id = `phr-${nanoid()}`
  const encrypted = encryptPreventionPayload(input.clinicalPayload, `health:${id}`)
  const now = new Date().toISOString()
  const record = await db.transaction(async (tx) => {
    const [created] = await tx.insert(preventionHealthRecords).values({
      id,
      workerId: input.workerId,
      worksiteId: input.worksiteId,
      recordType: input.recordType,
      status: "vigente",
      fitnessStatus: input.fitnessStatus,
      restrictionsSummary: input.restrictionsSummary || null,
      validFrom: input.validFrom || null,
      validUntil: input.validUntil || null,
      issuerName: input.issuerName || null,
      providerName: input.providerName || null,
      createdByUserId: args.ctx.userId,
      createdAt: now,
      updatedAt: now,
    }).returning()
    if (!created) throw new Error("No se pudo crear el registro de salud.")
    await tx.insert(preventionHealthClinicalPayloads).values({
      id: `phc-${nanoid()}`,
      healthRecordId: id,
      ...encrypted,
      createdByUserId: args.ctx.userId,
      createdAt: now,
      updatedAt: now,
    })
    await tx.insert(preventionSensitiveAccessAudit).values({
      id: `psa-${nanoid()}`,
      domain: "health",
      entityId: id,
      subjectWorkerId: input.workerId,
      worksiteId: input.worksiteId,
      actorUserId: args.ctx.userId,
      action: "create",
      purpose: "registro_clinico_ocupacional",
      outcome: "granted",
      ip: args.ctx.ip ?? null,
      userAgent: args.ctx.userAgent ?? null,
      createdAt: now,
    })
    return created
  })
  return toRestrictionProjection(record)
}

export async function getPreventionHealthRestriction(recordId: string, access: SensitiveAccessContext) {
  const purpose = validatePurpose(access.purpose)
  const [record] = await db.select().from(preventionHealthRecords).where(eq(preventionHealthRecords.id, recordId))
  if (!record) throw new Error("Registro no encontrado o fuera de alcance.")

  const allowed = hasPermission(access.permissions, "prevention:health:view_restrictions")
    && scopeAllows(access.scope, record.worksiteId)
  await auditSensitiveAccess({
    recordId: record.id,
    workerId: record.workerId,
    worksiteId: record.worksiteId,
    ctx: access.ctx,
    action: "read_restrictions",
    purpose,
    outcome: allowed ? "granted" : "denied",
    reasonCode: allowed ? undefined : "permission_or_scope_denied",
  })
  if (!allowed) throw new Error("Registro no encontrado o fuera de alcance.")
  return toRestrictionProjection(record)
}

export async function getPreventionClinicalPayload<T = Record<string, unknown>>(
  recordId: string,
  access: SensitiveAccessContext,
): Promise<T> {
  const purpose = validatePurpose(access.purpose)
  const [record] = await db.select().from(preventionHealthRecords).where(eq(preventionHealthRecords.id, recordId))
  if (!record) throw new Error("Registro no encontrado o fuera de alcance.")
  const allowed = hasPermission(access.permissions, "prevention:health:view_clinical")
    && scopeAllows(access.scope, record.worksiteId)
  if (!allowed) {
    await auditSensitiveAccess({
      recordId: record.id,
      workerId: record.workerId,
      worksiteId: record.worksiteId,
      ctx: access.ctx,
      action: "read_clinical",
      purpose,
      outcome: "denied",
      reasonCode: "permission_or_scope_denied",
    })
    throw new Error("Registro no encontrado o fuera de alcance.")
  }

  const [payload] = await db.select().from(preventionHealthClinicalPayloads)
    .where(eq(preventionHealthClinicalPayloads.healthRecordId, record.id))
  if (!payload) throw new Error("Payload clínico no disponible.")
  try {
    const decrypted = decryptPreventionPayload<T>({
      encryptedPayload: payload.encryptedPayload,
      iv: payload.iv,
      authTag: payload.authTag,
      keyVersion: payload.keyVersion,
    }, `health:${record.id}`)
    await auditSensitiveAccess({
      recordId: record.id,
      workerId: record.workerId,
      worksiteId: record.worksiteId,
      ctx: access.ctx,
      action: "read_clinical",
      purpose,
      outcome: "granted",
    })
    return decrypted
  } catch (error) {
    await auditSensitiveAccess({
      recordId: record.id,
      workerId: record.workerId,
      worksiteId: record.worksiteId,
      ctx: access.ctx,
      action: "read_clinical",
      purpose,
      outcome: "denied",
      reasonCode: "decryption_failed",
    })
    throw error
  }
}

// ── Carpeta de habilitación y «Atención requerida» (PER-12) ───────────────────

/** Sólo estos dos tipos hablan de si la persona puede trabajar: la vigilancia y la exposición son de higiene. */
const HABILITATION_RECORD_TYPES = ["aptitud", "examen_ocupacional"] as const
export const HEALTH_EXPIRING_DEFAULT_DAYS = 30
const HEALTH_VIEW_PERMISSION = "prevention:health:view_restrictions"

export type HealthValidity = "vigente" | "por_vencer" | "vencido" | "sin_vigencia"

export const HEALTH_RECORD_TYPE_LABELS: Record<(typeof HABILITATION_RECORD_TYPES)[number], string> = {
  aptitud: "Aptitud para el cargo",
  examen_ocupacional: "Examen ocupacional",
}

export const HEALTH_FITNESS_LABELS: Record<string, string> = {
  pendiente: "Pendiente",
  apto: "Apto",
  apto_con_restricciones: "Apto con restricciones",
  no_apto: "No apto",
}

export const HEALTH_VALIDITY_LABELS: Record<HealthValidity, string> = {
  vigente: "Vigente",
  por_vencer: "Por vencer",
  vencido: "Vencido",
  sin_vigencia: "Sin fecha de vigencia",
}

/** Puro: la vigencia de un documento de salud a una fecha, con ventana de aviso. */
export function classifyHealthValidity(validUntil: string | null, today: string, days = HEALTH_EXPIRING_DEFAULT_DAYS): HealthValidity {
  if (!validUntil) return "sin_vigencia"
  if (validUntil < today) return "vencido"
  return validUntil <= addDaysToPlainDate(today, days) ? "por_vencer" : "vigente"
}

/**
 * Cómo se audita lo leído: una consulta de pantalla (`read_restrictions`) o la
 * salida de los datos en un archivo (`export`, la «Exportar carpeta» en Excel
 * del art. 72 DS 44). La auditoría de accesos sensibles distingue las dos.
 */
export type HealthHabilitationAuditAction = "read_restrictions" | "export"

/** `worksiteScopeSqlFor` pide `"all"` o la lista de faenas; `none` es la lista vacía (cero filas). */
function scopeIds(scope: WorksiteScope): string[] | "all" {
  return scope.mode === "all" ? "all" : scope.ids
}

/**
 * Qué es «el último» registro de un tipo: el que se CARGÓ más recientemente, no
 * el que vence más tarde. Ordenar por `valid_until` DESC ponía primero a los
 * registros SIN fecha (Postgres ordena los NULL primero en DESC): un «pendiente»
 * antiguo sin vigencia tapaba al «apto» posterior con fecha, y la carpeta mostraba
 * una aptitud que ya no rige. Ante empate de carga (una importación) gana el que
 * tiene fecha de vencimiento y luego el id, para que el resultado sea estable.
 * La vigencia se CLASIFICA después, sobre el registro ya elegido.
 *
 * Es la misma regla para la carpeta de la persona y para «Atención requerida»:
 * no pueden discrepar sobre cuál registro rige.
 */
const LATEST_HEALTH_RECORD_ORDER = [
  desc(preventionHealthRecords.createdAt),
  sql`${preventionHealthRecords.validUntil} DESC NULLS LAST`,
  desc(preventionHealthRecords.id),
]

export interface WorkerHealthHabilitationRecord {
  id: string
  recordType: (typeof HABILITATION_RECORD_TYPES)[number]
  fitnessStatus: string
  validUntil: string | null
  validity: HealthValidity
}

export interface WorkerHealthHabilitation {
  records: WorkerHealthHabilitationRecord[]
  /** Controles de vigilancia pendientes (`dueOn`). Sólo la fecha: nada del diagnóstico. */
  surveillance: Array<{ id: string; dueOn: string; status: string; validity: HealthValidity }>
}

interface HabilitationAccess {
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}

/**
 * Lo que la «Carpeta de habilitación» muestra de la salud de una persona: tipo,
 * vigencia y estado apto. NUNCA el diagnóstico ni el payload clínico (que sigue
 * cifrado y con su propio permiso). Exige `prevention:health:view_restrictions`.
 *
 * El alcance se aplica a la faena de CADA registro (y a la del programa de cada
 * control de vigilancia), igual que `getPreventionHealthRestriction`, y no a la
 * faena actual de la persona: quien fue trasladado conserva registros emitidos en
 * su faena anterior, y una sesión con alcance sólo sobre la nueva no debe leerlos
 * —ni la auditoría atribuirlos a una faena que no es la suya—. «El último» de cada
 * tipo se elige entre lo que la sesión puede ver.
 *
 * Devuelve `null` («Sin acceso») si falta el permiso, la persona no existe, o la
 * sesión no ve nada de ella y tampoco alcanza su faena actual.
 *
 * Cada lectura concedida deja su fila en `prevention_sensitive_access_audit`, con
 * la faena del registro o del control: una por registro y una por control (basta
 * con que haya sólo controles). `options.auditAction` es `export` cuando los datos
 * salen en un archivo.
 */
export async function getWorkerHealthHabilitation(
  workerId: string,
  access: HabilitationAccess,
  options: { today?: string; days?: number; auditAction?: HealthHabilitationAuditAction } = {},
): Promise<WorkerHealthHabilitation | null> {
  if (!hasPermission(access.permissions, HEALTH_VIEW_PERMISSION)) return null
  const [worker] = await db.select({ id: workers.id, worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId)).limit(1)
  if (!worker) return null

  const today = options.today ?? todayInChile()
  const days = options.days ?? HEALTH_EXPIRING_DEFAULT_DAYS
  const scope = scopeIds(access.scope)
  const rows = await db.select().from(preventionHealthRecords)
    .where(and(
      eq(preventionHealthRecords.workerId, workerId),
      eq(preventionHealthRecords.status, "vigente"),
      inArray(preventionHealthRecords.recordType, [...HABILITATION_RECORD_TYPES]),
      worksiteScopeSqlFor(scope, preventionHealthRecords.worksiteId),
    ))
    .orderBy(...LATEST_HEALTH_RECORD_ORDER)
  // El registro más reciente de cada tipo es el que habilita; los anteriores son historia.
  const latest = new Map<string, (typeof rows)[number]>()
  for (const row of rows) if (!latest.has(row.recordType)) latest.set(row.recordType, row)
  // En el orden fijo de los tipos: así la carpeta y el Excel no dependen de cuál se cargó primero.
  const current: Array<(typeof rows)[number]> = []
  for (const type of HABILITATION_RECORD_TYPES) {
    const row = latest.get(type)
    if (row) current.push(row)
  }
  const records = current.map((row): WorkerHealthHabilitationRecord => ({
    id: row.id,
    recordType: row.recordType as WorkerHealthHabilitationRecord["recordType"],
    fitnessStatus: row.fitnessStatus,
    validUntil: row.validUntil,
    validity: classifyHealthValidity(row.validUntil, today, days),
  }))

  const controls = await db.select({
    id: preventionSurveillanceEnrollments.id,
    dueOn: preventionSurveillanceEnrollments.dueOn,
    status: preventionSurveillanceEnrollments.status,
    worksiteId: preventionSurveillancePrograms.worksiteId,
  }).from(preventionSurveillanceEnrollments)
    .innerJoin(preventionSurveillancePrograms, eq(preventionSurveillanceEnrollments.programId, preventionSurveillancePrograms.id))
    .where(and(
      eq(preventionSurveillanceEnrollments.workerId, workerId),
      inArray(preventionSurveillanceEnrollments.status, ["pending", "summoned"]),
      worksiteScopeSqlFor(scope, preventionSurveillancePrograms.worksiteId),
    ))
    .orderBy(asc(preventionSurveillanceEnrollments.dueOn))
  const surveillance = controls.map(({ id, dueOn, status }) => ({ id, dueOn, status, validity: classifyHealthValidity(dueOn, today, days) }))

  // Sin nada visible y con la persona fuera del alcance, la sesión no tiene relación con ella: «Sin acceso».
  if (records.length === 0 && surveillance.length === 0 && !scopeAllows(access.scope, worker.worksiteId)) return null

  const reads = [
    ...current.map((row) => ({ entityId: row.id, worksiteId: row.worksiteId })),
    ...controls.map((row) => ({ entityId: row.id, worksiteId: row.worksiteId })),
  ]
  if (reads.length > 0) {
    const now = new Date().toISOString()
    await db.insert(preventionSensitiveAccessAudit).values(reads.map((read) => ({
      id: `psa-${nanoid()}`,
      domain: "health",
      entityId: read.entityId,
      subjectWorkerId: workerId,
      // La faena de lo leído, no la actual de la persona: la auditoría por faena atribuye el acceso a quien es dueño del dato.
      worksiteId: read.worksiteId,
      actorUserId: access.ctx.userId,
      action: options.auditAction ?? "read_restrictions",
      purpose: "carpeta_habilitacion",
      outcome: "granted",
      ip: access.ctx.ip ?? null,
      userAgent: access.ctx.userAgent ?? null,
      createdAt: now,
    })))
  }
  return { records, surveillance }
}

export interface ExpiringHealthRecord {
  id: string
  workerId: string
  worksiteId: string
  worksiteName: string
  recordType: string
  validUntil: string
  validity: HealthValidity
}

/**
 * Documentos de salud (aptitud y examen ocupacional vigentes) que vencen dentro
 * de `days` o ya vencieron, dentro del alcance. Sólo devuelve identificadores,
 * tipo y fecha: sin nombre de la persona ni datos clínicos. Sin
 * `prevention:health:view_restrictions` devuelve `[]`.
 *
 * Sólo cuenta el ÚLTIMO registro de cada persona y tipo (el mismo criterio que la
 * carpeta de habilitación, `LATEST_HEALTH_RECORD_ORDER`), y el último se elige
 * ANTES de mirar la fecha: un registro posterior sin vigencia, o con una fecha
 * lejana, reemplaza al que vencía pronto y éste deja de avisar.
 */
export async function listHealthRecordsExpiring(
  days: number,
  access: { scope: WorksiteScope; permissions: readonly string[] },
  options: { today?: string } = {},
): Promise<ExpiringHealthRecord[]> {
  if (!hasPermission(access.permissions, HEALTH_VIEW_PERMISSION)) return []
  if (access.scope.mode === "none") return []
  const today = options.today ?? todayInChile()
  const limit = addDaysToPlainDate(today, days)
  const rows = await db.select({
    id: preventionHealthRecords.id,
    workerId: preventionHealthRecords.workerId,
    worksiteId: preventionHealthRecords.worksiteId,
    worksiteName: worksites.name,
    recordType: preventionHealthRecords.recordType,
    validUntil: preventionHealthRecords.validUntil,
  })
    .from(preventionHealthRecords)
    .innerJoin(workers, eq(preventionHealthRecords.workerId, workers.id))
    .innerJoin(worksites, eq(preventionHealthRecords.worksiteId, worksites.id))
    .where(and(
      eq(preventionHealthRecords.status, "vigente"),
      eq(workers.isActive, true),
      inArray(preventionHealthRecords.recordType, [...HABILITATION_RECORD_TYPES]),
      worksiteScopeSqlFor(scopeIds(access.scope), preventionHealthRecords.worksiteId),
    ))
    .orderBy(...LATEST_HEALTH_RECORD_ORDER)
  // Un registro posterior del mismo tipo reemplaza al anterior: sólo cuenta el último de cada persona y tipo,
  // con o sin fecha; recién entonces se descarta el que no vence pronto.
  const seen = new Set<string>()
  const result: ExpiringHealthRecord[] = []
  for (const row of rows) {
    const key = `${row.workerId}:${row.recordType}`
    if (seen.has(key)) continue
    seen.add(key)
    if (!row.validUntil || row.validUntil > limit) continue
    result.push({
      id: row.id, workerId: row.workerId, worksiteId: row.worksiteId, worksiteName: row.worksiteName,
      recordType: row.recordType, validUntil: row.validUntil, validity: classifyHealthValidity(row.validUntil, today, days),
    })
  }
  return result.sort((a, b) => a.validUntil.localeCompare(b.validUntil))
}

/**
 * El ítem «Exámenes por vencer (30 días)» de «Atención requerida», uno por faena
 * y sólo con el conteo (nada nominativo en el tablero). Lo cablea
 * `prevention-attention.ts`: llamar con `listHealthRecordsExpiring(30, …)`.
 */
export function buildHealthExpiringAttentionItems(rows: readonly ExpiringHealthRecord[], days = HEALTH_EXPIRING_DEFAULT_DAYS) {
  const byWorksite = new Map<string, ExpiringHealthRecord[]>()
  for (const row of rows) byWorksite.set(row.worksiteId, [...(byWorksite.get(row.worksiteId) ?? []), row])
  return [...byWorksite.entries()].map(([worksiteId, list]) => {
    const overdue = list.filter((row) => row.validity === "vencido").length
    const earliest = list.reduce((min, row) => (row.validUntil < min ? row.validUntil : min), list[0]!.validUntil)
    return {
      id: `health:${worksiteId}:expiring`,
      kind: "health" as const,
      title: `Exámenes por vencer (${days} días)`,
      detail: `${list.length} ${list.length === 1 ? "documento" : "documentos"} de salud ocupacional${overdue > 0 ? `, ${overdue} ya vencido${overdue === 1 ? "" : "s"}` : ""}. El más próximo vence el ${formatDate(earliest)}.`,
      worksiteName: list[0]!.worksiteName,
      dueDate: earliest,
      href: "/prevencion/higiene/programas",
      tone: overdue > 0 ? ("danger" as const) : ("warning" as const),
    }
  })
}
