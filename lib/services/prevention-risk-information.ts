/**
 * lib/services/prevention-risk-information.ts
 *
 * Registro de la información de riesgos laborales (art. 15 DS 44) por persona.
 *
 * Un registro congela lo que se informó (lugar, riesgos y medidas del puesto
 * según la MIPER vigente, procedimientos de trabajo seguro y sustancias), con la
 * versión y la huella de la MIPER usada, y se firma por la persona trabajadora y
 * por quien informa. Con las dos firmas efectivas queda `firmado` y acredita la
 * N°15 del PDTP, una sola vez. Con «No pudo firmar» queda `firma_pendiente` y se
 * completa después. El registro abre `pendiente` desde el alta, el traslado, la
 * reactivación o una MIPER nueva (`prevention-risk-information-triggers.ts`).
 *
 * Alcance por faena y permiso: este servicio los comprueba; el sitio que llama
 * sólo entrega la sesión ya reducida a `RiskInformationAccess`.
 */
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionEmergencyPlans,
  preventionRiskControls,
  preventionRiskEntries,
  preventionRiskInformationRecords,
  preventionRiskMatrices,
  preventionRiskPositions,
  sstDocumentTypes,
  sstDocuments,
  workerPositions,
  workers,
  worksites,
  type PreventionRiskInformationRecord,
  type PreventionSignature,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import type { WorksiteScope } from "@/lib/auth/scope"
import {
  RISK_INFO_MEDIUMS,
  RISK_INFO_REASONS,
  daysBetween,
  deliveryTiming,
  missingContentBlocks,
  pendingStateOf,
  riskInfoContentSchema,
  signatureDueOn,
  statusFromSignatures,
  type DeliveryTiming,
  type PendingState,
  type RiskInfoContent,
  type RiskInfoMedium,
  type RiskInfoReason,
} from "@/lib/prevention/risk-information"
import { isEffectiveSignature, type SignatureCaptureInput } from "@/lib/prevention/signatures"
import { captureSignature, listSignatures, listSignaturesBySubject, voidSignature } from "@/lib/services/prevention-signatures"
import { listSubstancesForPosition } from "@/lib/services/prevention-substances"
import { substanceItemsOf, type SubstanceBlockItem } from "@/lib/prevention/substances"
import { loadWorkStart } from "@/lib/services/prevention-risk-information-triggers"
import { reportSubjectObligation } from "@/lib/services/pdtp-adapters/obligation-kit"
import { workerSubjectKey } from "@/lib/services/pdtp-adapters/worker-lifecycle-connector"
import { normalizeWorkerPositionKey } from "@/lib/services/worker-positions/normalization"

type Client = DB | Tx

export const RISK_INFO_VIEW_PERMISSION = "prevention:risk_information:view"
export const RISK_INFO_RECORD_PERMISSION = "prevention:risk_information:record"
/** N° del PDTP que acredita el registro firmado: información de riesgos antes de iniciar labores. */
export const RISK_INFO_PDTP_ACTIVITY_NUMBER = 15

export interface RiskInformationAccess {
  userId: string
  userEmail?: string
  scope: WorksiteScope
  permissions: readonly string[]
}

/** Error de dominio: su mensaje se le muestra a la persona tal cual. */
export class RiskInformationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RiskInformationError"
  }
}

const NOT_FOUND = "Registro o persona no encontrada, o fuera de tu alcance de faenas."
const MAX_RISK_ITEMS = 80

