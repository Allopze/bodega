import type { Session } from "next-auth"
import Link from "next/link"
import { CoverageNotice } from "@/components/charts/coverage-notice"
import { Button } from "@/components/ui/button"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { DegradedDataBanner } from "@/components/ui/degraded-data-banner"
import { EmptyState } from "@/components/ui/empty-state"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { can } from "@/lib/auth/can"
import { PERFORMANCE_FAMILY_SLUGS } from "@/lib/combustibles/control/contracts"
import { getLitersByMonthAndMedium, hasAnyLoads } from "@/lib/combustibles/control/queries/overview"
import { controlFiltersFromPeriod } from "@/lib/combustibles/control/queries/period-filters"
import { pivotMonthlyByMedium } from "@/lib/combustibles/control/view-helpers"
import { coverageNoticeText, fuelSourcesHref } from "@/lib/combustibles/coverage-notice"
import { getFuelProviderCoverageGaps } from "@/lib/combustibles/coverage-notice-data"
import { getLedgerTrend } from "@/lib/combustibles/indicators/ledger"
import { getIndicatorFigures, getLitersByEquipmentType, getLitersByWorksite } from "@/lib/combustibles/indicators/queries"
import {
  equipmentCount,
  indicatorWindows,
  ledgerChartPoints,
  ledgerCost,
  costPriceTable,
  ledgerHasCost,
  mediumTable,
  priceHeadline,
  priceSummary,
  topShare,
  windowCaption,
} from "@/lib/combustibles/indicators/view"
import { buildPanelFigures, incompleteSourceNote, variationLabel, type PanelFigure } from "@/lib/combustibles/panel/figures"
import { getFuelSourceStatuses, type FuelSourceStatus } from "@/lib/combustibles/sources-status"
import type { ResolvedFuelPeriod } from "@/lib/combustibles/period/types"
import { inPeriod } from "@/lib/combustibles/period"
import { FUEL_PATHS, fuelPerformanceHref } from "@/lib/combustibles/routes"
import { formatCLP, formatQty } from "@/lib/utils"
import { hrefInContext } from "../consumo/_components/page-links"
import { createSourceTracker } from "../consumo/_components/track-sources"
import { BlockError, ChartBlock, RankingBlock, chartSpans } from "./indicator-blocks"
import { CostPriceChart, LitersByMediumChart } from "./indicators-charts-lazy"

const CONSUMO_LITROS_TARJETAS = `${FUEL_PATHS.consumoLitros}?seccion=tarjetas`

/** «+5 %» / «−3 %» y contra qué se compara, como texto de la tira. */
function variationHint(pct: number, versus: string): string {
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : ""
  return `${sign}${formatQty(Math.abs(pct), undefined, { maximumFractionDigits: 0 })} % ${versus}`
}

/**
 * Una cifra de litros o de rendimiento desde las cifras del Panel: sin dato la celda no se pinta
 * (ni un cero, ni «—», ni una frase de ayuda: cuatro frases apiladas se leían como un párrafo y
 * escondían las cifras que sí existen). De qué falta hablar, lo dice la nota de la sección.
 * `notComparable` reemplaza la variación cuando una fuente no trae datos hasta el día que se
 * compara: la caída sería de la fuente, no de las cargas.
 */
function figureStat({ figure, key, label, detail, href, notComparable = null }: {
  figure: PanelFigure
  key: string
  label: string
  detail: string
  href: string
  notComparable?: string | null
}): SummaryStat | null {
  if (figure.value === null) return null
  return {
    key,
    label,
    href,
    value: `${figure.value} ${figure.unit}`,
    hint: notComparable ?? (figure.variation ? variationHint(figure.variation.pct, variationLabel(figure.variation)) : undefined),
    secondary: detail,
  }
}

/**
 * «Consumo»: cuánto se cargó, cuánto costó, cómo rinden camiones y maquinaria y de dónde
 * viene lo cargado. Cada consulta cae por separado: si una falla, sólo su bloque lo dice.
 *
 * Fuentes (el mismo origen que la pantalla de Consumo que cada cifra enlaza):
 * - Tira de litros y rendimiento: cargas de equipos, las del Panel (`getIndicatorFigures`).
 * - Costo y gráfico «Litros y costo»: libro del proveedor (`getLedgerTrend`), mensual.
 * - «Por medio», «por faena» y «por tipo de equipo»: cargas de equipos, como la tira.
 */
