import Link from "next/link"
import { Check, CircleHalf, Clock, Minus, X } from "@phosphor-icons/react/dist/ssr"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Calendario de cumplimiento: filas (personas, equipos, faenas) × columnas
 * (meses, semanas, días), cada celda con su estado: cumplido (success),
 * parcial (warning), vencido sin cumplir (danger), pendiente futuro (neutro) y
 * no exigible (atenuado), como pide CHART-008.
 *
 * Responde «¿quién está al día y quién no, y desde cuándo?» de un vistazo, que
 * es la pregunta de capacitaciones, alcotest, inspecciones o entregas
 * periódicas. Una tabla de fechas obliga a leer fila por fila; aquí las filas
 * rojas y los huecos saltan solos.
 *
 * Es una `<table>` de verdad —encabezados de fila y de columna con `scope`—,
 * así que el lector de pantalla anuncia «Juan Pérez, marzo: vencido». Cada
 * estado tiene **ícono + color + texto oculto**: nunca sólo color. El
 * contenedor con desbordamiento horizontal es foco de teclado (WCAG 2.1.1) y
 * la primera columna queda fija al desplazarse.
 */
export type ComplianceStatus = "ok" | "partial" | "missing" | "upcoming" | "na"

export interface ComplianceCell<S extends string = ComplianceStatus> {
  status: S
  /** Texto del tooltip y del lector de pantalla además del estado («vence 12-03»). */
  detail?: string
  href?: string
  /** La celda que hoy filtra la lista de abajo: se marca con un aro y `aria-current`. */
  selected?: boolean
  /** Marca corta junto al ícono («½»). Es adorno visual: lo que significa va en `detail`. */
  mark?: string
  /** Pinta sólo la mitad de la celda: un medio día de la mañana (arriba) o de la tarde (abajo). */
  half?: "top" | "bottom"
}

export interface ComplianceRow<S extends string = ComplianceStatus> {
  id: string
  label: ReactNode
  /** Texto plano de la fila para el lector de pantalla cuando `label` no es texto. */
  labelText?: string
  cells: ComplianceCell<S>[]
}

/** Un estado de un vocabulario propio (`statuses`). Sin ícono = día sin nada que marcar. */
export interface ComplianceStatusMeta {
  label: string
  className: string
  icon: typeof Check | null
}

export const COMPLIANCE_STATUS_LABEL: Record<ComplianceStatus, string> = {
  ok: "Cumplido",
  partial: "Parcial",
  missing: "Vencido sin cumplir",
  upcoming: "Pendiente",
  na: "No exigible",
}

const STATUS_STYLE: Record<ComplianceStatus, string> = {
  ok: "bg-[var(--color-success-tint)] text-[var(--color-success-ink)]",
  partial: "bg-[var(--color-warning-tint)] text-[var(--color-warning-ink)]",
  missing: "bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]",
  upcoming: "bg-[var(--color-surface-2)] text-[var(--color-text-muted)] ring-1 ring-inset ring-[var(--color-border)]",
  na: "bg-transparent text-[var(--color-text-faint)]",
}

/** La celda activa como filtro: un aro del color primario, que sobrevive a los tintes de estado. */
const SELECTED_STYLE = "ring-2 ring-[var(--color-primary)] hover:ring-2 hover:ring-[var(--color-primary)]"

const STATUS_ICON: Record<ComplianceStatus, typeof Check> = {
  ok: Check,
  partial: CircleHalf,
  missing: X,
  upcoming: Clock,
  na: Minus,
}

const DEFAULT_STATUSES: Record<ComplianceStatus, ComplianceStatusMeta> = {
  ok: { label: COMPLIANCE_STATUS_LABEL.ok, className: STATUS_STYLE.ok, icon: STATUS_ICON.ok },
  partial: { label: COMPLIANCE_STATUS_LABEL.partial, className: STATUS_STYLE.partial, icon: STATUS_ICON.partial },
  missing: { label: COMPLIANCE_STATUS_LABEL.missing, className: STATUS_STYLE.missing, icon: STATUS_ICON.missing },
  upcoming: { label: COMPLIANCE_STATUS_LABEL.upcoming, className: STATUS_STYLE.upcoming, icon: STATUS_ICON.upcoming },
  na: { label: COMPLIANCE_STATUS_LABEL.na, className: STATUS_STYLE.na, icon: STATUS_ICON.na },
}

const HALF_STYLE = {
  top: "[background-image:linear-gradient(to_bottom,transparent_50%,var(--color-surface)_50%)]",
  bottom: "[background-image:linear-gradient(to_top,transparent_50%,var(--color-surface)_50%)]",
}

