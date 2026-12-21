/**
 * lib/services/prevention-documents/pts-risks.ts
 *
 * GOB-25: riesgos de la MIPER que controla un procedimiento de trabajo seguro.
 *
 * El PTS recoge los riesgos de la MIPER de la tarea con sus controles en orden
 * jerárquico (arts. 7, 9 y 10 DS 44). Antes cualquier PTS publicado acreditaba
 * la N°43 del programa sin declarar qué riesgo controlaba. Ahora la N°43 se
 * acredita sólo con un PTS vigente que tenga al menos un riesgo vinculado:
 *
 * - Sin vínculo, el PTS se publica igual (`publication.ts` no le pasa el
 *   «publica y acredita» al conector) y la ficha avisa que no acredita.
 * - Si el vínculo se agrega después de publicar, `accreditPtsIfEligible`
 *   acredita en ese momento por el mismo camino y con la misma clave
 *   (`documento:<versión>`): reintentar no duplica.
 * - Quitar el último vínculo no revierte lo ya acreditado: el hecho de origen
 *   ocurrió. La ficha vuelve a avisar.
 *
 * Los vínculos viven en `sst_document_risk_links` (par documento-riesgo único).
 */

import { and, asc, count, eq, inArray } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  preventionRiskEntries,
  preventionRiskMatrices,
  preventionRiskPositions,
  preventionRiskProcesses,
  preventionRiskTasks,
  sstDocumentRiskLinks,
  sstDocuments,
  sstDocumentTypes,
  sstDocumentVersions,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { PTS_DOCUMENT_TYPE_CODE } from "@/lib/prevention/document-sections"
import { onDocumentVersionPublished } from "@/lib/services/pdtp-adapters/pdtp-accreditation-connectors"
import { resolvePdtpAccreditationTarget } from "@/lib/services/pdtp/accreditation-bindings"
import { hasPdtpAccreditationTarget } from "@/lib/services/pdtp/instrument-links-contract"
import { PreventionDocumentDomainError } from "./errors"
import { assertConfidentialityAllowed, assertScopeAccess, recordAuditEntry, type RequestContext, type SstDocumentConfidentiality } from "./utils"

type Client = DB | Tx

/** Cuántos riesgos de la MIPER declara el PTS. */
export async function countPtsRiskLinks(client: Client, documentId: string): Promise<number> {
  const [row] = await client
    .select({ total: count() })
    .from(sstDocumentRiskLinks)
    .where(eq(sstDocumentRiskLinks.documentId, documentId))
  return Number(row?.total ?? 0)
}

export type PtsRiskLinkRow = {
  linkId: string
  riskEntryId: string
  rowNumber: number | null
  hazard: string | null
  risk: string | null
  classification: string | null
  positionName: string | null
  taskName: string | null
  processName: string | null
  worksiteId: string
  worksiteName: string
  matrixId: string
  matrixPublished: boolean
}

const entryColumns = {
  riskEntryId: preventionRiskEntries.id,
  rowNumber: preventionRiskEntries.rowNumber,
  hazard: preventionRiskEntries.hazard,
  risk: preventionRiskEntries.risk,
  classification: preventionRiskEntries.classification,
  positionName: preventionRiskPositions.name,
  taskName: preventionRiskTasks.name,
  processName: preventionRiskProcesses.name,
  matrixId: preventionRiskMatrices.id,
  worksiteId: preventionRiskMatrices.worksiteId,
  worksiteName: worksites.name,
  matrixStatus: preventionRiskMatrices.status,
}

/** Los riesgos que el PTS ya declara, con su puesto y tarea. */
export async function listPtsRiskLinks(documentId: string, client: Client = db): Promise<PtsRiskLinkRow[]> {
  const rows = await client
    .select({ linkId: sstDocumentRiskLinks.id, ...entryColumns })
    .from(sstDocumentRiskLinks)
    .innerJoin(preventionRiskEntries, eq(preventionRiskEntries.id, sstDocumentRiskLinks.riskEntryId))
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .innerJoin(worksites, eq(worksites.id, preventionRiskMatrices.worksiteId))
    .leftJoin(preventionRiskPositions, eq(preventionRiskPositions.id, preventionRiskEntries.positionId))
    .leftJoin(preventionRiskTasks, eq(preventionRiskTasks.id, preventionRiskEntries.taskId))
    .leftJoin(preventionRiskProcesses, eq(preventionRiskProcesses.id, preventionRiskEntries.processId))
    .where(eq(sstDocumentRiskLinks.documentId, documentId))
    .orderBy(asc(preventionRiskMatrices.worksiteId), asc(preventionRiskEntries.rowNumber))
  return rows.map(({ matrixStatus, ...row }) => ({ ...row, matrixPublished: matrixStatus === "published" }))
}

