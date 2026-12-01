import Link from "next/link"
import { BarRankingChartLazy } from "@/components/charts/bar-ranking-chart-lazy"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { EmptyState } from "@/components/ui/empty-state"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { plural } from "@/lib/mantencion/format"
import {
  type FindingsWithoutWork,
  type MaintenanceWorkSummary,
  type PanelEquipment,
  type ScheduleComplianceStats,
} from "@/lib/services/mantencion/maintenance-work"
import { formatDate, formatPercent, formatQty } from "@/lib/utils"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { enoughSample, excelFor, INSUFFICIENT_DATA, spansFor, withParams, type Common } from "./indicators-sections"
import { WorkTypeChart } from "./indicators-charts-lazy"

/**
 * Las dos secciones que reemplazan al Looker (Trinorma, R5): «Trabajos de mantención» (historial de
 * formularios hasta el corte, órdenes de trabajo que entraron a taller y registros de la plataforma desde el
 * corte) y «Pautas y hallazgos de formularios». Reciben los datos ya cargados; un
 * bloque cuya consulta falló llega como `null` y no se pinta (la página avisa arriba), nunca como un cero.
 *
 * Reglas de honestidad:
 * - La fuente va rotulada en cada gráfico: aquí se mezcla historial importado con datos nativos.
 * - Los trabajos «sin clasificar» se cuentan aparte; no entran en el % de correctivas.
 * - Sin pauta definida es un estado con su propia cifra: nunca un cero ni un «al día».
 */

export interface TrinormaCommon extends Common {
  /** Parámetros de la URL que se conservan al navegar dentro del Panel (`desde`, `hasta`, `faena`, `equipo`). */
  baseParams: Record<string, string | undefined>
  /** Equipo elegido en el filtro `?equipo=`, o `null`. */
  equipment: PanelEquipment | null
}

const PANEL = "/mantencion/panel"

/** Enlace al Panel con otra faena/equipo, conservando el período. */
function panelHref(common: TrinormaCommon, overrides: Record<string, string | null | undefined>): string {
  const merged: Record<string, string | null | undefined> = { ...common.baseParams, ...overrides }
  return withParams(PANEL, merged)
}

// ── Trabajos de mantención ─────────────────────────────────────────────────

const HISTORY_PATH = "/mantencion/registros/historicos"

const formatDays = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

