import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requireAuth } from "@/lib/auth/can"
import { listScopedWorksites } from "@/lib/services/ppa-module/reportes"
import { todayInChile } from "@/lib/utils"
import { CaseForm } from "../_components/case-form"

export const metadata: Metadata = { title: "Denunciar acoso o violencia" }

export default async function ReportReservedCasePage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:reserved_case:report") && !can(session, "prevention:reserved_case:investigate")) redirect("/forbidden")

  // Denunciar no depende del alcance de faenas: se ofrecen todas las activas.
  const worksites = await listScopedWorksites("all")

  return (
    <PageContainer width="form">
      <PageHeader
        title="Denunciar acoso o violencia"
        description="Acoso laboral, acoso sexual o violencia en el trabajo (Ley 21.643). La denuncia es reservada."
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Casos reservados", href: "/prevencion/casos-reservados" },
          { label: "Denunciar" },
        ]} />}
      />
      <CaseForm mode="report" worksites={worksites.map(({ id, name }) => ({ id, name }))} today={todayInChile()} />
    </PageContainer>
  )
}