function inScope(scope: WorksiteScope, worksiteId: string): boolean {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function assertPermission(access: RiskInformationAccess, permission: string) {
  if (!access.permissions.includes(permission)) throw new RiskInformationError("No tienes permiso para esta acción.")
}

function scopeFilter(scope: WorksiteScope, column: Parameters<typeof inArray>[0]) {
  if (scope.mode === "all") return undefined
  return inArray(column, scope.mode === "some" ? scope.ids : ["__none__"])
}

// ── Contenido ────────────────────────────────────────────────────────────

export type RiskInformationPreview = {
  worker: { id: string; name: string; rut: string; worksiteId: string; worksiteName: string; positionId: string | null; positionName: string | null }
  content: RiskInfoContent
  /** El cargo de la persona tiene un puesto en la MIPER vigente de la faena. */
  linked: boolean
}

/** Arma lo que se informaría hoy a esta persona: lugar, MIPER del puesto, plan de emergencia y PTS. Los checks parten en falso. */
export async function buildRiskInformationContent(client: Client, workerId: string): Promise<RiskInformationPreview> {
  const [row] = await client.select({
    id: workers.id, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut,
    worksiteId: workers.worksiteId, worksiteName: worksites.name, address: worksites.address,
    positionId: workers.positionId, positionText: workers.position, positionName: workerPositions.name, positionKey: workerPositions.normalizedKey,
  }).from(workers)
    .innerJoin(worksites, eq(workers.worksiteId, worksites.id))
    .leftJoin(workerPositions, eq(workers.positionId, workerPositions.id))
    .where(eq(workers.id, workerId)).limit(1)
  if (!row) throw new RiskInformationError(NOT_FOUND)

  const positionName = row.positionName ?? (row.positionText?.trim() || null)
  const positionKey = row.positionKey ?? (positionName ? normalizeWorkerPositionKey(positionName) : null)

  const [matrix] = await client.select({ id: preventionRiskMatrices.id, matrixVersion: preventionRiskMatrices.matrixVersion, hash: preventionRiskMatrices.publishedHashSha256 })
    .from(preventionRiskMatrices)
    .where(and(eq(preventionRiskMatrices.worksiteId, row.worksiteId), eq(preventionRiskMatrices.status, "published"))).limit(1)

  let riskPosition: { id: string; name: string } | null = null
  let items: RiskInfoContent["riesgos"]["items"] = []
  if (matrix && positionKey) {
    const candidates = await client.selectDistinct({ id: preventionRiskPositions.id, name: preventionRiskPositions.name, key: preventionRiskPositions.workerPositionKey })
      .from(preventionRiskEntries)
      .innerJoin(preventionRiskPositions, eq(preventionRiskEntries.positionId, preventionRiskPositions.id))
      .where(eq(preventionRiskEntries.matrixId, matrix.id))
    const match = candidates.find((c) => normalizeWorkerPositionKey(c.key ?? c.name) === positionKey)
    if (match) {
      riskPosition = { id: match.id, name: match.name }
      const entries = await client.select({
        id: preventionRiskEntries.id, hazard: preventionRiskEntries.hazard, hazardCode: preventionRiskEntries.hazardCode, risk: preventionRiskEntries.risk,
        probableDamage: preventionRiskEntries.probableDamage, classification: preventionRiskEntries.classification,
      }).from(preventionRiskEntries)
        .where(and(eq(preventionRiskEntries.matrixId, matrix.id), eq(preventionRiskEntries.positionId, match.id)))
        .orderBy(asc(preventionRiskEntries.rowNumber)).limit(MAX_RISK_ITEMS)
      const controls = entries.length === 0 ? [] : await client.select({ entryId: preventionRiskControls.riskEntryId, description: preventionRiskControls.description, status: preventionRiskControls.status })
        .from(preventionRiskControls).where(inArray(preventionRiskControls.riskEntryId, entries.map((e) => e.id)))
      items = entries.map((entry) => ({
        hazard: entry.hazard?.trim() || entry.hazardCode,
        risk: entry.risk?.trim() ?? "",
        probableDamage: entry.probableDamage?.trim() || null,
        level: entry.classification,
        controls: controls.filter((c) => c.entryId === entry.id && c.status !== "retired").map((c) => c.description),
      }))
    }
  }

  const [plan] = await client.select({ code: preventionEmergencyPlans.code, title: preventionEmergencyPlans.title, version: preventionEmergencyPlans.version })
    .from(preventionEmergencyPlans)
    .where(and(eq(preventionEmergencyPlans.worksiteId, row.worksiteId), eq(preventionEmergencyPlans.status, "approved"))).limit(1)

  const ptsRows = await client.select({ id: sstDocuments.id, title: sstDocuments.title, internalCode: sstDocuments.internalCode })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocuments.typeId, sstDocumentTypes.id))
    .where(and(eq(sstDocumentTypes.code, "PTS"), eq(sstDocuments.status, "vigente"), or(eq(sstDocuments.worksiteId, row.worksiteId), isNull(sstDocuments.worksiteId))))
    .orderBy(asc(sstDocuments.title))

  const substanceItems: SubstanceBlockItem[] = row.positionId
    ? (await listSubstancesForPosition(row.positionId, client)).map((s) => ({
        id: s.id, name: s.name, sdsPath: s.sdsPath, sdsIssuedOn: s.sdsIssuedOn, sdsVersion: s.sdsVersion, hazardClasses: s.hazardClasses, unNumber: s.unNumber,
      }))
    : []

  const content: RiskInfoContent = {
    version: 1,
    lugar: { worksiteName: row.worksiteName, address: row.address ?? null, positionName },
    riesgos: {
      linked: riskPosition !== null,
      matrixVersion: matrix?.matrixVersion ?? null,
      riskPositionName: riskPosition?.name ?? null,
      items,
      emergencyPlan: plan ?? null,
    },
    pts: ptsRows.map((p) => ({ documentId: p.id, title: p.title, internalCode: p.internalCode ?? null })),
    // Bloque N°4: las sustancias del puesto con su HDS (RIE-17).
    sustancias: { delivered: false, notes: "", items: substanceItems },
    checks: { lugar: false, riesgos: false, pts: false, sustancias: false },
  }
  return {
    worker: { id: row.id, name: `${row.firstName} ${row.lastName}`.trim(), rut: row.rut ?? "", worksiteId: row.worksiteId, worksiteName: row.worksiteName, positionId: row.positionId, positionName },
    content,
    linked: riskPosition !== null,
  }
}

