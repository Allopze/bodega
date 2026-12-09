/**
 * Opciones del formulario de requisitos legales (GOB-13): los documentos del
 * registro documental que pueden respaldar una evaluación y las personas que
 * pueden responsabilizarse de una brecha.
 */
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm"
import { db } from "@/db"
import { sstDocuments, sstDocumentTypes, users } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { parseLegalEvidenceRef } from "@/lib/prevention/legal-folder"
import { allowedDocumentConfidentialities } from "@/lib/services/prevention-documents/utils"

export type LegalEvidenceAccess = { scope: WorksiteScope; permissions: readonly string[] }

export type LegalEvidenceDocument = { id: string; title: string; typeName: string | null; worksiteId: string | null }

const MAX_OPTIONS = 300

/**
 * Documentos vigentes que la persona puede leer. Sin `prevention:docs:view` no
 * hay lista: el requisito se evalúa igual, pero sin poder elegir respaldo.
 */
export async function listLegalEvidenceDocuments(access: LegalEvidenceAccess): Promise<LegalEvidenceDocument[]> {
  if (!access.permissions.includes("prevention:docs:view") || access.scope.mode === "none") return []
  const conditions = [
    eq(sstDocuments.status, "vigente"),
    inArray(sstDocuments.confidentiality, allowedDocumentConfidentialities(access.permissions)),
  ]
  if (access.scope.mode === "some") conditions.push(or(inArray(sstDocuments.worksiteId, access.scope.ids), isNull(sstDocuments.worksiteId))!)
  return db.select({
    id: sstDocuments.id,
    title: sstDocuments.title,
    typeName: sstDocumentTypes.name,
    worksiteId: sstDocuments.worksiteId,
  }).from(sstDocuments)
    .leftJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .where(and(...conditions))
    .orderBy(asc(sstDocuments.title))
    .limit(MAX_OPTIONS)
}

/** Títulos de documentos por id, para mostrar la evidencia `doc:<id>` como nombre. */
export async function legalEvidenceTitles(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const rows = await db.select({ id: sstDocuments.id, title: sstDocuments.title }).from(sstDocuments).where(inArray(sstDocuments.id, unique))
  return new Map(rows.map((row) => [row.id, row.title]))
}

/** Candidatos a responsable de una brecha: quien puede evaluar requisitos legales. */
export async function listLegalResponsibles(): Promise<Array<{ id: string; name: string }>> {
  const ids = await getUserIdsWithPermission("prevention:legal:assess")
  if (ids.length === 0) return []
  return db.select({ id: users.id, name: users.name }).from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))
}

/**
 * Una evidencia `doc:<id>` debe apuntar a un documento que existe y no está
 * archivado: un enlace roto es peor que ninguno. La evidencia en texto (filas
 * anteriores a GOB-13, importaciones) pasa tal cual. Devuelve el mensaje de
 * error o null.
 */
export async function checkLegalEvidenceRef(client: Pick<typeof db, "select">, ref: string | null | undefined): Promise<string | null> {
  const parsed = parseLegalEvidenceRef(ref)
  if (parsed.kind !== "document") return null
  const [doc] = await client.select({ status: sstDocuments.status }).from(sstDocuments).where(eq(sstDocuments.id, parsed.documentId)).limit(1)
  if (!doc) return "El documento elegido como evidencia no existe."
  if (doc.status === "archivado") return "El documento elegido como evidencia está archivado: elige uno vigente."
  return null
}
