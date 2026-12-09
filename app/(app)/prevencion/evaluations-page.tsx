import Link from "next/link"
import { redirect } from "next/navigation"
import { requireAuth, can, canAny } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listEvaluationsGroupedByWorker } from "@/lib/services/sst"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { Button } from "@/components/ui/button"
import { countWorkersWithoutRiskInformation } from "@/lib/services/prevention-risk-information"
import { RiskInformationTabs } from "./informacion-riesgos/risk-information-tabs"
import { EvaluationList } from "./evaluation-list"
import { EVALUATIONS_PAGE_SIZE } from "./evaluation-list-constants"

/** Bandeja SST reutilizada mientras `/prevencion` se convierte en Inicio. */
export async function EvaluationsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!canAny(session, "sst:view", "sst:evaluate_acompanamiento")) redirect("/forbidden")

  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" =
    scope.mode === "all" ? "all" :
    scope.mode === "some" ? scope.ids :
    []

  const raw = (await searchParams) ?? {}
  const rawPage = Array.isArray(raw.page) ? raw.page[0] : raw.page
  const parsedPage = rawPage ? Number.parseInt(rawPage, 10) : 1
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1

  // Se pide uno más que el tamaño de página: es lo único que dice si quedan
  // trabajadores fuera de esta página sin una consulta de conteo aparte.
  const workerGroups = await listEvaluationsGroupedByWorker(worksiteIds, EVALUATIONS_PAGE_SIZE + 1, (page - 1) * EVALUATIONS_PAGE_SIZE)
  const hasMore = workerGroups.length > EVALUATIONS_PAGE_SIZE
  const visibleGroups = hasMore ? workerGroups.slice(0, EVALUATIONS_PAGE_SIZE) : workerGroups
  const canCreate = can(session, "sst:create") || can(session, "sst:evaluate_acompanamiento")
  const canDelete = can(session, "sst:manage")
  // Quien puede ver la información de riesgos (art. 15) tiene además la cola de
  // quién falta (PER-13); el contador va sobre la pestaña.
  const missingRiskInformation = can(session, "prevention:risk_information:view")
    ? await countWorkersWithoutRiskInformation({ userId: session.user.id, scope, permissions: session.user.permissions ?? [] })
    : null

  return (
    <PageContainer>
      <PageHeader
        title="Evaluaciones SST"
        description="Registro de evaluaciones de seguridad y salud en el trabajo, agrupadas por trabajador."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Evaluaciones SST" },
          ]} />
        }
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/prevencion/nueva">Nueva evaluación</Link>
            </Button>
          ) : undefined
        }
      />
      {missingRiskInformation !== null && <RiskInformationTabs active="evaluaciones" missingCount={missingRiskInformation} />}
      <EvaluationList
        workerGroups={visibleGroups}
        canCreate={canCreate}
        canDelete={canDelete}
        page={page}
        hasMore={hasMore}
      />
    </PageContainer>
  )
}
