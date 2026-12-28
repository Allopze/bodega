"use client"
import { ChartEmpty } from "@/components/ui/chart-empty"
import { DenseChart } from "@/components/charts/dense-chart"
import { RankedList } from "@/components/ui/ranked-list"

import { useRouter, useSearchParams } from "next/navigation"
import {
  AreaChart, Area, LineChart, Line, BarChart, Bar, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  type TooltipContentProps,
} from "recharts"
import { ChartLineUp } from "@phosphor-icons/react"
import type { PeriodoRow, PatenteRankingRow, RendimientoRow } from "@/lib/combustibles/consumption-dashboard"
import { fuelEquipmentHref, withFuelContext } from "@/lib/combustibles/routes"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { buildLitrosHref } from "./consumption-url"
import { formatCompactCLP, formatCompactQty, formatPricePerLiter, formatQty } from "@/lib/utils"
import { useChartMotion } from "@/components/ui/chart-interactions"
import { AXIS_TICK } from "./_shared/chart-shared"

const MONTO_COLOR = "var(--color-info)"
const CANTIDAD_COLOR = "var(--color-primary)"
const PRICE_COLOR = "var(--color-signal-ink)"
const NORMAL_COLOR = "var(--color-primary)"
const ATIPICO_COLOR = "var(--color-warning-ink)"
const GRID_COLOR = "var(--color-border)"

const shortMonths = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

function formatPeriod(period: string | number) {
  const value = String(period)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return `${Number(match[3])} ${shortMonths[Number(match[2]) - 1]}`
}
function truncate(label: string, max = 18) {
  return label.length > max ? `${label.slice(0, max)}…` : label
}

type ChartTooltipProps = Partial<TooltipContentProps<number, string>>

