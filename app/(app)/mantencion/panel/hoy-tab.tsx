import type { Session } from "next-auth"
import { Callout } from "@/components/ui/callout"
import { DegradedDataBanner } from "@/components/ui/degraded-data-banner"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can } from "@/lib/auth/can"
import { chartWindowCaption, earlyMonthAwareRange, type IndicatorPeriod } from "@/lib/indicators/period"
import { logger } from "@/lib/logger"
import { periodIncludesForms } from "@/lib/mantencion/forms-cutover"
import { allWorksitesLabel } from "@/lib/auth/worksite-label"
import { equipmentScope, viewerFromSession, type MantViewer } from "@/lib/services/mantencion/access"
import {
  loadOpenWorkOrdersByStatus,
  loadOutOfService,
  loadPautaState,
  loadRecordIndicators,
  loadTopRepairEquipment,
  loadWorkOrderPeriodStats,
  loadWorkOrderSeries,
  type MantIndicatorQuery,
  type WorkOrderPeriodStats,
} from "@/lib/services/mantencion/indicators"
import {
  loadFindingsWithoutWork,
  loadMaintenanceWork,
  loadScheduleCompliance,
  resolvePanelEquipmentInScope,
  summarizeMaintenanceWork,
  type PanelEquipment,
  type ScheduleComplianceStats,
} from "@/lib/services/mantencion/maintenance-work"
import { countPendingReview, loadPanelQueueCounts, loadPanelWorksites, type HoyPanelData, type PanelQueueCounts } from "@/lib/services/mantencion/panel"
import { countTelematicsAlerts } from "@/lib/services/mantencion/equipment-telematics"
import { loadReporteEquipos } from "@/lib/services/mantencion/reporte-equipos"
import { formatDate, todayInChile } from "@/lib/utils"
import { hasNoEquipmentInScope, PanelEmptyState } from "@/components/mantencion/jefatura/panel/panel-empty"
import { PanelExcelButton, PanelExportRowPhone, PanelPdfLink } from "@/components/mantencion/jefatura/panel/panel-export"
import { ordersCellKind, PanelToday, type CatAlerts } from "@/components/mantencion/jefatura/panel/panel-today"
import { COMPACT_BOARD } from "@/components/dashboard/compact-board"
import { PanelTabs } from "@/components/mantencion/panel/looker/panel-tabs"
import { LookerFilterBar, LookerRegion } from "@/components/mantencion/panel/looker/filter-bar"
import { LookerNavigationProvider } from "@/components/mantencion/panel/looker/use-cross-filter"
import { filterChips } from "@/lib/services/mantencion/looker/filter-chips"
import { parseLookerFilters, resolvePanelPeriod } from "@/lib/services/mantencion/looker/filters"
import { widerPeriodAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { loadLookerOptions } from "@/lib/services/mantencion/looker/resolve"
import type { LookerFilters, LookerOptions, ResolvedCrossFilters } from "@/lib/services/mantencion/looker/types"
import { countUnassignedWorkOrders } from "@/lib/services/mantencion/work-orders/query"
import { PautasSection, WorkOrdersSection } from "./indicators-sections"
import { ReporteEquiposSection } from "./reporte-equipos-section"
import { FormsIndicatorsSection, MaintenanceWorkSection } from "./trinorma-sections"

export type SearchParams = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** Sin contexto cruzado: «Hoy» no tiene gráficos de clic que filtren la barra. */
const NO_CROSS: ResolvedCrossFilters = {}

/** Faena, equipo y período de «Hoy», ya validados contra el alcance de quien mira (o de quien exporta). */
export interface HoyScope {
  today: string
  period: IndicatorPeriod
  /** Faenas que ve el visor: activas y las inactivas con historial. */
  worksites: Array<{ id: string; name: string; isActive: boolean }>
  /** La primera faena elegida que el visor ve, o `null` = todas. */
  worksite: { id: string; name: string; isActive: boolean } | undefined
  worksiteId: string | null
  /** Equipo elegido, validado contra el alcance y la faena elegida; `null` = toda la flota. */
  equipment: PanelEquipment | null
  /** Aviso si el equipo elegido está en otra faena: no se pisa la faena elegida con la suya (UI-PAN-19). */
  equipmentElsewhereNotice: string | null
  barFilters: LookerFilters
}

/** Permisos que deciden qué secciones y consultas entran (ver `hoyFlags`). */
export interface HoyFlags {
  canViewOrders: boolean
  canViewInspections: boolean
  /** Puede cargar el papel del turno (`prevention:inspections:ingest`): el Panel enlaza a «Reportes de turno». */
  canIngestReports?: boolean
}

export function hoyFlags(session: Session): HoyFlags {
  return {
    canViewOrders: can(session, "mant:ot:view_worksite") || can(session, "mant:ot:view_all"),
    // Los reportes de turno son de Inspecciones de Prevención: sin ese permiso no se leen ni se dibujan (UI-PAN-39).
    canViewInspections: can(session, "prevention:inspections:view"),
    canIngestReports: can(session, "prevention:inspections:ingest"),
  }
}

/**
 * Resuelve el alcance de «Hoy» a partir de la URL (`desde`, `hasta`, `faena`, `equipo`). La página y el libro usan
 * esta misma función: el libro sale con lo que el Panel muestra, con el alcance de quien exporta.
 */
export async function resolveHoyScope(viewer: MantViewer, params: SearchParams, today: string = todayInChile()): Promise<HoyScope> {
  // Sin período en la URL, el del Panel: los últimos 30 días mientras el mes en curso tenga menos de 7 (crítica 2026-12-01).
  const period = resolvePanelPeriod({ desde: params.desde, hasta: params.hasta }, today)
  const worksites = await loadPanelWorksites(viewer)
  // La barra es la de las cuatro pestañas (UI-PAN-12). «Hoy» lee una sola faena y un solo equipo: la primera de la
  // lista que se ve (el Panel avisa si hay más). Sin frecuencia: «Hoy» no la usa, así que ni la barra ni los chips la muestran.
  const barFilters: LookerFilters = { ...parseLookerFilters(params, today), frequencies: [] }
  // Una faena fuera del alcance (o inventada en la URL) se ignora: se mira la siguiente elegida o todo lo visible.
  const worksite = barFilters.worksiteIds
    .map((id) => worksites.find((item) => item.id === id))
    .find((item) => item !== undefined)
  const worksiteId = worksite?.id ?? null
  // El equipo de la URL vale sólo dentro del alcance del visor. Si además trabaja hoy en OTRA faena, no se mira en la
  // elegida (no se pisa la faena con la suya): el Panel lo dice (UI-PAN-19).
  const requested = await resolvePanelEquipmentInScope(viewer, barFilters.equipmentIds[0]).catch((error: unknown) => {
    logger.error("[indicadores-mantencion] equipo elegido falló", error)
    return null
  })
  let equipment: PanelEquipment | null = null
  let equipmentElsewhereNotice: string | null = null
  if (requested) {
    if (!worksiteId || requested.currentWorksiteId === worksiteId) {
      equipment = requested
    } else {
      const elsewhere = worksites.find((item) => item.id === requested.currentWorksiteId)?.name ?? "otra faena"
      equipmentElsewhereNotice = `${requested.label} ya no está en ${worksite?.name ?? "esta faena"}: ahora trabaja en ${elsewhere}. Para verlo, elige esa faena en Faena.`
    }
  }
  return { today, period, worksites, worksite, worksiteId, equipment, equipmentElsewhereNotice, barFilters }
}

/** Nombre de una faena en el alcance: una inactiva (con historial) se rotula «(inactiva)» (UI-PAN-20). */
export function worksiteText(item: { name: string; isActive: boolean }): string {
  return item.isActive ? item.name : `${item.name} (inactiva)`
}

/** Rótulos del período, la faena y el equipo, como los dice la pantalla y el libro. */
export function hoyScopeLabels(viewer: MantViewer, scope: HoyScope): { periodo: string; faena: string; equipo: string | null; allLabel: string } {
  const allLabel = allWorksitesLabel(equipmentScope(viewer) === "all")
  return {
    periodo: `${formatDate(scope.period.from)} al ${formatDate(scope.period.to)}`,
    faena: scope.worksite ? worksiteText(scope.worksite) : scope.worksites.length === 1 ? worksiteText(scope.worksites[0]!) : allLabel,
    equipo: scope.equipment?.label ?? null,
    allLabel,
  }
}

/** Contador de consultas: cada una que falla se degrada sola y queda nombrada en el banner (o hace fallar el libro). */
export interface HoyTracker {
  degraded: string[]
  tracked: number
  track<T>(promise: Promise<T>, label: string): Promise<T | null>
}

export function createHoyTracker(): HoyTracker {
  const tracker: HoyTracker = {
    degraded: [],
    tracked: 0,
    track<T>(promise: Promise<T>, label: string): Promise<T | null> {
      tracker.tracked++
      return promise.catch((error: unknown) => {
        logger.error(`[indicadores-mantencion] ${label} falló`, error)
        tracker.degraded.push(label)
        return null
      })
    },
  }
  return tracker
}

const none = <T,>(): Promise<T | null> => Promise.resolve(null)

/**
 * Las faenas de las que cuenta «Equipos Cat»: el alcance de quien mira, acotado a la faena elegida como las demás cifras
 * de la franja. Una faena fuera de su alcance no cuenta nada (`[]`), nunca amplía lo que ve.
 */
function catAlertsScope(scope: ReturnType<typeof equipmentScope>, worksiteId: string | null): ReturnType<typeof equipmentScope> {
  if (!worksiteId) return scope
  if (scope === "all") return [worksiteId]
  return scope.includes(worksiteId) ? [worksiteId] : []
}

/** Lo que carga «Hoy»: el libro (`HoyPanelData`) y las dos cifras que sólo lee la pantalla (cifras de órdenes y cumplimiento). */
export interface HoyLoaded extends HoyPanelData {
  stats: WorkOrderPeriodStats | null
  compliance: ScheduleComplianceStats | null
}

/**
 * Carga lo que muestra «Hoy» y lo que exporta su libro, con el mismo alcance y las mismas consultas. Con un equipo
 * elegido no se piden las pautas ni los días fuera de servicio (la vista no los muestra: UI-PAN-33), y los reportes de
 * turno sólo se piden con `prevention:inspections:view` (UI-PAN-39).
 */
export async function loadHoyPanelData(viewer: MantViewer, scope: HoyScope, flags: HoyFlags, tracker: HoyTracker = createHoyTracker()): Promise<HoyLoaded> {
  const { period, today, worksiteId, equipment } = scope
  const byFleet = !equipment
  const query: MantIndicatorQuery = {
    from: period.from,
    to: period.to,
    granularity: period.granularity,
    previous: period.previous,
    // Los gráficos de evolución miran los seis meses que terminan en el período cuando éste es corto.
    chart: period.chart,
    today,
    ...(worksiteId ? { worksiteId } : {}),
    ...(equipment ? { vehicleId: equipment.id } : {}),
  }
  // Los trabajos se piden sobre la unión de la ventana del gráfico y el período (la ventana ya lo contiene).
  const workQuery = {
    from: period.chart.from < period.from ? period.chart.from : period.from,
    to: period.chart.to > period.to ? period.chart.to : period.to,
    today,
    ...(worksiteId ? { worksiteId } : {}),
    ...(equipment ? { vehicleId: equipment.id } : {}),
  }
  const periodQuery = { ...workQuery, from: period.from, to: period.to }
  const { track } = tracker
  const formsInPeriod = periodIncludesForms(period)

  const [series, stats, byStatus, ranking, pautas, records, outOfService, work, compliance, findings, reporte] = await Promise.all([
    flags.canViewOrders ? track(loadWorkOrderSeries(viewer, query), "órdenes por período") : none<Awaited<ReturnType<typeof loadWorkOrderSeries>>>(),
    flags.canViewOrders ? track(loadWorkOrderPeriodStats(viewer, query), "cifras de órdenes") : none<Awaited<ReturnType<typeof loadWorkOrderPeriodStats>>>(),
    flags.canViewOrders ? track(loadOpenWorkOrdersByStatus(viewer, query.worksiteId, query.vehicleId), "órdenes abiertas por estado") : none<Awaited<ReturnType<typeof loadOpenWorkOrdersByStatus>>>(),
    flags.canViewOrders && byFleet ? track(loadTopRepairEquipment(viewer, query), "equipos con más reparaciones") : none<Awaited<ReturnType<typeof loadTopRepairEquipment>>>(),
    byFleet ? track(loadPautaState(viewer, query.worksiteId, today, query.vehicleId), "estado de las pautas") : none<Awaited<ReturnType<typeof loadPautaState>>>(),
    byFleet ? track(loadRecordIndicators(viewer, query), "registros preventivos y correctivos") : none<Awaited<ReturnType<typeof loadRecordIndicators>>>(),
    byFleet ? track(loadOutOfService(viewer, query), "días fuera de servicio") : none<Awaited<ReturnType<typeof loadOutOfService>>>(),
    track(
      loadMaintenanceWork(viewer, workQuery).then((result) => ({
        summary: summarizeMaintenanceWork(result.rows, { from: period.from, to: period.to, chart: period.chart, today }),
        includesOrders: result.includesOrders,
        rows: result.rows,
      })),
      "trabajos de mantención",
    ),
    // Sólo cuenta pautas de formularios anteriores al corte: un período entero desde el corte no la consulta (SIM-PAN-2).
    // Los hallazgos importados sí se piden siempre: una inspección de Forms posterior al corte queda en el historial.
    formsInPeriod ? track(loadScheduleCompliance(viewer, periodQuery), "checklist de pautas de formularios") : none<Awaited<ReturnType<typeof loadScheduleCompliance>>>(),
    track(loadFindingsWithoutWork(viewer, periodQuery), "hallazgos en mal estado sin trabajo"),
    byFleet && flags.canViewInspections ? track(loadReporteEquipos(viewer, query), "reportes de equipos") : none<Awaited<ReturnType<typeof loadReporteEquipos>>>(),
  ])

  return {
    chartGranularity: period.chart.granularity,
    periodGranularity: period.granularity,
    byFleet,
    formsInPeriod,
    canViewOrders: flags.canViewOrders,
    series,
    byStatus,
    ranking,
    pautas,
    records,
    outOfService,
    work,
    findings,
    reporte,
    stats,
    compliance,
  }
}

/**
 * El Panel operativo de siempre: la franja «Hoy» (lo pendiente ahora) y los gráficos del período. Es la pestaña
 * `hoy`, la que abre el Panel sin parámetros; las tres pestañas nuevas (Planificación, Correctivo y Preventivo)
 * viven en `planificacion-tab.tsx`, `correctivo-tab.tsx` y `preventivo-tab.tsx`.
 *
 * Se devuelve el árbol directamente (no un componente) para que las pruebas del Panel sigan viendo las secciones
 * que la página monta, sin un nivel extra que las oculte.
 */
export async function renderHoyTab(session: Session, params: SearchParams) {
  const viewer = viewerFromSession(session)
  const today = todayInChile()
  const scope = await resolveHoyScope(viewer, params, today)
  const { period, worksites, worksite, worksiteId, equipment, barFilters } = scope
  const flags = hoyFlags(session)
  const labels = hoyScopeLabels(viewer, scope)
  const tracker = createHoyTracker()
  const byFleet = !equipment

  // Las mismas opciones que las otras pestañas: la barra es una sola. Si fallan, la barra queda sin opciones pero «Hoy» carga.
  const lookerOptions: LookerOptions = await loadLookerOptions(viewer).catch((error: unknown) => {
    logger.error("[indicadores-mantencion] opciones de la barra fallaron", error)
    return { worksites, equipment: [], frequencies: [] }
  })
  const worksiteNotice = barFilters.worksiteIds.length > 1 && worksite
    ? `Hoy mira una sola faena: ${worksite.name}. Para mirar otra, deja solo esa en Faena.`
    : null
  const equipmentNotice = barFilters.equipmentIds.length > 1 && equipment
    ? `Hoy mira un solo equipo: ${equipment.label}. Para mirar otro, deja solo ese en Equipo.`
    : null

  const canReview = can(session, "mant:records:review")
  const canAssign = can(session, "mant:ot:manage")
  const [loaded, unassignedOrders, pendingReview, queue, catAlerts] = await Promise.all([
    loadHoyPanelData(viewer, scope, flags, tracker),
    flags.canViewOrders && byFleet ? tracker.track(countUnassignedWorkOrders(viewer, worksiteId ?? undefined), "órdenes por asignar") : none<number>(),
    // Cuenta para todo el que entra al Panel; sólo quien revisa ve el pendiente en tono de alerta y con enlace (UI-PAN-37).
    byFleet ? tracker.track(countPendingReview(viewer, worksiteId ?? undefined), "registros por revisar") : none<number>(),
    // Lo que le toca a quien mira, con la definición del menú (cola de trabajo): la cifra de revisión y el desglose de OT.
    byFleet && (canReview || flags.canViewOrders)
      ? tracker.track(loadPanelQueueCounts(session, viewer, worksiteId ?? undefined), "tus pendientes de la cola")
      : none<PanelQueueCounts>(),
    // Aviso de VisionLink: equipos Cat con una falla grave o repetida y los que dejaron de reportar. Si la lectura falla, la franja sigue sin esa celda.
    byFleet ? tracker.track(countTelematicsAlerts(catAlertsScope(equipmentScope(viewer), worksiteId)), "equipos Cat con fallas o sin reportar") : none<CatAlerts>(),
  ])
  const { stats, compliance, series, byStatus, ranking, pautas, records, outOfService, work, findings, reporte } = loaded
  const canExport = can(session, "mant:export")
  const canManageEquipment = can(session, "mant:equipment:manage")

  // Sin equipos, sin registros, sin órdenes ni trabajos, hallazgos o reportes en el alcance: el Panel entero estaría vacío por una sola causa.
  const noEquipment = byFleet && hasNoEquipmentInScope({
    equipment: pautas?.total ?? null,
    inWorkshop: pautas?.inWorkshop ?? null,
    records: records ? records.points.reduce((sum, point) => sum + point.preventive + point.corrective, 0) : null,
    workOrders: series ? series.reduce((sum, point) => sum + point.created + point.closed + point.backlog, 0) : null,
    // Aunque no haya equipos activos, el alcance puede tener trabajos del historial, hallazgos o reportes de turno.
    work: work ? work.summary.total + work.summary.series.reduce((sum, point) => sum + point.preventiva + point.correctiva + point.predictiva + point.sin_clasificar, 0) : null,
    findings: findings ? findings.total + findings.unlinked : null,
    reports: reporte ? (reporte.hasRuns ? 1 : 0) : null,
  })

  // Igual que antes: el alcance de la sección dice «todas las faenas» en minúscula, y el título del gráfico lo mismo.
  const scopeName = worksite ? worksiteText(worksite) : worksites.length === 1 ? worksiteText(worksites[0]!) : labels.allLabel.toLowerCase()
  const scopeNote = `${labels.periodo} · ${scopeName}`
  const chartNote = `${chartWindowCaption(period.chart, (range) => `${formatDate(range.from)} al ${formatDate(range.to)}`)} · ${scopeName}`
  // Salidas de los vacíos por período (crítica 2026-12-01, R2), con la faena y el equipo de la URL. La de la ventana de
  // los gráficos sólo si el período ya pasó: si llega a hoy, un rango reciente cae en la misma ventana (mismo vacío).
  const urlParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) urlParams.append(key, item)
  }
  const widerPeriod = widerPeriodAction("/mantencion/panel", urlParams, period.requested, today)
  const widerWindow = period.to < today ? widerPeriod : null
  const common = {
    from: period.from,
    to: period.to,
    granularity: period.granularity,
    chart: period.chart,
    chartNote,
    worksiteId,
    equipmentId: equipment?.id ?? null,
    scopeNote,
    canExport,
    widerPeriod,
    widerWindow,
  }
  const trinorma = {
    ...common,
    equipment,
    baseParams: { desde: first(params.desde), hasta: first(params.hasta), faena: worksiteId ?? undefined, equipo: equipment?.id },
  }
  const degraded = tracker.degraded
  const total = tracker.tracked

  return (
    <PageContainer>
      <PageHeader
        title="Panel de mantención"
        description="Lo pendiente hoy y el avance de órdenes, pautas, disponibilidad y reportes de turno."
        breadcrumb={<Breadcrumbs items={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Panel" },
        ]} />}
        // Las exportaciones con este período y esta faena. Los filtros (faena, período y equipo) van en la barra
        // debajo de las pestañas, igual que en Planificación, Correctivo y Preventivo (UI-PAN-12).
        // En el teléfono van al final de la página (`PanelExportRowPhone`): en la cabecera empujaban las pestañas y las cifras.
        actions={canExport ? (
          <div className="hidden items-center gap-2 sm:flex">
            <PanelExcelButton from={period.from} to={period.to} faena={worksiteId} equipo={equipment?.id ?? null} />
            <PanelPdfLink from={period.from} to={period.to} faena={worksiteId} equipo={equipment?.id ?? null} />
          </div>
        ) : undefined}
      />

      {/* Sin este menú, desde «Hoy» no se llega a Planificación, Correctivo ni Preventivo sin escribir la URL. */}
      <PanelTabs active="hoy" params={params} />

      <LookerNavigationProvider>
        <div {...COMPACT_BOARD}>
          <LookerFilterBar
            filters={barFilters}
            options={lookerOptions}
            cross={NO_CROSS}
            chips={filterChips(barFilters, lookerOptions, NO_CROSS)}
            worksiteAllLabel={labels.allLabel}
          />

          {period.invalid && (
            <Callout tone="warning" className="mb-4">El rango de fechas de la dirección no es válido: el Panel muestra {earlyMonthAwareRange(today).label}.</Callout>
          )}
          {worksiteNotice && <Callout tone="info" className="mb-4">{worksiteNotice}</Callout>}
          {equipmentNotice && <Callout tone="info" className="mb-4">{equipmentNotice}</Callout>}
          {scope.equipmentElsewhereNotice && <Callout tone="warning" className="mb-4">{scope.equipmentElsewhereNotice}</Callout>}
          <DegradedDataBanner degraded={degraded} total={total} />

          <LookerRegion>
            {noEquipment ? (
              // Sin equipos ni registros en el alcance hay una sola causa y un solo aviso con su salida,
              // en vez de una franja en cero y secciones vacías. Otra faena del selector puede tener equipos.
              <PanelEmptyState canManage={canManageEquipment} />
            ) : (
              <>
                {byFleet && (
                  <PanelToday
                    unassignedOrders={unassignedOrders}
                    inWorkshop={pautas?.inWorkshop ?? null}
                    inWorkshopByOrder={pautas?.inWorkshopByOrder ?? null}
                    canAssign={canAssign}
                    queue={queue}
                    userId={session.user.id}
                    pendingReview={pendingReview}
                    canReview={canReview}
                    // Vencidas y vencidas o por vencer en 7 días, en km y horas juntas: Equipos lista los mismos equipos que cuentan.
                    overdue={pautas?.counts?.vencida ?? null}
                    dueIn7Days={pautas?.dueIn7Days ?? null}
                    catAlerts={catAlerts}
                    worksiteId={worksiteId}
                  />
                )}
                {equipment && (
                  <Callout tone="info" className="mb-4">
                    Con {equipment.label} elegido, el Panel muestra sólo lo que se mide por equipo. Para ver los registros firmados, los reportes de turno y «Hoy», quita el equipo.
                  </Callout>
                )}
                <div className="space-y-6">
                  {flags.canViewOrders && (
                    <WorkOrdersSection
                      {...common}
                      series={series}
                      stats={stats}
                      byStatus={byStatus}
                      // «Por asignar» ya es la primera cifra de la franja: el gráfico no la repite (R3).
                      unassignedInStrip={byFleet && ordersCellKind({ unassignedOrders, canAssign, queue }) === "unassigned" ? unassignedOrders : null}
                    />
                  )}
                  <MaintenanceWorkSection {...trinorma} summary={work?.summary ?? null} includesOrders={work?.includesOrders ?? flags.canViewOrders} />
                  {byFleet && <PautasSection {...common} pautas={pautas} records={records} outOfService={outOfService} ranking={ranking} showRanking={flags.canViewOrders} />}
                  <FormsIndicatorsSection {...trinorma} compliance={compliance} findings={findings} />
                  {byFleet && flags.canViewInspections && <ReporteEquiposSection {...common} data={reporte} canViewInspections={flags.canViewInspections} canIngestReports={flags.canIngestReports} />}
                </div>
              </>
            )}
          </LookerRegion>
        </div>
        {canExport && (
          <PanelExportRowPhone>
            <PanelExcelButton from={period.from} to={period.to} faena={worksiteId} equipo={equipment?.id ?? null} />
            <PanelPdfLink from={period.from} to={period.to} faena={worksiteId} equipo={equipment?.id ?? null} />
          </PanelExportRowPhone>
        )}
      </LookerNavigationProvider>
    </PageContainer>
  )
}
