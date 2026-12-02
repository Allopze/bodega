"use client"

import * as React from "react"
import { CaretDown, CaretRight, Check } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { formatReading, plural } from "@/lib/mantencion/format"
import { mantEquipmentFeatureLabels } from "@/lib/mantencion/features"
import type { MantUnit } from "@/lib/mantencion/types"
import type { EditorGroup, EditorInterval, EditorItem } from "@/lib/services/mantencion/schedules"
import type { GridNavigation } from "./use-grid-navigation"

/** Id de la última «columna» de la matriz, la de «Quitar»: forma parte del recorrido con flechas. */
export const REMOVE_COLUMN = "__quitar__"
/** Columna «Editar» de cada ítem (detalle y condición), justo antes de «Quitar». */
export const EDIT_COLUMN = "__editar__"

/** Ids de las filas de un solo botón de cada sistema en la rejilla de teclado. */
export const toggleRowId = (groupId: string) => `g:${groupId}`
export const addRowId = (groupId: string) => `a:${groupId}`

/**
 * Primera columna («Ítem»): fija a la izquierda cuando la tabla se desplaza en
 * horizontal (móvil), con una línea a la derecha para separarla de las casillas que pasan por debajo.
 */
export const FIRST_COLUMN_CLASS = "left-0 bg-[var(--color-surface)] max-md:shadow-[1px_0_0_0_var(--color-border)]"

/** Ancho de lo que va dentro de una fila que abarca toda la tabla: cabe en la pantalla y se queda fijo al desplazar. */
const PINNED_WIDTH = "sticky left-0 w-[min(100%,calc(100vw-2rem))]"

/**
 * «Editar» y «Quitar» aparecen al pasar el mouse o al enfocar la fila; con pantalla táctil (sin hover) quedan siempre visibles.
 * En móvil miden 44 px de alto y de ancho; desde `sm` vuelven a su tamaño compacto.
 */
const ROW_ACTION_CLASS = cn(
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-xs font-medium sm:min-h-7 sm:min-w-0 sm:py-1",
  "focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]",
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/row:opacity-100",
  "[@media(hover:hover)]:group-focus-within/row:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100",
)
const EDIT_CLASS = cn(ROW_ACTION_CLASS, "text-[var(--color-primary-ink)] hover:bg-[var(--color-primary-tint)]")
const REMOVE_CLASS = cn(ROW_ACTION_CLASS, "text-[var(--color-danger-ink)] hover:bg-[var(--color-danger-tint)]")

/**
 * Una casilla de la matriz. El nombre dice ítem e intervalo (y si la columna está por
 * revisar, que sólo se ve por el tinte); el estado lo da `aria-pressed`, que además se
 * anuncia solo al marcar. Mide 44 px en móvil y 28 px desde `sm`.
 */
function Cell({ item, interval, unit, applies, review, grid, onToggle }: {
  item: EditorItem
  interval: EditorInterval
  unit: MantUnit
  applies: boolean
  review: boolean
  grid: GridNavigation
  onToggle: (next: boolean) => void
}) {
  return (
    <td className={cn("px-1 py-0.5 text-center sm:py-1", review && "bg-[var(--color-warning-tint)]/60")}>
      <button
        type="button"
        {...grid.cell(item.id, interval.id)}
        aria-pressed={applies}
        aria-label={`${item.name} en ${formatReading(interval.value, unit)}${review ? " (columna por revisar)" : ""}`}
        onClick={() => onToggle(!applies)}
        className={cn(
          "inline-flex h-11 w-11 scroll-mt-16 items-center justify-center rounded-md border transition-colors duration-[var(--duration-fast)] sm:h-7 sm:w-7",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)]",
          applies
            ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
            : "border-[var(--color-border-control)] bg-[var(--color-surface)] text-transparent hover:border-[var(--color-border-control-hover)]",
        )}
      >
        <Check size={14} weight="bold" aria-hidden />
      </button>
    </td>
  )
}

/** Fila para escribir un ítem nuevo dentro de un sistema; queda abierta para cargar varios seguidos. */
function AddItemRow({ group, colSpan, busy, onAdd, onClose }: {
  group: EditorGroup
  colSpan: number
  busy: boolean
  onAdd: (name: string) => Promise<boolean>
  onClose: () => void
}) {
  const [name, setName] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => inputRef.current?.focus(), [])

  async function submit() {
    if (!name.trim()) { inputRef.current?.focus(); return }
    if (await onAdd(name)) { setName(""); inputRef.current?.focus() }
  }

  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-2">
        <form className={cn(PINNED_WIDTH, "flex flex-wrap items-center gap-2")} onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <label className="sr-only" htmlFor={`add-item-${group.id}`}>Nuevo ítem en {group.name}</label>
          <Input
            ref={inputRef}
            id={`add-item-${group.id}`}
            value={name}
            maxLength={120}
            autoComplete="off"
            placeholder={`Nombre del ítem en ${group.name}`}
            className="max-w-md flex-1"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") onClose() }}
          />
          <Button type="submit" variant="secondary" size="sm" loading={busy}>Agregar</Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>Listo</Button>
        </form>
      </td>
    </tr>
  )
}

