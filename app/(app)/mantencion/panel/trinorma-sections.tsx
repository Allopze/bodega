import Link from "next/link"
import { BarRankingChartLazy } from "@/components/charts/bar-ranking-chart-lazy"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot } from "@/components/ui/dashboard-panel"
import { EmptyState } from "@/components/ui/empty-state"
import { WiderPeriodAction } from "@/components/mantencion/panel/looker/filter-bar"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE, formsCutoverDefinition, periodIncludesForms } from "@/lib/mantencion/forms-cutover"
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
import { SingleDatumLink } from "./indicators-sections/single-datum"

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
  // fuentes, con el mismo corte, así que su total es el «Mantenciones del período» de abajo.
  const historyHref = withParams(HISTORY_PATH, { desde: common.from, hasta: common.to, faena, equipo: common.equipment?.id })
  const links = [
    { label: "Historial de mantenciones", href: historyHref },
    ...(includesOrders ? [{ label: "Órdenes de trabajo", href: withParams("/mantencion/ot", { faena }) }] : []),
    ...(common.equipment ? [{ label: "Ficha del equipo", href: vehicleFichaHref(common.equipment.id, "mantencion") }] : []),
  ]
  // Un período entero desde el corte no habla de los formularios: ni la fuente ni la nota (SIM-PAN-2).
  const cutoverDefinition = formsCutoverDefinition(common)
  const source = cutoverDefinition === null
    ? includesOrders
      ? "órdenes de trabajo y registros de la plataforma; sin anuladas ni filas de prueba"
      : "registros de la plataforma; tu perfil no ve todas las órdenes de trabajo de su alcance"
    : includesOrders
    ? `historial de formularios (hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)}), órdenes de trabajo y registros de la plataforma (desde el ${formatDate(FORMS_CUTOVER_DATE)}); sin anuladas ni filas de prueba`
    : `historial de formularios (hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)}) y registros de la plataforma (desde el ${formatDate(FORMS_CUTOVER_DATE)}); tu perfil no ve todas las órdenes de trabajo de su alcance`
  // Qué cuenta y desde cuándo, dicho una sola vez en la sección (la nota del corte sólo si el período incluye formularios).
  const definition = [cutoverDefinition, "Las OT cuentan cuando entran a taller."].filter(Boolean).join(" ")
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
              // La sección mira también los meses de sus gráficos: un rango reciente sólo cambia algo si el período ya pasó (R2).
              description={common.widerWindow ? "Prueba con un rango más reciente." : "Tampoco en los meses anteriores que miran los gráficos. Elige otro período arriba."}
              action={common.widerWindow ? <WiderPeriodAction wider={common.widerWindow} /> : undefined}
              secondaryAction={<Link href={historyHref} className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0">Ver el historial de mantenciones</Link>}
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
      label: "Mantenciones del período",
      value: summary.total,
      // El Historial de mantenciones reproduce esta suma de las tres fuentes (PANN-4); el desglose va en el subtítulo.
      href: historyHref,
      secondary: workSourceBreakdown(summary, includesOrders),
    },
    {
      key: "trabajos-correctivas",
      label: "Correctivas",
      // Una cuenta, no un %: el % de correctivas sobre los trabajos clasificados ya es el titular de «Trabajos de
      // mantención por tipo», con la misma base (crítica 2026-12-01, R6: la misma pregunta con dos cifras en la sección).
      // La cuenta es la del período y su lista la del Historial con `tipo=correctiva` (UI-PAN-9).
      value: byType.correctiva === 0 ? "Ninguna" : byType.correctiva,
      valueKind: byType.correctiva === 0 ? "text" : "number",
      href: withParams(HISTORY_PATH, { desde: common.from, hasta: common.to, faena, equipo: common.equipment?.id, tipo: "correctiva" }),
      secondary: summary.classified === 0
        ? `Ningún trabajo clasificado por tipo · ${formatQty(byType.sin_clasificar)} sin clasificar`
        // Corto a propósito («15 de 17 · 6 sin clasificar»): en escritorio un secundario largo se oculta y la `n` se perdía.
        : `de ${formatQty(summary.classified)}${byType.sin_clasificar > 0 ? ` · ${formatQty(byType.sin_clasificar)} sin clasificar` : " clasificados"}`,
    },
    {
      key: "trabajos-dias-taller",
      // «Por trabajo»: suma lo que duró cada trabajo con fecha de ingreso y de salida, así que dos trabajos del mismo equipo el
      // mismo día cuentan dos veces. «Días fuera de servicio, por equipo» (Pautas y disponibilidad) cuenta cada equipo una vez
      // por día según su estado: son dos medidas, no dos veces la misma (crítica 2026-12-01, tercera tanda, R3).
      label: "Días en taller, por trabajo",
      // Acotados al período (UI-PAN-8): los días que caen dentro de él.
      value: summary.workshopDaysInPeriod === null ? "Sin dato" : formatDays(summary.workshopDaysInPeriod),
      valueKind: summary.workshopDaysInPeriod === null ? "text" : "number",
      secondary: summary.workshopDaysInPeriod === null
        ? "Ningún trabajo del período trae fecha de ingreso y de salida"
        : `Suma de lo que duró cada trabajo en taller, dentro del período · ${plural(workshopDays.withData, "trabajo con fechas", "trabajos con fechas")} · ${formatQty(workshopDays.withoutData)} sin ellas${workshopDays.inWorkshop > 0 ? ` · ${formatQty(workshopDays.inWorkshop)} en taller hoy` : ""}`,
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
  // Sin enlace a la faena ya elegida: llevaría a la misma pantalla.
  const siteHref = (site: { worksiteId: string | null }) => (site.worksiteId && site.worksiteId !== common.worksiteId ? panelHref(common, { faena: site.worksiteId, equipo: null }) : undefined)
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
                      {daysByWorksite.length === 1
                        ? `días en taller en ${topDays.name}, la única faena con días registrados`
                        : daysByWorksite.filter((site) => site.workshopDays === topDays.workshopDays).length === 1
                        ? `días en taller en ${topDays.name}, la faena con más`
                        : `días en taller en cada una de las ${plural(daysByWorksite.filter((site) => site.workshopDays === topDays.workshopDays).length, "faena", "faenas")} con más`}
                      ; sólo cuentan los trabajos con fecha de ingreso y de salida
                    </ChartHeadlineCaption>
                  </>
                }
              >
                {/* Una sola faena: la cifra ya está en el titular, sin barra aislada (R3). */}
                {daysByWorksite.length === 1 ? (
                  <SingleDatumLink href={siteHref(daysByWorksite[0]!)}>Ver sólo {daysByWorksite[0]!.name}</SingleDatumLink>
                ) : (
                <BarRankingChartLazy rowHeight={44}
                  ariaLabel="Días en taller por faena"
                  unit=" días"
                  order="desc"
                  limit={10}
                  digits={1}
                  items={daysByWorksite.map((site) => ({ key: site.key, label: site.name, value: site.workshopDays, href: siteHref(site) }))}
                />
                )}
                <ChartDataTable
                  caption="Días en taller por faena"
                  headers={["Faena", "Días en taller", "Mantenciones"]}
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
                      {hoursByWorksite.length === 1
                        ? `horas hombre en ${topHours.name}, la única faena con horas informadas`
                        : topHoursTies === 1
                        ? `horas hombre en ${topHours.name}, la faena con más`
                        : `horas hombre en cada una de las ${plural(topHoursTies, "faena", "faenas")} con más`}
                      ; los trabajos sin horas no suman
                    </ChartHeadlineCaption>
                  </>
                }
              >
                {hoursByWorksite.length === 1 ? (
                  <SingleDatumLink href={siteHref(hoursByWorksite[0]!)}>Ver sólo {hoursByWorksite[0]!.name}</SingleDatumLink>
                ) : (
                <BarRankingChartLazy rowHeight={44}
                  ariaLabel="Horas hombre por faena"
                  unit=" h"
                  order="desc"
                  limit={10}
                  digits={1}
                  items={hoursByWorksite.map((site) => ({ key: site.key, label: site.name, value: site.laborHours, href: siteHref(site) }))}
                />
                )}
                <ChartDataTable
                  caption="Horas hombre por faena"
                  headers={["Faena", "Horas hombre", "Mantenciones"]}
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
                      {corrective.length === 1
                        ? `correctivas en ${corrective[0]!.label}, el único equipo con 2 o más`
                        : corrective.filter((row) => row.count === corrective[0]!.count).length === 1
                        ? `correctivas en ${corrective[0]!.label}, el equipo con más`
                        : `equipos empatan con ${formatQty(corrective[0]!.count)} correctivas`}
                    </ChartHeadlineCaption>
                  </>
                }
              >
                {corrective.length === 1 ? (
                  <SingleDatumLink href={corrective[0]!.vehicleId === common.equipment?.id ? undefined : panelHref(common, { equipo: corrective[0]!.vehicleId })}>Ver sólo {corrective[0]!.label}</SingleDatumLink>
                ) : (
                <BarRankingChartLazy rowHeight={44}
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
                )}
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
  // Un período entero desde el corte no tiene pautas de formularios que contar: el cargador ni se consulta (`compliance`
  // llega en `null`) y el «Sin dato» no se dibuja. Si además no hay hallazgos importados, la sección entera sobra (SIM-PAN-2).
  const formsPeriod = periodIncludesForms(common)
  if (!formsPeriod && findings && findings.total === 0) return null

  if (!formsPeriod) {
    // Sólo los hallazgos importados: no hay checklist de pauta que mostrar.
  } else if (compliance) {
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

  // Sin una cifra que decir (pocas pautas o ninguna, ningún hallazgo sin trabajo) y sin gráfico, la sección entera era un
  // bloque de «Datos insuficientes» y «Ninguno»: se reduce a una línea que dice por qué (crítica 2026-12-01, tercera tanda, R3).
  // Una consulta que falló no cuenta como vacía: ahí se queda «No se pudo calcular».
  // Un hallazgo todavía dentro del plazo o sin equipo vinculado es algo que mirar: ahí la sección se queda.
  if (formsPeriod && compliance && findings && rows.length === 0 && findings.withoutWork === 0 && findings.inWindow === 0 && findings.unlinked === 0
    && (compliance.averagePercent === null || !enoughSample(compliance.withCompliance))) {
    const checks = compliance.averagePercent === null
      ? "sin pautas importadas de formularios en el período"
      : `sólo ${plural(compliance.withCompliance, "pauta importada", "pautas importadas")}, pocas para un promedio`
    const until = compliance.countedUntil ? ` (los formularios cuentan hasta el ${formatDate(compliance.countedUntil)})` : ""
    const noFindings = findings.total === 0
      ? "ningún hallazgo «mal estado» en el período"
      : findings.total === 1
      ? "el hallazgo «mal estado» del período tiene trabajo"
      : `los ${plural(findings.total, "hallazgo", "hallazgos")} «mal estado» del período tienen trabajo`
    return (
      <p id="pautas-hallazgos-formularios" className="text-sm text-[var(--color-text-muted)]">
        Pautas y hallazgos de formularios: {checks}{until}; {noFindings}.
      </p>
    )
  }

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
                {rows.length === 1 ? (
                  <SingleDatumLink href={rows[0]!.vehicleId === common.equipment?.id ? undefined : panelHref(common, { equipo: rows[0]!.vehicleId })}>Ver sólo {rows[0]!.label}</SingleDatumLink>
                ) : (
                <BarRankingChartLazy rowHeight={44}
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
                )}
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