async function currentMatrixRef(client: Client, worksiteId: string, riskPositionName: string | null) {
  const [matrix] = await client.select({ id: preventionRiskMatrices.id, hash: preventionRiskMatrices.publishedHashSha256 })
    .from(preventionRiskMatrices).where(and(eq(preventionRiskMatrices.worksiteId, worksiteId), eq(preventionRiskMatrices.status, "published"))).limit(1)
  let riskPositionId: string | null = null
  if (matrix && riskPositionName) {
    const [pos] = await client.select({ id: preventionRiskPositions.id }).from(preventionRiskEntries)
      .innerJoin(preventionRiskPositions, eq(preventionRiskEntries.positionId, preventionRiskPositions.id))
      .where(and(eq(preventionRiskEntries.matrixId, matrix.id), eq(preventionRiskPositions.name, riskPositionName))).limit(1)
    riskPositionId = pos?.id ?? null
  }
  return { matrixId: matrix?.id ?? null, matrixHash: matrix?.hash ?? null, riskPositionId }
}

/** Lo que necesita el formulario de registro: el contenido de hoy y si ya se sabe desde cuándo trabaja la persona. */
export async function getRiskInformationFormContext(workerId: string, access: RiskInformationAccess): Promise<{ preview: RiskInformationPreview; workStartKnown: boolean } | null> {
  assertPermission(access, RISK_INFO_RECORD_PERMISSION)
  const preview = await buildRiskInformationContent(db, workerId)
  if (!inScope(access.scope, preview.worker.worksiteId)) return null
  return { preview, workStartKnown: (await loadWorkStart(db, workerId, null)) !== null }
}

// ── Registrar ────────────────────────────────────────────────────────────

export type RecordRiskInformationInput = {
  workerId: string
  /** Completar un registro pendiente (alta, traslado, cambio de proceso) en vez de abrir uno nuevo. */
  pendingRecordId?: string | null
  reason: RiskInfoReason
  medium: RiskInfoMedium
  informerName: string
  informerRole: string
  checks: RiskInfoContent["checks"]
  substancesNotes: string
  /** Inicio de labores indicado a mano; sólo vale si Talana y el alta no lo dan. */
  manualWorkStartedOn?: string | null
  signatures: { trabajador: SignatureCaptureInput | null; informante: SignatureCaptureInput | null }
}

export type PdtpAccreditationStatus = "acreditada" | "sin_obligacion" | "error"

export type RecordRiskInformationResult = { id: string; status: "firmado" | "firma_pendiente"; accredited: boolean; accreditationStatus: PdtpAccreditationStatus | null }

/**
 * Acredita la N°15 con un registro firmado y deja el resultado en el registro
 * (`pdtp_accreditation_status`), para que no se pierda en silencio: lo que
 * queda `sin_obligacion` o `error` lo reintenta el barrido diario. Después del
 * commit: el motor PDTP escribe con su propia conexión.
 */
