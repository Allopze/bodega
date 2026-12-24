import type { Metadata } from "next"
import Link from "next/link"
import { redirect, notFound } from "next/navigation"
import { and, eq, inArray } from "drizzle-orm"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope, serviceWorksiteScope } from "@/lib/auth/scope"
import {
  getPdtpProgram,
  listPdtpProgramSheets,
  listPdtpProgramActivities,
  listPdtpProgramScheduleForYear,
  listPdtpResponsibleCatalog,
  listPdtpProgramWorksites,
  listPdtpActivityWorksiteExclusions,
  listPdtpActivityWorksiteParams,
  loadPdtpOverrides,
  comparePdtpProgramToSourceBase,
  comparePdtpRevisionToCurrentBase,
  listPdtpRevisionDiffDecisions,
  getPdtpCoverageReport,
  getPdtpSubmitReviewBlockers,
  listPdtpActivityExecutorAssignments,
  listPdtpExecutorRoleOptions,
  listPdtpObjectives,
} from "@/lib/services/prevention-pdtp"
import { db } from "@/db"
import { pdtpActivityExecutionConfigs, pdtpActivityReminderRules, worksites } from "@/db/schema"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { PdtpBuilderTabs } from "./builder-tabs"
import { resolvePdtpActivitiesReturnHref } from "../../pdtp-context"
import { isPdtpRevision } from "@/lib/services/pdtp/helpers"
import { listCatalogActivities, loadAdoptedCatalogTitles } from "@/lib/services/pdtp/catalog-activities"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { loadPdtpProgramLinkOverview } from "@/lib/services/pdtp/link-state"
import { loadPdtpSubjectRosterBatch } from "@/lib/services/pdtp/subject-registry"
import type { PopulationHints } from "@/lib/prevention/pdtp/accreditation-preview"
import { listWorkerCapabilities } from "@/lib/services/worker-positions"
import { isPdtpLegalFolderActivity, listPdtpActivityDocumentRequirements } from "@/lib/services/pdtp/document-requirements"
import { listDocumentCategories, listDocumentTypes } from "@/lib/services/prevention-documents-library"

export const metadata: Metadata = { title: "Editar programa PDTP" }

type Props = {
  params: Promise<{ programId: string }>
  searchParams: Promise<{ volver?: string | string[]; seccion?: string | string[]; catalogActivityId?: string | string[]; agregar?: string | string[] }>
}

