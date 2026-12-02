import type { ReactNode } from "react"
import Link from "next/link"
import { ChartSlot, DashboardPanel } from "@/components/ui/dashboard-panel"
import { layoutChartGrid, type ChartColumns, type SlotKind } from "@/lib/indicators/chart-layout"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Una sección de tablero: KPIs arriba, gráficos abajo, enlaces al módulo. La usan
 * las vistas de Inicio (`DomainSection`) y los Indicadores de Control operacional.
 *
 * Los enlaces cierran G-03: los ocho gráficos anteriores no llevaban a ninguna
 * parte y `/analitica` —la pantalla con el detalle filtrable— no estaba
 * enlazada desde ningún punto del dashboard.
 *
 * **La sección no declara un período propio.** Lo hizo en una primera versión y
 * fue el hallazgo L-07/G-04.4 otra vez: "Adquisiciones · Mes en curso"
 * encabezaba una tendencia de 6 meses, un backlog de hoy y una inversión
 * acumulada histórica; "Prevención · Año en curso" encabezaba tres KPIs de
 * estado actual. Ninguna de estas secciones es homogénea en el tiempo, así que
 * **cada KPI y cada gráfico declara su propia ventana** y la cabecera no promete
 * una que no puede cumplir.
 */
/** Un gráfico de la sección con su tipo de ancho; `DashboardSection` reparte las celdas. */
export interface DashboardChartSlot {
  key: string
  kind: SlotKind
  node: ReactNode
}

export interface DashboardKpiGroup {
  key: string
  /** Rótulo de la fila. `null` la deja sin encabezado (grupo único). */
  label: string | null
  content: ReactNode
}

