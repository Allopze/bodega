"use client"

import { Card } from "@/components/ui/card"
import type { ReactNode } from "react"
import Link from "next/link"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { EmptyState } from "@/components/ui/empty-state"
import { useChartMotion } from "@/components/ui/chart-interactions"
import { formatQty } from "@/lib/utils"

/** `compliancePercent` es `null` en un mes sin actividades programadas: «sin plan», no 0 %. */
export type MonthlyTrendData = { monthName: string; scheduled: number; executed: number; compliancePercent: number | null }
/** C-02: `percent` es `null` cuando no hay nada planificado, que no es un 0 % de cumplimiento. */
export type WorksiteComplianceData = { name: string; percent: number | null; executed: number; scheduled: number }
/** `unassigned` marca el grupo «Sin objetivo asignado». */
export type CategoryBreakdownData = { category: string; unassigned?: boolean; scheduled: number; executed: number; percent: number | null }

interface PdtpDashboardChartsProps {
  monthlyTrend: MonthlyTrendData[]
  worksiteCompliance: WorksiteComplianceData[]
  categoryBreakdown: CategoryBreakdownData[]
  operationalHref: string
}

const trendConfig = {
  scheduled: { label: "Programadas", color: "var(--color-text-faint)" },
  executed: { label: "Ejecutadas", color: "var(--color-primary)" },
} satisfies ChartConfig
const worksiteConfig = { percent: { label: "% Cumplimiento", color: "var(--color-primary)" } } satisfies ChartConfig

/**
 * La lectura equivalente va **antes** del gráfico (TASK-UI-015): responde la
 * pregunta sin depender del color ni del tamaño de la pantalla, y el gráfico
 * queda como detalle.
 *
 * La tendencia mensual usa `type="linear"`, no "monotone": son conteos
 * mensuales discretos, y una curva suave dibuja picos entre meses que no
 * existen (auditoría UI/UX, Corte 7). `allowDecimals={false}` en el eje Y
 * evita ticks fraccionarios (0.5, 1.5) cuando el máximo del mes es un número
 * chico — un conteo de ejecuciones nunca es fraccionario.
 */
function PdtpChartCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <Card variant="floating" as="section" className="min-w-0 p-5"><div className="mb-4"><h2 className="text-h3 text-[var(--color-text)]">{title}</h2><p className="mt-1 text-xs text-[var(--color-text-muted)]">{description}</p></div>{children}</Card>
}

function NoAccreditedExecutions({ href }: { href: string }) {
  return <EmptyState compact title="Aún no hay ejecuciones acreditadas" description="Registra el trabajo operativo para que el avance aparezca aquí." action={<Button asChild size="sm"><Link href={href}>Ir al trabajo operativo</Link></Button>} />
}

/**
 * Lo que dice la segunda línea de cada faena en «Avance anual por faena» (A11, PD-1): el denominador junto a la
 * barra, o «Sin plan» si el programa no le planificó nada. Una faena sin plan no dibuja barra (no es un 0 %), así
 * que sin este rótulo quedaba un nombre suelto y la lista parecía incompleta.
 */
export function worksiteAdvanceDetail(entry: Pick<WorksiteComplianceData, "percent" | "executed" | "scheduled">): string {
  return entry.percent === null || entry.scheduled === 0 ? "Sin plan" : `${formatQty(entry.executed)} de ${formatQty(entry.scheduled)}`
}

/** Alto de cada faena en el gráfico: dos líneas de 11 px (nombre y denominador) más aire. */
const WORKSITE_ROW_PX = 38
const WORKSITE_NAME_MAX = 16

/** Marca del eje Y: el nombre y, debajo, «X de Y» o «Sin plan» en gris. Se mide por nombre: el eje es de categorías. */
export function WorksiteTick({ x = 0, y = 0, payload, data }: {
  x?: number | string
  y?: number | string
  payload?: { value?: string | number }
  data: WorksiteComplianceData[]
}) {
  const name = String(payload?.value ?? "")
  const entry = data.find((item) => item.name === name)
  const shown = name.length > WORKSITE_NAME_MAX ? `${name.slice(0, WORKSITE_NAME_MAX - 1)}…` : name
  return (
    <g transform={`translate(${Number(x)},${Number(y)})`}>
      <title>{name}</title>
      <text x={-6} y={-1} textAnchor="end" fontSize={11} style={{ fill: "var(--color-text)" }}>{shown}</text>
      {entry && <text x={-6} y={11} textAnchor="end" fontSize={11} data-worksite-detail="" style={{ fill: "var(--color-text-muted)" }}>{worksiteAdvanceDetail(entry)}</text>}
    </g>
  )
}

