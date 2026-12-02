import { BarRankingChart } from "@/components/charts/bar-ranking-chart"
import { ChartDataTable } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { DenseChart } from "@/components/charts/dense-chart"
import { HoursRecordsComboChartLazy } from "@/components/charts/hours-records-combo-chart-lazy"
import { MonthlyWorkChartLazy } from "@/components/charts/monthly-work-chart-lazy"
import { DashboardSection } from "@/components/dashboard/dashboard-section"
import { ChartSlot, PanelBlock } from "@/components/ui/dashboard-panel"
import { SummaryBar, type SummaryStat } from "@/components/ui/summary-bar"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { plural } from "@/lib/mantencion/format"
import { conductorAction, equipmentAction, type CrossFilterAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { CorrectivePage, CorrectiveStats, DriverRow, EquipmentSeriesRow, MonthlyCount } from "@/lib/services/mantencion/looker/types"
import { formatDate, formatQty } from "@/lib/utils"
import { BlockFailed, PeriodEmptyActions, type WiderPeriod } from "./filter-bar"
import { CorrectiveWorkTable } from "./corrective-table"

/**
 * UI-PAN-2: los registros firmados en la plataforma cuentan desde el corte; antes, los formularios importados. Se dice
 * sólo si la pestaña muestra datos de AMBOS lados del corte (el período empieza antes del último día de formularios y
 * termina después del corte). Un período todo de un lado no lo necesita, y el aviso no se repite en cada pestaña.
 */
export function formsCutoverNote(period: { from: string; to: string }): string | null {
  if (period.from > FORMS_LAST_COUNTED_DATE || period.to < FORMS_CUTOVER_DATE) return null
  return `Hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)} cuentan los formularios importados; desde el ${formatDate(FORMS_CUTOVER_DATE)}, los registros firmados en la plataforma. Un registro firmado antes de esa fecha se ve en Registros, no aquí.`
}

/**
 * Cifras de la tira (`SummaryBar board`: un `secondary` de más de 28 caracteres pasa al `title`). «Sin foto» va en naranja (`signal`): es respaldo pendiente de subir, no una falla crítica. Ninguna
 * cifra enlaza todavía: el total no tiene verificado que el Historial cuente lo mismo (UI-PAN-9, pendiente).
 */
export function correctiveStatBar(stats: CorrectiveStats, controlled: number): SummaryStat[] {
  const photoShare = stats.photoEligible > 0 ? Math.round((stats.withoutPhoto * 100) / stats.photoEligible) : null
  return [
    {
      key: "total",
      label: "Trabajos correctivos",
      value: stats.total,
      secondary: "OT con ingreso a taller y correctivas",
    },
    {
      key: "hours",
      label: "Horas hombre",
      value: formatQty(stats.hours, undefined, { maximumFractionDigits: 1 }),
      secondary: "Las que declara cada trabajo",
    },
    {
      key: "equipment",
      label: "Equipos con correctivo",
      value: stats.equipment,
      secondary: `de ${controlled} ${controlled === 1 ? "activo controlado" : "activos controlados"}`,
    },
    {
      key: "withoutPhoto",
      label: "Sin foto de respaldo",
      value: stats.withoutPhoto,
      tone: "signal",
      secondary: photoShare === null
        ? "Sin OT ni registros de la plataforma"
        : `${photoShare} % de las OT y registros`,
    },
  ]
}

/**
 * Pestaña Correctivo, en una sola columna: la tira de cifras, ¿dónde se concentra el trabajo? (equipos, conductores y
 * meses) y la tabla de trabajos. Cada sección es un `h2` con su pregunta (el de la primera, sólo para lectores de
 * pantalla: la pestaña ya hace esa pregunta) y UN panel de celdas. El clic en un equipo,
 * un conductor o un mes filtra el resto de la pestaña; cada bloque ignora la dimensión que él mismo emite (el
 * cargador lo decide, ver `corrective-tab-data.ts`), así sus propias barras siguen todas a la vista.
 */
export function CorrectivePanel({
  stats,
  controlled,
  series,
  drivers,
  monthly,
  page,
  unit,
  period,
  hrefForPage,
  selected,
  actionHref,
  clearHref,
  widerPeriod,
  retryHref,
}: {
  /** Cada bloque es `null` si no cargó: su celda dice cuál y «Intentar de nuevo» (UI-PAN-22). */
  stats: CorrectiveStats | null
  /** Equipos de esta unidad dentro del alcance de los filtros: el «de N controlados». */
  controlled: number
  series: EquipmentSeriesRow[] | null
  drivers: DriverRow[] | null
  monthly: MonthlyCount[] | null
  page: CorrectivePage | null
  unit: "km" | "h"
  period: { from: string; to: string }
  hrefForPage: (page: number) => string
  selected: { workId: string | null; driverKey: string | null; equipmentId: string | null; monthKey: string | null }
  /** Href de un clic del ranking: lo arma el servidor con los parámetros de la URL (los rankings son cliente). */
  actionHref: (action: CrossFilterAction) => string
  /** Quitar los filtros de la barra: el CTA de los estados vacíos (UI-PAN-31). */
  clearHref?: string
  /** Un rango más amplio para los vacíos por período («Ver últimos 30 días»); `null` si el período ya es largo. */
  widerPeriod?: WiderPeriod | null
  /** A dónde vuelve «Intentar de nuevo» de un bloque que no cargó (UI-PAN-22). */
  retryHref?: string
}) {
  const hasMonthly = monthly?.some((month) => month.count > 0) ?? false
  // Un vacío por período ofrece el rango más amplio y, si hay filtros, borrarlos (crítica 2026-12-01, R2).
  const clearAction = <PeriodEmptyActions wider={widerPeriod} clearHref={clearHref} />
  // Un gráfico con un solo dato no dibuja un eje con una barra aislada: dice la cifra en una línea (R3).
  const singleEquipment = series?.length === 1 ? series[0]! : null
  const singleDriver = drivers?.length === 1 ? drivers[0]! : null
  const singleMonth = monthly?.length === 1 && hasMonthly ? monthly[0]! : null
  const hoursText = (hours: number) => `${formatQty(hours, undefined, { maximumFractionDigits: 1 })} h`
  const cutover = formsCutoverNote(period)
  const seriesRows = (series ?? []).map((row) => [row.label, formatQty(row.hours, undefined, { maximumFractionDigits: 1 }), String(row.records)])
  const monthlyRows = (monthly ?? []).map((month) => [month.label, String(month.count)])

  return (
    <div className="flex flex-col gap-5">
      {stats ? <SummaryBar board numerals="sans" stats={correctiveStatBar(stats, controlled)} /> : <BlockFailed what="las cifras de correctivos" retryHref={retryHref} />}

      <DashboardSection
        id="correctivo-concentracion"
        title="¿Dónde se concentra el trabajo?"
        // La pestaña ya hace la pregunta y cada gráfico trae su título: el h2 queda sólo para lectores de pantalla.
        titleHidden
        coverage={cutover ? <p className="text-xs text-[var(--color-text-muted)]">{cutover}</p> : undefined}
        links={[]}
        charts={(
          <>
            {/* El combinado va a fila completa; conductor y meses, de a dos por fila (en 2xl, que tiene 3 columnas, los meses toman dos para no dejar hueco). */}
            <ChartSlot span="full">
              <ChartFrame
                title="Horas y registros por equipo"
                description={singleEquipment
                  ? "Un solo equipo tiene trabajos en el período: no hay con qué compararlo."
                  : "Barras: horas trabajadas. Línea: número de registros. Los 8 equipos con más horas. Clic en un equipo, un conductor o un mes filtra el resto de la pestaña."}
                headline={singleEquipment ? (
                  <>
                    <ChartHeadlineValue>{hoursText(singleEquipment.hours)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>trabajadas en {singleEquipment.label} · {plural(singleEquipment.records, "registro", "registros")}</ChartHeadlineCaption>
                  </>
                ) : undefined}
              >
                {!series ? <BlockFailed what="las horas por equipo" retryHref={retryHref} /> : singleEquipment ? (
                  <ChartDataTable caption="Horas y registros por equipo" headers={["Equipo", "Horas", "Registros"]} rows={seriesRows} />
                ) : series.length === 0 ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-[var(--color-text-muted)]">Sin trabajos con equipo en el período.</p>
                    {clearAction}
                  </div>
                ) : (
                  // Bajo 360 px las patentes del eje no se leen: el gráfico pasa al ranking de horas por equipo, que filtra igual.
                  <>
                    <DenseChart
                      when={series.length > 6}
                      fallback={(
                        <BarRankingChart rowHeight={44}
                          ariaLabel="Horas trabajadas por equipo"
                          items={series.map((row) => ({ key: row.vehicleId, label: row.label, value: row.hours, detail: plural(row.records, "registro", "registros"), href: actionHref(equipmentAction(row.vehicleId, row.vehicleId === selected.equipmentId)) }))}
                          unit=" h"
                          digits={1}
                          selectedKey={selected.equipmentId}
                          linkMode="replace"
                          limit={series.length}
                        />
                      )}
                    >
                      <HoursRecordsComboChartLazy
                        data={series.map((row) => ({ key: row.vehicleId, label: row.label, hours: row.hours, records: row.records }))}
                        ariaLabel="Horas trabajadas y número de registros por equipo"
                        selectedKey={selected.equipmentId}
                      />
                    </DenseChart>
                    <ChartDataTable caption="Horas y registros por equipo" headers={["Equipo", "Horas", "Registros"]} rows={seriesRows} />
                  </>
                )}
              </ChartFrame>
            </ChartSlot>
            <ChartSlot span="one">
              <ChartFrame
                title="Horas trabajadas por conductor"
                description={singleDriver
                  ? "Un solo conductor en los trabajos del período. Los nombres del histórico son texto libre."
                  : "Las 10 personas con más horas, repartidas entre los conductores de cada trabajo. Los nombres del histórico son texto libre."}
                headline={singleDriver ? (
                  <>
                    <ChartHeadlineValue>{hoursText(singleDriver.hours)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>trabajadas por {singleDriver.label} · {plural(singleDriver.records, "registro", "registros")}</ChartHeadlineCaption>
                  </>
                ) : undefined}
              >
                {!drivers ? <BlockFailed what="las horas por conductor" retryHref={retryHref} /> : singleDriver ? null : drivers.length === 0 ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-[var(--color-text-muted)]">Sin conductores registrados en el período.</p>
                    {clearAction}
                  </div>
                ) : (
                  <BarRankingChart rowHeight={44}
                    ariaLabel="Horas trabajadas por conductor"
                    items={drivers.slice(0, 10).map((driver) => ({
                      key: driver.key,
                      label: driver.label,
                      value: driver.hours,
                      detail: plural(driver.records, "registro", "registros"),
                      href: actionHref(conductorAction(driver.label, driver.key === selected.driverKey)),
                    }))}
                    unit=" h"
                    digits={1}
                    selectedKey={selected.driverKey}
                    linkMode="replace"
                    limit={10}
                  />
                )}
              </ChartFrame>
            </ChartSlot>
            <ChartSlot span="one" className="2xl:col-span-2">
              <ChartFrame
                title="Trabajos correctivos por mes"
                description={singleMonth
                  ? "Trabajos con ingreso a taller; el período cabe en un mes."
                  : "Trabajos con ingreso a taller en cada mes del período; el mes en curso está incompleto."}
                headline={singleMonth ? (
                  <>
                    <ChartHeadlineValue>{formatQty(singleMonth.count)}</ChartHeadlineValue>
                    <ChartHeadlineCaption>{singleMonth.count === 1 ? "trabajo correctivo" : "trabajos correctivos"} en {singleMonth.label}{singleMonth.partial ? ", mes en curso" : ""}</ChartHeadlineCaption>
                  </>
                ) : undefined}
              >
                {!monthly ? <BlockFailed what="los trabajos por mes" retryHref={retryHref} /> : singleMonth ? (
                  <ChartDataTable caption="Trabajos correctivos por mes" headers={["Mes", "Trabajos"]} rows={monthlyRows} />
                ) : hasMonthly ? (
                  <>
                    <MonthlyWorkChartLazy
                      data={monthly.map((month) => ({ key: month.key, label: month.label, count: month.count, partial: month.partial }))}
                      ariaLabel="Trabajos correctivos por mes"
                      selectedKey={selected.monthKey}
                    />
                    <ChartDataTable caption="Trabajos correctivos por mes" headers={["Mes", "Trabajos"]} rows={monthlyRows} />
                  </>
                ) : (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-[var(--color-text-muted)]">Sin trabajos correctivos en el período.</p>
                    {clearAction}
                  </div>
                )}
              </ChartFrame>
            </ChartSlot>
          </>
        )}
      />

      <DashboardSection
        id="correctivo-trabajos"
        title="Trabajos del período"
        note="OT que ya entraron a taller y correctivas desde el corte; la fecha es el ingreso a taller. Clic en un trabajo filtra el resto de la pestaña."
        links={[]}
        charts={(
          <PanelBlock span="full" padding="none">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[var(--color-border)] px-4 py-3">
              <p className="text-xs text-[var(--color-text-muted)]">Del más reciente al más antiguo.</p>
              {page && <p className="font-mono text-2xs tabular-nums text-[var(--color-text-muted)]">{plural(page.total, "trabajo", "trabajos")}</p>}
            </div>
            {page ? (
            <CorrectiveWorkTable
              page={page}
              unit={unit}
              period={period}
              hrefForPage={hrefForPage}
              selectedWorkId={selected.workId}
              clearHref={clearHref}
              widerPeriod={widerPeriod}
            />
            ) : (
              <BlockFailed what="los trabajos del período" retryHref={retryHref} />
            )}
          </PanelBlock>
        )}
      />
    </div>
  )
}