async function accreditPdtp(record: { id: string; workerId: string; worksiteId: string; informedAt: string }, userId: string): Promise<PdtpAccreditationStatus> {
  let status: PdtpAccreditationStatus
  try {
    const result = await reportSubjectObligation({
      activityNumber: RISK_INFO_PDTP_ACTIVITY_NUMBER,
      worksiteId: record.worksiteId,
      subjectKey: workerSubjectKey(record.workerId),
      occurredAt: record.informedAt,
      evidenceText: `Registro de información de riesgos laborales firmado: ${record.id}`,
      userId,
    })
    status = result === "reported" ? "acreditada" : result === "no_obligation" ? "sin_obligacion" : "error"
  } catch (error) {
    logger.error({ err: error, recordId: record.id }, "[risk-information] No se pudo acreditar la N°15 del PDTP.")
    status = "error"
  }
  try {
    await db.update(preventionRiskInformationRecords)
      .set({ pdtpAccreditationStatus: status, pdtpAccreditationCheckedAt: new Date().toISOString() })
      .where(eq(preventionRiskInformationRecords.id, record.id))
  } catch (error) {
    logger.error({ err: error, recordId: record.id }, "[risk-information] No se pudo guardar el resultado de la acreditación N°15.")
  }
  return status
}

/**
 * Barrido diario: reintenta la acreditación de la N°15 de los registros
 * firmados cuyo intento quedó en `sin_obligacion` o `error`, o sin intento
 * (nulo). Lo llama `pdtp-daily-reconcile`. Cada registro es independiente.
 */
export async function retryRiskInformationPdtpAccreditations(options: { limit?: number } = {}): Promise<{ scanned: number; acreditada: number; sinObligacion: number; error: number }> {
  const limit = options.limit ?? 100
  const rows = await db.select({
    id: preventionRiskInformationRecords.id, workerId: preventionRiskInformationRecords.workerId, worksiteId: preventionRiskInformationRecords.worksiteId,
    informedAt: preventionRiskInformationRecords.informedAt, informerUserId: preventionRiskInformationRecords.informerUserId, createdByUserId: preventionRiskInformationRecords.createdByUserId,
  }).from(preventionRiskInformationRecords)
    .where(and(
      eq(preventionRiskInformationRecords.status, "firmado"),
      isNull(preventionRiskInformationRecords.voidedAt),
      or(isNull(preventionRiskInformationRecords.pdtpAccreditationStatus), inArray(preventionRiskInformationRecords.pdtpAccreditationStatus, ["sin_obligacion", "error"])),
    ))
    .orderBy(asc(preventionRiskInformationRecords.pdtpAccreditationCheckedAt), asc(preventionRiskInformationRecords.createdAt))
    .limit(limit)
  const tally = { scanned: rows.length, acreditada: 0, sinObligacion: 0, error: 0 }
  for (const row of rows) {
    const userId = row.informerUserId ?? row.createdByUserId
    if (!row.informedAt || !userId) continue
    const status = await accreditPdtp({ id: row.id, workerId: row.workerId, worksiteId: row.worksiteId, informedAt: row.informedAt }, userId)
    if (status === "acreditada") tally.acreditada += 1
    else if (status === "sin_obligacion") tally.sinObligacion += 1
    else tally.error += 1
  }
  return tally
}

/**
 * Firmas que cuentan para un registro: las propias y, si nació del acta de
 * trabajador nuevo (`sst_evaluation_id`), la firma efectiva de la persona en el
 * acta, para que no firme dos veces. La propia, si existe, manda.
 */
async function signaturesOfRecord(client: Client, record: { id: string; sstEvaluationId: string | null }): Promise<PreventionSignature[]> {
  const own = await listSignatures("risk_information", record.id, client)
  if (!record.sstEvaluationId || own.some((s) => s.role === "trabajador" && isEffectiveSignature(s))) return own
  const acta = (await listSignatures("sst_evaluation", record.sstEvaluationId, client)).find((s) => s.role === "trabajador" && isEffectiveSignature(s))
  return acta ? [...own.filter((s) => s.role !== "trabajador"), acta] : own
}

