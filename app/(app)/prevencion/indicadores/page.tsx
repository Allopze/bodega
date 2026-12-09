import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getCanonicalSafetyIndicatorYear } from "@/lib/services/prevention-indicadores"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { CanonicalIndicatorsDashboard } from "./canonical-indicators-dashboard"
import { ExportIndicadoresButton } from "./indicadores-export-button"
import { PdtpScheduledActivityPanelServer } from "@/components/prevention/pdtp-scheduled-activity-panel-server"
import { codeYear } from "@/lib/utils"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"
import { listPermissionHolders } from "@/lib/services/permission-holders"

export const metadata: Metadata = { title: "Indicadores de seguridad y salud en el trabajo" }

type IndicadoresPageProps = {
  searchParams: Promise<{ year?: string }>
}

export default async function IndicadoresPage({ searchParams }: IndicadoresPageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:indicadores:view")) redirect("/forbidden")

  const canManage = can(session, "prevention:indicadores:manage")
  const hasClosePermission = can(session, "prevention:indicadores:close")
  const query = await searchParams
  // El año de Chile, no el del reloj del servidor (UTC en producción).
  const currentYear = codeYear()
  const year = Number(query.year) || currentYear

  const [canonicalView, approvers] = await Promise.all([
    getCanonicalSafetyIndicatorYear(year, resolveWorksiteScope(session)),
    listPermissionHolders({ permission: "prevention:indicadores:close", excludeUserId: session.user.id }),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Indicadores de seguridad y salud en el trabajo"
        description="Registro mensual de indicadores de seguridad y salud ocupacional: tasa de accidentabilidad, frecuencia y gravedad por faena."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Indicadores de seguridad y salud en el trabajo" },
          ]} />
        }
        actions={<ExportIndicadoresButton year={year} />}
      />
      <WhoCanApprove
        permission="prevention:indicadores:close"
        currentUserId={session.user.id}
        subject="la dotación y las horas de cada mes"
      />
      <CanonicalIndicatorsDashboard
        view={canonicalView}
        currentYear={currentYear}
        canManage={canManage}
        canClose={hasClosePermission}
        currentUserId={session.user.id}
        approverNames={approvers.holders.map((holder) => holder.name)}
      />
      <PdtpScheduledActivityPanelServer connectorKey="indicators" />
    </PageContainer>
  )
}