export function DashboardSection({ id, title, kpis, kpiGroups, summary, charts, chartSlots, chartColumns = 3, links, note, coverage, chartsFirst = false, titleHidden = false }: {
  /** Ancla y prefijo del `id` del título (`${id}-titulo`). */
  id: string
  title: string
  /** Una sola fila sin rótulo. Excluyente con `kpiGroups`. */
  kpis?: ReactNode
  /**
   * Varias filas rotuladas. Finanzas las necesita: ocho cifras seguidas sin
   * separar ingresos de egresos se leen como una sola lista indistinguible, que
   * es el defecto que §A1 previene. Ver la excepción declarada en AGENTS.md.
   */
  kpiGroups?: DashboardKpiGroup[]
  /** Métricas secundarias en tira editorial, fuera del conteo de tiles. */
  summary?: ReactNode
  /** Celdas ya armadas (`ChartSlot` con su ancho de `layoutChartGrid`). Excluyente con `chartSlots`. */
  charts?: ReactNode
  /**
   * Los gráficos que de verdad se dibujan, con su tipo: la sección elige el ancho de cada celda y
   * las columnas de `2xl` (`layoutChartGrid`). Es la forma preferida: no deja columnas vacías.
   */
  chartSlots?: DashboardChartSlot[]
  /**
   * Columnas de los gráficos en `2xl` (en `xl` siempre son 2). Sale de `layoutChartGrid` junto
   * con el ancho de cada `ChartSlot`: 3 sólo si las celdas cierran todas las filas. Con dos o
   * cuatro gráficos una grilla de 3 deja una columna vacía que se lee como media tarjeta en blanco.
   */
  chartColumns?: ChartColumns
  links: Array<{ label: string; href: string }>
  /** Advertencia de alcance cuando alguna cifra no puede respetar el filtro. */
  note?: string
  /**
   * Aviso de cobertura de datos (`CoverageNotice`): qué meses no tienen datos del proveedor.
   * Va bajo el encabezado, sobre las cifras que advierte, y es el único lugar de la sección que
   * lo dice: ni el detalle de un tile ni el subtítulo de un gráfico lo repiten (A5).
   */
  coverage?: ReactNode
  /**
   * Gráficos antes que los KPIs. Sólo Finanzas: su pregunta es cómo evolucionan
   * la facturación y la deuda, y eso lo responden los gráficos; en las vistas
   * operativas (Prevención, Adquisiciones) lo accionable son los tiles.
   */
  chartsFirst?: boolean
  /**
   * El título queda sólo para lectores de pantalla (nombra la región) y la cabecera visible desaparece.
   * Para la sección de gráficos que abre una pestaña: la pestaña ya hace la pregunta y cada gráfico trae
   * su título, así que un h2 visible más su nota eran dos capas que repetían lo mismo (Panel, 2026-11-30).
   * Con `titleHidden` no se pintan `note` ni `links`.
   */
  titleHidden?: boolean
}) {
  const groups: DashboardKpiGroup[] = kpiGroups ?? (kpis ? [{ key: "default", label: null, content: kpis }] : [])
  // Bento del panel: 1 columna abajo, 2 en xl y 3 o 2 en 2xl según `chartColumns`. Cada gráfico
  // va en un `ChartSlot` con el ancho que le dio `layoutChartGrid`; el slot se oculta si el
  // gráfico no tiene datos.
  const grid = chartSlots ? layoutChartGrid(chartSlots.map((slot) => slot.kind)) : null
  const columns = grid?.columns ?? chartColumns
  const chartsPanel = (
    <DashboardPanel cols={columns === 2 ? "charts2" : "charts"} className="xl:board-compact:col-span-3">
      {chartSlots && grid
        ? chartSlots.map((slot, index) => <ChartSlot key={slot.key} span={grid.spans[index]}>{slot.node}</ChartSlot>)
        : charts}
    </DashboardPanel>
  )
  // Tablero compacto (`COMPACT_BOARD`) desde `xl`: la sección es una grilla de tres columnas y el título, la tira de
  // cifras y los enlaces comparten la primera fila (título · cifras · enlaces), sin mover nada en el DOM: la cabecera y
  // la columna de bloques pasan a `contents` y cada pieza elige su celda. Antes eran dos filas (~90 px) y en «Hoy» del
  // Panel de mantención dejaban la segunda fila de gráficos bajo el borde de una pantalla de 1080 px.
  // La línea bajo la fila la dibuja un `::before` de la sección que ocupa toda la fila 1: con bordes en cada pieza, una
  // sección sin tira de cifras o sin enlaces dejaba la línea cortada.
  const rowOne = "xl:board-compact:row-start-1 xl:board-compact:flex xl:board-compact:items-center xl:board-compact:pb-1"
  const rowOneRule = titleHidden ? "" : "xl:board-compact:before:col-[1/-1] xl:board-compact:before:row-start-1 xl:board-compact:before:border-b xl:board-compact:before:border-[var(--color-border)] xl:board-compact:before:content-['']"
  // Ya no hay capas sticky sobre el pozo: sólo aire para que el ancla no quede
  // pegada al borde superior.
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className={`scroll-mt-4 xl:board-compact:grid xl:board-compact:grid-cols-[auto_minmax(0,1fr)_auto] xl:board-compact:gap-y-2 ${rowOneRule}`}>
      {titleHidden ? (
        <h2 id={`${id}-titulo`} className="sr-only">{title}</h2>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--color-border)] pb-2 board-compact:mb-2 board-compact:pb-1 xl:board-compact:contents">
            {/* Un escalón sobre los títulos de tarjeta (eyebrow): los
                dominios son el nivel de navegación de la mitad inferior y a la
                misma escala competían con sus propias tarjetas (§6.2). */}
            <h2 id={`${id}-titulo`} className={`text-h2 text-[var(--color-text)] board-compact:text-base board-compact:font-semibold xl:board-compact:col-start-1 xl:board-compact:pr-6 ${rowOne}`}>{title}</h2>
            <div className={`flex flex-wrap items-center gap-x-1 xl:board-compact:col-start-3 xl:board-compact:justify-end xl:board-compact:pl-4 ${rowOne}`}>
              {links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  // 44 px en móvil, 32 px desde `sm` (crítica 2026-11-15, paso 6).
                  className="inline-flex min-h-11 items-center rounded-md px-1.5 text-xs font-semibold sm:min-h-8 text-[var(--color-text-muted)] hover:text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
          {note && <p className="mb-3 board-compact:mb-2 text-xs text-[var(--color-text-muted)] xl:board-compact:col-span-3 xl:board-compact:mb-0">{note}</p>}
        </>
      )}
      {/* `empty:hidden`: un aviso sin meses no pinta nada y el contenedor no deja aire de más. */}
      {coverage && <div data-domain-coverage="" className="mb-3 empty:hidden board-compact:mb-2 xl:board-compact:col-span-3 xl:board-compact:mb-0">{coverage}</div>}

      {/* Espaciado con `gap` y no con márgenes: un panel que se oculta (todos
          sus gráficos sin datos) queda `display: none` y en un flex no deja
          hueco; con `mt-4` sobre el bloque siguiente quedaba aire de más. */}
      <div className="flex flex-col gap-4 board-compact:gap-3 xl:board-compact:contents">
        {chartsFirst && chartsPanel}
        {groups.map((group) => (
          <div key={group.key} className="xl:board-compact:col-span-3">
            {group.label && (
              <h3 data-kpi-group-label="" className="text-eyebrow mb-2 text-[var(--color-text-faint)]">{group.label}</h3>
            )}
            <DashboardPanel cols="kpis">{group.content}</DashboardPanel>
          </div>
        ))}
        {summary && <div className={titleHidden ? "xl:board-compact:col-span-3" : `xl:board-compact:col-start-2 ${rowOne}`}>{summary}</div>}
        {!chartsFirst && chartsPanel}
      </div>
    </section>
  )
}

/** Reserva el alto de una sección para que el índice no salte al resolver. */
export function DashboardSectionFallback() {
  return (
    <div aria-hidden>
      <Skeleton className="mb-3 h-6 w-48" />
      <Skeleton className="h-24 rounded-[var(--radius-2xl)]" />
      <Skeleton className="mt-4 h-72 rounded-[var(--radius-2xl)]" />
    </div>
  )
}
