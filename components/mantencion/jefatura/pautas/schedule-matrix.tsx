"use client"

import * as React from "react"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { EmptyState } from "@/components/ui/empty-state"
import { formatReading } from "@/lib/mantencion/format"
import { nameKey } from "@/lib/mantencion/normalize"
import type { MantUnit } from "@/lib/mantencion/types"
import type { EditorGroup, EditorInterval, EditorItem } from "@/lib/services/mantencion/schedules"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { addScheduleItemAction, setScheduleCellAction, setScheduleItemActiveAction } from "@/app/(app)/mantencion/pautas/[id]/actions"
import { SectionCard } from "../shared/section-card"
import { ScheduleAddSystem } from "./schedule-add-system"
import { addRowId, EDIT_COLUMN, FIRST_COLUMN_CLASS, REMOVE_COLUMN, ScheduleMatrixGroup, toggleRowId } from "./schedule-matrix-group"
import { ScheduleItemDialog } from "./schedule-item-dialog"
import { useGridNavigation } from "./use-grid-navigation"
import { toastWithUndo, useScheduleEdit } from "./use-schedule-edit"

const cellKey = (itemId: string, intervalId: string) => `${itemId}:${intervalId}`

/**
 * Matriz ítem × intervalo. El encabezado queda fijo al bajar (`sticky top-0`
 * mide contra el pozo del shell, que es el contenedor de scroll; por eso la
 * tabla no puede tener `overflow` propio en escritorio). Cada casilla se guarda
 * al instante: se pinta de inmediato (`useOptimistic`) y vuelve atrás sola si el
 * servidor la rechaza. Quitar un ítem lo inactiva y ofrece «Deshacer». El filtro
 * de la barra superior busca ítems por nombre. Para el teclado la matriz es una
 * sola parada de Tab (casillas, «Quitar», plegar sistema y «+ Agregar ítem»
 * incluidos) y las flechas se mueven por ella (`useGridNavigation`). En móvil la
 * columna «Ítem» queda fija a la izquierda al desplazar los intervalos.
 */
