import type { Metadata } from "next"
import { EXPORT_ICON } from "@/components/ui/export-button"
import Link from "next/link"
import { redirect, notFound } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { pdtpRegistrationActorFromSession } from "@/lib/auth/pdtp-registration"
import { listPdtpRegistrableActivityIds } from "@/lib/services/pdtp/registration-authority"
import { listPdtpOccurrenceOutcomes } from "@/lib/services/pdtp/scheduled-outcome-options"
import {
  getPdtpSheetViewByProgram,
  getPdtpProgram,
  getPdtpComplianceWithIntegral,
  getPdtpApprovalProgress,
  getPdtpSubmitReviewBlockers,
  getPdtpUnplannedScheduledWarnings,
  getPdtpCoverageReport,
  getPdtpDocumentMetadata,
  listPdtpReconciliationCandidates,
  listPdtpProgramSheets,
  getPdtpYearCloseReadiness,
  countPdtpNotApplicable,
  listOwnPdtpDeviationIds,
} from "@/lib/services/prevention-pdtp"
import { currentPdtpPeriod } from "@/lib/services/pdtp/period"
import { getPdtpMinimumContentReview } from "@/lib/services/pdtp/lifecycle"
import { getPdtpMiperOverview, pdtpMiperCoverageBlockers } from "@/lib/services/pdtp/miper-coverage"
import { getCompanyProfile } from "@/lib/services/system-settings"
import { loadPdtpVersionWindow } from "@/lib/services/pdtp/version-window"
import { Callout } from "@/components/ui/callout"
import { listCatalogActivities } from "@/lib/services/pdtp/catalog-activities"
import { countPdtpChangeLog, getPendingPdtpApprovalsForView, getPdtpChangeLog, getPdtpProgramCounters, listAccessiblePdtpProgramWorksites, listPdtpProgramWorksites } from "@/lib/services/pdtp"
import { ServerPagination } from "@/components/ui/server-pagination"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { buildPaginationHref, resolvePagination } from "@/lib/pagination"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Button, buttonVariants } from "@/components/ui/button"
import { MetaBadge } from "@/components/states/state-badge"
import { EmptyState } from "@/components/ui/empty-state"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { ChartBar, ClipboardText, ListChecks, LockKey, PencilSimple, Plus, Wrench } from "@phosphor-icons/react/dist/ssr"
import { cn, MONTH_NAMES, chileDateParts, countOf, formatDate, formatDateSafe } from "@/lib/utils"
import { PdtpSheetTable } from "../pdtp-sheet-table"
import { PdtpSheetPicker, PdtpViewToggle, PdtpWorksitePicker } from "../pdtp-sheet-table-ui"
import { PdtpIndicatorsPanel } from "../pdtp-indicators-panel"
import { PdtpImportExcelDialog } from "../pdtp-import-excel-dialog"
import { countPdtpFulfillmentBacklog } from "@/lib/services/pdtp/backlog"
import { buildPdtpProgramHref, parsePdtpCloseMonth, resolveSelectedWorksiteId, withYearCloseDeactivatedWorksites } from "../pdtp-context"
import type { PdtpActivityStatusFilter } from "@/lib/services/pdtp/period"
import { pdtpChangeLogCategory } from "@/lib/services/pdtp/change-log-labels"
import { CoverageSummaryCard } from "./coverage-summary-card"
import { MiperCoverageCard } from "./miper-coverage-card"
import { FulfillmentBacklogPanel, shouldOfferPdtpRevision } from "./fulfillment-backlog-panel"
import { ProgramLifecycleControls } from "./program-lifecycle-controls"
import { ReconcileDeclaredActorButton } from "./reconcile-declared-actor-button"
import { AwaitingApprovalNotice } from "./awaiting-approval-notice"
import { CloseBlockerList } from "./close-blocker-list"
import { PdtpPeriodCloseButton, type PdtpCloseExpertStatus } from "./period-close-button"
import { ProgramMoreMenu } from "./program-more-menu"
import { ProgramVersionHistoryCard } from "./program-version-history"
import { CreatePdtpRevisionButton } from "./create-pdtp-revision-button"
import { ProgramAcknowledgmentBeacon } from "./program-acknowledgment-beacon"
import { ProgramDiffusionCard } from "./program-diffusion-card"
import { getPdtpProgramDiffusionRecords, getPdtpProgramDiffusionStatus } from "@/lib/services/pdtp/program-acknowledgments"
import { programDiffusionGaps } from "@/lib/prevention/pdtp/program-diffusion"
import { pdtpChooseWorksitesHref, PdtpNoWorksitesState } from "@/components/prevention/pdtp-no-worksites-state"
import { WhoCanApprove } from "@/components/prevention/who-can-approve"
import { nextPendingApprovalStep, segregationConflicts } from "@/lib/services/pdtp/approval-notify"
import { PDTP_ACTIVATE_WITHOUT_WORKSITES } from "@/lib/services/pdtp/lifecycle"
import { getActiveExpert } from "@/lib/services/prevention-experts"
import { countPendingPdtpExecutions } from "@/lib/services/pdtp/executions"
import { getPdtpPeriodCloseBlockers, isPdtpPeriodAlreadyClosed, pdtpPeriodClosureId } from "@/lib/services/pdtp/period-closures"
import { listPdtpProgramVersionHistory } from "@/lib/services/pdtp/program-history"
import { buildPdtpChangeLogView } from "@/lib/services/pdtp/change-log-view"
import { PDTP_EXPERT_REGISTRY_HREF, PDTP_NO_EXPERT_NOTICE } from "@/lib/services/pdtp/period-closure-notice"

export const metadata: Metadata = { title: "Programa de trabajo preventivo SG-SST" }

const RE36_DOWNLOAD_NAME = "Descargar RE-36 (formato de programa de trabajo preventivo)"

