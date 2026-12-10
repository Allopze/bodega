/**
 * lib/services/miper/diffusion.ts
 *
 * RIE-08: la difusión de la MIPER atada a la versión sellada. El art. 7 DS 44 y
 * el art. 72 (registro fidedigno) piden que la matriz esté informada a las
 * personas trabajadoras, al CPHS y a la línea de mando, con registro.
 *
 * Hay dos registros, ambos sobre la VERSIÓN sellada (hash incluido):
 * - la difusión a la dotación: documentos de tipo `MIPER-DIF` (acuse por persona,
 *   acredita la N°36 por cobertura) de la faena. Un documento queda atado a la
 *   versión con `extraMetadata.miperVersionId`; sin esa marca se infiere por fecha
 *   (cargado antes de que se sellara la versión vigente = de una anterior);
 * - la entrega al CPHS (`kind: 'miper'`, `refType: 'miper_version'`, `refId` = id
 *   de la versión sellada), por `recordCommitteeDeliveries`.
 *
 * No hay columna de vínculo entre un documento y una matriz: `sst_document_links`
 * no admite una entidad MIPER, así que la marca va en el jsonb del documento.
 */

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm"
import { db } from "@/db"
import { todayInChile } from "@/lib/utils"
import { recordAudit } from "@/lib/audit"
import {
  preventionCommitteeDocumentDeliveries,
  preventionCommittees,
  preventionRiskMatrices,
  preventionRiskMatrixVersions,
  sstDocumentDistributionTargets,
  sstDocuments,
  sstDocumentTypes,
  worksites,
} from "@/db/schema"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"
import { activeCommitteeForWorksite, recordCommitteeDeliveries } from "@/lib/services/prevention-cphs-deliveries"
import { requireAccess, scopeAllows, scopeCondition, type MiperAccess } from "./shared"

export const MIPER_DIFFUSION_TYPE_CODE = "MIPER-DIF"
export const MIPER_VERSION_DELIVERY_REF = "miper_version"

export type MiperDiffusionDocument = {
  documentId: string
  title: string
  status: string
  createdAt: string
  /** Quiénes acusaron de los destinatarios de la versión vigente del documento (exentos no cuentan). */
  ackDone: number
  ackTotal: number
  /** `esta`: atado a la versión sellada vigente; `anterior`: de otra versión (por marca) o cargado antes de sellar la vigente (por fecha). */
  relation: "esta" | "anterior"
  /** Cómo se determinó la relación. */
  linkedBy: "marca" | "fecha"
}

export type MiperDiffusionDelivery = {
  id: string
  committeeName: string
  deliveredOn: string
  receivedByName: string | null
}

export type MiperDiffusionView = {
  matrixId: string
  worksiteId: string
  /** Última versión sellada; sin ella no hay nada a lo que atar la difusión. */
  sealed: { versionId: string; versionNumber: number; approvedAt: string; sha256: string } | null
  documents: MiperDiffusionDocument[]
  deliveries: MiperDiffusionDelivery[]
  committee: { id: string; name: string } | null
}

async function loadMatrix(matrixId: string, access: MiperAccess) {
  requireAccess(access, "prevention:risk:view")
  const [matrix] = await db
    .select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId })
    .from(preventionRiskMatrices)
    .where(eq(preventionRiskMatrices.id, matrixId))
    .limit(1)
  if (!matrix || !scopeAllows(access.scope, matrix.worksiteId)) throw new RiskLegalDomainError("MIPER no encontrada o fuera de alcance.")
  return matrix
}

async function latestSealed(matrixId: string) {
  const [version] = await db
    .select({
      id: preventionRiskMatrixVersions.id,
      versionNumber: preventionRiskMatrixVersions.versionNumber,
      approvedAt: preventionRiskMatrixVersions.approvedAt,
      sha256: preventionRiskMatrixVersions.snapshotSha256,
    })
    .from(preventionRiskMatrixVersions)
    .where(eq(preventionRiskMatrixVersions.matrixId, matrixId))
    .orderBy(desc(preventionRiskMatrixVersions.versionNumber))
    .limit(1)
  return version ?? null
}