export async function ConsumoSection({ session, period, worksiteId }: { session: Session; period: ResolvedFuelPeriod; worksiteId?: string }) {
  const windows = indicatorWindows(period)
  const filters = controlFiltersFromPeriod(period, worksiteId ? { faena: worksiteId } : {})
  // Rankings por día civil de Chile, igual que la tira (que corta por día): así suman lo mismo que la cifra de litros.
  const dayFilters = { ...filters, months: [] as number[], from: period.from, to: period.to }
  const historyFilters = { ...filters, year: Number(windows.chart.from.slice(0, 4)), months: [] as number[], from: windows.chart.from, to: windows.chart.to }
  const canViewCosts = can(session, "combustibles:view") && can(session, "combustibles:view_costs")
  const canExport = can(session, "combustibles:export")
  const sourcesHref = fuelSourcesHref(session)

  const { track, degraded, total } = createSourceTracker("combustibles/panel/consumo")
  const [figuresRaw, ledger, monthly, byWorksite, byType, coverage, anyLoads, copec] = await Promise.all([
    track(getIndicatorFigures(session, period, { worksiteId }), null, "cifras del período"),
    // Sin `view_costs` el libro no se dibuja en ninguna parte: no se consulta ni entra al aviso de degradados.
    canViewCosts
      ? track(getLedgerTrend(session, { lastMonth: windows.ledgerLastMonth, months: windows.ledgerMonths, worksiteId }), null, "libro del proveedor")
      : Promise.resolve({ data: null, failed: false }),
    track(getLitersByMonthAndMedium(session, historyFilters), null, "litros por mes y medio"),
    track(getLitersByWorksite(session, dayFilters), null, "litros por faena"),
    track(getLitersByEquipmentType(session, dayFilters), null, "litros por tipo de equipo"),
    track(getFuelProviderCoverageGaps(session, windows.chart.monthKeys, { worksiteId }), { gapMonths: [], partialMonths: [] }, "cobertura del proveedor"),
    track(hasAnyLoads(session), true, "cargas en el alcance"),
    // Hasta qué día trae datos Copec: sin él, una sincronización atrasada se leía como caída de litros.
    track(getFuelSourceStatuses(session, period, { keys: ["copec"] }), [] as FuelSourceStatus[], "estado de Copec"),
  ])

  const withPeriod = (href: string, faena = worksiteId) => hrefInContext(href, period, faena)
  const figures = figuresRaw.data ? buildPanelFigures(figuresRaw.data, period) : null
  const cost = ledger.data ? ledgerCost(ledger.data, period, windows.previous) : null
  const caption = windowCaption(windows.chart, period)

  const ledgerPoints = ledger.data ? ledgerChartPoints(ledger.data, windows.chart.monthKeys) : []
  const mediumData = monthly.data ? pivotMonthlyByMedium(monthly.data) : null
  const worksiteRows = byWorksite.data ?? []
  const typeRows = byType.data ?? []

  // Sin nada que mostrar y sin consultas caídas, un solo estado vacío con la acción para llenarlo (A4).
  const nothing = !degraded.length
    && (figures?.empty ?? true)
    && !(canViewCosts && ledgerHasCost(ledgerPoints))
    && (mediumData?.points.length ?? 0) === 0
    && worksiteRows.length === 0

  const coverageInput = {
    gapMonths: coverage.data.gapMonths,
    partialMonths: coverage.data.partialMonths,
    subject: "los litros y el costo del libro de Copec",
  }
  const coverageNote = coverageNoticeText(coverageInput)
  const excel = canExport ? { permission: "combustibles:export" as const, notes: coverageNote ? [coverageNote] : [] } : undefined
  // Con costos a la vista, el Excel de «Ver datos» exige además el permiso de exportar montos.
  const excelWithCosts = excel && (!canViewCosts || can(session, "combustibles:export_sensitive")) ? excel : undefined

  const links = [
    { label: "Consumo", href: withPeriod(FUEL_PATHS.consumoLitros) },
    { label: "Cargas", href: withPeriod(FUEL_PATHS.cargas) },
  ]

  if (nothing) {
    const hasLoadsElsewhere = anyLoads.data
    return (
      <>
        <DashboardSection
          id="consumo"
          title="Consumo"
          links={links}
          charts={
            <ChartSlot span="full">
              <EmptyState
                compact
                as="p"
                title={hasLoadsElsewhere ? `Sin cargas en ${period.inLabel}` : "Todavía no hay datos de combustible para mostrar"}
                description={hasLoadsElsewhere
                  ? "No hay cargas de equipos en este período con estos filtros. Prueba con otro período o quita la faena."
                  : "Se llenan con cargas de terreno, la planilla o los reportes de tarjeta. Agrega alguna para ver litros, costo y rendimiento."}
                action={sourcesHref ? <Button asChild><Link href={withPeriod(sourcesHref)}>Ir a Fuentes de datos</Link></Button> : undefined}
              />
            </ChartSlot>
          }
        />
      </>
    )
  }

  const litersTop = topShare(worksiteRows.map((row) => ({ label: row.name, value: row.liters })))
  const typeTop = topShare(typeRows.map((row) => ({ label: row.name, value: row.liters })))
  const mediumTop = mediumData
    ? topShare(mediumData.series.map((item) => ({ label: item.label, value: mediumData.points.reduce((sum, point) => sum + Number(point[item.key] ?? 0), 0) })))
    : null
  const showWorksiteRanking = worksiteRows.length > 1
  const priceHead = priceHeadline(priceSummary(ledger.data ?? [], windows.chart.monthKeys))

  // Qué gráficos ocupan celda (con datos o con su aviso de error) y, según cuántos sean, el ancho de cada uno:
  // así no quedan filas a medias en `xl` (2 columnas) ni en `2xl` (3). El costo sólo con `view_costs`.
  const { spans: [costSpan, mediumSpan, worksiteSpan, typeSpan], columns: chartColumns } = chartSpans([
    canViewCosts && (ledger.failed || ledgerHasCost(ledgerPoints)),
    monthly.failed || (mediumData?.points.length ?? 0) > 0,
    byWorksite.failed || showWorksiteRanking,
    byType.failed || typeRows.length > 0,
  ])

  // La tira del período (máx. 4): litros, costo del libro, camiones y maquinaria. Cada una enlaza a su detalle.
  // Sin dato no hay celda: lo que falta se dice una sola vez en la nota de la sección, no cuatro veces en la tira.
  const stats: SummaryStat[] = []
  if (figures) {
    const liters = figureStat({
      figure: figures.liters,
      notComparable: figures.liters.variation ? incompleteSourceNote(copec.data[0] ?? null, period) : null,
      key: "litros",
      label: "Litros cargados",
      detail: `${equipmentCount(figures.equipmentCount)} · ${figures.liters.hint ?? period.label}`,
      // Sin cargas la cifra lleva a donde se cargan; con cargas, al detalle de litros.
      href: withPeriod(figures.liters.value === null ? FUEL_PATHS.cargas : FUEL_PATHS.consumoLitros),
    })
    if (liters) stats.push(liters)
  }
  if (canViewCosts && ledger.data && cost && cost.amount !== null) {
    stats.push({
      key: "costo",
      label: "Costo del libro de Copec",
      href: withPeriod(CONSUMO_LITROS_TARJETAS),
      value: formatCLP(cost.amount),
      hint: cost.pct !== null && windows.previous ? variationHint(cost.pct, `vs. ${windows.previous.inLabel}`) : undefined,
      secondary: period.label,
    })
  }
  if (figures) {
    const trucks = figureStat({
      figure: figures.trucks,
      key: "camiones",
      label: "Camiones · km/L",
      detail: figures.trucks.hint ?? period.label,
      href: withPeriod(fuelPerformanceHref(PERFORMANCE_FAMILY_SLUGS.camiones)),
    })
    const machinery = figureStat({
      figure: figures.machinery,
      key: "maquinaria",
      label: "Maquinaria · L/h",
      detail: figures.machinery.hint ?? period.label,
      href: withPeriod(fuelPerformanceHref(PERFORMANCE_FAMILY_SLUGS.maquinaria)),
    })
    if (trucks) stats.push(trucks)
    if (machinery) stats.push(machinery)
  }

  const noLoadsNote = figures && figures.liters.value === null ? `Todavía no hay cargas ${inPeriod(period)}: la tira y los gráficos se llenan con las cargas que lleguen.` : null
  const monthlyCostNote = canViewCosts && !period.isWholeMonths ? "El costo viene del libro de Copec, que es mensual, así que se toman los meses completos del período." : null
  const note = [noLoadsNote, monthlyCostNote].filter(Boolean).join(" ") || undefined

  return (
    <>
      <DegradedDataBanner degraded={degraded} total={total()} />
      <DashboardSection
        id="consumo"
        title="Consumo"
        links={links}
        chartColumns={chartColumns}
        note={note}
        coverage={<CoverageNotice {...coverageInput} sourcesHref={sourcesHref ? withPeriod(sourcesHref) : undefined} />}
        summary={stats.length > 0 ? <SummaryBar board numerals="sans" stats={stats} /> : undefined}
        charts={
          <>
            {costSpan === null ? null : ledger.failed ? <BlockError what="el costo por mes" span={costSpan} /> : (
              <ChartSlot span={costSpan}>
                <CostPriceChart
                  data={ledgerPoints}
                  windowLabel={caption}
                  headline={priceHead}
                  footer={(
                    <ChartDataTable
                      caption="Costo y precio por litro por mes, libro de Copec"
                      {...costPriceTable(ledgerPoints)}
                      excel={excelWithCosts}
                    />
                  )}
                />
              </ChartSlot>
            )}
            {mediumSpan === null ? null : monthly.failed || !mediumData ? <BlockError what="los litros por medio de suministro" span={mediumSpan} /> : (
              <ChartBlock
                span={mediumSpan}
                title="Litros por medio de suministro"
                description={`${caption} · cargas de equipos, terreno y planilla`}
                headline={mediumTop ? { value: `${formatQty(mediumTop.sharePct, undefined, { maximumFractionDigits: 0 })} %`, caption: `de los litros llegó por ${mediumTop.label}` } : undefined}
                table={{ caption: "Litros por mes y medio de suministro", ...mediumTable(mediumData), excel }}
              >
                <LitersByMediumChart data={mediumData} />
              </ChartBlock>
            )}
            {worksiteSpan === null ? null : byWorksite.failed ? <BlockError what="los litros por faena" span={worksiteSpan} /> : (
              <RankingBlock
                span={worksiteSpan}
                title="Litros por faena"
                description={`${period.label} · cargas de equipos · un clic abre Consumo de esa faena`}
                headline={litersTop ? { value: `${formatQty(litersTop.sharePct, undefined, { maximumFractionDigits: 0 })} %`, caption: `de los litros salió de ${litersTop.label}` } : undefined}
                ariaLabel="Litros por faena en el período"
                items={worksiteRows.map((row) => ({
                  key: row.worksiteId,
                  label: row.name,
                  value: row.liters,
                  detail: equipmentCount(row.equipment),
                  href: withPeriod(FUEL_PATHS.consumoLitros, row.worksiteId),
                }))}
                table={{
                  caption: "Litros por faena en el período",
                  headers: ["Faena", "Litros", "Equipos"],
                  rows: worksiteRows.map((row) => [row.name, formatQty(row.liters), equipmentCount(row.equipment)]),
                  excel,
                }}
              />
            )}
            {typeSpan === null ? null : byType.failed ? <BlockError what="los litros por tipo de equipo" span={typeSpan} /> : (
              <RankingBlock
                span={typeSpan}
                title="Litros por tipo de equipo"
                description={`${period.label} · cargas de equipos`}
                headline={typeTop ? { value: `${formatQty(typeTop.sharePct, undefined, { maximumFractionDigits: 0 })} %`, caption: `de los litros fueron para equipos tipo ${typeTop.label.toLowerCase()}` } : undefined}
                ariaLabel="Litros por tipo de equipo en el período"
                items={typeRows.map((row) => ({ key: row.typeId ?? "_none", label: row.name, value: row.liters, detail: equipmentCount(row.equipment) }))}
                table={{
                  caption: "Litros por tipo de equipo en el período",
                  headers: ["Tipo de equipo", "Litros", "Equipos"],
                  rows: typeRows.map((row) => [row.name, formatQty(row.liters), equipmentCount(row.equipment)]),
                  excel,
                }}
              />
            )}
          </>
        }
      />
    </>
  )
}
