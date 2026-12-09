/**
 * lib/services/prevention-documents/committee-delivery.ts
 *
 * GOB-09 / GOB-25: «Entregar al CPHS» desde la pestaña Distribución de un
 * documento. Art. 46 DS 44: la documentación preventiva (MIPER, programa, PTS,
 * reglamento) se entrega al comité. La entrega queda como una fila por comité en
 * `prevention_committee_document_deliveries`, con la versión como referencia: el
 * mismo documento y versión no se registran dos veces por comité.
 *
 * El destino es el comité activo de la faena del documento; un documento
 * corporativo (sin faena) va a todos los comités activos. Si no hay comité (faena
 * con Delegado o sin órgano exigible) no se inventa uno: se dice.
 */

import { and, desc, eq } from "drizzle-orm"
import { db } from "@/db"
import { preventionCommitteeDocumentDeliveries, preventionCommittees, sstDocuments, sstDocumentTypes, sstDocumentVersions } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { COMMITTEE_DELIVERY_KIND_LABEL, type CommitteeDeliveryKind } from "@/lib/prevention/cphs-deliveries"
import { recordCommitteeDeliveries } from "@/lib/services/prevention-cphs-deliveries"
import { PreventionDocumentDomainError } from "./errors"
import { assertConfidentialityAllowed, assertScopeAccess, recordAuditEntry, type RequestContext, type SstDocumentConfidentiality } from "./utils"

export const DOCUMENT_VERSION_DELIVERY_REF = "sst_document_version"

/** Tipo de entrega según el tipo documental; los que no tienen uno propio van como «otro». */
const KIND_BY_TYPE_CODE: Readonly<Record<string, CommitteeDeliveryKind>> = {
  RIOHS: "riohs",
  PTS: "pts",
  "MIPER-DIF": "miper",
  PROG: "programa",
}

export function committeeDeliveryKindForType(typeCode: string | null | undefined): CommitteeDeliveryKind {
  return (typeCode ? KIND_BY_TYPE_CODE[typeCode] : undefined) ?? "otro"
}

export type DocumentCommitteeDeliveryRow = {
  id: string
  committeeName: string
  versionLabel: string
  deliveredOn: string
  receivedByName: string | null
}

export type DocumentCommitteeDeliveryView = {
  kind: CommitteeDeliveryKind
  kindLabel: string
  /** Versión vigente: la que se entrega. Null si el documento no tiene vigente. */
  currentVersionId: string | null
  currentVersionNumber: number | null
  deliveries: DocumentCommitteeDeliveryRow[]
  /** La versión vigente ya fue entregada a algún comité. */
  currentDelivered: boolean
}

async function loadDocument(documentId: string) {
  const [row] = await db
    .select({
      id: sstDocuments.id,
      title: sstDocuments.title,
      worksiteId: sstDocuments.worksiteId,
      confidentiality: sstDocuments.confidentiality,
      status: sstDocuments.status,
      currentVersionId: sstDocuments.currentVersionId,
      typeCode: sstDocumentTypes.code,
    })
    .from(sstDocuments)
    .leftJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(eq(sstDocuments.id, documentId))
    .limit(1)
  if (!row) throw new PreventionDocumentDomainError("Documento no encontrado.")
  return row
}