export async function getMiperDiffusion(matrixId: string, access: MiperAccess): Promise<MiperDiffusionView> {
  const matrix = await loadMatrix(matrixId, access)
  const sealed = await latestSealed(matrixId)
  const committee = await activeCommitteeForWorksite(db, matrix.worksiteId)
  if (!sealed) return { matrixId, worksiteId: matrix.worksiteId, sealed: null, documents: [], deliveries: [], committee }

  const docs = await db
    .select({
      id: sstDocuments.id,
      title: sstDocuments.title,
      status: sstDocuments.status,
      createdAt: sstDocuments.createdAt,
      currentVersionId: sstDocuments.currentVersionId,
      extraMetadata: sstDocuments.extraMetadata,
    })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(and(
      eq(sstDocumentTypes.code, MIPER_DIFFUSION_TYPE_CODE),
      eq(sstDocuments.worksiteId, matrix.worksiteId),
      ne(sstDocuments.status, "archivado"),
    ))
    .orderBy(desc(sstDocuments.createdAt))

  const versionIds = docs.map((doc) => doc.currentVersionId).filter((id): id is string => Boolean(id))
  const targets = versionIds.length > 0
    ? await db.select({ versionId: sstDocumentDistributionTargets.versionId, status: sstDocumentDistributionTargets.status })
      .from(sstDocumentDistributionTargets).where(inArray(sstDocumentDistributionTargets.versionId, versionIds))
    : []
  // Los exentos no deben acuse: no entran al total.
  const totalByVersion = new Map<string, number>()
  const doneByVersion = new Map<string, number>()
  for (const target of targets) {
    if (target.status === "exento") continue
    totalByVersion.set(target.versionId, (totalByVersion.get(target.versionId) ?? 0) + 1)
    if (target.status === "acusado") doneByVersion.set(target.versionId, (doneByVersion.get(target.versionId) ?? 0) + 1)
  }

  const documents: MiperDiffusionDocument[] = docs.map((doc) => {
    const marked = (doc.extraMetadata as { miperVersionId?: unknown } | null)?.miperVersionId
    const hasMark = typeof marked === "string" && marked.length > 0
    // Sin marca, un documento cargado antes de sellar la versión vigente difunde una anterior.
    const relation = hasMark ? (marked === sealed.id ? "esta" : "anterior") : (new Date(doc.createdAt).getTime() >= new Date(sealed.approvedAt).getTime() ? "esta" : "anterior")
    return {
      documentId: doc.id,
      title: doc.title,
      status: doc.status,
      createdAt: doc.createdAt,
      ackDone: doc.currentVersionId ? doneByVersion.get(doc.currentVersionId) ?? 0 : 0,
      ackTotal: doc.currentVersionId ? totalByVersion.get(doc.currentVersionId) ?? 0 : 0,
      relation,
      linkedBy: hasMark ? "marca" : "fecha",
    }
  })

  const deliveryRows = await db
    .select({
      id: preventionCommitteeDocumentDeliveries.id,
      deliveredOn: preventionCommitteeDocumentDeliveries.deliveredOn,
      receivedByName: preventionCommitteeDocumentDeliveries.receivedByName,
      committeeName: preventionCommittees.name,
    })
    .from(preventionCommitteeDocumentDeliveries)
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeDocumentDeliveries.committeeId))
    .where(and(
      eq(preventionCommitteeDocumentDeliveries.kind, "miper"),
      eq(preventionCommitteeDocumentDeliveries.refType, MIPER_VERSION_DELIVERY_REF),
      eq(preventionCommitteeDocumentDeliveries.refId, sealed.id),
    ))
    .orderBy(asc(preventionCommitteeDocumentDeliveries.deliveredOn))

  return {
    matrixId,
    worksiteId: matrix.worksiteId,
    sealed: { versionId: sealed.id, versionNumber: sealed.versionNumber, approvedAt: sealed.approvedAt, sha256: sealed.sha256 },
    documents,
    deliveries: deliveryRows,
    committee,
  }
}

