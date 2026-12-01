"use client"

import type { ReactNode } from "react"
import { PencilSimple } from "@phosphor-icons/react"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { PanelBlock } from "@/components/ui/dashboard-panel"
import { TableCell, TableCellNum } from "@/components/ui/table"
import { EQUIPMENT_STATE_LABEL, plural } from "@/lib/mantencion/format"
import { historyHref, parseHistoryParams } from "@/lib/mantencion/history-view"
import type { MantUnit } from "@/lib/mantencion/types"
import { equipmentAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import {
  PLANNING_STATE_NAME, estimateLine, isOnTime, planningStateOf, remainingText, remainingTone, timingDetail, timingText, timingTone, usageText, type PlanningTone,
} from "@/lib/services/mantencion/looker/planning-rules"
import type { PlanningRow } from "@/lib/services/mantencion/looker/types"
import { cn, formatDate, formatQty } from "@/lib/utils"
import { CrossFilterRow } from "./cross-filter-row"
import { ClearFiltersAction } from "./filter-bar"
import { EquipmentCell } from "./equipment-cell"

const TONE: Record<PlanningTone, string> = {
  ok: "text-[var(--color-success-ink)]",
  warn: "text-[var(--color-warning-ink)]",
  danger: "text-[var(--color-danger-ink)]",
  muted: "text-[var(--color-text-muted)]",
}

const NEG = Number.NEGATIVE_INFINITY
/**
 * Cabecera que puede partir en dos líneas («Lectura actual / (km)») en vez de ensanchar la tabla. El botón de orden
 * centra su texto por defecto: al partir, las líneas se alinean con la columna.
 */
const WRAP_HEAD = "whitespace-normal [&_button]:text-left"
const WRAP_HEAD_NUM = "whitespace-normal [&_button]:text-right"
/** Una palabra en una celda numérica («Sin lectura»): sans tenue, no mono (DESIGN.md). */
const WORD = "font-sans text-[var(--color-text-muted)]"

function numberText(value: number | null, unit: MantUnit): string {
  return value == null ? "—" : `${formatQty(value, undefined, { maximumFractionDigits: unit === "h" ? 1 : 0 })}`
}

/** Un valor con punto de color y texto: el estado nunca va sólo en el color. */
function ToneText({ tone, children, title }: { tone: PlanningTone; children: React.ReactNode; title?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", TONE[tone])} title={title}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  )
}

function Equipment({ row, selectedId, historyBase }: { row: PlanningRow; selectedId: string | null; historyBase: ReturnType<typeof parseHistoryParams> }) {
  const name = row.code || row.plate || "Equipo"
  return (
    <EquipmentCell
      plate={row.plate}
      code={row.code}
      type={row.typeName}
      sub={row.worksiteName}
      href={historyHref(historyBase, { vehicleId: row.vehicleId, period: "todo" })}
      linkTitle={`Ver el historial de mantenciones de ${name}`}
      filterAction={equipmentAction(row.vehicleId, selectedId === row.vehicleId)}
    />
  )
}

/**
 * La celda de una lectura que no existe: «Sin pauta», «Sin lecturas» o «Sin información de preventiva», la causa que
 * dice el estado del equipo (UI-PAN-4). Nunca un «Sin pauta» genérico.
 */
function noCalcText(row: PlanningRow): string {
  return EQUIPMENT_STATE_LABEL[row.state as keyof typeof EQUIPMENT_STATE_LABEL] ?? "Sin próxima calculada"
}

/**
 * El `title` de «¿A tiempo?»: cuándo tocaba y cuándo se hizo y, si jefatura saltó de hito, cuál cubrió. Es la celda
 * que reúne las antiguas «Tocaba a los» y «Se hizo a los» (crítica P2, 2026-12-01).
 */
function timingTitle(row: PlanningRow, unit: MantUnit): string {
  if (row.milestoneToConfirm) return "El hito de esta mantención está por confirmar: jefatura lo resuelve desde el registro."
  if (row.programmed == null) return row.real == null ? "Sin una mantención programada ni lectura de la última" : "Sin una mantención programada"
  const detail = timingDetail(row, unit) ?? `Tocaba el hito de ${numberText(row.programmed, unit)}; sin lectura de la última mantención`
  if (row.covered != null && row.covered !== row.programmed) return `${detail}. Se hizo el hito de ${numberText(row.covered, unit)} (salto decidido por jefatura).`
  return detail
}

/** Una cifra suelta en mono; la frase que la rodea queda en sans (DESIGN.md). */
function Figure({ children }: { children: ReactNode }) {
  return <span className="font-mono tabular-nums">{children}</span>
}

/**
 * «¿La última fue a tiempo?»: el veredicto arriba y, debajo y tenue, cuándo tocaba y cuándo se hizo.
 * El veredicto dice que habla de la ÚLTIMA mantención: «Última: 2.208 km tarde», para no leerlo junto a «Estado»
 * (que habla de la próxima) como si fueran lo mismo. Antes eran tres columnas
 * («Tocaba a los», «Se hizo a los», «¿A tiempo?») que a 1440 px empujaban «Faltan», «Fecha estimada» y «Estado» fuera
 * de la vista. El orden de la columna sigue siendo por la diferencia (`delta`).
 */
function Timing({ row, unit }: { row: PlanningRow; unit: MantUnit }) {
  const text = row.delta == null ? (row.milestoneToConfirm ? "Por confirmar" : "Sin dato") : timingText(row, unit)
  // «Última: a tiempo» / «Última: 350 km tarde»: la cifra con unidad va en mono; la frase, en sans.
  const shown = row.delta == null ? text : `Última: ${isOnTime(row) ? "a tiempo" : text}`
  const verdict = row.delta == null
    ? <span className={TONE.muted}>{text}</span>
    : <ToneText tone={timingTone(row)}><span className={/\d/.test(shown) ? "font-mono tabular-nums" : undefined}>{shown}</span></ToneText>
  // Con el hito por confirmar el veredicto ya lo dice: debajo sólo cuándo se hizo.
  const programmed = row.milestoneToConfirm || row.programmed == null ? null : <Figure>{numberText(row.programmed, unit)}</Figure>
  const real = row.real == null ? null : <Figure>{numberText(row.real, unit)}</Figure>
  return (
    <>
      <span className="block">{verdict}</span>
      {(programmed || real) && (
        <span className="mt-0.5 block text-2xs text-[var(--color-text-muted)]">
          {programmed && <>Tocaba {programmed}</>}
          {programmed && real && " · "}
          {real && <>{programmed ? "se hizo" : "Se hizo a los"} {real}</>}
        </span>
      )}
    </>
  )
}

function LastMaintenance({ row, unit }: { row: PlanningRow; unit: MantUnit }) {
  const every = row.frequency ?? row.base
  return (
    <>
      {row.lastDate
        ? <span className="block font-mono text-xs tabular-nums">{formatDate(row.lastDate)}</span>
        : <span className={cn("block text-xs", TONE.muted)}>Sin mantención</span>}
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-[var(--color-text-muted)]">
        {/* Una frase («Cada 10.000 km»): sans tenue con cifras tabulares, no mono (DESIGN.md: mono sólo para el dato suelto). */}
        {every ? <span className="tabular-nums">Cada {numberText(every, unit)} {unit === "km" ? "km" : "h"}</span> : null}
        {row.manual && (
          <span className="inline-flex items-center gap-1 text-[var(--color-warning-ink)]" title={row.manualReason ? `Salto decidido por jefatura: ${row.manualReason}` : "Salto decidido por jefatura"}>
            <PencilSimple size={11} weight="bold" aria-hidden />
            Salto
            <span className="sr-only">{row.manualReason ?? "decidido por jefatura"}</span>
          </span>
        )}
        {row.declared && (
          <span title={row.evidence ? `Respaldo: ${row.evidence}` : "Preventiva declarada"}>Declarada</span>
        )}
      </span>
    </>
  )
}

/**
 * «Detalle por equipo»: la tabla de Planificación de la unidad de la pestaña. La patente lleva al historial del
 * equipo y el embudo de al lado lo filtra (`x_equipo`): son dos controles distintos y ninguno hace las dos cosas. El
 * clic del mouse en el resto de la fila también filtra (`CrossFilterRow`); el teclado usa el embudo. La tabla no
 * se filtra a sí misma por el equipo elegido: sigue completa y sólo resalta su fila.
 */
export function PlanningTable({
  title,
  unit,
  rows,
  selectedId,
  today,
  note,
  emptyTitle,
  emptyDescription,
  clearHref,
  footer,
}: {
  title: string
  unit: MantUnit
  rows: PlanningRow[]
  selectedId: string | null
  /** Hoy en Chile: la base de los enlaces al historial. */
  today: string
  /** Texto bajo el encabezado de la tabla. Opcional: la pregunta ya la dice la sección (UI-PAN-14). */
  note?: string
  emptyTitle: string
  emptyDescription: string
  /** Quitar los filtros de la barra: el CTA del estado vacío (UI-PAN-31). */
  clearHref?: string
  /** Pie bajo la tabla: la fila «Sin fecha estimada (N)» (UI-PAN-1). */
  footer?: ReactNode
}) {
  const symbol = unit
  const historyBase = parseHistoryParams({}, today)
  // Las columnas de lectura llevan la unidad: «Lectura actual (km)» (UI-PAN-16). Ocho columnas, no diez: «Tocaba a los» y
  // «Se hizo a los» van dentro de «¿A tiempo?» y «Estado» sube junto al equipo, así a 1440 px se leen «Estado», «Faltan» y
  // «Fecha estimada» sin desplazar de lado (crítica P2, 2026-12-01). Las cabeceras pueden partir en dos líneas
  // (`whitespace-normal`): la tabla prefiere una cabecera de dos líneas a una columna fuera de la vista.
  const columns: ColumnDef[] = [
    { key: "plate", label: "Equipo", sortable: true, width: "w-40", sortValue: (row: PlanningRow) => row.code || row.plate },
    { key: "state", label: "Estado", sortable: true, width: WRAP_HEAD, sortValue: (row: PlanningRow) => row.remaining ?? Number.POSITIVE_INFINITY },
    { key: "lastDate", label: "Última mantención", sortable: true, width: WRAP_HEAD, sortValue: (row: PlanningRow) => row.lastDate ?? "" },
    { key: "timing", label: "¿La última fue a tiempo?", sortable: true, width: WRAP_HEAD, sortValue: (row: PlanningRow) => row.delta ?? Number.POSITIVE_INFINITY },
    { key: "current", label: `Lectura actual (${symbol})`, numeric: true, sortable: true, width: WRAP_HEAD_NUM, sortValue: (row: PlanningRow) => row.current ?? NEG },
    { key: "next", label: `Próxima a los (${symbol})`, numeric: true, sortable: true, width: WRAP_HEAD_NUM, sortValue: (row: PlanningRow) => row.next ?? NEG },
    { key: "remaining", label: `Faltan (${symbol})`, numeric: true, sortable: true, width: WRAP_HEAD_NUM, sortValue: (row: PlanningRow) => row.remaining ?? Number.POSITIVE_INFINITY },
    { key: "estimated", label: "Fecha estimada", sortable: true, width: WRAP_HEAD, sortValue: (row: PlanningRow) => row.estimatedDate ?? "9999-12-31" },
  ]

  return (
    <PanelBlock span="full" padding="none">
      <div className="border-b border-[var(--color-border)] px-4 py-3 md:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {/* El título visible es el `h2` de la sección: aquí sólo el nombre accesible, para no repetirlo. */}
          <h3 className="sr-only">{title}</h3>
          {note && <p className="max-w-4xl text-xs text-[var(--color-text-muted)]">{note}</p>}
          <p className="text-xs tabular-nums text-[var(--color-text-muted)]">{plural(rows.length, "equipo", "equipos")}</p>
        </div>
      </div>
      <DataTable
        caption={title}
        columns={columns}
        rows={rows}
        searchKeys={["code", "plate", "typeName", "worksiteName", "scheduleName"]}
        disableInternalSearch
        hideDensityToggle
        stickyFirstColumn
        scrollHint
        framed={false}
        pageSize={50}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        emptyAction={clearHref ? <ClearFiltersAction href={clearHref} /> : undefined}
        tableClassName="text-xs"
        renderRow={(row) => {
          const action = equipmentAction(row.vehicleId, selectedId === row.vehicleId)
          const remainingToneOf = remainingTone(row)
          const estimate = estimateLine(row)
          const usage = usageText(row, unit)
          const state = planningStateOf(row)
          return (
            <CrossFilterRow key={row.vehicleId} action={action} active={selectedId === row.vehicleId}>
              <TableCell>
                <Equipment row={row} selectedId={selectedId} historyBase={historyBase} />
              </TableCell>
              <TableCell>
                {row.remaining == null ? <span className={TONE.muted}>{noCalcText(row)}</span> : <ToneText tone={remainingToneOf}>{PLANNING_STATE_NAME[state]}</ToneText>}
              </TableCell>
              <TableCell nowrap>
                <LastMaintenance row={row} unit={unit} />
              </TableCell>
              <TableCell nowrap title={timingTitle(row, unit)}>
                <Timing row={row} unit={unit} />
              </TableCell>
              <TableCellNum className={row.current == null ? WORD : undefined} title={row.current == null ? "El equipo no tiene lecturas" : undefined}>
                {row.current == null ? "Sin lectura" : numberText(row.current, unit)}
              </TableCellNum>
              {/* Sin próxima, la causa ya está en «Estado»: aquí sólo la raya, con la causa en el `title`. */}
              <TableCellNum className={row.next == null ? TONE.muted : undefined} title={row.next == null ? noCalcText(row) : undefined}>
                {row.next == null ? "—" : numberText(row.next, unit)}
              </TableCellNum>
              <TableCellNum className={row.remaining != null && row.remaining <= 0 ? "font-sans" : undefined} title={row.remaining == null ? "Sin pauta, sin lectura o sin preventiva" : remainingText(row.remaining, unit) ?? undefined}>
                {row.remaining == null ? (
                  <span className={TONE.muted}>—</span>
                ) : (
                  <ToneText tone={remainingToneOf}>
                    {row.remaining <= 0 ? remainingText(row.remaining, unit) : `${numberText(row.remaining, unit)} ${symbol}`}
                  </ToneText>
                )}
              </TableCellNum>
              <TableCell nowrap>
                <span className={cn("font-mono text-xs tabular-nums", row.estimatedDate ? undefined : TONE.muted)} title={estimate.title}>{estimate.text}</span>
                {usage && <span className="mt-0.5 block font-mono text-2xs tabular-nums text-[var(--color-text-muted)]">{usage}</span>}
              </TableCell>
            </CrossFilterRow>
          )
        }}
        renderMobileCard={(row) => {
          const estimate = estimateLine(row)
          return (
            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <div className="flex items-start justify-between gap-2">
                <Equipment row={row} selectedId={selectedId} historyBase={historyBase} />
                <ToneText tone={remainingTone(row)}>{PLANNING_STATE_NAME[planningStateOf(row)]}</ToneText>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <div><dt className="text-[var(--color-text-muted)]">Última mantención</dt><dd className={row.lastDate ? "font-mono tabular-nums" : TONE.muted}>{row.lastDate ? formatDate(row.lastDate) : "Sin mantención"}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">¿La última fue a tiempo?</dt><dd className={cn(row.delta != null && /\d/.test(timingText(row, unit)) && "font-mono tabular-nums", TONE[timingTone(row)])}>{row.delta == null ? (row.milestoneToConfirm ? "Por confirmar" : "—") : timingText(row, unit)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Tocaba / se hizo ({symbol})</dt><dd className="font-mono tabular-nums">{row.milestoneToConfirm ? "Por confirmar" : numberText(row.programmed, unit)} / {numberText(row.real, unit)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Actual / próxima ({symbol})</dt><dd className="font-mono tabular-nums">{numberText(row.current, unit)} / {row.next == null ? noCalcText(row) : numberText(row.next, unit)}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Faltan</dt><dd className={cn("font-mono tabular-nums", TONE[remainingTone(row)])}>{remainingText(row.remaining, unit) ?? "—"}</dd></div>
                <div><dt className="text-[var(--color-text-muted)]">Fecha estimada</dt><dd className="font-mono tabular-nums" title={estimate.title}>{estimate.text}</dd></div>
              </dl>
            </div>
          )
        }}
      />
      {footer}
    </PanelBlock>
  )
}
