import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { pdtpRegistrationActorFromSession } from "@/lib/auth/pdtp-registration"
import { listPdtpRegistrableActivityIds } from "@/lib/services/pdtp/registration-authority"
import { listPdtpOccurrenceOutcomes } from "@/lib/services/pdtp/scheduled-outcome-options"
import {
  getActivePdtpProgram,
  getPdtpAggregatedSheetViewByProgram,
  getPdtpSheetViewByProgram,
  listPdtpProgramWorksites,
  listPdtpProgramSheets,
  listPdtpPrograms,
  listPdtpObjectives,
  listPdtpActivityAssignees,
  resolveProgramWorksiteIds,
  listOwnPdtpDeviationIds,
  type PdtpAggregatedSheetView,
} from "@/lib/services/prevention-pdtp"
import { listScopedWorksites } from "@/lib/services/ppa"
import { currentPdtpPeriod, pdtpReferencePeriodForYear } from "@/lib/services/pdtp/period"
import { getPdtpOperationalYears } from "@/lib/services/pdtp/operational-years"
import type { PdtpActivityStatusFilter } from "@/lib/services/pdtp/period"
import { formatQty, todayInChile } from "@/lib/utils"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PdtpNoWorksitesState } from "@/components/prevention/pdtp-no-worksites-state"
import { getPdtpActivityCounts, pdtpActivityCountsLabel } from "@/lib/services/pdtp/management-report"
import { PdtpSheetTable } from "../pdtp-sheet-table"
import { PdtpActivitiesFilters } from "./pdtp-activities-filters"
import { buildPdtpActivitiesHref, pdtpWorksiteNotice, resolvePdtpYear, resolveSelectedWorksiteId } from "../pdtp-context"
import { CreatePdtpRevisionButton } from "../[programId]/create-pdtp-revision-button"

export const metadata: Metadata = { title: "Actividades del programa preventivo" }

type ActivityViewerPageProps = {
  searchParams: Promise<{ programa?: string | string[]; hoja?: string | string[]; faena?: string | string[]; vista?: string | string[]; anio?: string | string[]; estado?: string | string[]; mes?: string | string[]; semana?: string | string[]; objetivo?: string | string[]; asignado?: string | string[]; actividad?: string | string[] }>
}

const one = (value?: string | string[]) => Array.isArray(value) ? value[0] : value

