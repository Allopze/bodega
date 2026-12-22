import type { Metadata } from "next"
import { ExportLink } from "@/components/ui/export-button"
import Link from "next/link"
import { redirect, notFound } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getPdtpManagementReport, getPdtpProgram } from "@/lib/services/prevention-pdtp"
import { listAccessiblePdtpProgramWorksites } from "@/lib/services/pdtp"
import { buildPdtpActivitiesHref, pdtpWorksiteNotice, resolveSelectedWorksiteId } from "../../pdtp-context"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { getPdtpActivityIdsByNumber, pdtpActivityCountsLabel } from "@/lib/services/pdtp/management-report"
import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { PDTP_REPORT_ACTIVITY_STATUS_LABELS, pdtpReportActivityStatus, type PdtpReportActivityStatus } from "@/lib/prevention/pdtp"
import { countOf, formatQty, MONTH_LABELS } from "@/lib/utils"
import { ReporteGestionFilters } from "./reporte-gestion-filters"

export const metadata: Metadata = { title: "Reporte de gestión PDTP" }

/**
 * Conteo de desvíos de una actividad, en palabras y sin enums crudos.
 *
 * Sin desvíos declarados y sin cumplir la meta es el caso más grave que este
 * reporte puede mostrar (una actividad que se quedó corta y nadie explicó
 * por qué), no el más neutro — por eso ese caso no comparte el gris plano de
 * "todo bien" y se distingue con `MetaBadge` en tono de advertencia.
 */
function PdtpDeviationSummary({ deviations, status }: { deviations: { notPerformed: number; notApplicable: number; reprogrammed: number }; status: PdtpReportActivityStatus }) {
  const chips: Array<{ label: string; variant: "warning" | "outline" }> = []
  if (deviations.notPerformed > 0) chips.push({ label: `${deviations.notPerformed} no realizada${deviations.notPerformed === 1 ? "" : "s"}`, variant: "warning" })
  if (deviations.notApplicable > 0) chips.push({ label: `${deviations.notApplicable} no aplica`, variant: "outline" })
  if (deviations.reprogrammed > 0) chips.push({ label: `${deviations.reprogrammed} reprogramada${deviations.reprogrammed === 1 ? "" : "s"}`, variant: "outline" })
  if (chips.length === 0) {
    return status === "deviates"
      ? <MetaBadge meta={{ label: "Sin desvío registrado", variant: "warning" }} />
      : <span className="text-[var(--color-text-faint)]">Sin desvíos</span>
  }
  return (
    <span className="flex flex-wrap gap-1">
      {chips.map((chip) => <MetaBadge key={chip.label} meta={chip} />)}
    </span>
  )
}

/** Una retirada (PRG-17) y una sin nada planificado en el período (F132) se rotulan, no se marcan como desviación. */
function ActivityStatusBadge({ status }: { status: PdtpReportActivityStatus }) {
  const label = PDTP_REPORT_ACTIVITY_STATUS_LABELS[status]
  if (status === "retired" || status === "no_plan") return <MetaBadge meta={{ label, variant: "outline" }} />
  return <MetaBadge meta={{ label, variant: status === "meets" ? "success" : "warning" }} dot />
}

/** «4 de 9 personas». */
const peopleGoalLabel = (goal: { counted: number; needed: number }) => `${goal.counted} de ${countOf(goal.needed, "persona")}`

type PageProps = {
  params: Promise<{ programId: string }>
  searchParams: Promise<{ faena?: string; actividad?: string; responsable?: string; estado?: string; desde?: string; hasta?: string }>
}

