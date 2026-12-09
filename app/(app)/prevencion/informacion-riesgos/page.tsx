import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { listWorkersWithoutRiskInformation } from "@/lib/services/prevention-risk-information"
import { todayInChile } from "@/lib/utils"
import { MissingRiskInformationList, type MissingRiskInformationItem } from "./missing-risk-information-list"
import { RiskInformationTabs } from "./risk-information-tabs"

export const metadata: Metadata = { title: "Sin información de riesgos" }

export default async function SinInformacionDeRiesgosPage() {
  let session
  try {
    session = await requireAuth()
  } catch {
    redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/informacion-riesgos")}`)
  }
  if (!can(session, "prevention:risk_information:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/informacion-riesgos")}`)

  const rows = await listWorkersWithoutRiskInformation({
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions ?? [],
  })
  const items: MissingRiskInformationItem[] = rows.map((row) => ({
    workerId: row.workerId,
    workerName: row.workerName,
    rut: row.rut,
    positionName: row.positionName,
    worksiteName: row.worksiteName,
    daysSinceEntry: row.daysSinceEntry,
    stateKind: row.state.kind,
    dueOn: row.state.kind === "sin_registro" ? null : row.state.record.dueOn,
  }))

  return (
    <PageContainer>
      <PageHeader
        title="Sin información de riesgos"
        description="Personas de la dotación activa que todavía no tienen la información de riesgos de su puesto firmada (art. 15 DS 44)."
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Evaluaciones SST", href: "/prevencion/evaluaciones" }, { label: "Sin información de riesgos" }]} />}
      />
      <RiskInformationTabs active="sin-informacion" missingCount={items.length} />
      <MissingRiskInformationList items={items} canRecord={can(session, "prevention:risk_information:record")} today={todayInChile()} />
    </PageContainer>
  )
}