async function captureBoth(tx: Tx, recordId: string, rec: { worksiteId: string; workerId: string }, signatures: RecordRiskInformationInput["signatures"], access: RiskInformationAccess) {
  if (signatures.trabajador) {
    await captureSignature(tx, { subjectType: "risk_information", subjectId: recordId, role: "trabajador", signature: signatures.trabajador, signerWorkerId: rec.workerId, worksiteId: rec.worksiteId, capturedByUserId: access.userId })
  }
  if (signatures.informante) {
    await captureSignature(tx, { subjectType: "risk_information", subjectId: recordId, role: "informante", signature: signatures.informante, signerUserId: access.userId, worksiteId: rec.worksiteId, capturedByUserId: access.userId })
  }
}

export async function recordRiskInformation(input: RecordRiskInformationInput, access: RiskInformationAccess): Promise<RecordRiskInformationResult> {
  assertPermission(access, RISK_INFO_RECORD_PERMISSION)
  if (!RISK_INFO_REASONS.includes(input.reason)) throw new RiskInformationError("Elige el motivo de la información.")
  if (!RISK_INFO_MEDIUMS.includes(input.medium)) throw new RiskInformationError("Elige el medio por el que se informó.")
  const informerName = input.informerName.trim()
  const informerRole = input.informerRole.trim()
  if (informerName.length < 3) throw new RiskInformationError("Escribe el nombre de quien informa.")
  if (informerRole.length < 2) throw new RiskInformationError("Escribe el cargo de quien informa.")
  const missing = missingContentBlocks(input.checks)
  if (missing.length > 0) throw new RiskInformationError("Marca los cuatro contenidos como informados: lugar, riesgos y medidas, procedimientos de trabajo seguro y sustancias.")
  // La firma de la persona puede venir del acta de trabajador nuevo: se comprueba dentro de la transacción.
  if (!input.signatures.informante || (!input.signatures.trabajador && !input.pendingRecordId)) {
    throw new RiskInformationError("Faltan las firmas: la de la persona trabajadora y la de quien informa. Si dibujaste una firma, espera el aviso «Firma guardada» antes de registrar. Si alguien no pudo firmar, elige «No pudo firmar» y explica el motivo.")
  }
  if (input.checks.sustancias && input.substancesNotes.trim().length === 0) {
    throw new RiskInformationError("Anota qué sustancias y hojas de datos de seguridad se entregaron, o «No aplica al puesto».")
  }

  const now = new Date()
  const informedAt = now.toISOString()
  const informedOn = todayInChile(now)

  const outcome = await db.transaction(async (tx) => {
    const preview = await buildRiskInformationContent(tx, input.workerId)
    if (!inScope(access.scope, preview.worker.worksiteId)) throw new RiskInformationError(NOT_FOUND)

    const content: RiskInfoContent = riskInfoContentSchema.parse({
      ...preview.content,
      sustancias: { delivered: input.checks.sustancias, notes: input.substancesNotes.trim(), items: substanceItemsOf(preview.content.sustancias) },
      checks: input.checks,
    })
    const ref = await currentMatrixRef(tx, preview.worker.worksiteId, content.riesgos.riskPositionName)

    let pending: PreventionRiskInformationRecord | undefined
    if (input.pendingRecordId) {
      ;[pending] = await tx.select().from(preventionRiskInformationRecords).where(eq(preventionRiskInformationRecords.id, input.pendingRecordId)).for("update").limit(1)
      if (!pending || pending.workerId !== input.workerId) throw new RiskInformationError(NOT_FOUND)
      if (pending.status !== "pendiente") throw new RiskInformationError("Ese registro ya fue informado.")
    }

    const workStart = pending?.workStartedOn
      ? { date: pending.workStartedOn, source: pending.workStartedSource as "talana" | "alta" | "manual" }
      : (await loadWorkStart(tx, input.workerId, null)) ?? (input.manualWorkStartedOn ? { date: input.manualWorkStartedOn, source: "manual" as const } : null)

    const id = pending?.id ?? `rir-${nanoid(16)}`
    const base = {
      workerPositionId: preview.worker.positionId,
      riskPositionId: ref.riskPositionId,
      matrixId: ref.matrixId,
      matrixHashSha256: ref.matrixHash,
      reason: input.reason,
      status: "firma_pendiente" as const,
      workStartedOn: workStart?.date ?? null,
      workStartedSource: workStart?.source ?? null,
      informedAt,
      informerUserId: access.userId,
      informerName,
      informerRole,
      medium: input.medium,
      contentSnapshot: content,
      updatedAt: informedAt,
    }
    if (pending) {
      await tx.update(preventionRiskInformationRecords).set({ ...base, dueOn: null }).where(eq(preventionRiskInformationRecords.id, id))
    } else {
      await tx.insert(preventionRiskInformationRecords).values({
        id, workerId: input.workerId, worksiteId: preview.worker.worksiteId, ...base, dueOn: null, createdByUserId: access.userId, createdAt: informedAt,
      })
    }

    await captureBoth(tx, id, { worksiteId: preview.worker.worksiteId, workerId: input.workerId }, input.signatures, access)
    const signatures = await signaturesOfRecord(tx, { id, sstEvaluationId: pending?.sstEvaluationId ?? null })
    if (!input.signatures.trabajador && !signatures.some((s) => s.role === "trabajador" && isEffectiveSignature(s))) {
      throw new RiskInformationError("Falta la firma de la persona trabajadora. Si no pudo firmar, elige «No pudo firmar» y explica el motivo.")
    }
    const status = statusFromSignatures(signatures)
    await tx.update(preventionRiskInformationRecords)
      .set({ status, dueOn: status === "firma_pendiente" ? signatureDueOn(informedOn) : null })
      .where(eq(preventionRiskInformationRecords.id, id))

    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: pending ? "update" : "create", entityType: "prevention_risk_information", entityId: id,
      newState: { workerId: input.workerId, reason: input.reason, status, matrixId: ref.matrixId },
      worksiteId: preview.worker.worksiteId,
    }, tx)
    return { id, status, worksiteId: preview.worker.worksiteId }
  })

  const accreditationStatus = outcome.status === "firmado"
    ? await accreditPdtp({ id: outcome.id, workerId: input.workerId, worksiteId: outcome.worksiteId, informedAt }, access.userId)
    : null
  return { id: outcome.id, status: outcome.status, accredited: accreditationStatus === "acreditada", accreditationStatus }
}