export default async function PdtpManagementReportPage({ params, searchParams }: PageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`) }
  if (!can(session, "prevention:pdtp:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)

  const [{ programId }, query] = await Promise.all([params, searchParams])
  const program = await getPdtpProgram(programId)
  if (!program) notFound()

  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  const worksites = await listAccessiblePdtpProgramWorksites(programId, worksiteIds)
  const selectedWorksiteId = resolveSelectedWorksiteId(query.faena, worksites)

  let monthFrom = Number.parseInt(query.desde ?? "", 10)
  let monthTo = Number.parseInt(query.hasta ?? "", 10)
  // Un rango al revés dejaba todo «sin plan»: se ordena, igual que en el Excel.
  const reversed = monthFrom > monthTo
  if (reversed) [monthFrom, monthTo] = [monthTo, monthFrom]
  const activityNumber = Number.parseInt(query.actividad ?? "", 10)
  const status: "meets" | "deviates" | undefined = query.estado === "meets" || query.estado === "deviates" ? query.estado : undefined
  const filters = {
    responsibleSlug: query.responsable || undefined,
    activityNumber: Number.isFinite(activityNumber) ? activityNumber : undefined,
    status,
    monthFrom: Number.isFinite(monthFrom) ? monthFrom : undefined,
    monthTo: Number.isFinite(monthTo) ? monthTo : undefined,
  }

  const report = selectedWorksiteId
    ? await getPdtpManagementReport({ programId, worksiteId: selectedWorksiteId, scope: worksiteIds, filters })
    : null

  const worksiteName = worksites.find((worksite) => worksite.id === selectedWorksiteId)?.name
  const worksiteNotice = pdtpWorksiteNotice(query.faena, selectedWorksiteId, worksites, worksiteIds)
  const activityIds = report ? await getPdtpActivityIdsByNumber(programId) : new Map<number, string>()
  const recordsHref = (activityNumber: number) => buildPdtpActivitiesHref({
    programa: programId,
    anio: report ? String(report.year) : undefined,
    faena: selectedWorksiteId,
    vista: "anual",
    actividad: activityIds.get(activityNumber),
  })

  const downloadParams = new URLSearchParams({ programId, ...(selectedWorksiteId ? { faena: selectedWorksiteId } : {}) })
  if (filters.responsibleSlug) downloadParams.set("responsable", filters.responsibleSlug)
  if (filters.activityNumber !== undefined) downloadParams.set("actividad", String(filters.activityNumber))
  if (filters.status) downloadParams.set("estado", filters.status)
  if (filters.monthFrom !== undefined) downloadParams.set("desde", String(filters.monthFrom))
  if (filters.monthTo !== undefined) downloadParams.set("hasta", String(filters.monthTo))

  return (
    <PageContainer>
      <PageHeader
        title="Reporte de gestión"
        // PREV-C05-C: el reporte mide una versión; tras una revisión v+1 se dice
        // cuál y qué semanas cubre.
        description={`Avance, desviaciones y responsables por actividad, igual que en la descarga Excel.${worksiteName ? ` Faena ${worksiteName}.` : ""}${report?.versionLabel ? ` Versión ${report.versionLabel}.` : ""}${report ? ` ${pdtpActivityCountsLabel(report.counts)}.` : ""}`}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: program.title, href: `/prevencion/pdtp/${programId}` },
            { label: "Reporte de gestión" },
          ]} />
        }
        actions={selectedWorksiteId ? (
          // Primario a propósito: descargar el reporte es la acción de esta página.
          <ExportLink href={`/api/prevencion/pdtp/reporte-gestion?${downloadParams}`} label="Descargar Excel" variant="primary" />
        ) : undefined}
      />

      <ReporteGestionFilters
        programId={programId}
        worksites={worksites}
        responsibleOptions={report?.responsibleOptions ?? []}
        activityOptions={report?.activityOptions ?? []}
        current={{ faena: selectedWorksiteId, actividad: filters.activityNumber, responsable: filters.responsibleSlug, estado: filters.status, desde: filters.monthFrom, hasta: filters.monthTo }}
      />
      {worksiteNotice && <p role="status" className="mt-2 text-sm text-[var(--color-text)]">{worksiteNotice}</p>}
      {reversed && <p className="mt-2 text-sm text-[var(--color-text-muted)]">El rango estaba al revés: se muestra de {MONTH_LABELS[monthFrom - 1]} a {MONTH_LABELS[monthTo - 1]}.</p>}

      {!selectedWorksiteId ? (
        <EmptyState
          compact
          align="start"
          tone="warning"
          title="Selecciona una faena para ver el reporte"
          description="El reporte de gestión se calcula por faena, igual que el resto del programa."
          action={<div className="flex flex-wrap gap-2">{worksites.map((worksite) => <Button key={worksite.id} asChild size="sm"><Link href={`/prevencion/pdtp/${programId}/reporte?faena=${worksite.id}`}>{worksite.name}</Link></Button>)}</div>}
        />
      ) : !report || report.activities.length === 0 ? (
        // A-4: vacío POR FILTRO. La descripción decía "ajusta los filtros" pero
        // no daba forma de hacerlo; el CTA quita los filtros y deja sólo la faena.
        <EmptyState
          compact
          title="Sin actividades para estos filtros"
          description="Ninguna actividad del programa coincide con los filtros aplicados. Quítalos para ver el reporte completo de la faena."
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href={`/prevencion/pdtp/${programId}/reporte?faena=${selectedWorksiteId}`}>Quitar filtros</Link>
            </Button>
          }
        />
      ) : (
        <>
        {/* PRG-23: en teléfono, una tarjeta por actividad (estado, avance y responsable a la
            vista); la tabla ancha con scroll horizontal queda desde `md`. */}
        <ul className="mt-4 space-y-2 md:hidden" aria-label="Actividades del programa">
          {report.activities.map((row) => (
            <li key={row.activityNumber}>
              <ResponsiveDataListCard
                title={<span className="line-clamp-3 whitespace-normal">{row.activity}</span>}
                description={`Actividad ${row.activityNumber}`}
                status={<ActivityStatusBadge status={pdtpReportActivityStatus(row)} />}
                actions={
                  <Button asChild size="sm" variant="ghost" className="min-h-11">
                    <Link href={recordsHref(row.activityNumber)} aria-label={`Ver registros de la actividad N°${row.activityNumber}`}>Ver registros</Link>
                  </Button>
                }
              >
                <ResponsiveDataListField label="Avance">
                  {row.percent !== null ? `${Math.round(row.percent * 100)} %` : "—"} ({formatQty(row.executed)} de {formatQty(row.planned)})
                  {row.peopleGoal && <span className="block text-xs text-[var(--color-text-muted)]">{peopleGoalLabel(row.peopleGoal)}</span>}
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Responsables">{row.responsibles.join(", ") || "Sin responsable"}</ResponsiveDataListField>
                <ResponsiveDataListField label="Desvíos" className="col-span-2">
                  <PdtpDeviationSummary deviations={row.deviations} status={pdtpReportActivityStatus(row)} />
                </ResponsiveDataListField>
              </ResponsiveDataListCard>
            </li>
          ))}
        </ul>
        <TableRoot stickyHeader className="mt-4 hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>N°</TableHead>
                <TableHead>Actividad</TableHead>
                <TableHead className="text-right">Planificado</TableHead>
                <TableHead className="text-right">Ejecutado</TableHead>
                <TableHead className="text-right">Avance</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Desvíos</TableHead>
                <TableHead>Responsables</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.activities.map((row) => (
                <TableRow key={row.activityNumber}>
                  <TableCell className="font-mono text-xs text-[var(--color-text-faint)]">{row.activityNumber}</TableCell>
                  <TableCell className="max-w-md font-medium text-[var(--color-text)]">{row.activity}</TableCell>
                  <TableCellNum>{row.planned}</TableCellNum>
                  <TableCellNum className="whitespace-nowrap">
                    {row.executed}
                    {/* En una meta de personas «ejecutado» es la meta cumplida; el avance va aparte. */}
                    {row.peopleGoal && <span className="block text-xs text-[var(--color-text-muted)]">{peopleGoalLabel(row.peopleGoal)}</span>}
                  </TableCellNum>
                  <TableCellNum className="font-semibold">{row.percent !== null ? `${Math.round(row.percent * 100)}%` : "—"}</TableCellNum>
                  <TableCell>
                    <ActivityStatusBadge status={pdtpReportActivityStatus(row)} />
                  </TableCell>
                  {/* Explica el avance, no lo corrige: los tres tipos de
                      desvío ya están reflejados en Planificado/Ejecutado por
                      la costura única. Una actividad "En desviación" con un
                      desvío declarado es una decisión registrada; sin ninguno,
                      es trabajo que nadie explicó. */}
                  <TableCell className="text-xs text-[var(--color-text-muted)]">
                    <PdtpDeviationSummary deviations={row.deviations} status={pdtpReportActivityStatus(row)} />
                  </TableCell>
                  <TableCell className="max-w-xs text-xs text-[var(--color-text-muted)]">{row.responsibles.join(", ") || "Sin responsable"}</TableCell>
                  <TableCell>
                    <Button asChild size="sm" variant="ghost">
                      <Link href={recordsHref(row.activityNumber)} aria-label={`Ver registros de la actividad N°${row.activityNumber}`}>Ver registros</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
        </>
      )}

      {report && (
        <details className="mt-6 rounded-lg border border-[var(--color-border)] px-4 py-3">
          <summary className="cursor-pointer py-1 pointer-coarse:py-3.5 text-sm font-medium text-[var(--color-text)]">Definición de indicadores</summary>
          <dl className="mt-3 space-y-2 text-sm">
            {report.indicatorDefinitions.map((definition) => (
              <div key={definition.code}>
                <dt className="font-medium text-[var(--color-text)]">{definition.label}</dt>
                <dd className="text-xs text-[var(--color-text-muted)]">{definition.formula}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </PageContainer>
  )
}