function TooltipPanel({
  active,
  label,
  payload,
  formatValue,
}: ChartTooltipProps & { formatValue?: (value: number, name: string) => string }) {
  if (!active || !payload?.length) return null

  return (
    <div className="min-w-40 border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-2 shadow-[var(--shadow-md)]">
      {label != null && <p className="mb-1.5 text-xs font-semibold text-[var(--color-text)]">{formatPeriod(label)}</p>}
      <div className="space-y-1">
        {payload.filter((entry) => entry.value != null).map((entry, index) => {
          const name = String(entry.name ?? "Valor")
          const value = Number(entry.value)
          return (
            <div key={`${name}-${index}`} className="flex items-baseline justify-between gap-5 text-xs">
              <span className="text-[var(--color-text-muted)]">{name}</span>
              <span className="font-mono font-medium text-[var(--color-text)]">{formatValue?.(value, name) ?? value.toLocaleString("es-CL")}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Un clic en una barra abre la ficha del equipo (con el período y la faena que
 * se están mirando); una patente que no es un equipo de la flota no tiene
 * ficha, así que filtra el análisis de tarjetas por ella.
 */
function usePatenteDrilldown() {
  const router = useRouter()
  const { searchParams, navigate } = useUrlNavigation()

  return (target: { vehicleId?: string | null; patente?: string } | undefined) => {
    if (target?.vehicleId) {
      router.push(withFuelContext(fuelEquipmentHref(target.vehicleId), searchParams))
      return
    }
    // Filtrar es un cambio de vista, no una navegación: sin historial nuevo ni salto de scroll.
    const patente = target?.patente
    if (patente) navigate((params) => buildLitrosHref(params.toString(), { patente }))
  }
}

type BarClickPayload = { payload?: { filterPatente?: string; vehicleId?: string | null } }
function drilldownTarget(entry: unknown) {
  const payload = (entry as BarClickPayload).payload
  return payload ? { vehicleId: payload.vehicleId, patente: payload.filterPatente } : undefined
}

function chartAxisProps() {
  return {
    axisLine: false,
    tickLine: false,
    tick: AXIS_TICK,
  }
}

/* ── Evolución: cantidad consumida + monto por período ─────────────────────── */
export function EvolutionChart({ data, showCosts = true, emptyAction }: { data: PeriodoRow[]; showCosts?: boolean; emptyAction?: { label: string; href: string } }) {
  const motion = useChartMotion()
  // A4: el vacío dice qué hacer y ofrece la acción real (importar), no sólo
  // que no hay datos. Sin permiso de importar, sugiere ampliar la selección.
  if (data.length === 0) return <ChartEmpty className="border-[var(--color-border-strong)]" label="Aún no hay períodos importados para esta selección." hint={emptyAction ? "Importa las cargas del proveedor o amplía el período y los filtros." : "Amplía el período o quita filtros para ver otros períodos."} ctaLabel={emptyAction?.label} ctaHref={emptyAction?.href} />

  return (
    <div className="h-72" aria-label={showCosts ? "Evolución de consumo y gasto por período" : "Evolución de consumo por período"}>
      <ResponsiveContainer width="100%" height="100%" debounce={80}>
        <AreaChart
          data={data}
          margin={{ top: 12, right: 10, left: -8, bottom: 0 }}
          title={showCosts ? "Evolución de gasto y litros consumidos por período" : "Evolución de litros consumidos por período"}
        >
          <defs>
            <linearGradient id="consumption-amount-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={MONTO_COLOR} stopOpacity={0.22} />
              <stop offset="100%" stopColor={MONTO_COLOR} stopOpacity={0.015} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID_COLOR} strokeDasharray="2 5" />
          <XAxis dataKey="periodo" tickFormatter={formatPeriod} minTickGap={28} {...chartAxisProps()} />
          {showCosts && <YAxis yAxisId="monto" tickFormatter={formatCompactCLP} width={60} {...chartAxisProps()} />}
          <YAxis yAxisId="cantidad" orientation="right" tickFormatter={(value) => `${formatCompactQty(Number(value))} L`} width={58} {...chartAxisProps()} />
          <Tooltip
            cursor={{ stroke: "var(--color-border-strong)", strokeDasharray: "3 3" }}
            content={<TooltipPanel formatValue={(value, name) => name === "Consumo" ? `${formatCompactQty(value)} L` : formatCompactCLP(value)} />}
          />
          {/* El rótulo en el texto secundario: con el de recharts salía en el color de la serie, ilegible en el ocre. */}
          <Legend iconType="plainline" iconSize={10} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(value) => <span className="text-[var(--color-text-muted)]">{value}</span>} />
          {showCosts && <Area
            yAxisId="monto"
            type="linear"
            dataKey="monto"
            stroke={MONTO_COLOR}
            fill="url(#consumption-amount-fill)"
            strokeWidth={2.5}
            name="Monto"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, fill: "var(--color-surface)" }}
            {...motion}
          />}
          <Area
            yAxisId="cantidad"
            type="linear"
            dataKey="cantidad"
            stroke={CANTIDAD_COLOR}
            fill="none"
            strokeWidth={2}
            strokeDasharray="5 4"
            name="Consumo"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, fill: "var(--color-surface)" }}
            {...motion}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ── Precio promedio por unidad, por período ─────────────────────────────── */
export function PriceEvolutionChart({ data, emptyAction }: { data: PeriodoRow[]; emptyAction?: { label: string; href: string } }) {
  const motion = useChartMotion()
  const chartData = data.filter((row) => row.precioPromedio != null)
  if (chartData.length === 0) return <ChartEmpty className="border-[var(--color-border-strong)]" label="No hay litros suficientes para calcular un precio promedio." hint="El precio por litro aparece cuando el período tiene cargas con monto." ctaLabel={emptyAction?.label} ctaHref={emptyAction?.href} />

  return (
    <div className="h-72" aria-label="Precio promedio por litro y período">
      <ResponsiveContainer width="100%" height="100%" debounce={80}>
        <LineChart
          data={chartData}
          margin={{ top: 12, right: 2, left: -4, bottom: 0 }}
          title="Precio promedio por litro a través de los períodos"
        >
          <CartesianGrid vertical={false} stroke={GRID_COLOR} strokeDasharray="2 5" />
          <XAxis dataKey="periodo" tickFormatter={formatPeriod} minTickGap={28} {...chartAxisProps()} />
          <YAxis tickFormatter={(value) => `$${Math.round(Number(value)).toLocaleString("es-CL")}`} width={64} domain={["auto", "auto"]} {...chartAxisProps()} />
          <Tooltip
            cursor={{ stroke: "var(--color-border-strong)", strokeDasharray: "3 3" }}
            content={<TooltipPanel formatValue={(value) => formatPricePerLiter(value)} />}
          />
          <Line
            type="linear"
            dataKey="precioPromedio"
            stroke={PRICE_COLOR}
            strokeWidth={2.5}
            dot={{ r: 3, fill: "var(--color-surface)", strokeWidth: 2 }}
            activeDot={{ r: 4, fill: PRICE_COLOR, stroke: "var(--color-surface)", strokeWidth: 2 }}
            name="Precio promedio"
            {...motion}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

const RANKING_FORMATTERS: Record<"cantidad" | "monto" | "transacciones", (value: number) => string> = {
  cantidad: (value) => `${formatCompactQty(value)} L`,
  monto: formatCompactCLP,
  transacciones: (value) => formatCompactQty(value),
}

/* ── Ranking por patente, con acceso directo a sus registros ─────────────── */
export function PatenteRankingChart({
  data,
  metric,
}: {
  data: PatenteRankingRow[]
  metric: "cantidad" | "monto" | "transacciones"
}) {
  const motion = useChartMotion()
  const openPatente = usePatenteDrilldown()
  const searchParams = useSearchParams()
  if (data.length === 0) return <ChartEmpty icon={<ChartLineUp size={24} className="mb-2 text-[var(--color-text-subtle)]" aria-hidden />} className="border-[var(--color-border-strong)]" label="No hay patentes que comparar con esta selección." />

  const formatter = RANKING_FORMATTERS[metric]
  const chartData = data.slice(0, 8).map((row) => ({
    name: truncate(row.patente, 16),
    filterPatente: row.filterPatente ?? row.patente,
    vehicleId: row.vehicleId,
    value: row[metric] ?? 0,
    sinAsociar: row.vehicleId == null,
  }))

  // Bajo 360 px las ocho barras con sus etiquetas no caben: el ranking pasa a lista. Una patente que
  // no es un equipo de la flota no tiene ficha, y filtrar por ella no es un enlace sino un clic del gráfico.
  const ranking = (
    <RankedList
      ariaLabel={`Ranking de patentes por ${metric}`}
      format={metric === "monto" ? "clp" : "count"}
      unit={metric === "cantidad" ? " L" : undefined}
      order="input"
      showShare={metric !== "transacciones"}
      items={data.map((row) => ({
        key: row.filterPatente ?? row.patente,
        label: row.patente,
        value: row[metric] ?? 0,
        detail: row.vehicleId == null ? "Sin ficha de equipo" : undefined,
        href: row.vehicleId ? withFuelContext(fuelEquipmentHref(row.vehicleId), searchParams) : undefined,
      }))}
    />
  )

  return (
    <DenseChart fallback={ranking}>
      <div className="h-64" aria-label={`Ranking de patentes por ${metric}`}>
        <ResponsiveContainer width="100%" height="100%" debounce={80}>
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 4, right: 12, left: 0, bottom: 2 }}
            title={`Ranking de patentes por ${metric}. Selecciona una barra para abrir la ficha del equipo.`}
          >
            <CartesianGrid horizontal={false} stroke={GRID_COLOR} strokeDasharray="2 5" />
            <XAxis type="number" tickFormatter={formatter} {...chartAxisProps()} />
            <YAxis type="category" dataKey="name" width={96} {...chartAxisProps()} />
            <Tooltip
              cursor={{ fill: "var(--color-surface-2)" }}
              content={<TooltipPanel formatValue={(value) => formatter(value)} />}
            />
            <Bar
              dataKey="value"
              radius={[0, 2, 2, 0]}
              name="Valor"
              barSize={17}
              style={{ cursor: "pointer" }}
              onClick={(entry) => openPatente(drilldownTarget(entry))}
              {...motion}
            >
              {chartData.map((row) => <Cell key={row.filterPatente} fill={row.sinAsociar ? "var(--color-warning)" : NORMAL_COLOR} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </DenseChart>
  )
}

/* ── Rendimiento, destacando valores que requieren revisión ───────────────── */
/**
 * `unitLabel` no es decorativo: km/L y L/h tienen escalas y polaridades
 * distintas (más es mejor en km/L, peor en L/h). Graficarlas en un mismo eje
 * sin declarar la unidad hacía ilegible la comparación (regla A5b de AGENTS.md);
 * quien pase filas de dos unidades debe llamar a este gráfico una vez por unidad.
 */
export function RendimientoChart({ data, unitLabel }: { data: RendimientoRow[]; unitLabel?: string }) {
  const motion = useChartMotion()
  const openPatente = usePatenteDrilldown()
  const searchParams = useSearchParams()
  if (data.length === 0) return <ChartEmpty icon={<ChartLineUp size={24} className="mb-2 text-[var(--color-text-subtle)]" aria-hidden />} className="border-[var(--color-border-strong)]" label="No hay rendimiento informado para esta selección." />

  const chartData = data.slice(0, 12).map((row) => ({
    name: truncate(row.patente, 12),
    filterPatente: row.filterPatente ?? row.patente,
    vehicleId: row.vehicleId,
    rendimiento: row.rendimiento,
    atipico: row.atipico,
  }))
  const suffix = unitLabel ? ` ${unitLabel}` : ""

  // Bajo 360 px las doce barras con las patentes en diagonal no se leen: pasan a una lista con el mismo orden.
  const ranking = (
    <RankedList
      ariaLabel={`Rendimiento promedio por patente${unitLabel ? ` en ${unitLabel}` : ""}`}
      format="count"
      unit={suffix}
      order="input"
      showShare={false}
      limit={12}
      items={data.map((row) => ({
        key: row.filterPatente ?? row.patente,
        label: row.patente,
        value: row.rendimiento,
        detail: row.atipico ? "Valor atípico" : undefined,
        href: row.vehicleId ? withFuelContext(fuelEquipmentHref(row.vehicleId), searchParams) : undefined,
      }))}
    />
  )

  return (
    <DenseChart fallback={ranking}>
      <div className="h-64" aria-label={`Rendimiento promedio por patente${unitLabel ? ` en ${unitLabel}` : ""}`}>
        <ResponsiveContainer width="100%" height="100%" debounce={80}>
          <BarChart
            data={chartData}
            margin={{ top: 4, right: 4, left: -8, bottom: 4 }}
            title={`Rendimiento promedio por patente${suffix}. Las barras ámbar son valores atípicos o sin rendimiento informado.`}
          >
            <CartesianGrid vertical={false} stroke={GRID_COLOR} strokeDasharray="2 5" />
            <XAxis dataKey="name" interval={0} angle={-28} textAnchor="end" height={52} {...chartAxisProps()} />
            <YAxis width={38} {...chartAxisProps()} />
            <Tooltip
              cursor={{ fill: "var(--color-surface-2)" }}
              content={<TooltipPanel formatValue={(value) => `${formatQty(value, undefined, { maximumFractionDigits: 2 })}${suffix}`} />}
            />
            <Bar
              dataKey="rendimiento"
              radius={[2, 2, 0, 0]}
              name="Rendimiento"
              maxBarSize={34}
              style={{ cursor: "pointer" }}
              onClick={(entry) => openPatente(drilldownTarget(entry))}
              {...motion}
            >
              {chartData.map((row) => <Cell key={row.filterPatente} fill={row.atipico ? ATIPICO_COLOR : NORMAL_COLOR} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </DenseChart>
  )
}
