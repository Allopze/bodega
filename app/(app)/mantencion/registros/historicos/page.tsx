import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { FormsResponsesView } from "./forms-responses-view"
import { HistoryExportButton } from "./history-export-button"
import { showCutoverNotice } from "@/components/mantencion/historial/history-format"
import { HistoryFilters } from "@/components/mantencion/historial/history-filters"
import { HistorySummary } from "@/components/mantencion/historial/history-summary"
import { HistoryTable } from "@/components/mantencion/historial/history-table"
import { recordsHrefForEquipment } from "@/components/mantencion/historial/records-link"
import { WorkMatrixView } from "@/components/mantencion/historial/work-matrix"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ServerPagination } from "@/components/ui/server-pagination"
import { can, canAny, requireAnyPermission } from "@/lib/auth/can"
import { allWorksitesLabel } from "@/lib/auth/worksite-label"
import { bucketLabel } from "@/lib/indicators/period"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { plural } from "@/lib/mantencion/format"
import {
  HISTORY_PAGE_SIZE, HISTORY_PATH, buildWorkMatrix, countByType, filterHistoryRows, historyHref, historyMonths, parseHistoryParams,
  sortHistoryRows, withKnownOwnWorkshop, type HistoryParams,
} from "@/lib/mantencion/history-view"
import { resolvePagination } from "@/lib/pagination"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { listOwnWorkshops } from "@/lib/services/mantencion/catalogs"
import { resolveHistoricalWorksiteFilter, countHistoricalPending } from "@/lib/services/mantencion/historical-import"
import { loadHistoryWorksites } from "@/lib/services/mantencion/history-options"
import { loadMaintenanceHistory, resolvePanelEquipmentInScope, summarizeMaintenanceWork } from "@/lib/services/mantencion/maintenance-work"
import { VEHICLE_FICHA_AREA_PERMISSIONS } from "@/lib/services/vehicle-ficha"
import { cn, formatDate, todayInChile } from "@/lib/utils"

export const metadata: Metadata = { title: "Historial de mantenciones" }
export const dynamic = "force-dynamic"

type Raw = Record<string, string | string[] | undefined>

/**
 * En el teléfono estos selectores no caben en una fila. Sin esto cada opción partía su texto en dos líneas, el control no
 * bajaba de ~420 px y empujaba la página de lado. Ahora cada opción va en una línea y el control se desplaza dentro de
 * su caja. El anillo de foco va por dentro: el contenedor con desplazamiento lo recortaría por fuera.
 */
const SCROLLABLE_SEGMENTS = "max-w-full overflow-x-auto [&_a]:whitespace-nowrap focus-ring-inset"

function periodText(params: HistoryParams): string {
  if (params.period === "todo") return "de todo el historial"
  if (params.period === "12m") return "de los últimos 12 meses"
  return `del ${formatDate(params.from)} al ${formatDate(params.to)}`
}