export function ScheduleMatrixGroup({ group, intervals, unit, cells, grid, collapsed, searching, adding, busy, onToggleGroup, onToggleCell, onEdit, onRemove, onStartAdd, onStopAdd, onAddItem }: {
  group: EditorGroup
  intervals: EditorInterval[]
  unit: MantUnit
  cells: Record<string, boolean>
  grid: GridNavigation
  collapsed: boolean
  searching: boolean
  adding: boolean
  busy: boolean
  onToggleGroup: () => void
  onToggleCell: (item: EditorItem, interval: EditorInterval, next: boolean) => void
  /** Abre la edición del detalle y la condición del ítem (acción «Editar»). */
  onEdit: (item: EditorItem) => void
  onRemove: (item: EditorItem) => void
  onStartAdd: () => void
  onStopAdd: () => void
  onAddItem: (name: string) => Promise<boolean>
}) {
  const colSpan = intervals.length + 2
  const Caret = collapsed ? CaretRight : CaretDown
  return (
    <tbody>
      <tr className="bg-[var(--color-surface-2)]">
        <th scope="rowgroup" colSpan={colSpan} className="px-2 py-1 text-left font-normal">
          <button
            type="button"
            {...grid.single(toggleRowId(group.id))}
            aria-expanded={!collapsed}
            onClick={onToggleGroup}
            className={cn(PINNED_WIDTH, "flex min-h-11 items-center gap-2 rounded-md px-1 text-left hover:bg-[var(--color-chrome-hover)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] sm:min-h-9")}
          >
            <Caret size={14} weight="bold" aria-hidden />
            <span className="text-sm font-semibold text-[var(--color-text)]">{group.name}</span>
            <span className="font-mono text-xs text-[var(--color-text-muted)]">{plural(group.items.length, "ítem", "ítems")}</span>
          </button>
        </th>
      </tr>
      {!collapsed && group.items.map((item) => (
        <tr key={item.id} className="group/row border-b border-[var(--color-border)] hover:bg-[var(--color-surface-2)]/60">
          <th scope="row" className={cn(FIRST_COLUMN_CLASS, "sticky z-[5] px-3 py-1.5 text-left text-sm font-normal text-[var(--color-text)] group-hover/row:bg-[var(--color-surface-2)]")}>
            {item.name}
            {item.note && <Badge variant="signal" size="sm" className="ml-2 align-middle">{item.note}</Badge>}
            {item.detail && <span className="block text-xs leading-snug text-[var(--color-text-muted)]">{item.detail}</span>}
            {item.requires && item.requires.length > 0 && (
              <Badge variant="outline" size="sm" className="mt-1 max-w-full whitespace-normal">{"Si tiene: " + mantEquipmentFeatureLabels(item.requires)}</Badge>
            )}
          </th>
          {intervals.map((interval) => (
            <Cell
              key={interval.id}
              item={item}
              interval={interval}
              unit={unit}
              applies={cells[`${item.id}:${interval.id}`] ?? false}
              review={interval.needsReview}
              grid={grid}
              onToggle={(next) => onToggleCell(item, interval, next)}
            />
          ))}
          {/* Separada de las casillas por su propio borde y espacio: un clic torpe en una casilla no quita el ítem. */}
          <td className="border-l border-[var(--color-border)] pl-3 pr-2 text-right">
            <div className="flex items-center justify-end gap-1">
              <button type="button" {...grid.cell(item.id, EDIT_COLUMN)} className={EDIT_CLASS} onClick={() => onEdit(item)} aria-label={"Editar detalle y condición de " + item.name}>Editar</button>
              <button type="button" {...grid.cell(item.id, REMOVE_COLUMN)} className={REMOVE_CLASS} onClick={() => onRemove(item)} aria-label={"Quitar " + item.name + " de la pauta"}>Quitar</button>
            </div>
          </td>
        </tr>
      ))}
      {!collapsed && !searching && (adding
        ? <AddItemRow group={group} colSpan={colSpan} busy={busy} onAdd={onAddItem} onClose={onStopAdd} />
        : (
          <tr>
            <td colSpan={colSpan} className="px-3 py-1">
              <button type="button" {...grid.single(addRowId(group.id))} onClick={onStartAdd} className="sticky left-0 min-h-11 rounded-md px-2 text-sm font-medium text-[var(--color-primary-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] sm:min-h-9">
                + Agregar ítem en {group.name}
              </button>
            </td>
          </tr>
        ))}
    </tbody>
  )
}