/** Completa la firma que quedó pendiente («No pudo firmar»). Con las dos efectivas, el registro queda firmado y acredita. */
export async function completeRiskInformationSignatures(
  recordId: string,
  signatures: Partial<RecordRiskInformationInput["signatures"]>,
  access: RiskInformationAccess,
): Promise<{ status: "firmado" | "firma_pendiente"; accredited: boolean; accreditationStatus: PdtpAccreditationStatus | null }> {
  assertPermission(access, RISK_INFO_RECORD_PERMISSION)
  if (!signatures.trabajador && !signatures.informante) throw new RiskInformationError("Firma de nuevo o sube el impreso firmado.")

  const result = await db.transaction(async (tx) => {
    const [record] = await tx.select().from(preventionRiskInformationRecords).where(eq(preventionRiskInformationRecords.id, recordId)).for("update").limit(1)
    if (!record || !inScope(access.scope, record.worksiteId)) throw new RiskInformationError(NOT_FOUND)
    if (record.status !== "firma_pendiente") throw new RiskInformationError("Este registro no tiene firmas pendientes.")

    const current = await signaturesOfRecord(tx, record)
    for (const role of ["trabajador", "informante"] as const) {
      const incoming = signatures[role]
      if (!incoming) continue
      const existing = current.find((s) => s.role === role)
      if (existing && isEffectiveSignature(existing)) throw new RiskInformationError("Esa firma ya está registrada.")
      if (existing && existing.subjectType === "risk_information") await voidSignature(tx, { signatureId: existing.id, userId: access.userId, reason: "Reemplazada por una firma completa." })
      await captureSignature(tx, {
        subjectType: "risk_information", subjectId: recordId, role, signature: incoming,
        signerWorkerId: role === "trabajador" ? record.workerId : null,
        signerUserId: role === "informante" ? access.userId : null,
        worksiteId: record.worksiteId, capturedByUserId: access.userId,
      })
    }
    const after = await signaturesOfRecord(tx, record)
    const status = statusFromSignatures(after)
    await tx.update(preventionRiskInformationRecords).set({
      status,
      dueOn: status === "firmado" ? null : record.dueOn,
      updatedAt: new Date().toISOString(),
    }).where(eq(preventionRiskInformationRecords.id, recordId))
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "status_change", entityType: "prevention_risk_information", entityId: recordId,
      oldState: { status: record.status }, newState: { status }, worksiteId: record.worksiteId,
    }, tx)
    return { status, becameSigned: status === "firmado", record }
  })

  // Sólo la transición a `firmado` acredita: completar de nuevo un registro ya firmado no vuelve a pasar por aquí.
  const accreditationStatus = result.becameSigned && result.record.informedAt
    ? await accreditPdtp({ id: recordId, workerId: result.record.workerId, worksiteId: result.record.worksiteId, informedAt: result.record.informedAt }, access.userId)
    : null
  return { status: result.status, accredited: accreditationStatus === "acreditada", accreditationStatus }
}

