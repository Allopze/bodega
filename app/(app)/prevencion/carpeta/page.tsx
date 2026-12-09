import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { ExportLink } from "@/components/ui/export-button"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { parseFolderMandante, summarizeFolder } from "@/lib/prevention/legal-folder"
import { loadLegalFolder } from "@/lib/services/prevention-legal-folder-export"
import { CarpetaControls } from "./carpeta-controls"
import { CarpetaList } from "./carpeta-list"

export const metadata: Metadata = { title: "Carpeta para fiscalización" }

/**
 * Carpeta para fiscalización o mandante (GOB-05): qué exigencias cumple una
 * faena hoy y dónde está la prueba. Mismo permiso que hoy gobierna la carpeta
 * de requisitos legales en Documentación (`prevention:docs:view`).
 */
export default async function CarpetaPage({ searchParams }: { searchParams: Promise<{ faena?: string; mandante?: string }> }) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:docs:view")) redirect("/forbidden")

  const scope = resolveWorksiteScope(session)
  const params = await searchParams
  const visible = scope.mode === "none"
    ? []
    : await db.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(scope.mode === "all" ? eq(worksites.isActive, true) : and(eq(worksites.isActive, true), inArray(worksites.id, scope.ids)))
      .orderBy(asc(worksites.name))
  const worksiteId = visible.find((site) => site.id === params.faena)?.id ?? (visible.length === 1 ? visible[0]!.id : "")
  const mandante = parseFolderMandante(params.mandante)

  const folder = worksiteId
    ? await loadLegalFolder({ worksiteId, mandante, access: { userId: session.user.id, scope, permissions: session.user.permissions } })
    : null
  const summary = folder ? summarizeFolder(folder.exigencies) : null
  const downloadHref = worksiteId ? `/api/prevencion/carpeta?faena=${encodeURIComponent(worksiteId)}${mandante ? `&mandante=${mandante}` : ""}` : null

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Carpeta para fiscalización"
        description="Lo que pide un fiscalizador o el mandante, con su estado y su respaldo."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Registro documental", href: "/prevencion/documentacion" },
          { label: "Carpeta para fiscalización" },
        ]} />}
        actions={downloadHref ? <ExportLink href={downloadHref} label="Descargar carpeta" ariaLabel="Descargar carpeta de la faena (ZIP con índice en Excel)" /> : undefined}
      />
      <CarpetaControls worksites={visible} worksiteId={worksiteId} mandante={mandante} />
      {!folder || !summary ? (
        <EmptyState
          title={visible.length === 0 ? "No tienes faenas asignadas" : "Elige la faena de la carpeta"}
          description={visible.length === 0 ? "Pide acceso a una faena para armar su carpeta." : "La carpeta se arma por faena: elige una arriba para ver sus exigencias."}
        />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-[var(--color-text-muted)]" role="status">
            <span className="font-medium text-[var(--color-text)]">{summary.vigente} de {summary.verifiable} exigencias verificadas están vigentes</span>
            {summary.vencida > 0 ? ` · ${summary.vencida} vencida${summary.vencida === 1 ? "" : "s"}` : ""}
            {summary.falta > 0 ? ` · ${summary.falta} falta${summary.falta === 1 ? "" : "n"}` : ""}
            {summary.fuera_plataforma > 0 ? ` · ${summary.fuera_plataforma} fuera de la plataforma` : ""}
            {summary.sin_acceso > 0 ? ` · ${summary.sin_acceso} sin acceso` : ""}
          </p>
          {folder.mandanteNotice ? <Callout tone="info" title="Mandante sin lista verificada">{folder.mandanteNotice}</Callout> : null}
          <CarpetaList items={folder.exigencies} />
          <p className="text-xs text-[var(--color-text-muted)]">
            El ZIP lleva el índice en Excel y los archivos vigentes del registro documental que tu rol puede leer. No incluye fichas de salud ni casos reservados.
          </p>
        </div>
      )}
    </PageContainer>
  )
}