export function PdtpDashboardCharts({ monthlyTrend, worksiteCompliance, categoryBreakdown, operationalHref }: PdtpDashboardChartsProps) {
  const motion = useChartMotion()
  const hasMonthlyExecutions = monthlyTrend.some((entry) => entry.executed > 0)
  const hasWorksiteExecutions = worksiteCompliance.some((entry) => entry.executed > 0)
  // Sin ninguna actividad con objetivo no hay nada que comparar: el gráfico no se muestra.
  const showObjectives = categoryBreakdown.some((entry) => !entry.unassigned)
  const hasCategoryExecutions = categoryBreakdown.some((entry) => entry.executed > 0)
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <PdtpChartCard title="Tendencia de ejecución mensual" description="Actividades programadas frente a ejecuciones registradas con evidencia.">
          {!hasMonthlyExecutions ? <NoAccreditedExecutions href={operationalHref} /> : <ChartContainer config={trendConfig} className="h-64 w-full"><AreaChart aria-label="Actividades programadas y ejecuciones registradas por mes" data={monthlyTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}><defs><linearGradient id="pdtp-executed" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.35} /><stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="monthName" tickLine={false} axisLine={false} tickMargin={8} tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tickMargin={8} tick={{ fontSize: 11 }} /><ChartTooltip content={<ChartTooltipContent indicator="dot" />} /><ChartLegend content={<ChartLegendContent />} /><Area type="linear" dataKey="scheduled" stroke="var(--color-text-faint)" fill="none" strokeWidth={1.5} {...motion} /><Area type="linear" dataKey="executed" stroke="var(--color-primary)" fill="url(#pdtp-executed)" strokeWidth={2.5} {...motion} /></AreaChart></ChartContainer>}
        </PdtpChartCard>
        <PdtpChartCard title="Avance anual por faena" description="Ejecutado contra el plan del año completo, por faena (no es el cumplimiento a la fecha del resumen). El selector de faena filtra la tendencia y el avance por objetivo.">
        {!hasWorksiteExecutions ? <NoAccreditedExecutions href={operationalHref} /> : worksiteCompliance.length === 0 ? <EmptyState compact title="Sin faenas con planificación" description="Cuando existan actividades planificadas aparecerán aquí." /> : <ChartContainer config={worksiteConfig} className="h-64 w-full" style={{ height: Math.max(256, worksiteCompliance.length * WORKSITE_ROW_PX + 40) }}><BarChart aria-label="Porcentaje de avance anual por faena, ejecutado contra el plan del año" data={worksiteCompliance} layout="vertical" margin={{ top: 10, right: 10, left: 20, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} tickLine={false} axisLine={false} /><YAxis dataKey="name" type="category" width={120} tickLine={false} axisLine={false} interval={0} tick={(props) => <WorksiteTick {...props} data={worksiteCompliance} />} /><ChartTooltip content={<ChartTooltipContent formatter={(value, _name, item) => [item?.payload?.percent === null ? "Sin planificación" : item?.payload ? `${value}% · Plan ${item.payload.scheduled} · ejecutado ${item.payload.executed}` : `${value}%`, "% Cumplimiento"]} />} /><Bar dataKey="percent" radius={[0, 4, 4, 0]} barSize={18} {...motion}>{worksiteCompliance.map((entry) => <Cell key={entry.name} fill={entry.percent === null ? "var(--color-border)" : entry.percent >= 80 ? "var(--color-success)" : entry.percent >= 50 ? "var(--color-warning-ink)" : "var(--color-danger)"} />)}</Bar></BarChart></ChartContainer>}
        </PdtpChartCard>
      </div>
      {showObjectives && (
        <PdtpChartCard title="Avance por objetivo" description="Planificado en el año frente a ejecuciones aprobadas, por objetivo del programa.">
          {!hasCategoryExecutions ? <NoAccreditedExecutions href={operationalHref} /> : (
            <ol className="divide-y divide-[var(--color-border)]">
              {categoryBreakdown.map((entry, index) => (
                // En teléfono el nombre ocupa su propia línea y se lee completo.
                <li key={`${index}-${entry.category}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                  <span className="min-w-0 basis-full break-words font-medium text-[var(--color-text)] sm:flex-1 sm:basis-0">{entry.category}</span>
                  <span className="text-xs text-[var(--color-text-muted)]">Plan {entry.scheduled}</span>
                  <span className="text-xs text-[var(--color-text-muted)]">Ejecutado {entry.executed}</span>
                  <span className="font-mono text-xs font-semibold text-[var(--color-text)]">{entry.percent === null ? "Sin plan" : `${entry.percent}%`}</span>
                </li>
              ))}
            </ol>
          )}
        </PdtpChartCard>
      )}
    </div>
  )
}
