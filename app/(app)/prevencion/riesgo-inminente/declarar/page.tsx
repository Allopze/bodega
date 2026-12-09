import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { listImminentRiskFormOptions, listPublishedRisksForScope } from "@/lib/services/prevention-imminent-risk"
import { ImminentRiskForm } from "./imminent-risk-form"

export const metadata: Metadata = { title: "Declarar riesgo grave e inminente" }

export default async function DeclararRiesgoInminentePage({ searchParams }: { searchParams: Promise<{ faena?: string; riesgo?: string }> }) {
  let session
  try { session = await requirePermission("prevention:imminent_risk:declare") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/riesgo-inminente")}`) }

  const access = {
    userId: session.user.id,
    userName: session.user.name ?? "Sin nombre",
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const query = await searchParams
  // El formulario lo abre quien está en terreno: puede no tener «ver emergencias»,
  // así que las opciones se piden con el permiso de declarar (ver el servicio).
  const [options, risks] = await Promise.all([
    listImminentRiskFormOptions(access),
    listPublishedRisksForScope(access),
  ])
  const requestedWorksite = options.worksites.some((worksite) => worksite.id === query.faena) ? query.faena! : null
  const initialWorksite = requestedWorksite ?? (options.worksites.length === 1 ? options.worksites[0]!.id : "")
  const requestedRisk = risks.find((risk) => risk.id === query.riesgo)

  return (
    <PageContainer width="form">
      <PageHeader
        title="Declarar riesgo grave e inminente"
        description="Registro corto para hacer desde el terreno."
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Riesgo grave e inminente", href: "/prevencion/riesgo-inminente" },
          { label: "Declarar" },
        ]} />}
      />
      <ImminentRiskForm
        worksites={options.worksites}
        vehicles={options.vehicles.map((vehicle) => ({ id: vehicle.id, label: vehicle.code ? `${vehicle.code} · ${vehicle.plate}` : vehicle.plate, worksiteId: vehicle.worksiteId }))}
        risks={risks.map((risk) => ({
          id: risk.id,
          worksiteId: risk.worksiteId,
          label: `${risk.rowNumber ? `N° ${risk.rowNumber} · ` : ""}${risk.hazard ?? risk.hazardCode}${risk.risk ? ` → ${risk.risk}` : ""}`,
        }))}
        initialWorksiteId={requestedRisk?.worksiteId ?? initialWorksite}
        initialRiskId={requestedRisk?.id ?? ""}
        defaultName={access.userName}
      />
    </PageContainer>
  )
}