/** «Registrar entrega al CPHS»: la versión sellada vigente de la MIPER, al comité de su faena. */
export async function recordMiperCommitteeDelivery(
  input: { matrixId: string; deliveredOn: string; receivedByName?: string | null },
  access: MiperAccess,
): Promise<{ inserted: number }> {
  requireAccess(access, "prevention:risk:edit")
  const matrix = await loadMatrix(input.matrixId, access)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deliveredOn)) throw new RiskLegalDomainError("Indica la fecha de entrega.")
  if (input.deliveredOn > todayInChile()) throw new RiskLegalDomainError("La fecha de entrega no puede ser posterior a hoy.")
  const sealed = await latestSealed(input.matrixId)
  if (!sealed) throw new RiskLegalDomainError("La MIPER todavía no tiene una versión sellada: no hay versión que entregar.")
  const recorded = await recordCommitteeDeliveries(db, {
    target: { worksiteId: matrix.worksiteId },
    items: [{
      kind: "miper",
      refType: MIPER_VERSION_DELIVERY_REF,
      refId: sealed.id,
      title: `MIPER · versión ${sealed.versionNumber} (huella ${sealed.sha256.slice(0, 12)})`,
      deliveredOn: input.deliveredOn,
      receivedByName: input.receivedByName ?? null,
    }],
    actorUserId: access.userId,
  })
  if (recorded.committeeIds.length === 0) {
    throw new RiskLegalDomainError("La faena de esta MIPER no tiene un comité paritario activo (puede tener un Delegado de seguridad). No hay a quién registrar la entrega.")
  }
  if (recorded.inserted === 0) {
    throw new RiskLegalDomainError("La entrega al CPHS de esta versión ya estaba registrada.")
  }
  await recordAudit({
    userId: access.userId,
    action: "create",
    entityType: "miper_committee_delivery",
    entityId: input.matrixId,
    worksiteId: matrix.worksiteId,
    newState: { versionId: sealed.id, versionNumber: sealed.versionNumber, deliveredOn: input.deliveredOn, inserted: recorded.inserted },
  })
  return { inserted: recorded.inserted }
}

/**
 * Ata un documento `MIPER-DIF` de la faena a la versión sellada vigente. Fusiona
 * la marca en `extraMetadata` sin tocar lo demás.
 */
export async function linkDiffusionDocumentToMiperVersion(
  input: { matrixId: string; documentId: string },
  access: MiperAccess,
): Promise<void> {
  requireAccess(access, "prevention:risk:edit")
  const matrix = await loadMatrix(input.matrixId, access)
  const sealed = await latestSealed(input.matrixId)
  if (!sealed) throw new RiskLegalDomainError("La MIPER todavía no tiene una versión sellada.")
  const [doc] = await db
    .select({ id: sstDocuments.id, worksiteId: sstDocuments.worksiteId, extraMetadata: sstDocuments.extraMetadata, typeCode: sstDocumentTypes.code })
    .from(sstDocuments)
    .leftJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(eq(sstDocuments.id, input.documentId))
    .limit(1)
  if (!doc || doc.typeCode !== MIPER_DIFFUSION_TYPE_CODE || doc.worksiteId !== matrix.worksiteId) {
    throw new RiskLegalDomainError("Ese documento no es una difusión de la MIPER de esta faena.")
  }
  const current = (doc.extraMetadata ?? {}) as Record<string, unknown>
  await db
    .update(sstDocuments)
    .set({ extraMetadata: { ...current, miperVersionId: sealed.id, miperVersionNumber: sealed.versionNumber }, updatedAt: new Date().toISOString() })
    .where(eq(sstDocuments.id, doc.id))
  await recordAudit({
    userId: access.userId,
    action: "update",
    entityType: "sst_document",
    entityId: doc.id,
    worksiteId: matrix.worksiteId,
    oldState: { miperVersionId: current.miperVersionId ?? null },
    newState: { miperVersionId: sealed.id, miperVersionNumber: sealed.versionNumber, matrixId: input.matrixId },
  })
}