/** Anula un registro (se cargó a la persona equivocada, por ejemplo). Queda con quién y por qué; las firmas se conservan. */
export async function voidRiskInformation(recordId: string, reason: string, access: RiskInformationAccess): Promise<void> {
  assertPermission(access, RISK_INFO_RECORD_PERMISSION)
  const cleanReason = reason.trim()
  if (cleanReason.length < 5) throw new RiskInformationError("Explica por qué se anula el registro.")
  await db.transaction(async (tx) => {
    const [record] = await tx.select().from(preventionRiskInformationRecords).where(eq(preventionRiskInformationRecords.id, recordId)).for("update").limit(1)
    if (!record || !inScope(access.scope, record.worksiteId)) throw new RiskInformationError(NOT_FOUND)
    if (record.status === "anulado") throw new RiskInformationError("Este registro ya está anulado.")
    const now = new Date().toISOString()
    await tx.update(preventionRiskInformationRecords).set({ status: "anulado", voidedAt: now, voidedByUserId: access.userId, voidReason: cleanReason, updatedAt: now })
      .where(eq(preventionRiskInformationRecords.id, recordId))
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "cancel", entityType: "prevention_risk_information", entityId: recordId,
      oldState: { status: record.status }, newState: { status: "anulado" }, reason: cleanReason, worksiteId: record.worksiteId,
    }, tx)
  })
}

// ── Lecturas ─────────────────────────────────────────────────────────────

export type RiskInformationListItem = PreventionRiskInformationRecord & {
  content: RiskInfoContent | null
  signatures: PreventionSignature[]
  timing: DeliveryTiming
}

/** Motivos que sí tienen un «inicio de labores» que respetar: ingreso, traslado y reactivación. Los demás no se comparan. */
const ENTRY_REASONS: readonly string[] = ["ingreso", "traslado", "reactivacion"]

export function recordDeliveryTiming(record: Pick<PreventionRiskInformationRecord, "reason" | "informedAt" | "workStartedOn">): DeliveryTiming {
  if (!record.informedAt || !ENTRY_REASONS.includes(record.reason)) return "sin_dato"
  return deliveryTiming(todayInChile(record.informedAt), record.workStartedOn)
}

function toListItem(record: PreventionRiskInformationRecord, signatures: PreventionSignature[]): RiskInformationListItem {
  const parsed = record.contentSnapshot ? riskInfoContentSchema.safeParse(record.contentSnapshot) : null
  return {
    ...record,
    content: parsed?.success ? parsed.data : null,
    signatures,
    timing: recordDeliveryTiming(record),
  }
}

/** Registros de una persona, del más nuevo al más antiguo. Vacío si su faena queda fuera del alcance. */
export async function listRiskInformationForWorker(workerId: string, access: RiskInformationAccess): Promise<RiskInformationListItem[]> {
  assertPermission(access, RISK_INFO_VIEW_PERMISSION)
  const [worker] = await db.select({ worksiteId: workers.worksiteId }).from(workers).where(eq(workers.id, workerId)).limit(1)
  if (!worker || !inScope(access.scope, worker.worksiteId)) return []
  const records = await db.select().from(preventionRiskInformationRecords)
    .where(eq(preventionRiskInformationRecords.workerId, workerId))
    .orderBy(desc(preventionRiskInformationRecords.createdAt))
  const signatures = await listSignaturesBySubject("risk_information", records.map((r) => r.id))
  return Promise.all(records.map(async (record) => {
    const own = signatures.get(record.id) ?? []
    return toListItem(record, record.sstEvaluationId ? await signaturesOfRecord(db, record) : own)
  }))
}

export type RiskInformationDetail = RiskInformationListItem & {
  workerName: string
  workerRut: string
  worksiteName: string
}

