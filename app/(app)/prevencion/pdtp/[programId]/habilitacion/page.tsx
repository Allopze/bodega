import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import { getPdtpCoverageReport, getPdtpProgram } from "@/lib/services/prevention-pdtp"
import { listAccessiblePdtpProgramWorksites } from "@/lib/services/pdtp"
import { getPdtpExecutionConnector } from "@/lib/services/pdtp/connectors"
import { loadPdtpProgramLinkOverview } from "@/lib/services/pdtp/link-state"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { instrumentCreateLink } from "@/lib/prevention/pdtp-readiness-links"
import type { ReadinessInstrumentOption, ReadinessRow } from "./activity-readiness-workbench"
import type { CenterConnector } from "./link-center-types"
import { LinkCenter } from "./link-center"
import { canEnableInstrumentsIn, resolveGeneralAction, resolveInstrumentAction, type ReadinessAccess } from "./resolve-readiness"
import {
  affectedWorksiteNames,
  instrumentCode,
  instrumentKindLabel,
  instrumentStateLabel,
  readinessRowReason,
} from "./readiness-copy"

export const metadata: Metadata = { title: "Centro de vinculaciones" }

export default async function PdtpLinkCenterPage({ params }: { params: Promise<{ programId: string }> }) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`) }
  if (!can(session, "prevention:pdtp:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)

  const { programId } = await params
  const program = await getPdtpProgram(programId)
  if (!program) notFound()

  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  const linkScope = serviceWorksiteScope(session)
  const report = await getPdtpCoverageReport(programId, worksiteIds === "all" ? undefined : { worksiteIds })
  // El mismo informe alimenta «Problemas» y el estado de cada actividad histórica: una sola consulta,
  // y las dos vistas no pueden contradecirse.
  const coverageIssues = report.groups.flatMap((group) => group.issues)
  const [overviews, programWorksites] = await Promise.all([
    loadPdtpProgramLinkOverview(programId, linkScope, { permissions: session.user.permissions ?? [], coverageIssues }),
    listAccessiblePdtpProgramWorksites(programId, linkScope),
  ])

  const canManageProgram = can(session, "prevention:pdtp:program:manage")
  const context = { programId, canManageProgram, programStatus: program.status }
  const access: ReadinessAccess = { can: (permission) => can(session, permission), userId: session.user.id }

  // Los submódulos que usa el programa, con lo que se puede vincular en cada uno y si quien mira puede hacerlo.
  const centerHref = `/prevencion/pdtp/${programId}/habilitacion?pestana=actividades`
  const connectors: CenterConnector[] = []
  for (const key of new Set(overviews.flatMap((overview) => (overview.connectorKey ? [overview.connectorKey] : [])))) {
    const connector = getPdtpExecutionConnector(key)
    if (!connector) continue
    const create = instrumentCreateLink(key, centerHref, program.year)
    connectors.push({
      key,
      label: connector.label,
      kinds: [...connector.instrumentKinds],
      createHref: create?.href ?? null,
      createLabel: create?.label ?? null,
      canLink: canManageProgram && can(session, connector.configurePermission),
      canEnable: canEnableInstrumentsIn(key, connector.configurePermission, access),
    })
  }

  const problemRows: ReadinessRow[] = report.groups.flatMap((group) =>
    group.issues.map((issue) => {
      const instruments: ReadinessInstrumentOption[] = (issue.instruments ?? []).map((instrument) => ({
        kind: instrumentKindLabel(instrument),
        code: instrumentCode(instrument),
        state: instrumentStateLabel(instrument),
        resolution: resolveInstrumentAction(instrument, access),
      }))
      return {
        activityId: issue.activityId,
        n: issue.n,
        activity: issue.activity,
        status: issue.status,
        blocks: group.blocks,
        reason: readinessRowReason(issue),
        instruments,
        worksiteNames: affectedWorksiteNames(issue),
        resolution: resolveGeneralAction(issue, access, context),
      }
    }),
  )

  const breadcrumb = (
    <Breadcrumbs items={[
      { label: "Inicio", href: "/dashboard" },
      { label: "Prevención", href: "/prevencion" },
      { label: "Programa de trabajo", href: "/prevencion/pdtp" },
      { label: program.title, href: `/prevencion/pdtp/${programId}` },
      { label: "Centro de vinculaciones" },
    ]} />
  )

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Centro de vinculaciones"
        // La pregunta de cada pestaña va bajo las pestañas; la cabecera dice para qué es la página.
        description="Vincula cada actividad con el curso, la plantilla o el plan que la acredita, y resuelve lo que falta."
        breadcrumb={breadcrumb}
      />
      {report.total === 0 ? (
        <EmptyState
          title="Este programa todavía no tiene actividades activas"
          description="Carga el catálogo en el editor del programa para poder revisar su cobertura."
        />
      ) : (
        <LinkCenter
          programId={programId}
          programYear={program.year}
          programVersion={program.version}
          overviews={overviews}
          connectors={connectors}
          programWorksites={programWorksites.map((worksite) => ({ id: worksite.id, name: worksite.name }))}
          canManage={canManageProgram}
          canLinkAllWorksites={linkScope === "all"}
          manageHint={canManageProgram ? null : "Pídeselo a quien administra el programa."}
          programStatus={program.status}
          // Lo mismo que exige la página de constancias para registrar una.
          canRecordManual={can(session, "prevention:constancias:view")
            && (can(session, "prevention:pdtp:execute") || can(session, "prevention:constancias:execute"))}
          blockingStatus={Object.fromEntries(report.groups.flatMap((group) =>
            group.blocks ? group.issues.map((issue) => [issue.activityId, issue.status]) : []))}
          problemRows={problemRows}
          total={report.total}
          ready={report.ready}
        />
      )}
    </PageContainer>
  )
}