/** «7 del historial · 3 de OT · 2 registros», sin las fuentes en 0 y sin las OT para quien no las ve. */
function workSourceBreakdown(summary: MaintenanceWorkSummary, includesOrders: boolean): string {
  const { historial, ot, registro } = summary.bySource
  const parts = [
    historial > 0 ? `${formatQty(historial)} del historial` : null,
    includesOrders && ot > 0 ? `${formatQty(ot)} de OT` : null,
    registro > 0 ? `${plural(registro, "registro", "registros")}` : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(" · ") : "Ninguno en el período"
}

export function MaintenanceWorkSection({
  summary,
  includesOrders,
  ...common
}: TrinormaCommon & {
  summary: MaintenanceWorkSummary | null
  /** `false` = quien mira no ve órdenes de trabajo: las cifras son sólo del historial y la sección lo dice. */
  includesOrders: boolean
}) {
  const faena = common.worksiteId ?? undefined
  // El Historial de mantenciones recibe el período, la faena y el equipo de la sección: es la misma suma de las tres
  // fuentes, con el mismo corte, así que su total es el «Trabajos del período» de abajo.
  const historyHref = withParams(HISTORY_PATH, { desde: common.from, hasta: common.to, faena, equipo: common.equipment?.id })
  const links = [
    { label: "Historial de mantenciones", href: historyHref },
    ...(includesOrders ? [{ label: "Órdenes de trabajo", href: withParams("/mantencion/ot", { faena }) }] : []),
    ...(common.equipment ? [{ label: "Ficha del equipo", href: vehicleFichaHref(common.equipment.id, "mantencion") }] : []),
  ]
  const cutover = formatDate(FORMS_CUTOVER_DATE)
  const source = includesOrders
    ? `historial de formularios (hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)}), órdenes de trabajo y registros de la plataforma (desde el ${cutover}); sin anuladas ni filas de prueba`
    : `historial de formularios (hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)}) y registros de la plataforma (desde el ${cutover}); tu perfil no ve todas las órdenes de trabajo de su alcance`
  // Qué cuenta y desde cuándo, dicho una sola vez en la sección.
  const definition = `Hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)} cuentan los formularios; desde el ${cutover}, los registros firmados en la plataforma. Las OT cuentan cuando entran a taller.`
  const note = common.equipment ? `${common.scopeNote} · ${common.equipment.label}` : common.scopeNote

  if (!summary) return null

  const seriesTotal = summary.series.reduce((sum, point) => sum + point.preventiva + point.correctiva + point.predictiva + point.sin_clasificar, 0)
  if (summary.total === 0 && seriesTotal === 0) {
    return (
      <DashboardSection
        id="trabajos-mantencion"
        title="Trabajos de mantención"
        links={links}
        note={definition}
        charts={
          <ChartSlot span="full">
            <EmptyState
              compact
              title="No hay trabajos de mantención en este período"
              description="Prueba con otro período."
              action={<Link href={historyHref} className="text-xs font-semibold text-[var(--color-primary-ink)] hover:underline">Ver el historial de mantenciones</Link>}
            />
          </ChartSlot>
        }
      />
    )
  }

  const { byType, workshopDays, laborHours } = summary
  const stats: SummaryStat[] = [
    {
      key: "trabajos-total",
      label: "Trabajos del período",
      value: summary.total,
      // El Historial de mantenciones reproduce esta suma de las tres fuentes (PANN-4); el desglose va en el subtítulo.
      href: historyHref,
      secondary: workSourceBreakdown(summary, includesOrders),
    },
    {
      key: "trabajos-correctivas",
      label: "Correctivas",
      // Con pocos trabajos clasificados el porcentaje no se publica (DESIGN.md: una tasa nunca va sin su `n`).
      value: summary.correctivePercent === null ? "Sin dato" : enoughSample(summary.classified) ? formatPercent(summary.correctivePercent, 0) : INSUFFICIENT_DATA,
      valueKind: summary.correctivePercent === null || !enoughSample(summary.classified) ? "text" : "number",
      // Las correctivas del período, en el Historial (UI-PAN-9): la cifra lleva a su lista.
      href: withParams(HISTORY_PATH, { desde: common.from, hasta: common.to, faena, equipo: common.equipment?.id, tipo: "correctiva" }),
      // Corto a propósito: la `n` («61 de 66») queda junto a la cifra también en escritorio, donde un texto largo se oculta.
      secondary: summary.correctivePercent === null
        ? `Ningún trabajo clasificado por tipo · ${formatQty(byType.sin_clasificar)} sin clasificar`
        : `${formatQty(byType.correctiva)} de ${formatQty(summary.classified)}${byType.sin_clasificar > 0 ? ` · ${formatQty(byType.sin_clasificar)} sin clasificar` : ""}`,
    },
    {
      key: "trabajos-dias-taller",
      label: "Días en taller",
      // Acotados al período (UI-PAN-8): los días que caen dentro de él, como «Días fuera de servicio» junto a esta cifra.
      value: summary.workshopDaysInPeriod === null ? "Sin dato" : formatDays(summary.workshopDaysInPeriod),
      valueKind: summary.workshopDaysInPeriod === null ? "text" : "number",
      secondary: summary.workshopDaysInPeriod === null
        ? "Ningún trabajo del período trae fecha de ingreso y de salida"
        : `Dentro del período · ${plural(workshopDays.withData, "trabajo con fechas", "trabajos con fechas")} · ${formatQty(workshopDays.withoutData)} sin ellas${workshopDays.inWorkshop > 0 ? ` · ${formatQty(workshopDays.inWorkshop)} en taller hoy` : ""}`,
      href: historyHref,
    },
    {
      key: "trabajos-horas",
      label: "Horas hombre",
      value: laborHours.withData === 0 ? "Sin dato" : formatDays(laborHours.total),
      valueKind: laborHours.withData === 0 ? "text" : "number",
      href: historyHref,
      secondary: laborHours.withData === 0
        ? "Ningún trabajo informa horas"
        : `${plural(laborHours.withData, "trabajo con horas", "trabajos con horas")} · ${formatQty(laborHours.withoutData)} sin ellas`,
    },
  ]

  // La fuente va a las notas de «Ver datos» (Metadatos del Excel) de las tres tablas, no a la descripción (UI-HIS-9).
  const excel = excelFor(common, `${note} · Fuente: ${source}`)
  const chartExcel = excelFor(common, `${common.chartNote}${common.equipment ? ` · ${common.equipment.label}` : ""}`)

  // Por faena (sólo con varias a la vista y sin un equipo elegido: con uno, la faena es una sola).
  const showSites = !common.equipment && summary.byWorksite.length > 0
  const daysByWorksite = showSites ? summary.byWorksite.filter((site) => site.workshopDays > 0) : []
  // El total de días ya está en la tira: el titular del gráfico dice otra cosa, la faena que más acumula (PANN-18).
  const topDays = daysByWorksite.reduce((top, site) => (site.workshopDays > top.workshopDays ? site : top), daysByWorksite[0] ?? { name: "", workshopDays: 0 })
  const hoursByWorksite = showSites ? summary.byWorksite.filter((site) => site.laborHours > 0) : []
  // Igual que los días: el total de horas ya está en la tira; el titular dice la faena que más horas suma.
  const topHours = hoursByWorksite.reduce((top, site) => (site.laborHours > top.laborHours ? site : top), hoursByWorksite[0] ?? { name: "", laborHours: 0 })
  const topHoursTies = hoursByWorksite.filter((site) => site.laborHours === topHours.laborHours).length
  const siteHref = (site: { worksiteId: string | null }) => (site.worksiteId ? panelHref(common, { faena: site.worksiteId, equipo: null }) : undefined)
  const corrective = summary.topCorrective
  const { spans, columns: chartColumns } = spansFor([
    { id: "type", visible: seriesTotal > 0 },
    { id: "days", visible: daysByWorksite.length > 0 },
    { id: "hours", visible: hoursByWorksite.length > 0 },
    { id: "equipment", visible: corrective.length > 0 },
  ])

  return (
    <DashboardSection
      chartColumns={chartColumns}
      id="trabajos-mantencion"
      title="Trabajos de mantención"
      links={links}
      note={definition}
      summary={<SummaryBar board numerals="sans" stats={stats} />}
      charts={
        <>
          <ChartSlot span={spans.type}>
            <WorkTypeChart
              data={summary.series}
              granularity={common.chart.granularity}
              scopeNote={`${common.chartNote}${common.equipment ? ` · ${common.equipment.label}` : ""}`}
              excel={chartExcel}
              source={source}
            />
          </ChartSlot>
          {daysByWorksite.length > 0 && (
            <ChartSlot span={spans.days}>
              <ChartFrame
                title="Días en taller por faena"
                description={note}
                headline={
                  <>
                    <ChartHeadlineValue>{formatDays(topDays.workshopDays)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>
                      {daysByWorksite.filter((site) => site.workshopDays === topDays.workshopDays).length === 1
                        ? `días en taller en ${topDays.name}, la faena con más`
                        : `días en taller en cada una de las ${plural(daysByWorksite.filter((site) => site.workshopDays === topDays.workshopDays).length, "faena", "faenas")} con más`}
                      ; sólo cuentan los trabajos con fecha de ingreso y de salida
                    </ChartHeadlineCaption>
                  </>
                }
              >
                <BarRankingChartLazy
                  ariaLabel="Días en taller por faena"
                  unit=" días"
                  order="desc"
                  limit={10}
                  digits={1}
                  items={daysByWorksite.map((site) => ({ key: site.key, label: site.name, value: site.workshopDays, href: siteHref(site) }))}
                />
                <ChartDataTable
                  caption="Días en taller por faena"
                  headers={["Faena", "Días en taller", "Trabajos"]}
                  rows={daysByWorksite.map((site) => [site.name, formatDays(site.workshopDays), site.count])}
                  excel={excel}
                />
              </ChartFrame>
            </ChartSlot>
          )}
          {hoursByWorksite.length > 0 && (
            <ChartSlot span={spans.hours}>
              <ChartFrame
                title="Horas hombre por faena"
                description={note}
                headline={
                  <>
                    <ChartHeadlineValue>{formatDays(topHours.laborHours)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>
                      {topHoursTies === 1
                        ? `horas hombre en ${topHours.name}, la faena con más`
                        : `horas hombre en cada una de las ${plural(topHoursTies, "faena", "faenas")} con más`}
                      ; los trabajos sin horas no suman
                    </ChartHeadlineCaption>
                  </>
                }
              >
                <BarRankingChartLazy
                  ariaLabel="Horas hombre por faena"
                  unit=" h"
                  order="desc"
                  limit={10}
                  digits={1}
                  items={hoursByWorksite.map((site) => ({ key: site.key, label: site.name, value: site.laborHours, href: siteHref(site) }))}
                />
                <ChartDataTable
                  caption="Horas hombre por faena"
                  headers={["Faena", "Horas hombre", "Trabajos"]}
                  rows={hoursByWorksite.map((site) => [site.name, formatDays(site.laborHours), site.count])}
                  excel={excel}
                />
              </ChartFrame>
            </ChartSlot>
          )}
          {corrective.length > 0 && (
            <ChartSlot span={spans.equipment}>
              <ChartFrame
                title="Equipos con más correctivas"
                description={`${note}; sólo equipos con 2 o más`}
                headline={
                  <>
                    <ChartHeadlineValue>{formatQty(corrective[0]!.count)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>
                      {corrective.filter((row) => row.count === corrective[0]!.count).length === 1
                        ? `correctivas en ${corrective[0]!.label}, el equipo con más`
                        : `equipos empatan con ${formatQty(corrective[0]!.count)} correctivas`}
                    </ChartHeadlineCaption>
                  </>
                }
              >
                <BarRankingChartLazy
                  ariaLabel="Equipos con más trabajos correctivos"
                  unit=" correctivas"
                  order="desc"
                  limit={8}
                  items={corrective.map((row) => ({
                    key: row.vehicleId,
                    label: row.label,
                    value: row.count,
                    // Chome → faena → equipo: el equipo acota el Panel; desde ahí se llega a su ficha.
                    href: panelHref(common, { equipo: row.vehicleId }),
                  }))}
                />
                <ChartDataTable
                  caption="Equipos con más correctivas"
                  headers={["Equipo", "Correctivas"]}
                  rows={corrective.map((row) => [row.label, row.count])}
                  excel={excel}
                />
              </ChartFrame>
            </ChartSlot>
          )}
        </>
      }
    />
  )
}

// ── Pautas y hallazgos de formularios (R5) ─────────────────────────────────

export function FormsIndicatorsSection({
  compliance,
  findings,
  ...common
}: TrinormaCommon & {
  compliance: ScheduleComplianceStats | null
  findings: FindingsWithoutWork | null
}) {
  const faena = common.worksiteId ?? undefined
  const note = common.equipment ? `${common.scopeNote} · ${common.equipment.label}` : common.scopeNote
  const links = [
    { label: "Equipos", href: withParams("/mantencion/equipos", { faena }) },
    ...(common.equipment ? [{ label: "Ficha del equipo", href: vehicleFichaHref(common.equipment.id, "mantencion") }] : []),
  ]
  const stats: SummaryStat[] = []

  if (compliance) {
    // Desde el corte del 01-12 los formularios ya no cuentan: la cifra se rotula «sólo formularios, hasta el …» (UI-PAN-21).
    const untilText = compliance.countedUntil ? `Sólo formularios, hasta el ${formatDate(compliance.countedUntil)}` : null
    stats.push({
      key: "checklist-pauta",
      label: "Checklist de pauta (formularios)",
      value: compliance.averagePercent === null ? "Sin dato" : enoughSample(compliance.withCompliance) ? formatPercent(compliance.averagePercent, 0) : INSUFFICIENT_DATA,
      valueKind: compliance.averagePercent === null || !enoughSample(compliance.withCompliance) ? "text" : "number",
      secondary: compliance.averagePercent === null
        ? [untilText, "Sin pautas importadas de formularios en el período"].filter(Boolean).join(" · ")
        : [untilText, `Promedio de ${plural(compliance.withCompliance, "pauta importada", "pautas importadas")} · no es el semáforo de la plataforma`].filter(Boolean).join(" · "),
      // Las pautas de formularios, en el Historial en su vista propia.
      href: withParams(HISTORY_PATH, { view: "formularios", desde: common.from, hasta: common.to, faena }),
    })
  } else {
    stats.push({ key: "checklist-pauta", label: "Checklist de pauta (formularios)", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular" })
  }

  if (findings) {
    const extras = [
      findings.inWindow > 0 ? `${formatQty(findings.inWindow)} aún dentro del plazo` : null,
      findings.unlinked > 0 ? `${formatQty(findings.unlinked)} sin equipo vinculado` : null,
    ].filter((part): part is string => part !== null)
    stats.push({
      key: "hallazgos-sin-trabajo",
      label: "Hallazgos «mal estado» sin trabajo",
      value: findings.withoutWork === 0 ? "Ninguno" : findings.withoutWork,
      valueKind: findings.withoutWork === 0 ? "text" : "number",
      secondary: `de ${plural(findings.total, "hallazgo", "hallazgos")} del período; sin trabajo ni OT registrados en ${plural(findings.days, "día", "días")}${extras.length ? ` · ${extras.join(" · ")}` : ""}`,
      tone: "signal",
      // Los equipos sin trabajo: desde Equipos se abre la ficha de cada uno para programarlo (UI-PAN-9).
      href: withParams("/mantencion/equipos", { faena }),
    })
  } else {
    stats.push({ key: "hallazgos-sin-trabajo", label: "Hallazgos «mal estado» sin trabajo", value: "Sin dato", valueKind: "text", secondary: "No se pudo calcular" })
  }

  const rows = findings?.byEquipment ?? []
  const excel = excelFor(common, `${note} · Fuente: inspecciones importadas de formularios y trabajos del equipo (historial y OT)`)
  const { spans, columns: chartColumns } = spansFor([{ id: "findings", visible: rows.length > 0 }])

  return (
    <DashboardSection
      chartColumns={chartColumns}
      id="pautas-hallazgos-formularios"
      title="Pautas y hallazgos de formularios"
      links={links}
      summary={<SummaryBar board numerals="sans" stats={stats} />}
      charts={
        <>
          {findings && rows.length > 0 && (
            <ChartSlot span={spans.findings}>
              <ChartFrame
                title="Hallazgos «mal estado» sin trabajo, por equipo"
                description={note}
                headline={
                  <>
                    <ChartHeadlineValue>{formatQty(findings.withoutWork)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>
                      hallazgos en {plural(rows.length, "equipo", "equipos")} sin trabajo ni OT registrados en los {formatQty(findings.days)} días siguientes
                    </ChartHeadlineCaption>
                  </>
                }
              >
                <BarRankingChartLazy
                  ariaLabel="Hallazgos en mal estado sin trabajo por equipo"
                  unit=" hallazgos"
                  order="desc"
                  limit={8}
                  items={rows.map((row) => ({
                    key: row.vehicleId,
                    label: row.label,
                    value: row.count,
                    detail: row.items.slice(0, 3).join(" · "),
                    href: panelHref(common, { equipo: row.vehicleId }),
                  }))}
                />
                <ChartDataTable
                  caption="Hallazgos «mal estado» sin trabajo, por equipo"
                  headers={["Equipo", "Faena", "Hallazgos", "Desde", "Ítems"]}
                  rows={rows.map((row) => [row.label, row.worksiteName ?? "Sin faena", row.count, formatDate(row.firstFoundOn), row.items.join("; ")])}
                  excel={excel}
                />
              </ChartFrame>
            </ChartSlot>
          )}
        </>
      }
    />
  )
}
