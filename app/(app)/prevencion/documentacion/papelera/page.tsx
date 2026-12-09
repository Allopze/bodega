import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { and, desc, eq, inArray } from "drizzle-orm"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listArchivedDocumentFolders, searchDocuments } from "@/lib/services/prevention-documents-library"
import { db } from "@/db"
import { sstDocumentAudit, sstDocumentVersions, users, worksites } from "@/db/schema"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { PapeleraView } from "./papelera-view"

export const metadata: Metadata = { title: "Papelera · Registro documental" }

export default async function PapeleraPage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:docs:view")) redirect("/forbidden")

  const scope = resolveWorksiteScope(session)

  const [archivedFolders, archivedDocs] = await Promise.all([
    listArchivedDocumentFolders(scope),
    searchDocuments({ status: "archivado", page: 1, pageSize: 200 }, scope, session.user.permissions),
  ])

  const worksiteIds = Array.from(new Set([
    ...archivedFolders.flatMap((f) => f.worksiteId ? [f.worksiteId] : []),
    ...archivedDocs.rows.flatMap((d) => d.worksiteId ? [d.worksiteId] : []),
  ]))
  const versionIds = Array.from(new Set(
    archivedDocs.rows.flatMap((d) => d.currentVersionId ? [d.currentVersionId] : []),
  ))
  const [worksiteRows, versionRows] = await Promise.all([
    worksiteIds.length
      ? db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(inArray(worksites.id, worksiteIds))
      : Promise.resolve([] as Array<{ id: string; name: string }>),
    versionIds.length
      ? db.select({
          id: sstDocumentVersions.id,
          fileName: sstDocumentVersions.fileName,
          mimeType: sstDocumentVersions.mimeType,
        }).from(sstDocumentVersions).where(inArray(sstDocumentVersions.id, versionIds))
      : Promise.resolve([] as Array<{ id: string; fileName: string; mimeType: string }>),
  ])
  const worksiteMap = Object.fromEntries(worksiteRows.map((w) => [w.id, w.name]))
  const versionMap = Object.fromEntries(versionRows.map((v) => [v.id, v]))

  // Quién y cuándo archivó cada documento. La papelera no lo decía y quien
  // restauraba no sabía de dónde venía lo que devolvía a la biblioteca.
  const archivedAudit = archivedDocs.rows.length > 0
    ? await db.select({
        documentId: sstDocumentAudit.documentId,
        createdAt: sstDocumentAudit.createdAt,
        userId: sstDocumentAudit.userId,
        userName: users.name,
      }).from(sstDocumentAudit)
        .leftJoin(users, eq(users.id, sstDocumentAudit.userId))
        .where(and(
          eq(sstDocumentAudit.action, "archive"),
          inArray(sstDocumentAudit.documentId, archivedDocs.rows.map((d) => d.id)),
        ))
        .orderBy(desc(sstDocumentAudit.createdAt))
    : []
  // El último archivado es el vigente: restaurar y volver a archivar deja dos
  // entradas y la de arriba es la que corresponde a la papelera actual.
  const archiveByDocument = new Map<string, { archivedAt: string; archivedBy: string | null }>()
  for (const entry of archivedAudit) {
    if (archiveByDocument.has(entry.documentId)) continue
    archiveByDocument.set(entry.documentId, { archivedAt: entry.createdAt, archivedBy: entry.userName ?? null })
  }

  const folders = archivedFolders.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    worksiteName: f.worksiteId ? worksiteMap[f.worksiteId] ?? null : null,
    archivedAt: f.archivedAt,
    updatedAt: f.updatedAt,
  }))
  const documents = archivedDocs.rows.map((d) => {
    const version = d.currentVersionId ? versionMap[d.currentVersionId] : null
    const archived = archiveByDocument.get(d.id)
    return {
      id: d.id,
      title: d.title,
      internalCode: d.internalCode,
      worksiteName: d.worksiteId ? worksiteMap[d.worksiteId] ?? null : null,
      fileName: version?.fileName ?? null,
      mimeType: version?.mimeType ?? null,
      updatedAt: d.updatedAt,
      archivedAt: archived?.archivedAt ?? null,
      archivedBy: archived?.archivedBy ?? null,
    }
  })

  const canRestore = can(session, "prevention:docs:archive")

  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Papelera"
        description="Carpetas y documentos archivados. Restaura lo que necesites recuperar."
        breadcrumb={<Breadcrumbs items={[{ label: "Prevención", href: "/prevencion" }, { label: "Registro documental", href: "/prevencion/documentacion" }, { label: "Papelera" }]} />}
      />
      <PapeleraView
        folders={folders}
        documents={documents}
        canRestore={canRestore}
        userId={session.user.id}
      />
    </PageContainer>
  )
}