type PdtpPageProps = {
  params: Promise<{ programId: string }>
  searchParams: Promise<{ hoja?: string | string[]; faena?: string | string[]; vista?: string | string[]; anio?: string | string[]; estado?: string | string[]; overrideError?: string | string[]; overrideNotice?: string | string[]; cambios?: string | string[]; eventos?: string | string[]; cerrarMes?: string | string[] }>
}

export default async function PdtpDetailPage({ params, searchParams }: PdtpPageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`) }
  if (!can(session, "prevention:pdtp:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)

  const { programId } = await params
  const program = await getPdtpProgram(programId)
  if (!program) notFound()

  // Vistas reales del programa (plantillas globales + copias program-scoped,
  // dedupe por código con la copia program-scoped ganando). No asumen las
  // ocho hojas de la referencia 2026: un programa distinto solo trae las
  // vistas que realmente tiene.
  const programSheetsRaw = await listPdtpProgramSheets(programId)
  const programSheets = [...new Map(
    [...programSheetsRaw].sort((a, b) => (a.programId ? 1 : -1) - (b.programId ? 1 : -1))
      .map((s) => [s.code, s] as const),
  ).values()]
  const sheetOptions = programSheets.map((s) => ({ code: s.code, label: s.label }))

  const query = await searchParams
  const requestedSheet = Array.isArray(query.hoja) ? query.hoja[0] : query.hoja
  const requestedWorksite = Array.isArray(query.faena) ? query.faena[0] : query.faena
  const requestedView = Array.isArray(query.vista) ? query.vista[0] : query.vista
  const overrideError = Array.isArray(query.overrideError) ? query.overrideError[0] : query.overrideError
  const overrideNotice = Array.isArray(query.overrideNotice) ? query.overrideNotice[0] : query.overrideNotice
  const viewMode: "semana" | "anual" = requestedView === "anual" ? "anual" : "semana"
  // La tabla escribe ?estado= al filtrar (router.replace); sin leerlo acá, un
  // enlace compartido o una recarga volvían el filtro a "Todas".
  // Mismo patrón que actividades/page.tsx.
  const requestedStatus = Array.isArray(query.estado) ? query.estado[0] : query.estado
  const statusFilter: PdtpActivityStatusFilter | "all" = ["executed", "pending", "overdue", "not_scheduled", "not_performed", "en_cero"].includes(requestedStatus ?? "")
    ? requestedStatus as PdtpActivityStatusFilter
    : "all"
  const renderedAt = new Date().toISOString()
  const currentPeriod = currentPdtpPeriod()
  const sheetCode = normalizeSheetCode(requestedSheet, programSheets)
    ?? defaultSheetForRoles(session.user.roles, programSheets)
  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" =
    scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  const coverageScope = worksiteIds === "all" ? undefined : { worksiteIds }
  // PREV-C03.6: el cierre anual sólo se ofrece sobre la versión activa de un
  // año que ya terminó (Chile). Durante el año no hay nada que mostrar. Se lee
  // antes de elegir la faena: una faena dada de baja que todavía debe meses
  // tiene que poder elegirse para cerrarlos (decisión 2026-09-26).
  const canReadYearClose = can(session, "prevention:pdtp:lifecycle:manage") || can(session, "prevention:pdtp:close_period")
  const [accessibleWorksites, programWorksites, yearClose] = await Promise.all([
    listAccessiblePdtpProgramWorksites(programId, worksiteIds),
    listPdtpProgramWorksites(programId),
    program.status === "active" && canReadYearClose && currentPeriod.year > program.year
      ? getPdtpYearCloseReadiness(programId)
      : Promise.resolve(null),
  ])
  const worksites = withYearCloseDeactivatedWorksites(accessibleWorksites, yearClose?.missing, worksiteIds)
  const selectedWorksiteId = resolveSelectedWorksiteId(requestedWorksite, worksites)
  const [[view, compliance, declaredNotApplicable], approvalProgress] = await Promise.all([
    selectedWorksiteId
      ? Promise.all([
        getPdtpSheetViewByProgram(programId, sheetCode, selectedWorksiteId),
        // I12: indicador e integral de un solo cálculo (antes el integral
        // volvía a calcular el indicador entero).
        getPdtpComplianceWithIntegral(programId, selectedWorksiteId),
        // PREV-C07: cuántas semanas "No aplica" hay junto al porcentaje.
        countPdtpNotApplicable(programId, [selectedWorksiteId]),
      ])
      : Promise.resolve([null, null, undefined] as const),
    getPdtpApprovalProgress(programId),
  ])
  const indicators = compliance?.indicators ?? null
  const integral = compliance?.integral ?? null
  // Dos lecturas de la compuerta que antes iban en serie. `submitBlockers` son
  // los requisitos de contenido del envío, que se consultan acá para mostrarlos
  // en la tarjeta de estado en vez de dejar que el envío falle.
  //
  // El informe por actividad se muestra SIEMPRE, también con el programa
  // activo. Antes se ocultaba al activar porque la compuerta no dejaba activar
  // nada con cobertura incompleta, así que a esa altura no quedaba nada que
  // mirar. Desde que faltar un curso, una plantilla, un plan o un mapa ya no
  // frena la activación, el caso normal es activar con cobertura incompleta:
  // ocultar la lista justo ahí dejaba al operador sin la única vista que le
  // dice qué actividades no están acreditando y por qué, que es precisamente
  // el trabajo que le queda por delante.
  const [submitBlockers, coverageReport, submitWarnings] = await Promise.all([
    program.status === "draft" ? getPdtpSubmitReviewBlockers(programId, worksiteIds) : Promise.resolve([] as string[]),
    getPdtpCoverageReport(programId, coverageScope),
    program.status === "draft" ? getPdtpUnplannedScheduledWarnings(programId) : Promise.resolve([] as string[]),
  ])
  const hasBlockingCoverageIssues = coverageReport.groups.some((group) => group.blocks)

  // PRG-01 / PRG-03 / PRG-07: MIPER vigente cubierta por el programa, contenido
  // mínimo de los arts. 8, 13 y 16 y relojes de 30 días, acotados al alcance.
  const [miper, minimumContent, company, diffusionRecords] = await Promise.all([
    getPdtpMiperOverview(programId, worksiteIds),
    program.status === "draft" ? getPdtpMinimumContentReview(programId) : Promise.resolve(undefined),
    program.status === "draft" || program.status === "in_review" ? getCompanyProfile() : Promise.resolve(null),
    program.status === "in_review" ? getPdtpProgramDiffusionRecords(programId) : Promise.resolve(null),
  ])
  // Sin faenas ni declaración de que aplica a todas, el programa no rige en ninguna parte (PDTP-003).
  const hasUndeclaredScope = !program.appliesToAllWorksites && programWorksites.length === 0
  const activateBlockers = program.status === "in_review"
    ? [...(hasUndeclaredScope ? [PDTP_ACTIVATE_WITHOUT_WORKSITES] : []), ...pdtpMiperCoverageBlockers(miper.coverageAll, worksiteIds)]
    : []
  // PRG-04: antes de activar, avisa (sin bloquear) si falta la difusión o la remisión al CPHS.
  const diffusionGaps = diffusionRecords ? programDiffusionGaps({ programActive: false, ...diffusionRecords }) : null
  const diffusionNotice = !diffusionGaps || (!diffusionGaps.missingDiffusion && !diffusionGaps.missingRemission)
    ? null
    : `${diffusionGaps.missingDiffusion && diffusionGaps.missingRemission
      ? "Falta registrar la difusión a la dotación y la remisión al comité."
      : diffusionGaps.missingDiffusion ? "Falta registrar la difusión a la dotación." : "Falta registrar la remisión al comité."} El art. 8 del DS 44 las pide antes de implementar el programa.`

  const canApprove = can(session, "prevention:pdtp:approve")
  const canClosePeriod = can(session, "prevention:pdtp:close_period")
  // Los mismos permisos que exige /prevencion/departamento.
  const canOpenExpertRegistry = can(session, "prevention:cphs:view") || can(session, "prevention:department:manage")
  // PREV-C05-B (D24): una versión reemplazada por una revisión sigue
  // admitiendo, en sus propias semanas, registros tardíos, aprobaciones,
  // desvíos y cierres de mes. La página lo dice y ofrece el cierre.
  const versionWindow = program.status === "closed" && !program.yearClosedAt
    ? await loadPdtpVersionWindow(programId)
    : null
  const acceptsLateWork = Boolean(versionWindow?.successor)
  const canOfferClose = canClosePeriod && Boolean(selectedWorksiteId) && (program.status === "active" || acceptsLateWork)

  // PRG-06: quién firma el informe mensual (experto vigente, art. 52 N°15 DS 44).
  // PRG-13: lo que impide cerrar el mes (el anterior, o el que pide la URL), a la vista
  // en la ficha antes de abrir el diálogo. PRG-17: conteo de actividades con la
  // misma función que el reporte de gestión. PRG-18: versiones y firmas.
  const closeNow = chileDateParts(new Date())
  const requestedCloseMonth = parsePdtpCloseMonth(query.cerrarMes)
  const closeMonth = requestedCloseMonth ?? (closeNow.month === 1 ? 12 : closeNow.month - 1)
  const [expert, closeBlockers, programCounters, versionHistory, awaitingApproval] = await Promise.all([
    canOfferClose ? getActiveExpert() : Promise.resolve(null),
    canOfferClose && selectedWorksiteId
      ? getPdtpPeriodCloseBlockers({ programId, worksiteId: selectedWorksiteId, year: program.year, month: closeMonth })
      : Promise.resolve([]),
    getPdtpProgramCounters(programId),
    listPdtpProgramVersionHistory(programId),
    // Con el alcance de la sesión, como la bandeja que enlaza: así dan el mismo número.
    program.status === "active" || acceptsLateWork
      ? countPendingPdtpExecutions(worksiteIds, { programId, worksiteId: selectedWorksiteId })
      : Promise.resolve(0),
  ])
  const closeExpertStatus: PdtpCloseExpertStatus | undefined = !canOfferClose
    ? undefined
    : !expert
      ? { kind: "none" }
      : expert.userId === session.user.id
        ? { kind: "self", name: expert.fullName }
        : { kind: "other", name: expert.fullName }

  const pendingApprovals: Awaited<ReturnType<typeof getPendingPdtpApprovalsForView>> =
    canApprove && selectedWorksiteId && view && view.activities.length > 0
      ? await getPendingPdtpApprovalsForView({
          worksiteId: selectedWorksiteId,
          year: program.year,
          activityIds: view.activities.map((a) => a.id),
        })
      : []

  const canSignLegal = can(session, "prevention:pdtp:sign_legal")
  const canSubmitReview = can(session, "prevention:pdtp:submit_review")
  const canActivate = can(session, "prevention:pdtp:activate")
  const canManageLifecycle = can(session, "prevention:pdtp:lifecycle:manage")
  const canExecute = can(session, "prevention:pdtp:execute")
  const canManageProgram = can(session, "prevention:pdtp:program:manage")
  // PREV-I03: "Registrar" sólo donde el servidor lo aceptaría de esta persona.
  const registrationActor = pdtpRegistrationActorFromSession(session)
  const registrableActivityIds = canExecute && selectedWorksiteId && view && !registrationActor.canRegisterAnyActivity
    ? [...await listPdtpRegistrableActivityIds({ activityIds: view.activities.map((a) => a.id), worksiteId: selectedWorksiteId, actor: registrationActor })]
    : undefined
  // Cada uno retira sólo los desvíos que declaró; quien administra el programa, todos.
  const ownDeviationIds = view && !can(session, "prevention:pdtp:override:manage")
    ? await listOwnPdtpDeviationIds({ activityIds: view.activities.map((a) => a.id), year: view.program.year, userId: session.user.id })
    : undefined
  // F131: «No aplica» y cancelar una fecha programada. En un borrador no hay
  // fechas y un año cerrado formalmente no admite cambios.
  const occurrencePermissions = selectedWorksiteId && (program.status === "active" || program.status === "closed") && !program.yearClosedAt
    ? { canDeclareNotApplicable: can(session, "prevention:pdtp:override:manage"), canCancel: can(session, "prevention:pdtp:obligation:cancel") }
    : undefined
  const occurrenceOutcomes = selectedWorksiteId && view
    ? await listPdtpOccurrenceOutcomes({ programId: program.id, worksiteId: selectedWorksiteId, userId: session.user.id })
    : undefined
  const hasUndeclaredActiveScope = program.status === "active" && hasUndeclaredScope
  const canChooseWorksites = canManageProgram && scope.mode === "all"
  // Quién puede resolver cada paso: el permiso y, además, la segregación que aplica el servidor.
  const approvalContext = {
    program,
    steps: approvalProgress,
    decisions: approvalProgress.flatMap((step) => step.decision ? [step.decision] : []),
  }
  const pendingApprovalStep = program.status === "in_review" ? nextPendingApprovalStep(approvalContext.steps, approvalContext.decisions) : null
  const pendingConflicts = pendingApprovalStep ? segregationConflicts(pendingApprovalStep, approvalContext) : []
  const ownConflict = pendingApprovalStep && session.user.permissions.includes(pendingApprovalStep.requiredPermission)
    ? pendingConflicts.find((conflict) => conflict.userId === session.user.id)
    : undefined
  const hasNoAccessibleWorksites = worksites.length === 0 && !hasUndeclaredActiveScope
  const backlogWorksiteIds = hasUndeclaredActiveScope && scope.mode === "all"
    ? undefined
    : worksites.map((worksite) => worksite.id)
  // PREV-I16: `sessionWorksiteIds` deja ver los hechos rechazados de faenas
  // fuera de la membresía que el alcance de la sesión cubre.
  const backlog = await countPdtpFulfillmentBacklog(programId, { worksiteIds: backlogWorksiteIds, sessionWorksiteIds: worksiteIds })
  const hasDigestRevisionIssue = backlog.digestDrift || backlog.digestVerificationUnavailable
  const showRevisionCta = shouldOfferPdtpRevision({
    digestDrift: hasDigestRevisionIssue,
    programStatus: program.status,
    canManageProgram,
  }) || (canManageProgram && program.status === "active" && (hasUndeclaredActiveScope || hasBlockingCoverageIssues))
  const catalogActivities = canManageProgram && program.status === "draft" ? await listCatalogActivities() : []
  const exportBaseHref = `/api/prevencion/pdtp/export?programId=${programId}&hoja=${sheetCode}${selectedWorksiteId ? `&faena=${selectedWorksiteId}` : ""}&year=${program.year}`
  const exportRe36Href = `${exportBaseHref}&formato=re36`
  // La difusión (N°2/N°3) la controla la jefatura de prevención, que es quien
  // aprueba el programa: el padrón nombra personas y no es para cualquiera que
  // pueda ver la planilla.
  const diffusionStatus = canApprove ? await getPdtpProgramDiffusionStatus(programId) : null
  // Con la faena elegida, la bandeja abre lo mismo que cuenta el aviso.
  const approvalsHref = `/prevencion/pdtp/aprobaciones?programId=${programId}${selectedWorksiteId ? `&faena=${selectedWorksiteId}` : ""}`
  const exportPlanoHref = `${exportBaseHref}&formato=plano`

  return (
    <PageContainer>
      <PageHeader
        title={program.title}
        description={`Programa anual de Trabajo Preventivo ${program.year} · ${programCounters.label}`}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: `Programa ${program.year} · v${program.version}` },
          ]} />
        }
        actions={
          // Tope de ancho: en la barra, los botones en una sola línea reclaman todo el
          // espacio y el título queda en su mínimo aunque después envuelvan (F127).
          // Entre 1024 y 1279 px el tope es menor: el nombre del programa lo escribe la persona (F136).
          // Quien no administra el programa tiene menos botones y la barra le muestra además «Tu faena»:
          // con el mismo tope sobraba hueco y el título y las migas quedaban cortados.
          <div className={cn("flex max-w-xl flex-wrap items-center gap-1.5 lg:max-w-xs lg:justify-end 2xl:max-w-xl", canManageProgram ? "xl:max-w-sm" : "lg:max-w-[11.5rem] xl:max-w-[17rem]")}>
            {showRevisionCta && <CreatePdtpRevisionButton sourceProgramId={programId} />}
            {canManageProgram && program.status === "draft" && (
              <Button asChild size="sm">
                <Link href={`/prevencion/pdtp/${programId}/editar?agregar=1`}>
                  <Plus size={14} aria-hidden />
                  Agregar actividades
                </Link>
              </Button>
            )}
            {/* Botón visible de importación: solo en borrador y con permiso de
                gestión. Antes este flujo estaba escondido tras Editar → Revisión
                → "Vistas avanzadas", y el usuario no lo encontraba. Con el programa
                activo se usa rara vez y va en «⋯». */}
            {canManageProgram && program.status === "draft" && (
              <PdtpImportExcelDialog
                programId={programId}
                // En un borrador la acción principal es «Agregar actividades».
                variant="secondary"
                visibleWorksites={worksites}
                catalogActivities={catalogActivities.map((activity) => ({
                  id: activity.id,
                  code: activity.code,
                  title: activity.title,
                  description: activity.description,
                  status: activity.status as "draft" | "active" | "retired",
                }))}
              />
            )}
            {/* El cierre es por faena: sin una seleccionada no hay mes que
                congelar, así que el botón no aparece en vez de aparecer y
                fallar al enviarse. */}
            {canOfferClose && selectedWorksiteId && (
              <PdtpPeriodCloseButton
                programId={programId}
                worksiteId={selectedWorksiteId}
                year={program.year}
                initialMonth={closeMonth}
                initialOpen={requestedCloseMonth !== null && !isPdtpPeriodAlreadyClosed(closeBlockers)}
                expert={closeExpertStatus}
                initialBlockers={closeBlockers}
                canApprove={canApprove}
                canOpenExpertRegistry={canOpenExpertRegistry}
              />
            )}
            {/* PRG-15: los dos exportes que se entregan al fiscalizador van a la
                vista, no escondidos en «Más acciones». El nombre completo del formato
                va en el nombre accesible: a la vista ocupaba una fila entera (F127). */}
            <a
              href={exportRe36Href}
              download
              title={RE36_DOWNLOAD_NAME}
              aria-label={RE36_DOWNLOAD_NAME}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <EXPORT_ICON size={14} aria-hidden />
              Descargar RE-36
            </a>
            {selectedWorksiteId && (
              <a
                href={`/api/prevencion/pdtp/expediente-auditor?programId=${programId}&faena=${selectedWorksiteId}`}
                download
                // Bajo 1280 px va en «⋯»: en la barra dejaba el nombre del programa en una línea y media.
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "hidden xl:inline-flex")}
              >
                <EXPORT_ICON size={14} aria-hidden />
                Descargar para fiscalización (Excel)
              </a>
            )}
            <ProgramMoreMenu
              importExcel={canManageProgram && program.status === "active" ? { programId, visibleWorksites: worksites } : undefined}
              deleteDraft={canManageProgram && program.status === "draft"
                ? { id: programId, title: program.title, version: program.version, activityCount: programCounters.total }
                : undefined}
            >
              {selectedWorksiteId && (
                <DropdownMenuItem asChild className="xl:hidden">
                  <a href={`/api/prevencion/pdtp/expediente-auditor?programId=${programId}&faena=${selectedWorksiteId}`} download className="flex items-center gap-2">
                    <EXPORT_ICON size={14} aria-hidden />
                    Descargar para fiscalización (Excel)
                  </a>
                </DropdownMenuItem>
              )}
              {/* Cuando hay ejecuciones esperando, la página lo avisa con su enlace (PRG-12). */}
              {canApprove && (
                <DropdownMenuItem asChild>
                  <Link href={approvalsHref} className="flex items-center gap-2">
                    <ListChecks size={14} />
                    Aprobar ejecuciones
                  </Link>
                </DropdownMenuItem>
              )}
              {/* También acá y no sólo en la tarjeta de cobertura: cuando no
                  queda nada pendiente la tarjeta colapsa a una línea, y la
                  bandeja sigue siendo la vista donde se revisa el detalle. */}
              <DropdownMenuItem asChild>
                <Link href={`/prevencion/pdtp/${programId}/habilitacion`} className="flex items-center gap-2">
                  <Wrench size={14} />
                  Centro de vinculaciones
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={exportPlanoHref} download className="flex items-center gap-2">
                  <EXPORT_ICON size={14} aria-hidden />
                  Exportar planilla plana
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/prevencion/pdtp/${programId}/reporte${selectedWorksiteId ? `?faena=${selectedWorksiteId}` : ""}`} className="flex items-center gap-2">
                  <ChartBar size={14} />
                  Reporte de gestión
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/prevencion/pdtp/${programId}/cierres`} className="flex items-center gap-2">
                  <LockKey size={14} />
                  Informes mensuales de avance
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/prevencion/pdtp/${programId}/evaluacion-anual`} className="flex items-center gap-2">
                  <ClipboardText size={14} />
                  Evaluación anual
                </Link>
              </DropdownMenuItem>
              {canManageProgram && program.status === "draft" && (
                <DropdownMenuItem asChild>
                  <Link href={`/prevencion/pdtp/${programId}/editar`} className="flex items-center gap-2">
                    <PencilSimple size={14} />
                    Editar programa
                  </Link>
                </DropdownMenuItem>
              )}
              {/* La matriz de aplicabilidad (exclusiones por faena, regla R4) no
                  tenía ningún punto de entrada en la aplicación: no estaba en el
                  sidebar ni enlazada desde ninguna vista, pese a que sus
                  exclusiones sí afectan el cumplimiento calculado. */}
              {canManageProgram && (
                <DropdownMenuItem asChild>
                  <Link href="/prevencion/pdtp/aplicabilidad" className="flex items-center gap-2">
                    <ListChecks size={14} />
                    Aplicabilidad por faena
                  </Link>
                </DropdownMenuItem>
              )}
            </ProgramMoreMenu>
          </div>
        }
      />

      <div className="space-y-4">
        {canOfferClose && selectedWorksiteId && isPdtpPeriodAlreadyClosed(closeBlockers) ? (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--color-text-muted)]">
            <span>El mes de {MONTH_NAMES[closeMonth - 1]} ya está cerrado en esta faena.</span>
            <Link href={`/prevencion/pdtp/${programId}/cierres/${pdtpPeriodClosureId(programId, selectedWorksiteId, program.year, closeMonth)}`} className="inline-flex min-h-6 items-center font-medium underline pointer-coarse:min-h-11">Ver informe</Link>
          </p>
        ) : canOfferClose && closeBlockers.length > 0 && (
          <Callout tone="warning" role="alert" title={`Falta resolver antes de cerrar ${MONTH_NAMES[closeMonth - 1] ?? "el mes"}`}>
            <CloseBlockerList blockers={closeBlockers} canApprove={canApprove} />
          </Callout>
        )}
        {canOfferClose && closeExpertStatus?.kind === "none" && (
          <Callout tone="info">
            {canOpenExpertRegistry
              ? <>{PDTP_NO_EXPERT_NOTICE}. <Link href={PDTP_EXPERT_REGISTRY_HREF} className="font-medium underline">Ir al Departamento de Prevención</Link></>
              : "Sin experto registrado. Pide a Prevención que lo registre."}
          </Callout>
        )}
        {versionWindow?.successor && (
          <Callout tone="info" title={`Versión reemplazada por v${versionWindow.successor.version}`}>
            Desde el {formatDate(versionWindow.successor.activatedAt)} rige la{" "}
            <Link className="font-medium underline" href={`/prevencion/pdtp/${versionWindow.successor.programId}`}>v{versionWindow.successor.version}</Link>.
            Esta versión sigue admitiendo registros tardíos, aprobaciones, desvíos y cierres de sus propias semanas; lo posterior se registra en la versión vigente.
          </Callout>
        )}
        {hasUndeclaredActiveScope && (
          <section className="rounded-xl border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] px-4 py-3" role="alert">
            <p className="text-sm font-semibold text-[var(--color-warning-ink)]">Alcance de faenas no declarado</p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Esta versión activa no tiene faenas asignadas ni declara alcance corporativo. No recibirá nuevas acreditaciones hasta que una revisión defina su cobertura.
            </p>
            {!canManageProgram && <p className="mt-3 text-xs text-[var(--color-text-subtle)]">Solicita a quien administra el programa que cree la revisión.</p>}
          </section>
        )}
        {/* Program lifecycle status block, con la metadata del documento importado plegada dentro.
            Abre la ficha: es lo que dice qué falta para activar el programa y cuál es la
            siguiente acción, que antes quedaba detrás de cuatro bloques. */}
        <ProgramAcknowledgmentBeacon programId={programId} />
        <ProgramLifecycleControls
          program={program}
          permissions={{ canSubmitReview, canApprove, canSignLegal, canActivate, canManageLifecycle }}
          submitBlockers={submitBlockers}
          submitWarnings={submitWarnings}
          activateBlockers={activateBlockers}
          chooseWorksitesHref={hasUndeclaredScope ? pdtpChooseWorksitesHref(program, canChooseWorksites) : null}
          approverNote={pendingApprovalStep && (
            <>
              {ownConflict && <p className="text-sm text-[var(--color-text)]">{ownConflict.ownReason}</p>}
              <WhoCanApprove
                permission={pendingApprovalStep.requiredPermission}
                currentUserId={session.user.id}
                excludeUserIds={pendingConflicts.map((conflict) => conflict.userId)}
                subject="este paso"
              />
            </>
          )}
          minimumContent={minimumContent}
          diffusionNotice={diffusionNotice}
          companyName={company?.name ?? null}
          yearClose={yearClose && canManageLifecycle ? {
            year: yearClose.year,
            canClose: yearClose.canClose,
            blockers: yearClose.blockers,
            evaluation: yearClose.evaluation,
            deactivatedWorksites: yearClose.missing
              .filter((row) => row.deactivated && worksites.some((worksite) => worksite.id === row.worksiteId))
              .map((row) => ({ name: row.worksiteName, href: buildPdtpProgramHref(programId, { hoja: sheetCode, faena: row.worksiteId }) })),
          } : null}
          approvalSteps={approvalProgress.map((step) => ({
            id: step.id,
            code: step.code,
            label: step.label,
            isRequired: step.isRequired,
            canDecide: session.user.permissions.includes(step.requiredPermission)
              && !segregationConflicts(step, approvalContext).some((conflict) => conflict.userId === session.user.id),
            decision: step.decision ? {
              decision: step.decision.decision,
              decidedAt: step.decision.decidedAt,
            } : null,
          }))}
        >
          <PdtpDocumentMetadataSection programId={programId} canReconcile={canManageProgram && program.status === "draft"} />
        </ProgramLifecycleControls>

        <ProgramVersionHistoryCard rows={versionHistory} currentProgramId={programId} />

        <AwaitingApprovalNotice
          count={awaitingApproval}
          reach={selectedWorksiteId ? "worksite" : worksiteIds === "all" ? "all" : "own"}
          approveHref={canApprove ? approvalsHref : null}
          canChooseWorksite={worksites.length > 1}
        >
          {selectedWorksiteId && (
            <WhoCanApprove
              className="mt-1"
              permission="prevention:pdtp:approve"
              worksiteId={selectedWorksiteId}
              currentUserId={session.user.id}
              viewerCanApprove={canApprove}
              subject="estas ejecuciones"
            />
          )}
        </AwaitingApprovalNotice>

        <MiperCoverageCard
          rows={miper.rows}
          clocks={miper.clocks}
          activities={miper.activities}
          canManage={canManageProgram}
          canLink={program.status !== "in_review" && program.status !== "closed" && program.status !== "archived"}
        />
        <CoverageSummaryCard report={coverageReport} programId={programId} programStatus={program.status} canResolve={canManageProgram} />
        {diffusionStatus && <ProgramDiffusionCard status={diffusionStatus} canManageUsers={can(session, "admin:users")} canRecord={!["draft", "rejected", "archived"].includes(program.status)} />}
        <FulfillmentBacklogPanel
          programId={programId}
          worksiteIds={backlogWorksiteIds}
          backlog={backlog}
          context={{ programId, programStatus: program.status, canManageProgram }}
        />

        {/* Compliance indicators */}
        {indicators && <PdtpIndicatorsPanel data={indicators} integral={integral} asOf={renderedAt} worksiteId={selectedWorksiteId} declaredNotApplicable={declaredNotApplicable} />}

        <ListingToolbar>
          {sheetOptions.length > 0 ? (
            <PdtpSheetPicker current={sheetCode} options={sheetOptions} programId={programId} worksiteId={selectedWorksiteId} viewMode={viewMode} />
          ) : (
            <span className="text-sm text-[var(--color-text-muted)]">Este programa aún no tiene hojas de actividades.</span>
          )}
          {worksites.length > 1 && (
            <PdtpWorksitePicker current={selectedWorksiteId} sheetCode={sheetCode} worksites={worksites} programId={programId} viewMode={viewMode} allHref={`/prevencion/pdtp/actividades?programa=${programId}&anio=${program.year}&hoja=${sheetCode}&vista=${viewMode}`} />
          )}
          <PdtpViewToggle current={viewMode} sheetCode={sheetCode} worksiteId={selectedWorksiteId} programId={programId} />
        </ListingToolbar>

        {overrideError && (
          <p className="rounded-[var(--radius)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] px-3 py-2 text-sm text-[var(--color-danger)]">
            {overrideError}
          </p>
        )}
        {!overrideError && overrideNotice && (
          <p role="status" className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]">
            {overrideNotice}
          </p>
        )}

        {hasUndeclaredScope && !hasUndeclaredActiveScope ? (
          <PdtpNoWorksitesState program={program} canChoose={canChooseWorksites} align="start" />
        ) : hasNoAccessibleWorksites ? (
          <EmptyState
            compact
            align="start"
            tone="warning"
            title="Sin faenas accesibles para este programa"
            description="No tienes una faena de este programa dentro de tu alcance autorizado. Solicita la asignación correspondiente antes de consultar o registrar trabajo."
            action={<Button asChild size="sm" variant="secondary"><Link href="/prevencion/pdtp/programas">Volver a programas</Link></Button>}
          />
        ) : hasUndeclaredActiveScope ? null : !selectedWorksiteId && worksites.length > 1 ? (
          <EmptyState
            compact
            align="start"
            tone="warning"
            title="Selecciona una faena para ver ejecución y cumplimiento"
            description="El programa se calcula por faena, por eso las actividades y métricas no se mezclan entre contratos."
            action={<div className="flex flex-wrap gap-2">{worksites.map((worksite) => <Button key={worksite.id} asChild size="sm" variant="secondary"><Link href={`/prevencion/pdtp/${programId}?hoja=${sheetCode}&faena=${worksite.id}&vista=${viewMode}`}>{worksite.name}</Link></Button>)}</div>}
          />
        ) : view ? (
          <div id="registros-pdtp" className="scroll-mt-4">
            <PdtpSheetTable
              view={view}
              worksiteId={selectedWorksiteId}
              canExecute={canExecute}
              registrableActivityIds={registrableActivityIds}
              ownDeviationIds={ownDeviationIds}
              occurrencePermissions={occurrencePermissions}
              occurrenceOutcomes={occurrenceOutcomes}
              canManageProgram={canManageProgram}
              canApprove={canApprove}
              pendingApprovals={pendingApprovals}
              currentUserId={session.user.id}
              viewMode={viewMode}
              currentPeriod={currentPeriod}
              sheetCode={sheetCode}
              initialStatusFilter={statusFilter}
            />
          </div>
        ) : (
          <EmptyState
            compact
            align="start"
            title="Catálogo PDTP no cargado"
            description="Agrega actividades al programa desde el editor para comenzar."
            action={canManageProgram && program.status === "draft" ? (
              <Button asChild size="sm">
                <Link href={`/prevencion/pdtp/${programId}/editar`}>Ir al editor</Link>
              </Button>
            ) : undefined}
          />
        )}

        {/* Change log */}
        <PdtpChangeLogSection programId={programId} query={query} />

      </div>
    </PageContainer>
  )
}

