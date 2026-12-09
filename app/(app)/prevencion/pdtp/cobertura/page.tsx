import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getActivePdtpProgram } from "@/lib/services/prevention-pdtp"
import { getPdtpCoverage } from "@/lib/services/prevention-risk-legal"
import { getPdtpOperationalYears } from "@/lib/services/pdtp/operational-years"
import { getPdtpActivityCounts, pdtpActivityCountsLabel } from "@/lib/services/pdtp/management-report"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { PdtpNoActiveProgramState } from "@/components/prevention/pdtp-no-active-program-state"
import { PdtpCoverageWorkbench } from "./pdtp-coverage-workbench"
import { readPdtpYearProgramState } from "../pdtp-year-program"

export const metadata: Metadata = { title: "Cobertura MIPER y legal" }

export default async function PdtpCoveragePage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:view")) redirect("/forbidden")
  // PREV-C03.7: el programa del año operativo, no del año civil.
  const year = (await getPdtpOperationalYears()).primary
  const program = await getActivePdtpProgram(year)
  const access = { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
  const coverage = program ? await getPdtpCoverage(program.id, access) : null
  const yearState = coverage ? null : await readPdtpYearProgramState(year)
  // PRG-17: el mismo conteo que la ficha del programa («87 actividades: 82 vigentes, 5 retiradas»).
  const activityCountsLabel = program ? pdtpActivityCountsLabel(await getPdtpActivityCounts(program.id)) : null
  return (
    <PageContainer width="wide">
      <PageHeader
        title="Cobertura MIPER y legal"
        description={`Demuestra de dónde nace cada medida del programa y qué brechas siguen abiertas.${activityCountsLabel ? ` Programa con ${activityCountsLabel}.` : ""}`}
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "Cobertura" }]} />}
      />
      {!coverage ? (
        <PdtpNoActiveProgramState
          year={year}
          state={yearState?.state ?? "ninguno"}
          programId={yearState?.programId}
          programVersion={yearState?.programVersion}
          programStatus={yearState?.programStatus}
          canManage={can(session, "prevention:pdtp:program:manage")}
          description="La conciliación con la MIPER y los requisitos legales se calcula sobre el programa vigente."
        />
      ) : (
        <PdtpCoverageWorkbench
          coverage={coverage}
          sourceOptions={{
            risk_control: coverage.sourceOptions.riskControls,
            legal_requirement: coverage.sourceOptions.legalRequirements,
            incident_capa: coverage.sourceOptions.capaActions,
            capacitacion: coverage.sourceOptions.trainingSessions,
            inspeccion: coverage.sourceOptions.inspectionRuns,
            audit: coverage.sourceOptions.audits,
            protocolo_minsal: coverage.sourceOptions.minsalProtocols,
            contractual_obligation: coverage.sourceOptions.coordinations,
            cphs: coverage.sourceOptions.committees,
            epp: coverage.sourceOptions.eppRequirements,
            emergencia: coverage.sourceOptions.emergencyPlans,
          }}
          worksites={coverage.worksites}
          canManage={can(session, "prevention:pdtp:program:manage")}
        />
      )}
    </PageContainer>
  )
}