export type LinkableRisk = Omit<PtsRiskLinkRow, "linkId" | "matrixPublished">

/**
 * Los riesgos de la MIPER vigente que el PTS puede declarar: los de la faena del
 * documento, o los de todas las faenas del alcance si el documento es corporativo.
 */
export async function listLinkableRisks(documentId: string, scope: WorksiteScope, client: Client = db): Promise<LinkableRisk[]> {
  const doc = await loadDocument(client, documentId)
  assertScopeAccess(doc.worksiteId, scope)
  const matrixFilter = doc.worksiteId
    ? and(eq(preventionRiskMatrices.status, "published"), eq(preventionRiskMatrices.worksiteId, doc.worksiteId))
    : scope.mode === "all"
      ? eq(preventionRiskMatrices.status, "published")
      : scope.mode === "some"
        ? and(eq(preventionRiskMatrices.status, "published"), inArray(preventionRiskMatrices.worksiteId, scope.ids))
        : undefined
  if (!matrixFilter) return []
  const rows = await client
    .select(entryColumns)
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .innerJoin(worksites, eq(worksites.id, preventionRiskMatrices.worksiteId))
    .leftJoin(preventionRiskPositions, eq(preventionRiskPositions.id, preventionRiskEntries.positionId))
    .leftJoin(preventionRiskTasks, eq(preventionRiskTasks.id, preventionRiskEntries.taskId))
    .leftJoin(preventionRiskProcesses, eq(preventionRiskProcesses.id, preventionRiskEntries.processId))
    .where(matrixFilter)
    .orderBy(asc(preventionRiskMatrices.worksiteId), asc(preventionRiskEntries.rowNumber))
  return rows.map(({ matrixStatus: _status, ...row }) => row)
}

async function loadDocument(client: Client, documentId: string) {
  const [doc] = await client
    .select({
      id: sstDocuments.id,
      worksiteId: sstDocuments.worksiteId,
      confidentiality: sstDocuments.confidentiality,
      status: sstDocuments.status,
      typeId: sstDocuments.typeId,
      currentVersionId: sstDocuments.currentVersionId,
    })
    .from(sstDocuments)
    .where(eq(sstDocuments.id, documentId))
    .limit(1)
  if (!doc) throw new PreventionDocumentDomainError("Documento no encontrado.")
  return doc
}

async function isPts(client: Client, typeId: string | null): Promise<boolean> {
  if (!typeId) return false
  const [type] = await client.select({ code: sstDocumentTypes.code }).from(sstDocumentTypes).where(eq(sstDocumentTypes.id, typeId)).limit(1)
  return type?.code === PTS_DOCUMENT_TYPE_CODE
}

/**
 * Agrega riesgos al PTS. Los riesgos tienen que ser de una MIPER vigente de la
 * faena del documento (de cualquiera del alcance si es corporativo). Repetir uno
 * ya vinculado no hace nada. Si el PTS ya estaba publicado, acredita la N°43.
 */
export async function addPtsRiskLinks(args: {
  documentId: string
  riskEntryIds: readonly string[]
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<{ added: number; accredited: boolean }> {
  const riskEntryIds = [...new Set(args.riskEntryIds.map((id) => id.trim()).filter(Boolean))]
  if (riskEntryIds.length === 0) throw new PreventionDocumentDomainError("Elige al menos un riesgo de la MIPER.")
  const doc = await loadDocument(db, args.documentId)
  assertScopeAccess(doc.worksiteId, args.scope)
  assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, args.permissions)
  if (doc.status === "archivado") throw new PreventionDocumentDomainError("No se puede modificar un documento archivado.")
  if (!(await isPts(db, doc.typeId))) {
    throw new PreventionDocumentDomainError("Los riesgos que controla sólo se declaran en un procedimiento de trabajo seguro.")
  }

  const allowed = await listLinkableRisks(args.documentId, args.scope)
  const allowedIds = new Set(allowed.map((row) => row.riskEntryId))
  if (riskEntryIds.some((id) => !allowedIds.has(id))) {
    throw new PreventionDocumentDomainError("Uno de los riesgos no pertenece a la MIPER vigente de la faena de este documento.")
  }

  const inserted = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(sstDocumentRiskLinks)
      .values(riskEntryIds.map((riskEntryId) => ({
        id: `sdrl-${nanoid()}`,
        documentId: args.documentId,
        riskEntryId,
        createdByUserId: args.ctx.userId,
      })))
      .onConflictDoNothing()
      .returning({ id: sstDocumentRiskLinks.id })
    if (rows.length > 0) {
      await recordAuditEntry({
        documentId: args.documentId,
        userId: args.ctx.userId,
        userEmail: args.ctx.userEmail,
        action: "link",
        comment: `Riesgos de la MIPER que controla: se agregaron ${rows.length}.`,
        metadata: { riskEntryIds },
        ip: args.ctx.ip ?? null,
      }, tx)
    }
    return rows.length
  })

  const accredited = inserted > 0 ? await accreditPtsIfEligible(args.documentId, args.ctx.userId) : false
  return { added: inserted, accredited }
}