export default async function PdtpActivitiesPage({ searchParams }: ActivityViewerPageProps) {
  let session
  try { session = await requireAuth() } catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:view")) redirect("/forbidden")
  const query = await searchParams
  // PREV-C03.7: sin ?anio, el año operativo.
  const operationalYear = (await getPdtpOperationalYears()).primary
  const year = resolvePdtpYear(one(query.anio), operationalYear)
  const allPrograms = await listPdtpPrograms()
  const programs = allPrograms.filter((item) => item.year === year)
  const activeProgram = await getActivePdtpProgram(year)
  const program = programs.find((item) => item.id === one(query.programa))
    ?? activeProgram
    ?? (programs.length === 1 ? programs[0] : null)
  const canManageProgram = can(session, "prevention:pdtp:program:manage")
  const scope = resolveWorksiteScope(session)
  const scopedWorksites = await listScopedWorksites(scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [])
  const isGlobalViewer = session.user.roles.includes("prevencionista") || session.user.roles.includes("administrador")
  const requestedWorksite = one(query.faena)
  const viewMode: "semana" | "anual" = one(query.vista) === "semana"
    ? "semana"
    : one(query.vista) === "anual" || isGlobalViewer ? "anual" : "semana"
  const requestedStatus = one(query.estado)
  const statusFilter: PdtpActivityStatusFilter | "all" = ["executed", "pending", "overdue", "not_scheduled", "not_performed", "en_cero"].includes(requestedStatus ?? "")
    ? requestedStatus as PdtpActivityStatusFilter
    : "all"
    if (!program) {
    return (
      <PageContainer>
        <PageHeader title="Actividades del programa preventivo" description="Consulta y ejecuta las actividades asignadas por faena." breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Prevención", href: "/prevencion" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "Actividades" }]} />} />
        <EmptyState title={`Sin programa preventivo para ${year}`} description="No hay actividades que consultar todavía." action={canManageProgram ? <Button asChild><Link href={`/prevencion/pdtp/nuevo?anio=${year}`}>Crear programa</Link></Button> : undefined} />
      </PageContainer>
    )
  }
  // Sólo aplica si el id pertenece a este programa: cambiar de programa o de
  // año con un `?objetivo=` residual en la URL no debe filtrar por un objetivo
  // ajeno (ni reventar, si el programa no tiene objetivos todavía).
  const objectives = await listPdtpObjectives(program.id)
  // PRG-17: el mismo conteo que la ficha del programa («87 actividades: 82 vigentes, 5 retiradas»).
  const activityCountsLabel = pdtpActivityCountsLabel(await getPdtpActivityCounts(program.id))
  const requestedObjective = one(query.objetivo)
  const objectiveFilter = objectives.some((objective) => objective.id === requestedObjective) ? requestedObjective : undefined
  const programMembers = await listPdtpProgramWorksites(program.id)
  const effectiveWorksiteIds = new Set(resolveProgramWorksiteIds(
    programMembers.map((member) => member.worksiteId),
    scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [],
    scopedWorksites.map((worksite) => worksite.id),
    program.appliesToAllWorksites,
  ))
  const worksites = scopedWorksites.filter((worksite) => effectiveWorksiteIds.has(worksite.id))
  const hasUndeclaredScope = !program.appliesToAllWorksites && programMembers.length === 0
  const hasUndeclaredActiveScope = program.status === "active" && hasUndeclaredScope
  const hasNoAccessibleWorksites = worksites.length === 0 && !hasUndeclaredActiveScope
  const selectedWorksiteId = requestedWorksite
    ? resolveSelectedWorksiteId(requestedWorksite, worksites)
    : (!isGlobalViewer && worksites.length === 1 ? worksites[0]!.id : undefined)
    // Asignación nominal (Fase 5). Una sola consulta por faena seleccionada: sin
  // faena no hay a quién nombrar —la vista agregada mezcla faenas y el mismo
  // cargo puede estar en manos distintas en cada una—.
  const today = todayInChile()
  const assigneeRows = selectedWorksiteId
    ? await listPdtpActivityAssignees(program.id, selectedWorksiteId, { asOf: today })
    : []
  const assigneesByActivity = assigneeRows.reduce<Record<string, Array<{ userId: string; name: string }>>>((acc, row) => {
    const list = acc[row.activityId] ?? []
    list.push({ userId: row.userId, name: row.userName })
    acc[row.activityId] = list
    return acc
  }, {})
  // `?asignado=yo` sólo tiene sentido con faena: es "lo mío en esta faena".
  const assigneeFilterUserId = selectedWorksiteId && one(query.asignado) === "yo" ? session.user.id : undefined
  const sheetsRaw = await listPdtpProgramSheets(program.id)
  const sheets = [...new Map([...sheetsRaw].sort((a, b) => (a.programId ? 1 : -1) - (b.programId ? 1 : -1)).map((sheet) => [sheet.code, sheet] as const)).values()]
  const requestedSheet = sheets.some((sheet) => sheet.code === one(query.hoja)) ? one(query.hoja) : undefined
  let sheetCode = requestedSheet
    ? requestedSheet
    : sheets.find((sheet) => sheet.code === "pdtp_general")?.code ?? sheets[0]?.code ?? "pdtp_general"
  // Un año ya terminado se lee en diciembre (T1), igual que el tablero: sin
  // esto, el visor de un año en cierre medía el atraso contra el mes de hoy.
  const basePeriod = pdtpReferencePeriodForYear(year)
  const requestedMonth = Number(one(query.mes))
  const requestedWeek = Number(one(query.semana))
  const currentPeriod = {
    ...basePeriod,
    month: Number.isInteger(requestedMonth) && requestedMonth >= 1 && requestedMonth <= 12 ? requestedMonth : basePeriod.month,
    week: Number.isInteger(requestedWeek) && requestedWeek >= 1 && requestedWeek <= 4 ? requestedWeek : basePeriod.week,
  }
  const requiresWorksiteSelection = !isGlobalViewer && !selectedWorksiteId && worksites.length > 1 && viewMode === "semana"
  const loadView = (code: string) => selectedWorksiteId
    ? getPdtpSheetViewByProgram(program.id, code, selectedWorksiteId)
    : getPdtpAggregatedSheetViewByProgram(program.id, code, worksites.map((worksite) => worksite.id), currentPeriod)
  let view = hasUndeclaredActiveScope || hasNoAccessibleWorksites || requiresWorksiteSelection
    ? null
    : await loadView(sheetCode)
  // Un enlace a una actividad no trae hoja, y no todas están en la general.
  const focusedActivityId = one(query.actividad)
  if (focusedActivityId && !requestedSheet && view && !view.activities.some((activity) => activity.id === focusedActivityId)) {
    for (const sheet of sheets.filter((item) => item.code !== sheetCode)) {
      const candidate = await loadView(sheet.code)
      if (candidate?.activities.some((activity) => activity.id === focusedActivityId)) {
        view = candidate
        sheetCode = sheet.code
        break
      }
    }
  }
  const aggregateView = view && "aggregate" in view ? view as PdtpAggregatedSheetView : null
  // PREV-I03: "Registrar" sólo donde el servidor lo aceptaría de esta persona.
  // La misma condición de la ficha: en borrador o con el año cerrado el servidor rechaza.
  const acceptsRecords = (program.status === "active" || program.status === "closed") && !program.yearClosedAt
  const canExecute = acceptsRecords && Boolean(selectedWorksiteId) && can(session, "prevention:pdtp:execute")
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
  const occurrencePermissions = selectedWorksiteId && acceptsRecords
    ? { canDeclareNotApplicable: can(session, "prevention:pdtp:override:manage"), canCancel: can(session, "prevention:pdtp:obligation:cancel") }
    : undefined
  const occurrenceOutcomes = selectedWorksiteId && view
    ? await listPdtpOccurrenceOutcomes({ programId: program.id, worksiteId: selectedWorksiteId, userId: session.user.id })
    : undefined
  const selectedSheet = sheets.find((sheet) => sheet.code === sheetCode)
  const activityViewerHref = buildPdtpActivitiesHref({
    programa: program.id,
    hoja: sheetCode,
    faena: selectedWorksiteId,
    vista: viewMode,
    anio: String(year),
    estado: statusFilter,
    mes: currentPeriod.month,
    semana: currentPeriod.week,
    objetivo: objectiveFilter,
    asignado: assigneeFilterUserId ? "yo" : undefined,
    actividad: focusedActivityId,
  })
  const editProgramHref = `/prevencion/pdtp/${program.id}/editar?volver=${encodeURIComponent(activityViewerHref)}`
  const canRepairProgram = canManageProgram && program.status === "draft"
  const worksiteName = worksites.find((worksite) => worksite.id === selectedWorksiteId)?.name
  const worksiteNotice = pdtpWorksiteNotice(requestedWorksite, selectedWorksiteId, worksites, scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [])
  const readOnlyReason = acceptsRecords
    ? null
    : program.yearClosedAt ? "Año cerrado: ya no se registra."
      : program.status === "draft" ? "Borrador: todavía no se registra."
        : program.status === "in_review" ? "En revisión: todavía no se registra." : "Este programa no admite registros."
  const period = currentPdtpPeriod()
  const isCurrentPeriod = year === period.year && currentPeriod.month === period.month && currentPeriod.week === period.week
  const faenaChips = aggregateView?.worksiteSummaries.map((summary) => {
    const worksite = worksites.find((item) => item.id === summary.worksiteId)
    return <span key={summary.worksiteId} title={`${summary.planned} instancias exigibles y ${summary.executed} ejecutadas; histórico completo: ${summary.historicalPlanned} / ${summary.historicalExecuted} en ${worksite?.name ?? "la faena"}`} className="rounded-full border border-[var(--color-border)] px-2 py-1">{worksite?.name ?? "Faena"}: Plan {formatQty(summary.planned)} · ejecutado {formatQty(summary.executed)} <span className="text-[var(--color-text-faint)]">(exigible)</span></span>
  })
  return (
    <PageContainer>
      <PageHeader
        title="Actividades del programa preventivo"
        description={`${selectedWorksiteId ? `Trabajo programado, evidencia y avance de la faena ${worksiteName}.` : "Resumen anual agregado de todas las faenas autorizadas. Selecciona una faena para revisar evidencias y ejecutar."} Programa con ${activityCountsLabel}.`}
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Prevención", href: "/prevencion" }, { label: "Programa de trabajo", href: "/prevencion/pdtp" }, { label: "Actividades" }]} />}
        actions={<><Button asChild size="sm" variant="secondary"><Link href="/prevencion/pdtp/programas">Programas</Link></Button>{canManageProgram && <Button asChild size="sm"><Link href={canRepairProgram ? editProgramHref : `/prevencion/pdtp/${program.id}`}>{canRepairProgram ? "Editar actividades" : "Gestionar programa"}</Link></Button>}</>}
      />

      <div className="space-y-4">
        {worksiteNotice && <p role="status" className="text-sm text-[var(--color-text)]">{worksiteNotice}</p>}
        {readOnlyReason && <p className="text-sm text-[var(--color-text-muted)]">{readOnlyReason}</p>}
        <PdtpActivitiesFilters
          year={year}
          years={allPrograms.map((item) => item.year)}
          programId={program.id}
          programs={programs.map((item) => ({ id: item.id, title: item.title, year: item.year, version: item.version }))}
          sheetCode={sheetCode}
          sheets={sheets.map((sheet) => ({ code: sheet.code, label: sheet.label }))}
          worksiteId={selectedWorksiteId}
          worksites={worksites.map((worksite) => ({ id: worksite.id, name: worksite.name }))}
          objectiveId={objectiveFilter}
          objectives={objectives.map((objective) => ({ id: objective.id, code: objective.code, name: objective.name }))}
          month={currentPeriod.month}
          week={currentPeriod.week}
          viewMode={viewMode}
          assigneeFilterActive={Boolean(assigneeFilterUserId)}
          hasAssignees={assigneeRows.length > 0}
          defaultYear={operationalYear}
          isCurrentPeriod={isCurrentPeriod}
        />
        {sheets.length === 0 && (
          <p className="text-sm text-[var(--color-text-muted)]">Este programa aún no tiene hojas de actividades.</p>
        )}

        {hasUndeclaredActiveScope ? (
          <EmptyState
            compact
            tone="warning"
            title="Alcance de faenas no declarado"
            description={canManageProgram
              ? "La versión activa no tiene faenas asignadas ni declara alcance corporativo. Crea una revisión para definir dónde se puede ejecutar."
              : "La versión activa no tiene faenas asignadas ni declara alcance corporativo. Solicita a quien administra el programa que cree una revisión."}
            action={canManageProgram ? <CreatePdtpRevisionButton sourceProgramId={program.id} /> : undefined}
          />
        ) : hasUndeclaredScope ? (
          <PdtpNoWorksitesState program={program} canChoose={canManageProgram && scope.mode === "all"} />
        ) : hasNoAccessibleWorksites ? (
          <EmptyState
            compact
            tone="warning"
            title="Sin faenas accesibles para este programa"
            description="No tienes una faena de este programa dentro de tu alcance autorizado. Solicita la asignación correspondiente antes de consultar o registrar trabajo."
            action={<Button asChild size="sm" variant="secondary"><Link href={`/prevencion/pdtp/${program.id}`}>Revisar programa</Link></Button>}
          />
        ) : requiresWorksiteSelection ? <EmptyState compact title="Selecciona una faena para comenzar" description="Puedes consultar la vista anual, pero debes elegir una faena para revisar su evidencia o registrar ejecución." /> : !view ? <EmptyState compact tone="warning" title={sheets.length === 0 ? "Este programa aún no tiene una hoja de actividades" : `No se puede mostrar «${selectedSheet?.label ?? sheetCode}»`} description={sheets.length === 0 ? `Agrega una hoja y sus actividades a «${program.title}» para que la faena pueda registrar ejecución.` : `La hoja seleccionada no está disponible para «${program.title}». Revisa la configuración del programa y vuelve a esta misma vista.`} action={<Button asChild size="sm"><Link href={canRepairProgram ? editProgramHref : `/prevencion/pdtp/programas?anio=${year}`}>{canRepairProgram ? "Editar actividades" : "Volver a programas"}</Link></Button>} /> : (
          <>
            {/* Los chips por faena parecían filtros pero no eran clicables, y
                en escritorio sumaban una fila entera antes de la primera
                actividad (UIUX-111). Van bajo un expander en todo ancho. */}
            {aggregateView && (
              <details className="text-xs text-[var(--color-text-muted)]">
                <summary className="cursor-pointer py-1 pointer-coarse:py-3.5 font-medium">Ejecución por faena ({aggregateView.worksiteSummaries.length})</summary>
                <div className="flex flex-wrap gap-2 pt-2">{faenaChips}</div>
              </details>
            )}
            <PdtpSheetTable view={view} worksiteId={selectedWorksiteId} canExecute={canExecute} registrableActivityIds={registrableActivityIds} ownDeviationIds={ownDeviationIds} occurrencePermissions={occurrencePermissions} occurrenceOutcomes={occurrenceOutcomes} canManageProgram={canManageProgram && acceptsRecords} viewMode={viewMode} currentPeriod={currentPeriod} sheetCode={sheetCode} initialStatusFilter={statusFilter} aggregateWorksiteNames={Object.fromEntries(worksites.map((worksite) => [worksite.id, worksite.name]))} objectives={objectives} objectiveFilter={objectiveFilter} assigneesByActivity={assigneesByActivity} canManageAssignees={Boolean(selectedWorksiteId) && can(session, "prevention:pdtp:assignee:manage")} assigneeFilterUserId={assigneeFilterUserId} today={today} />
          </>
        )}
      </div>
    </PageContainer>
  )
}