export default async function MaintenanceHistoryPage({ searchParams }: { searchParams: Promise<Raw> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"])
  } catch {
    redirect("/forbidden")
  }
  const raw = await searchParams
  const today = todayInChile()
  const params = parseHistoryParams(raw, today)
  const viewer = viewerFromSession(session)
  const canImport = can(session, "mant:equipment:manage") && can(session, "mant:records:view_all")
  const canExport = can(session, "mant:export")
  // La ficha del equipo es de quien tiene un área de Mantención (la misma regla de `/flota/[id]`): el código sólo enlaza entonces.
  const canOpenFicha = canAny(session, ...VEHICLE_FICHA_AREA_PERMISSIONS.mantencion)
  const pending = canImport ? await countHistoricalPending(viewer) : 0

  // Una sola forma de ver los mismos trabajos («Ver como»): la lista, agrupada o no, o la matriz (UI-HIS-3).
  const viewItems = [
    { key: "lista", label: "Lista", active: params.view === "historial" && !params.group, href: historyHref(params, { view: "historial", group: null }) },
    { key: "equipo", label: "Por equipo", active: params.view === "historial" && params.group === "equipo", href: historyHref(params, { view: "historial", group: "equipo" }) },
    { key: "mes", label: "Por mes", active: params.view === "historial" && params.group === "mes", href: historyHref(params, { view: "historial", group: "mes" }) },
    { key: "matriz", label: "Equipos por mes", active: params.view === "matriz", href: historyHref(params, { view: "matriz", group: null }) },
  ]

  const header = (
    <PageHeader
      title="Historial de mantenciones"
      // Las fuentes y el corte se explican en «Qué cuenta», una sola vez (SIM-HIS-2).
      description="Todo lo que se le hizo a los equipos."
      breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Historial de mantenciones" }]}
      actions={(
        <>
          {canExport && params.view !== "formularios" && <HistoryExportButton params={Object.fromEntries(new URL(historyHref(params, { page: 1 }), "http://localhost").searchParams)} />}
          {canImport && <Button asChild variant="secondary" size="sm"><Link href={`${HISTORY_PATH}/importar`}>Importar respuestas de formularios</Link></Button>}
        </>
      )}
    />
  )
  // «Respuestas de formularios» es otro conjunto de datos: va aparte, como enlace, no dentro de «Ver como». Se lee como enlace
  // y no como una quinta pestaña: subrayado, al otro extremo de la fila y separado por una línea (crítica P2, 2026-12-01).
  const views = (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <SegmentedControl ariaLabel="Ver como" variant="segmented" items={viewItems} className={SCROLLABLE_SEGMENTS} />
      <Link
        href={historyHref(params, { view: "formularios", group: null })}
        replace
        scroll={false}
        aria-current={params.view === "formularios" ? "page" : undefined}
        className={cn(
          "inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary-ink)] underline decoration-[var(--color-border-strong)] underline-offset-4",
          "hover:decoration-current sm:ml-auto sm:min-h-0 sm:border-l sm:border-[var(--color-border)] sm:pl-4",
          "aria-[current=page]:font-semibold aria-[current=page]:decoration-current",
        )}
      >
        {pending > 0 ? `Respuestas de formularios · ${pending} por completar` : "Respuestas de formularios"}
      </Link>
    </div>
  )

  if (params.view === "formularios") {
    return (
      <PageContainer>
        {header}
        {views}
        <FormsResponsesView viewer={viewer} raw={raw} canImport={canImport} />
      </PageContainer>
    )
  }

  // Una faena fuera del alcance (o inventada en la URL) no se pasa al cargador: se trata como «sin filtro», igual que en el Panel.
  const worksite = await resolveHistoricalWorksiteFilter(viewer, params.worksiteId || undefined)
  const [worksites, ownWorkshops, loaded, vehicle] = await Promise.all([
    loadHistoryWorksites(viewer),
    // «Hecho por» ofrece cada taller propio, también los desactivados: lo ya registrado en ellos se sigue pudiendo filtrar.
    listOwnWorkshops({ includeInactive: true }),
    loadMaintenanceHistory(viewer, {
      from: params.from,
      to: params.to,
      ...(worksite ? { worksiteId: worksite.id } : {}),
      ...(params.vehicleId ? { vehicleId: params.vehicleId } : {}),
      today,
    }),
    // El rótulo del equipo sale de su id, no de las filas cargadas: un equipo sin trabajos en el período también se nombra (UI-HIS-16).
    resolvePanelEquipmentInScope(viewer, params.vehicleId || undefined),
  ])
  // Igual con un taller propio que el catálogo no conoce (`?taller=<id>` inventado): cuenta como «sin filtro».
  const effective: HistoryParams = withKnownOwnWorkshop(worksite || !params.worksiteId ? params : { ...params, worksiteId: "" }, ownWorkshops)
  const filtered = filterHistoryRows(loaded.rows, effective)
  const typeCounts = countByType(filterHistoryRows(loaded.rows, effective, "type"))
  const allTypes = typeCounts.correctiva + typeCounts.preventiva + typeCounts.predictiva + typeCounts.sin_clasificar
  // Con agrupación, el orden lo manda el grupo (por equipo o por mes) y el sentido de las columnas no aplica.
  const ordered = effective.group === "equipo" ? sortHistoryRows(filtered, "equipo", "asc")
    : effective.group === "mes" ? sortHistoryRows(filtered, "fecha", "desc")
      : sortHistoryRows(filtered, effective.sort, effective.dir)
  const pagination = resolvePagination({ pageParam: String(effective.page), totalItems: ordered.length, pageSize: HISTORY_PAGE_SIZE })
  const pageRows = ordered.slice((pagination.page - 1) * HISTORY_PAGE_SIZE, pagination.page * HISTORY_PAGE_SIZE)
  const months = historyMonths(effective.from, effective.to)
  const vehicleLabel = vehicle?.label
  // El mismo rótulo que el filtro de faenas: quien tiene alcance limitado lee «Todas tus faenas», no «Todas las faenas» (UI-REG-8).
  const scopeNote = worksite?.name ?? allWorksitesLabel(equipmentScope(viewer) === "all")
  // La matriz dibuja a lo más los últimos meses del período: si el período es más largo, se dice (la cabecera cuenta todo).
  const matrixWindowed = months[0]! > effective.from.slice(0, 7)

  const summary = filtered.length > 0
    ? summarizeMaintenanceWork(filtered, { from: effective.from, to: effective.to, chart: { from: `${months[0]}-01`, to: effective.to, granularity: "month" }, today })
    : null
  const hasFilters = Boolean(effective.q || effective.vehicleId || effective.worksiteId || effective.source || effective.type || effective.workshop || effective.ownWorkshopId || effective.specialty)
  // Hasta el corte, los registros firmados cuentan desde el 01-12-2026: un período que empieza antes no lo muestra todo (UI-HIS-15).
  // Pero sólo se dice cuando la diferencia con la ficha y con Registros se nota: con un equipo filtrado o un período elegido a mano.
  // En la vista por defecto (últimos 12 meses) el aviso quedaba fijo hasta diciembre de 2027 (SIM-HIS-2).
  const cutoverNotice = showCutoverNotice(effective)
  // En Registros `equipo` es texto (código o patente), no el id del vehículo: se pasa el código (SIM-HIS-1).
  const recordsHref = recordsHrefForEquipment(effective.vehicleId ? vehicle : null)

  return (
    <PageContainer>
      {header}
      {views}
      {params.periodInvalid && (
        <Callout tone="warning" className="mb-3" title="El rango de fechas no es válido">
          Se muestran los últimos 12 meses. Elige otro rango en los filtros.
        </Callout>
      )}
      <HistoryFilters
        worksites={worksites}
        ownWorkshops={ownWorkshops}
        state={{
          period: effective.period,
          from: effective.from,
          to: effective.to,
          today,
          ...(worksite ? { worksiteName: worksite.name } : {}),
          ...(vehicleLabel ? { vehicleLabel } : {}),
        }}
        typeCounts={{ total: allTypes, byType: typeCounts }}
        allWorksitesLabel={allWorksitesLabel(equipmentScope(viewer) === "all")}
      />

      <div className="mb-3 text-sm text-[var(--color-text-muted)]">
        <p>{plural(ordered.length, "trabajo", "trabajos")} {periodText(effective)}{worksite ? ` en ${worksite.name}` : ""}.</p>
        <details className="mt-1 text-xs">
          {/* 44 px de alto en el teléfono; en escritorio, la línea de texto de siempre. */}
          <summary className="flex min-h-11 w-fit cursor-pointer items-center text-[var(--color-primary-ink)] hover:underline sm:block sm:min-h-0">Qué cuenta</summary>
          <p className="mt-1 max-w-3xl">
            Los formularios hasta el {formatDate(FORMS_LAST_COUNTED_DATE)}, las órdenes de trabajo que entraron a taller y, desde el {formatDate(FORMS_CUTOVER_DATE)}, los registros firmados; sin anuladas ni pruebas.
            Las respuestas posteriores al corte y las posibles pruebas se ven en «Respuestas de formularios».
          </p>
          {/* El aviso del corte vivía en una franja propia sobre la lista y la empujaba bajo el pliegue (crítica P2): es parte de qué cuenta. */}
          {cutoverNotice && (
            <p className="mt-1 max-w-3xl">
              Los registros firmados antes del {formatDate(FORMS_CUTOVER_DATE)} están en{" "}
              <Link href={recordsHref} className="font-medium text-[var(--color-primary-ink)] underline underline-offset-2 hover:no-underline">Registros firmados</Link>.
            </p>
          )}
        </details>
      </div>

      {summary && effective.view === "historial" && (
        // En «Lista» la lista va primero: los gráficos abren plegados (a un clic). Agrupada, como antes: abiertos sin filtros.
        <HistorySummary summary={summary} params={effective} scopeNote={scopeNote} includesOrders={loaded.includesOrders} chartsOpen={Boolean(effective.group) && !hasFilters} />
      )}

      {ordered.length === 0 ? (
        <EmptyState
          title="No hay trabajos para mostrar"
          description={hasFilters
            ? "Prueba con otra búsqueda o quita los filtros para ver todo el período."
            : effective.period === "12m"
              ? "No hay trabajos en los últimos 12 meses. Amplía el período para ver el historial completo."
              : "No hay trabajos en este período. Las respuestas de formularios se cargan en «Respuestas de formularios»."}
          action={hasFilters
            ? <Button asChild variant="secondary"><Link href={HISTORY_PATH}>Quitar los filtros</Link></Button>
            : effective.period !== "todo"
              ? <Button asChild variant="secondary"><Link href={historyHref(effective, { period: "todo" })}>Ver todo el historial</Link></Button>
              : undefined}
        />
      ) : effective.view === "matriz" ? (
        <>
          {matrixWindowed && (
            <p className="mb-2 text-xs text-[var(--color-text-muted)]">
              Se muestran los últimos {months.length} meses del período ({bucketLabel(months[0]!, "month")} a {bucketLabel(months[months.length - 1]!, "month")}). Para ver otros meses, elige un rango de fechas.
            </p>
          )}
          <WorkMatrixView matrix={buildWorkMatrix(filtered, months)} params={effective} />
        </>
      ) : (
        <>
          <HistoryTable rows={pageRows} params={effective} canOpenFicha={canOpenFicha} />
          <ServerPagination pagination={pagination} hrefForPage={(target) => historyHref(effective, { page: target })} />
        </>
      )}
    </PageContainer>
  )
}