/** Quita un riesgo del PTS. No revierte la N°43 si ya se había acreditado. */
export async function removePtsRiskLink(args: {
  documentId: string
  riskEntryId: string
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<boolean> {
  const doc = await loadDocument(db, args.documentId)
  assertScopeAccess(doc.worksiteId, args.scope)
  assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, args.permissions)
  if (doc.status === "archivado") throw new PreventionDocumentDomainError("No se puede modificar un documento archivado.")
  return db.transaction(async (tx) => {
    const removed = await tx
      .delete(sstDocumentRiskLinks)
      .where(and(eq(sstDocumentRiskLinks.documentId, args.documentId), eq(sstDocumentRiskLinks.riskEntryId, args.riskEntryId)))
      .returning({ id: sstDocumentRiskLinks.id })
    if (removed.length === 0) return false
    await recordAuditEntry({
      documentId: args.documentId,
      userId: args.ctx.userId,
      userEmail: args.ctx.userEmail,
      action: "unlink",
      comment: "Se quitó un riesgo de la MIPER que controla.",
      metadata: { riskEntryId: args.riskEntryId },
      ip: args.ctx.ip ?? null,
    }, tx)
    return true
  })
}

/**
 * Acredita la N°43 de un PTS vigente que declara riesgos y todavía no la había
 * acreditado. Es el mismo camino que publicar (`onDocumentVersionPublished` con
 * el hecho `documento:<versión>`), así que es idempotente. No lanza: la
 * declaración del vínculo ya quedó guardada y un fallo del programa no la deshace.
 *
 * Un documento corporativo (sin faena) no acredita: la N°43 se mide por faena.
 */
export async function accreditPtsIfEligible(documentId: string, actorUserId: string | null): Promise<boolean> {
  try {
    const doc = await loadDocument(db, documentId)
    if (!doc.worksiteId || !doc.typeId || !doc.currentVersionId) return false
    if (doc.status !== "vigente") return false
    const [type] = await db
      .select({ code: sstDocumentTypes.code, pdtpActivityNumbers: sstDocumentTypes.pdtpActivityNumbers })
      .from(sstDocumentTypes)
      .where(eq(sstDocumentTypes.id, doc.typeId))
      .limit(1)
    if (type?.code !== PTS_DOCUMENT_TYPE_CODE) return false
    const [version] = await db
      .select({ id: sstDocumentVersions.id, status: sstDocumentVersions.status, updatedAt: sstDocumentVersions.updatedAt })
      .from(sstDocumentVersions)
      .where(eq(sstDocumentVersions.id, doc.currentVersionId))
      .limit(1)
    if (version?.status !== "vigente") return false
    if ((await countPtsRiskLinks(db, documentId)) === 0) return false

    const target = await resolvePdtpAccreditationTarget({
      sourceType: "documento",
      sourceId: doc.typeId,
      eventType: "publish",
      legacyActivityNumbers: Array.isArray(type.pdtpActivityNumbers) ? type.pdtpActivityNumbers as number[] : [],
    })
    if (!hasPdtpAccreditationTarget(target)) return false
    await onDocumentVersionPublished({
      actorUserId,
      documentId,
      versionId: version.id,
      worksiteId: doc.worksiteId,
      publishedAt: new Date().toISOString(),
      ...target,
    })
    return true
  } catch (error) {
    logger.error("[pts-risks] no se pudo acreditar la N°43 tras vincular riesgos", {
      documentId,
      error: error instanceof Error ? error.message : String(error),
    })
    return false
  }
}

export type PtsRiskStatus = {
  isPts: boolean
  linkCount: number
  /** PTS vigente de una faena: lo que importa para acreditar la N°43. */
  published: boolean
  /** Vigente, de faena y con al menos un riesgo: acredita la N°43. */
  accredits: boolean
  /** Vigente de faena y sin riesgos: la ficha avisa que no acredita. */
  warnsNoAccreditation: boolean
}

export async function getPtsRiskStatus(documentId: string, client: Client = db): Promise<PtsRiskStatus> {
  const doc = await loadDocument(client, documentId)
  const pts = await isPts(client, doc.typeId)
  const linkCount = pts ? await countPtsRiskLinks(client, documentId) : 0
  const published = pts && doc.status === "vigente" && Boolean(doc.worksiteId)
  return {
    isPts: pts,
    linkCount,
    published,
    accredits: published && linkCount > 0,
    warnsNoAccreditation: published && linkCount === 0,
  }
}