const DOCUMENT_ENTRY_LABEL: Record<string, string> = {
  elaboration: "Elaboración declarada",
  review: "Revisión declarada",
  approval: "Aprobación declarada",
  change_control: "Cambio documentado",
}

async function PdtpDocumentMetadataSection({ programId, canReconcile }: { programId: string; canReconcile: boolean }) {
  const [metadata, candidates] = await Promise.all([
    getPdtpDocumentMetadata(programId),
    canReconcile ? listPdtpReconciliationCandidates() : Promise.resolve([]),
  ])
  if (metadata.history.length === 0 && metadata.roleLegend.length === 0) return null

  return (
    <details className="border-t border-[var(--color-border)]">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-[var(--color-text)] marker:hidden">
        Historia y referencias del documento importado
        <span className="ml-2 font-normal text-[var(--color-text-muted)]">
          {countOf(metadata.history.length, "declaración")} · {countOf(metadata.roleLegend.length, "código")} de rol
        </span>
      </summary>
      <div className="border-t border-[var(--color-border)] px-4 py-4">
        <p className="max-w-3xl text-xs text-[var(--color-text-muted)]">
          Estos datos conservan lo declarado por la fuente. No sustituyen las identidades ni las aprobaciones nativas de Chome.
        </p>
        {metadata.history.length > 0 && (
          <div className="mt-3 divide-y divide-[var(--color-border)]">
            {metadata.history.map(({ entry, linkedUserName, adapterCode }) => (
              <div key={entry.id} className="grid gap-1 py-3 text-sm md:grid-cols-[12rem_minmax(0,1fr)_auto] md:gap-4">
                <span className="font-medium text-[var(--color-text)]">{DOCUMENT_ENTRY_LABEL[entry.entryKind] ?? entry.entryKind}</span>
                <div className="min-w-0 text-[var(--color-text-muted)]">
                  <p>{entry.declaredActorName || entry.description || "Sin persona declarada"}</p>
                  {(entry.declaredActorTitle || entry.declaredAtText) && <p className="mt-0.5 text-xs">{[entry.declaredActorTitle, entry.declaredAtText].filter(Boolean).join(" · ")}</p>}
                  {linkedUserName && <p className="mt-1 text-xs text-[var(--color-success-ink)]">Reconciliado con {linkedUserName}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {adapterCode && <MetaBadge meta={{ label: adapterCode, variant: "outline" }} />}
                  {canReconcile && entry.declaredActorName && (
                    <ReconcileDeclaredActorButton
                      programId={programId}
                      historyEntryId={entry.id}
                      declaredActorName={entry.declaredActorName}
                      linkedUserId={entry.linkedUserId}
                      candidates={candidates}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {metadata.roleLegend.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Leyenda de roles declarada">
            {metadata.roleLegend.map(({ entry }) => (
              <span key={entry.id} className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-xs text-[var(--color-text-muted)]" title={entry.label}>
                <strong className="font-mono text-[var(--color-text)]">{entry.code}</strong> · {entry.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </details>
  )
}

const CHANGE_LOG_PAGE_SIZE = 20
/** Tope de lectura para filtrar y agrupar en memoria: sobre esto el registro se corta (el más reciente primero). */
const CHANGE_LOG_READ_LIMIT = 2000

/**
 * PRG-26: por defecto sólo los cambios del programa (versiones, aprobaciones,
 * actividades, objetivos, cierres). Los eventos operativos repetidos —trabajo
 * reportado, obligaciones generadas— quedan detrás de la vista «Con eventos
 * operativos», y los consecutivos iguales se agrupan en una sola línea.
 */
async function PdtpChangeLogSection({ programId, query }: { programId: string; query: Record<string, string | string[] | undefined> }) {
  const totalItems = await countPdtpChangeLog(programId)
  if (totalItems === 0) return null
  const includeOperational = (Array.isArray(query.eventos) ? query.eventos[0] : query.eventos) === "todos"
  const rawEntries = await getPdtpChangeLog(programId, { offset: 0, limit: CHANGE_LOG_READ_LIMIT })
  const { groups, hiddenOperational } = buildPdtpChangeLogView(rawEntries, { includeOperational })
  const pagination = resolvePagination({ pageParam: query.cambios, totalItems: groups.length, pageSize: CHANGE_LOG_PAGE_SIZE })
  const pageGroups = groups.slice(pagination.offset, pagination.offset + pagination.limit)
  // Cambiar de vista tampoco repite los avisos de un envío anterior.
  const viewParams = (eventos: string | null) => ({ eventos, overrideError: null, overrideNotice: null })

  return (
    <div id="control-de-cambios" className="scroll-mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
        <h3 className="text-sm font-semibold text-[var(--color-text)]">Control de cambios</h3>
      </div>
      <ListingToolbar
        className="mb-0 px-4 pt-1"
        views={(
          <ListingViews
            ariaLabel="Eventos del control de cambios"
            pageKeys={["cambios"]}
            views={[
              { key: "programa", label: "Cambios del programa", active: !includeOperational, params: viewParams(null) },
              { key: "todos", label: "Con eventos operativos", active: includeOperational, params: viewParams("todos") },
            ]}
          />
        )}
      />
      {!includeOperational && hiddenOperational > 0 && (
        <p className="border-b border-[var(--color-border)] px-4 py-2 text-xs text-[var(--color-text-muted)]">
          Se muestran los cambios del programa. {countOf(hiddenOperational, "evento operativo oculto", "eventos operativos ocultos")}.
        </p>
      )}
      <div className="divide-y divide-[var(--color-border)]">
        {pageGroups.length === 0 && (
          <p className="px-4 py-3 text-xs text-[var(--color-text-muted)]">Todavía no hay cambios del programa registrados.</p>
        )}
        {pageGroups.map(({ entry, count, oldestChangedAt }) => (
          <div key={entry.id} className="flex items-start gap-3 px-4 py-2.5 text-xs">
            <span className="mt-0.5 shrink-0 text-[var(--color-text-faint)]">{formatDateSafe(entry.changedAt)}</span>
            <span className="font-medium text-[var(--color-text-subtle)]">{pdtpChangeLogCategory(entry.section)}</span>
            <span className="text-[var(--color-text-muted)]">
              {entry.note}
              {count > 1 && (
                <span className="ml-1 font-medium text-[var(--color-text-subtle)]">
                  ({count} veces, desde el {formatDateSafe(oldestChangedAt)})
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      {pagination.totalPages > 1 && (
        <ServerPagination
          className="border-t border-[var(--color-border)] px-4 py-2"
          pagination={pagination}
          // Sin los avisos de un envío anterior: paginar no los repite.
          hrefForPage={(page) => buildPaginationHref(`/prevencion/pdtp/${programId}`, { ...query, overrideError: undefined, overrideNotice: undefined }, page, "cambios")}
        />
      )}
    </div>
  )
}

type PdtpProgramSheet = Awaited<ReturnType<typeof listPdtpProgramSheets>>[number]

function normalizeSheetCode(value: string | undefined, sheets: PdtpProgramSheet[]): string | null {
  if (!value) return null
  return sheets.some((sheet) => sheet.code === value) ? value : null
}

/**
 * Vista de aterrizaje por rol: prioriza la vista del programa cuyo
 * `defaultScopeRoles` intersecta los roles del usuario y es más específica
 * (menos roles en su alcance); ante empate o sin coincidencias, cae a
 * `pdtp_general` o a la primera vista disponible. No asume las ocho vistas
 * ni los roles de la referencia 2026: lee lo que este programa realmente
 * tiene configurado.
 */
function defaultSheetForRoles(roles: string[], sheets: PdtpProgramSheet[]): string {
  const match = sheets
    .map((sheet) => ({
      code: sheet.code,
      scopeRoles: Array.isArray(sheet.defaultScopeRoles) ? sheet.defaultScopeRoles as string[] : [],
    }))
    .filter((sheet) => sheet.scopeRoles.some((role) => roles.includes(role)))
    .sort((a, b) => a.scopeRoles.length - b.scopeRoles.length)[0]
  if (match) return match.code
  return sheets.find((sheet) => sheet.code === "pdtp_general")?.code ?? sheets[0]?.code ?? "pdtp_general"
}