export type MiperSealedWithoutDiffusion = {
  matrixId: string
  worksiteId: string
  worksiteName: string
  versionNumber: number
  approvedAt: string
}

/**
 * RIE-08, alerta del Inicio «MIPER vN sellada sin difusión»: las MIPER vigentes del
 * alcance cuya última versión sellada lleva más de `graceDays` días y no tiene un
 * documento `MIPER-DIF` atado (por marca o, sin marca, cargado después de sellarla).
 * Sólo lectura; la línea principal la cablea en `prevention-attention.ts`.
 */
export async function listMiperSealedWithoutDiffusion(
  access: MiperAccess,
  options: { graceDays?: number; now?: Date } = {},
): Promise<MiperSealedWithoutDiffusion[]> {
  requireAccess(access, "prevention:risk:view")
  const graceMs = (options.graceDays ?? 3) * 86_400_000
  const nowMs = (options.now ?? new Date()).getTime()
  const matrices = await db
    .select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId, worksiteName: worksites.name })
    .from(preventionRiskMatrices)
    .innerJoin(worksites, eq(worksites.id, preventionRiskMatrices.worksiteId))
    .where(and(
      eq(preventionRiskMatrices.status, "published"),
      eq(preventionRiskMatrices.isLegacy, false),
      scopeCondition(access.scope, preventionRiskMatrices.worksiteId),
    ))
  if (matrices.length === 0) return []
  const versions = await db
    .select({
      id: preventionRiskMatrixVersions.id, matrixId: preventionRiskMatrixVersions.matrixId,
      versionNumber: preventionRiskMatrixVersions.versionNumber, approvedAt: preventionRiskMatrixVersions.approvedAt,
    })
    .from(preventionRiskMatrixVersions)
    .where(inArray(preventionRiskMatrixVersions.matrixId, matrices.map((matrix) => matrix.id)))
    .orderBy(desc(preventionRiskMatrixVersions.versionNumber))
  const latest = new Map<string, (typeof versions)[number]>()
  for (const version of versions) if (!latest.has(version.matrixId)) latest.set(version.matrixId, version)

  const docs = await db
    .select({ worksiteId: sstDocuments.worksiteId, createdAt: sstDocuments.createdAt, extraMetadata: sstDocuments.extraMetadata })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(and(
      eq(sstDocumentTypes.code, MIPER_DIFFUSION_TYPE_CODE),
      inArray(sstDocuments.worksiteId, matrices.map((matrix) => matrix.worksiteId)),
      ne(sstDocuments.status, "archivado"),
    ))

  const out: MiperSealedWithoutDiffusion[] = []
  for (const matrix of matrices) {
    const sealed = latest.get(matrix.id)
    if (!sealed || nowMs - new Date(sealed.approvedAt).getTime() < graceMs) continue
    const diffused = docs.some((doc) => {
      if (doc.worksiteId !== matrix.worksiteId) return false
      const marked = (doc.extraMetadata as { miperVersionId?: unknown } | null)?.miperVersionId
      if (typeof marked === "string" && marked.length > 0) return marked === sealed.id
      return new Date(doc.createdAt).getTime() >= new Date(sealed.approvedAt).getTime()
    })
    if (!diffused) out.push({ matrixId: matrix.id, worksiteId: matrix.worksiteId, worksiteName: matrix.worksiteName, versionNumber: sealed.versionNumber, approvedAt: sealed.approvedAt })
  }
  return out.sort((a, b) => a.approvedAt.localeCompare(b.approvedAt))
}
