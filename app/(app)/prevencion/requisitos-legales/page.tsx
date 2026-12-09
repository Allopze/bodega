import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getLegalDashboard } from "@/lib/services/prevention-risk-legal"
import { legalEvidenceTitles, listLegalEvidenceDocuments, listLegalResponsibles } from "@/lib/services/prevention-legal-evidence"
import { parseLegalEvidenceRef } from "@/lib/prevention/legal-folder"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { LegalRequirementsHeaderActions, LegalRequirementsWorkbench } from "./legal-requirements-workbench"

export const metadata: Metadata = { title: "Requisitos legales" }

export default async function LegalRequirementsPage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:legal:view")) redirect("/forbidden")
  const access = { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
  const canAssess = can(session, "prevention:legal:assess")
  const [dashboard, documents, responsibles] = await Promise.all([
    getLegalDashboard(access),
    canAssess ? listLegalEvidenceDocuments(access) : Promise.resolve([]),
    canAssess ? listLegalResponsibles() : Promise.resolve([]),
  ])
  // La evidencia elegida del registro documental se muestra con el nombre del documento.
  const referenced = [...dashboard.applicabilities.map((row) => row.applicability.evidenceReference), ...dashboard.assessments.map((row) => row.evidenceReference)]
    .flatMap((ref) => { const parsed = parseLegalEvidenceRef(ref); return parsed.kind === "document" ? [parsed.documentId] : [] })
  const titles = Object.fromEntries(await legalEvidenceTitles(referenced))
  return (
    <PageContainer width="wide">
      <PageHeader
        title="Requisitos legales"
        description="Control de vigencia, aplicabilidad, evidencia y cumplimiento por faena."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Prevención", href: "/prevencion" }, { label: "Requisitos legales" }]} />}
        actions={<LegalRequirementsHeaderActions canAssess={can(session, "prevention:legal:assess")} canExport={can(session, "prevention:legal:export")} />}
      />
      <LegalRequirementsWorkbench
        dashboard={dashboard}
        worksites={dashboard.worksites}
        processes={dashboard.processes}
        canAssess={can(session, "prevention:legal:assess")}
        canApprove={can(session, "prevention:legal:approve_applicability")}
        canExport={can(session, "prevention:legal:export")}
        options={{ documents, responsibles, titles }}
      />
    </PageContainer>
  )
}