export default async function PdtpEditProgramPage({ params, searchParams }: Props) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`) }
  if (!can(session, "prevention:pdtp:program:manage")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)

  const { programId } = await params
  const query = await searchParams
  const returnHref = resolvePdtpActivitiesReturnHref(Array.isArray(query.volver) ? query.volver[0] : query.volver)
  const initialSection = Array.isArray(query.seccion) ? query.seccion[0] : query.seccion
  const initialCatalogActivityId = Array.isArray(query.catalogActivityId) ? query.catalogActivityId[0] : query.catalogActivityId
  const initialAddOpen = (Array.isArray(query.agregar) ? query.agregar[0] : query.agregar) === "1" || Boolean(initialCatalogActivityId)
  const program = await getPdtpProgram(programId)
  if (!program) notFound()
  if (program.status !== "draft") redirect(`/prevencion/pdtp/${programId}`)

  const worksiteScope = resolveWorksiteScope(session)
  const [sheets, activities, responsibleCatalog, catalogActivities, visibleWorksites, programWorksites, baseComparison, coverageReport, executorAssignments, executorRoleOptions, objectives, workerCapabilities, adoptedTitles, submitBlockers] = await Promise.all([
    listPdtpProgramSheets(programId),
    listPdtpProgramActivities(programId),
    listPdtpResponsibleCatalog(),
    listCatalogActivities(),
    worksiteScope.mode === "none"
      ? Promise.resolve([])
      : db.select({ id: worksites.id, name: worksites.name, code: worksites.code }).from(worksites)
          .where(worksiteScope.mode === "all"
            ? eq(worksites.isActive, true)
            : and(eq(worksites.isActive, true), inArray(worksites.id, worksiteScope.ids)))
          .orderBy(worksites.name),
    listPdtpProgramWorksites(programId),
    isPdtpRevision(program)
      ? comparePdtpRevisionToCurrentBase(programId)
      : comparePdtpProgramToSourceBase(programId),
    getPdtpCoverageReport(
      programId,
      worksiteScope.mode === "all" ? undefined : { worksiteIds: worksiteScope.ids },
    ),
    listPdtpActivityExecutorAssignments(programId),
    listPdtpExecutorRoleOptions(),
    listPdtpObjectives(programId),
    listWorkerCapabilities(),
    loadAdoptedCatalogTitles(programId),
    getPdtpSubmitReviewBlockers(programId, worksiteScope.mode === "all" ? "all" : worksiteScope.mode === "some" ? worksiteScope.ids : []),
  ])
  const activityIds = activities.map((activity) => activity.id)
  const [activityWorksiteExclusions, schedule, activityWorksiteParams, activityScheduleOverrides, activityExecutionConfigs, activityReminderRules] = await Promise.all([
    listPdtpActivityWorksiteExclusions(programId),
    listPdtpProgramScheduleForYear(activityIds, program.year),
    listPdtpActivityWorksiteParams(activityIds),
    loadPdtpOverrides(activityIds, program.year),
    activityIds.length > 0
      ? db.select().from(pdtpActivityExecutionConfigs).where(inArray(pdtpActivityExecutionConfigs.activityId, activityIds))
      : Promise.resolve([]),
    activityIds.length > 0
      ? db.select().from(pdtpActivityReminderRules).where(inArray(pdtpActivityReminderRules.activityId, activityIds))
      : Promise.resolve([]),
  ])
  // Carpeta de requisitos legales (N°19): los documentos que exige, editables
  // mientras el programa no entró a revisión.
  const folderActivity = activities.find((activity) => activity.status === "active" && isPdtpLegalFolderActivity(activity)) ?? null
  const [folderRequirements, documentTypes, documentCategories] = folderActivity
    ? await Promise.all([
        listPdtpActivityDocumentRequirements([folderActivity.id]),
        listDocumentTypes(),
        listDocumentCategories(),
      ])
    : [[], [], []] as [
        Awaited<ReturnType<typeof listPdtpActivityDocumentRequirements>>,
        Awaited<ReturnType<typeof listDocumentTypes>>,
        Awaited<ReturnType<typeof listDocumentCategories>>,
      ]
  const documentCategoryName = new Map(documentCategories.map((category) => [category.slug, category.name]))
  const legalFolder = folderActivity ? {
    activity: { id: folderActivity.id, n: folderActivity.n, activity: adoptedTitles[folderActivity.id] ?? folderActivity.activity },
    requirements: folderRequirements.map((requirement) => ({
      documentTypeId: requirement.documentTypeId,
      scope: requirement.scope,
      mustFollowDocumentTypeId: requirement.mustFollowDocumentTypeId,
    })),
    documentTypes: documentTypes.map((type) => ({
      id: type.id,
      name: type.name,
      code: type.code,
      categoryName: documentCategoryName.get(type.categorySlug) ?? type.categorySlug,
    })),
    editable: !program.contentDigest && !program.reviewStartedAt && !program.approvedByJdprUserId && !program.approvedByLegalUserId,
  } : null

  const revisionDiffDecisions = isPdtpRevision(program) && baseComparison
    && "baseTemplateVersionId" in baseComparison
    && typeof baseComparison.baseTemplateVersionId === "string"
    ? await listPdtpRevisionDiffDecisions(programId, baseComparison.baseTemplateVersionId)
    : []
  // El servidor exige el permiso de configuración del submódulo destino al guardar o vincular: se precomprueba para no ofrecer lo que rechazaría.
  const connectors = listCreatorConnectors((permission) => can(session, permission))
  // Faenas donde se puede vincular: las del programa (o todas las visibles si es corporativo), dentro del alcance de quien edita.
  const memberWorksiteIds = new Set(programWorksites.map((worksite) => worksite.worksiteId))
  const linkWorksites = (program.appliesToAllWorksites
    ? visibleWorksites
    : visibleWorksites.filter((worksite) => memberWorksiteIds.has(worksite.id)))
    .map((worksite) => ({ id: worksite.id, name: worksite.name }))
  const capabilities = workerCapabilities
    .filter((capability) => capability.isActive)
    .map((capability) => ({ code: capability.code, name: capability.name }))
  const [linkOverviews, populationHints] = await Promise.all([
    // El informe de cobertura ya cargado: el estado de una actividad histórica dice lo mismo que el Centro.
    loadPdtpProgramLinkOverview(programId, serviceWorksiteScope(session), {
      permissions: session.user.permissions,
      coverageIssues: coverageReport.groups.flatMap((group) => group.issues),
    }),
    loadPopulationHints(program.year, linkWorksites.map((worksite) => worksite.id), capabilities.map((capability) => capability.code)),
  ])
  // Sólo lo que la tabla pinta: el estado de cada actividad, sin los vínculos completos.
  const linkStates = linkOverviews.map((overview) => ({
    activityId: overview.activityId,
    state: overview.state,
    reason: overview.reason,
    nextAction: overview.byWorksite.find((entry) => entry.nextAction)?.nextAction?.kind ?? null,
  }))

  return (
    <PageContainer>
      <PageHeader
        title={`Editar: ${program.title}`}
        description="Gestiona actividades, ajustes por faena y la revisión del programa anual."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: program.title, href: `/prevencion/pdtp/${programId}` },
            { label: "Editar" },
          ]} />
        }
        actions={returnHref ? <Button asChild size="sm" variant="secondary"><Link href={returnHref}>Volver a actividades</Link></Button> : undefined}
      />
      <PdtpBuilderTabs
        key={initialSection ?? "default"}
        program={program}
        sheets={sheets}
        activities={activities}
        schedule={schedule}
        objectives={objectives}
        responsibleCatalog={responsibleCatalog.filter((responsible) => responsible.isActive)}
        catalogActivities={catalogActivities.map((activity) => ({
          id: activity.id,
          code: activity.code,
          title: activity.title,
          description: activity.description,
          executionGuidance: activity.executionGuidance,
          status: activity.status as "draft" | "active" | "retired",
          currentRevision: activity.currentRevision,
        }))}
        visibleWorksites={visibleWorksites}
        canManageWorksiteMembership={worksiteScope.mode === "all"}
        memberWorksiteIds={programWorksites.map((w) => w.worksiteId)}
        activityWorksiteExclusions={activityWorksiteExclusions}
        activityWorksiteParams={activityWorksiteParams}
        activityScheduleOverrides={activityScheduleOverrides}
        activityExecutionConfigs={activityExecutionConfigs}
        activityReminderRules={activityReminderRules}
        userId={session.user.id}
        canDelete={can(session, "prevention:pdtp:program:manage")}
        canCreateCatalogActivity={can(session, "admin:pdtp_catalog")}
        adoptedTitles={adoptedTitles}
        baseComparison={baseComparison}
        coverageIssues={coverageReport.groups.flatMap((group) => group.issues)}
        executorAssignments={executorAssignments}
        executorRoleOptions={executorRoleOptions}
        legalFolder={legalFolder}
        revisionDiffDecisions={revisionDiffDecisions}
        initialStep={initialSection}
        initialCatalogActivityId={initialCatalogActivityId}
        initialAddOpen={initialAddOpen}
        connectors={connectors}
        programWorksites={linkWorksites}
        canLinkAllWorksites={worksiteScope.mode === "all"}
        capabilities={capabilities}
        populationHints={populationHints}
        linkStates={linkStates}
        submitBlockers={submitBlockers}
        canViewProgram={can(session, "prevention:pdtp:view")}
      />
    </PageContainer>
  )
}

/**
 * Cuántas personas tiene cada faena en los padrones que una cobertura puede
 * usar, para que la vista previa del creador diga «18 de 20» y no sólo «el
 * 90 %». Es una ayuda: si la consulta falla, el formulario funciona igual,
 * sin cifras.
 *
 * Por capacidades sólo se cuenta una capacidad a la vez (la unión de varias
 * depende de las personas que las comparten y no se precalcula).
 */
async function loadPopulationHints(year: number, worksiteIds: string[], capabilityCodes: string[]): Promise<PopulationHints> {
  if (worksiteIds.length === 0) return {}
  try {
    const batch = await loadPdtpSubjectRosterBatch(
      [{ source: "dotacion" }, ...capabilityCodes.map((code) => ({ source: "trabajadores_capacidad", capabilityCodes: [code] }))],
      worksiteIds,
      year,
    )
    const period = { year, month: 1 }
    const hints: Required<PopulationHints> = { dotacion: {}, capability: {} }
    for (const worksiteId of worksiteIds) {
      const dotacion = batch.get("dotacion", worksiteId, period)
      if (dotacion) hints.dotacion[worksiteId] = dotacion.count
      for (const code of capabilityCodes) {
        const roster = batch.get("trabajadores_capacidad", worksiteId, period, { capabilityCodes: [code] })
        if (roster) (hints.capability[code] ??= {})[worksiteId] = roster.count
      }
    }
    return hints
  } catch {
    return {}
  }
}