export async function getRiskInformation(recordId: string, access: RiskInformationAccess): Promise<RiskInformationDetail | null> {
  assertPermission(access, RISK_INFO_VIEW_PERMISSION)
  const [row] = await db.select({
    record: preventionRiskInformationRecords, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut, worksiteName: worksites.name,
  }).from(preventionRiskInformationRecords)
    .innerJoin(workers, eq(preventionRiskInformationRecords.workerId, workers.id))
    .innerJoin(worksites, eq(preventionRiskInformationRecords.worksiteId, worksites.id))
    .where(eq(preventionRiskInformationRecords.id, recordId)).limit(1)
  if (!row || !inScope(access.scope, row.record.worksiteId)) return null
  const signatures = await signaturesOfRecord(db, row.record)
  return { ...toListItem(row.record, signatures), workerName: `${row.firstName} ${row.lastName}`.trim(), workerRut: row.rut ?? "", worksiteName: row.worksiteName }
}

export type MissingRiskInformationRow = {
  workerId: string
  workerName: string
  rut: string
  positionName: string | null
  worksiteId: string
  worksiteName: string
  /** Días corridos desde el inicio de labores (o, sin él, desde que la persona está en la plataforma). */
  daysSinceEntry: number
  state: PendingState
  workStartedOn: string | null
}

/**
 * Dotación activa del alcance sin información de riesgos al día (PER-13): sin
 * ningún registro firmado, o con un registro pendiente o con firma pendiente.
 */
export async function listWorkersWithoutRiskInformation(access: RiskInformationAccess, filter: { worksiteId?: string } = {}): Promise<MissingRiskInformationRow[]> {
  assertPermission(access, RISK_INFO_VIEW_PERMISSION)
  if (access.scope.mode === "none") return []
  if (filter.worksiteId && !inScope(access.scope, filter.worksiteId)) return []

  const conditions = [eq(workers.isActive, true)]
  const scoped = scopeFilter(access.scope, workers.worksiteId)
  if (scoped) conditions.push(scoped)
  if (filter.worksiteId) conditions.push(eq(workers.worksiteId, filter.worksiteId))

  const people = await db.select({
    id: workers.id, firstName: workers.firstName, lastName: workers.lastName, rut: workers.rut, worksiteId: workers.worksiteId, worksiteName: worksites.name,
    createdAt: workers.createdAt, positionName: workerPositions.name, positionText: workers.position,
  }).from(workers)
    .innerJoin(worksites, eq(workers.worksiteId, worksites.id))
    .leftJoin(workerPositions, eq(workers.positionId, workerPositions.id))
    .where(and(...conditions))
    .orderBy(asc(worksites.name), asc(workers.lastName), asc(workers.firstName))
  if (people.length === 0) return []

  const records = await db.select({
    id: preventionRiskInformationRecords.id, workerId: preventionRiskInformationRecords.workerId, status: preventionRiskInformationRecords.status,
    createdAt: preventionRiskInformationRecords.createdAt, voidedAt: preventionRiskInformationRecords.voidedAt, dueOn: preventionRiskInformationRecords.dueOn,
    reason: preventionRiskInformationRecords.reason, workStartedOn: preventionRiskInformationRecords.workStartedOn,
  }).from(preventionRiskInformationRecords)
    .where(inArray(preventionRiskInformationRecords.workerId, people.map((p) => p.id)))
  const byWorker = new Map<string, typeof records>()
  for (const record of records) byWorker.set(record.workerId, [...(byWorker.get(record.workerId) ?? []), record])

  const today = todayInChile()
  const rows: MissingRiskInformationRow[] = []
  for (const person of people) {
    const own = byWorker.get(person.id) ?? []
    const state = pendingStateOf(own)
    if (!state) continue
    const workStartedOn = own.map((r) => r.workStartedOn).filter((d): d is string => Boolean(d)).sort()[0] ?? null
    const from = workStartedOn ?? todayInChile(person.createdAt)
    rows.push({
      workerId: person.id, workerName: `${person.firstName} ${person.lastName}`.trim(), rut: person.rut ?? "",
      positionName: person.positionName ?? (person.positionText?.trim() || null),
      worksiteId: person.worksiteId, worksiteName: person.worksiteName,
      daysSinceEntry: Math.max(0, daysBetween(from, today)), state, workStartedOn,
    })
  }
  return rows
}

export async function countWorkersWithoutRiskInformation(access: RiskInformationAccess): Promise<number> {
  return (await listWorkersWithoutRiskInformation(access)).length
}