/** Las entregas al comité de las versiones de este documento y la que falta entregar. */
export async function getDocumentCommitteeDeliveries(args: {
  documentId: string
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<DocumentCommitteeDeliveryView> {
  const doc = await loadDocument(args.documentId)
  assertScopeAccess(doc.worksiteId, args.scope)
  assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, args.permissions)

  const versions = await db
    .select({ id: sstDocumentVersions.id, version: sstDocumentVersions.version })
    .from(sstDocumentVersions)
    .where(eq(sstDocumentVersions.documentId, args.documentId))
  const versionNumber = new Map(versions.map((row) => [row.id, row.version]))

  const rows = await db
    .select({
      id: preventionCommitteeDocumentDeliveries.id,
      refId: preventionCommitteeDocumentDeliveries.refId,
      deliveredOn: preventionCommitteeDocumentDeliveries.deliveredOn,
      receivedByName: preventionCommitteeDocumentDeliveries.receivedByName,
      committeeName: preventionCommittees.name,
    })
    .from(preventionCommitteeDocumentDeliveries)
    .innerJoin(preventionCommittees, eq(preventionCommittees.id, preventionCommitteeDocumentDeliveries.committeeId))
    .where(eq(preventionCommitteeDocumentDeliveries.refType, DOCUMENT_VERSION_DELIVERY_REF))
    .orderBy(desc(preventionCommitteeDocumentDeliveries.deliveredOn), desc(preventionCommitteeDocumentDeliveries.createdAt))
  const own = rows.filter((row) => row.refId && versionNumber.has(row.refId))

  const kind = committeeDeliveryKindForType(doc.typeCode)
  return {
    kind,
    kindLabel: COMMITTEE_DELIVERY_KIND_LABEL[kind],
    currentVersionId: doc.currentVersionId,
    currentVersionNumber: doc.currentVersionId ? versionNumber.get(doc.currentVersionId) ?? null : null,
    deliveries: own.map((row) => ({
      id: row.id,
      committeeName: row.committeeName,
      versionLabel: `versión ${versionNumber.get(row.refId!)}`,
      deliveredOn: row.deliveredOn,
      receivedByName: row.receivedByName,
    })),
    currentDelivered: doc.currentVersionId ? own.some((row) => row.refId === doc.currentVersionId) : false,
  }
}

/**
 * Registra la entrega de la versión vigente al comité de la faena (o a todos, si
 * el documento es corporativo). Idempotente por comité y versión.
 */
export async function deliverDocumentToCommittee(args: {
  documentId: string
  deliveredOn: string
  receivedByName?: string | null
  notes?: string | null
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<{ committees: number; inserted: number }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.deliveredOn)) throw new PreventionDocumentDomainError("Indica la fecha de entrega.")
  const doc = await loadDocument(args.documentId)
  assertScopeAccess(doc.worksiteId, args.scope)
  assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, args.permissions)
  if (doc.status !== "vigente" || !doc.currentVersionId) {
    throw new PreventionDocumentDomainError("Sólo se entrega al comité la versión vigente del documento. Publícala primero.")
  }
  const [version] = await db
    .select({ version: sstDocumentVersions.version })
    .from(sstDocumentVersions)
    .where(and(eq(sstDocumentVersions.id, doc.currentVersionId), eq(sstDocumentVersions.documentId, doc.id)))
    .limit(1)

  const result = await db.transaction(async (tx) => {
    const recorded = await recordCommitteeDeliveries(tx, {
      target: doc.worksiteId ? { worksiteId: doc.worksiteId } : { allActive: true },
      items: [{
        kind: committeeDeliveryKindForType(doc.typeCode),
        refType: DOCUMENT_VERSION_DELIVERY_REF,
        refId: doc.currentVersionId!,
        title: `${doc.title}${version ? ` · versión ${version.version}` : ""}`,
        deliveredOn: args.deliveredOn,
        receivedByName: args.receivedByName ?? null,
        notes: args.notes ?? null,
      }],
      actorUserId: args.ctx.userId,
    })
    if (recorded.committeeIds.length === 0) {
      throw new PreventionDocumentDomainError(
        doc.worksiteId
          ? "La faena de este documento no tiene un comité paritario activo (puede tener un Delegado de seguridad). No hay a quién registrar la entrega."
          : "No hay comités paritarios activos a quienes registrar la entrega.",
      )
    }
    if (recorded.inserted > 0) {
      await recordAuditEntry({
        documentId: doc.id,
        versionId: doc.currentVersionId,
        userId: args.ctx.userId,
        userEmail: args.ctx.userEmail,
        action: "distribute",
        comment: "Entregado al comité paritario (art. 46 DS 44).",
        metadata: { committeeIds: recorded.committeeIds, deliveredOn: args.deliveredOn },
        ip: args.ctx.ip ?? null,
      }, tx)
    }
    return { committees: recorded.committeeIds.length, inserted: recorded.inserted }
  })
  return result
}