export function ScheduleMatrix({ scheduleId, unit, intervals, groups, headerTop = "top-0" }: {
  scheduleId: string
  unit: MantUnit
  intervals: EditorInterval[]
  groups: EditorGroup[]
  /** Clase `top-*` del encabezado fijo: más abajo cuando la barra de borrador está pegada arriba. */
  headerTop?: string
}) {
  const { searchQuery } = useSafeShellHeader()
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set())
  const [addingTo, setAddingTo] = React.useState<string | null>(null)
  // Ítem cuyo detalle y condición se editan ahora (diálogo «Editar»); `null` = ninguno.
  const [editing, setEditing] = React.useState<EditorItem | null>(null)
  const { pending, edit } = useScheduleEdit()

  const serverCells = React.useMemo(() => {
    const map: Record<string, boolean> = {}
    for (const group of groups) for (const item of group.items) for (const interval of intervals) map[cellKey(item.id, interval.id)] = item.applies[interval.id] ?? false
    return map
  }, [groups, intervals])
  const [cells, setCell] = React.useOptimistic(serverCells, (state, update: { key: string; applies: boolean }) => ({ ...state, [update.key]: update.applies }))
  const [, startCell] = React.useTransition()

  const needle = nameKey(searchQuery)
  const visibleGroups = React.useMemo(
    () => (needle ? groups.map((group) => ({ ...group, items: group.items.filter((item) => nameKey(item.name).includes(needle)) })).filter((group) => group.items.length > 0) : groups),
    [groups, needle],
  )

  // Filas que se ven (no plegadas ni filtradas) y columnas: una por intervalo y la de «Quitar».
  // Cada sistema aporta su botón de plegar, sus ítems y, si se puede agregar, «+ Agregar ítem»: filas de un solo botón.
  const { rowIds, singleRows } = React.useMemo(() => {
    const ids: string[] = []
    const single = new Set<string>()
    for (const group of visibleGroups) {
      const folded = !needle && collapsed.has(group.id)
      ids.push(toggleRowId(group.id))
      single.add(toggleRowId(group.id))
      if (folded) continue
      for (const item of group.items) ids.push(item.id)
      if (!needle && addingTo !== group.id) {
        ids.push(addRowId(group.id))
        single.add(addRowId(group.id))
      }
    }
    return { rowIds: ids, singleRows: single as ReadonlySet<string> }
  }, [visibleGroups, collapsed, needle, addingTo])
  const colIds = React.useMemo(() => [...intervals.map((interval) => interval.id), EDIT_COLUMN, REMOVE_COLUMN], [intervals])
  const grid = useGridNavigation(rowIds, colIds, singleRows)
  const hintId = React.useId()

  function toggleCell(item: EditorItem, interval: EditorInterval, applies: boolean) {
    startCell(async () => {
      setCell({ key: cellKey(item.id, interval.id), applies })
      const result = await setScheduleCellAction({ scheduleId, itemId: item.id, intervalId: interval.id, applies })
      if (!result.ok) toast.error(result.message)
    })
  }

  function removeItem(item: EditorItem) {
    grid.keepFocus()
    edit(
      () => setScheduleItemActiveAction({ scheduleId, itemId: item.id, active: false }),
      () => toastWithUndo(`«${item.name}» quitado de la pauta. Los registros ya firmados no cambian.`, () => {
        edit(() => setScheduleItemActiveAction({ scheduleId, itemId: item.id, active: true }), () => toast.success(`«${item.name}» volvió a la pauta.`))
      }),
    )
  }

  async function addItem(group: EditorGroup, name: string): Promise<boolean> {
    return new Promise((resolve) => {
      edit(
        () => addScheduleItemAction({ scheduleId, groupId: group.id, name }),
        (outcome) => { toast.success(outcome.message ?? "Ítem agregado."); resolve(true) },
        () => resolve(false),
      )
    })
  }

  const counts = intervals.map((interval) => groups.reduce((total, group) => total + group.items.filter((item) => cells[cellKey(item.id, interval.id)]).length, 0))

  return (
    <SectionCard
      title="Ítems por intervalo"
      action={(
        <details className="max-w-xs text-right text-sm">
          <summary className="cursor-pointer font-medium text-[var(--color-primary-ink)] hover:underline">¿Cómo se marca?</summary>
          <p className="mt-1 text-left text-[var(--color-text-muted)]">Marca en qué intervalos se hace cada ítem. Un ítem nuevo nace marcado en todos.</p>
        </details>
      )}
      className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
    >
      {groups.length === 0 ? (
        <EmptyState compact align="start" title="Esta pauta aún no tiene ítems" description="Agrega el primer sistema con su primer ítem abajo." />
      ) : (
        <div className="max-md:overflow-x-auto" aria-busy={pending}>
          <p id={hintId} className="sr-only">
            La matriz es una sola parada de tabulación: usa las flechas para moverte entre las casillas, Inicio y Fin para ir a los extremos de la fila, y Enter o espacio para marcar o desmarcar.
          </p>
          <table aria-describedby={hintId} className="w-full min-w-[34rem] border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Ítems de la pauta por intervalo</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(FIRST_COLUMN_CLASS, "sticky z-[15] min-w-40 border-y border-[var(--color-border)] px-3 py-2 text-left th-type", headerTop)}>Ítem</th>
                {intervals.map((interval) => (
                  <th
                    key={interval.id}
                    scope="col"
                    className={cn("sticky z-10 w-20 whitespace-nowrap border-y border-[var(--color-border)] bg-[var(--color-surface)] px-1 py-2 text-center font-mono text-xs font-semibold text-[var(--color-text)]", headerTop)}
                  >
                    {formatReading(interval.value, unit)}
                    {interval.needsReview && <>{" "}<span className="mt-0.5 block font-sans text-2xs font-semibold text-[var(--color-warning-ink)]">Por revisar</span></>}
                  </th>
                ))}
                <th scope="col" className={cn("sticky z-10 w-24 border-y border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-2", headerTop)}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            {visibleGroups.map((group) => (
              <ScheduleMatrixGroup
                key={group.id}
                group={group}
                intervals={intervals}
                unit={unit}
                cells={cells}
                grid={grid}
                collapsed={!needle && collapsed.has(group.id)}
                searching={!!needle}
                adding={addingTo === group.id}
                busy={pending}
                onToggleGroup={() => setCollapsed((current) => { const next = new Set(current); if (next.has(group.id)) next.delete(group.id); else next.add(group.id); return next })}
                onToggleCell={toggleCell}
                onEdit={setEditing}
                onRemove={removeItem}
                onStartAdd={() => setAddingTo(group.id)}
                onStopAdd={() => setAddingTo(null)}
                onAddItem={(name) => addItem(group, name)}
              />
            ))}
            {needle && visibleGroups.length === 0 && (
              <tbody><tr><td colSpan={intervals.length + 2} className="px-3 py-6 text-center text-[var(--color-text-muted)]">Ningún ítem coincide con «{searchQuery.trim()}».</td></tr></tbody>
            )}
            <tfoot>
              <tr className="bg-[var(--color-surface-2)] font-semibold">
                <th scope="row" className={cn(FIRST_COLUMN_CLASS, "sticky z-[5] bg-[var(--color-surface-2)] px-3 py-2 text-left")}>Ítems en el intervalo</th>
                {counts.map((count, index) => <td key={intervals[index]!.id} className="px-1 py-2 text-center font-mono tabular-nums">{count}</td>)}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <ScheduleAddSystem scheduleId={scheduleId} systems={groups.map((group) => group.name)} />
      {editing && <ScheduleItemDialog key={editing.id} scheduleId={scheduleId} item={editing} onClose={() => setEditing(null)} />}
    </SectionCard>
  )
}