export function ComplianceCalendar<S extends string = ComplianceStatus>({
  caption,
  columns,
  rows,
  rowHeader = "Nombre",
  legend,
  statuses,
  legendCounts = true,
  legendPlacement = "bottom",
  statusLabels,
  linkNavigation,
  fluid = false,
  className,
}: {
  /** Nombre accesible de la tabla. Visible sólo para lectores de pantalla. */
  caption: string
  /** Rótulo de cada columna («Ene», «S12», «15»). */
  columns: Array<{ key: string; label: string; title?: string; shaded?: boolean; current?: boolean }>
  rows: ComplianceRow<S>[]
  rowHeader?: string
  legend?: S[]
  /**
   * Vocabulario completo de estados (rótulo, color e ícono) para una matriz que no es de cumplimiento, como el
   * calendario de ausencias. Sin esto rigen los cinco de cumplimiento.
   */
  statuses?: Record<S, ComplianceStatusMeta>
  /** `false` cuando contar celdas no dice nada (días-persona). */
  legendCounts?: boolean
  /** `top` cuando la matriz suele pasar del alto de la pantalla: al final, la leyenda no se alcanza a ver. */
  legendPlacement?: "top" | "bottom"
  /**
   * Rótulos propios de los estados, para cuando «Cumplido» o «Vencido sin
   * cumplir» no son el vocabulario de la pantalla (cobertura de datos:
   * «Completo», «Sin datos», «En curso»). Los que no se pasan conservan el de
   * `COMPLIANCE_STATUS_LABEL`. Rigen para el texto de cada celda y la leyenda.
   */
  statusLabels?: Partial<Record<S, string>>
  /**
   * Cómo navegan los enlaces de celda. Cuando la celda sólo cambia el filtro de
   * la misma pantalla, pasa `{ scroll: false, replace: true }` (patrón de
   * navegación de AGENTS.md: el filtro es estado de la vista, no una página
   * nueva). Sin esto los enlaces usan el comportamiento por defecto de `Link`.
   */
  linkNavigation?: { scroll?: boolean; replace?: boolean }
  /**
   * Las columnas se reparten por igual todo el ancho y la celda llena la suya. Es para un mes día por día: con la
   * celda fija de 32 px, a 1440 px los últimos días quedan fuera de la vista y nada lo avisa.
   */
  fluid?: boolean
  className?: string
}) {
  const meta = (statuses ?? DEFAULT_STATUSES) as Record<S, ComplianceStatusMeta>
  const shownLegend = legend ?? (Object.keys(meta) as S[])
  const labelOf = (status: S) => statusLabels?.[status] ?? meta[status].label
  const cellSize = fluid ? "h-8 w-full min-w-5" : "size-8"
  const counts = new Map<S, number>()
  for (const row of rows) for (const cell of row.cells) counts.set(cell.status, (counts.get(cell.status) ?? 0) + 1)

  const legendList = (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]", legendPlacement === "top" ? "mb-3" : "mt-3")} aria-label="Leyenda">
      {shownLegend.map((status) => {
        const { icon: Icon, className: statusClass } = meta[status]
        return (
          <li key={status} className="inline-flex items-center gap-1.5">
            <span className={cn("flex size-4 items-center justify-center rounded-[var(--radius-sm)]", statusClass)}>
              {Icon ? <Icon className="size-3" weight="bold" aria-hidden /> : null}
            </span>
            {labelOf(status)}
            {legendCounts && counts.get(status) ? <span className="tabular-nums text-[var(--color-text)]">{counts.get(status)}</span> : null}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className={cn("min-w-0", className)}>
      {legendPlacement === "top" && legendList}
      <div
        role="region"
        aria-label={caption}
        tabIndex={0}
        // `relative`: los textos `sr-only` de las celdas son absolutos y, sin un ancla aquí, se salían
        // del desplazamiento y ensanchaban la página entera en el teléfono (163 px en Cierres).
        className="relative overflow-x-auto rounded-[var(--radius)] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <table className={cn("border-separate border-spacing-0.5 text-xs", fluid ? "w-full table-fixed" : "w-max min-w-full")}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={cn("sticky left-0 z-10 bg-[var(--color-surface)] pr-3 text-left font-semibold text-[var(--color-text-muted)]", fluid && "w-48")}>
                {rowHeader}
              </th>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  title={column.title}
                  aria-current={column.current ? "date" : undefined}
                  className={cn(
                    "text-center font-medium text-[var(--color-text-muted)]",
                    fluid ? "px-0" : "min-w-8 px-0.5",
                    column.shaded && "rounded-t-[var(--radius-sm)] bg-[var(--color-surface-3)]",
                    column.current && "rounded-[var(--radius-sm)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]",
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" title={row.labelText} className="sticky left-0 z-10 max-w-56 truncate bg-[var(--color-surface)] py-0.5 pr-3 text-left font-normal text-[var(--color-text)]">
                  {row.label}
                </th>
                {row.cells.map((cell, index) => {
                  const { icon: Icon, className: statusClass } = meta[cell.status]
                  const style = cn(statusClass, cell.half && HALF_STYLE[cell.half])
                  const column = columns[index]
                  const text = `${labelOf(cell.status)}${cell.detail ? `, ${cell.detail}` : ""}`
                  const glyph = (
                    <>
                      {Icon ? <Icon className="size-3.5" weight="bold" aria-hidden /> : null}
                      {cell.mark ? <span className="text-2xs font-semibold" aria-hidden>{cell.mark}</span> : null}
                      <span className="sr-only">{text}</span>
                    </>
                  )
                  return (
                    <td key={column?.key ?? index} className={cn("p-0", column?.shaded && "bg-[var(--color-surface-3)]")}>
                      {cell.href && (cell.status as string) !== "na" ? (
                        <Link
                          href={cell.href}
                          title={text}
                          scroll={linkNavigation?.scroll}
                          replace={linkNavigation?.replace}
                          aria-current={cell.selected ? "true" : undefined}
                          className={cn("flex items-center justify-center rounded-[var(--radius-sm)] hover:ring-1 hover:ring-[var(--color-border-control)] focus-visible:outline-2 focus-visible:outline-offset-1", cellSize, style, cell.selected && SELECTED_STYLE)}
                        >
                          {glyph}
                        </Link>
                      ) : (
                        <span title={text} aria-current={cell.selected ? "true" : undefined} className={cn("flex items-center justify-center rounded-[var(--radius-sm)]", cellSize, style, cell.selected && SELECTED_STYLE)}>
                          {glyph}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {legendPlacement === "bottom" && legendList}
    </div>
  )
}
