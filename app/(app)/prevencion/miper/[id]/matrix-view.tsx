"use client"

import { useLayoutEffect, useMemo, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { SegmentedControl } from "@/components/ui/segmented-control"
import type { CompletenessIssue } from "@/lib/prevention/miper/completeness"
import type { ActivityNode } from "@/lib/prevention/miper/matrix-tree"
import { countOf } from "@/lib/utils"
import type { EntryChange } from "@/lib/prevention/miper/snapshot"
import type { MatrixPresentation } from "@/lib/prevention/miper/workspace-url"
import { ActivitySection } from "./activity-section"
import { BulkBar } from "./bulk-bar"
import type { BulkContext } from "./bulk-shared"
import { useRiskSelection } from "./use-risk-selection"
import { readCollapsedActivities, useRestoreWorkspaceScroll, writeCollapsedActivities } from "./workspace-memory"

export function MatrixView({ matrixId, tree, filtered, editable, incomplete, observed, changes, issuesByEntry, onNewTask, onClearFilters, toolbar, bulk, presentation, onPresentationChange, positionView }: {
  matrixId: string
  presentation?: MatrixPresentation
  onPresentationChange?: (presentation: MatrixPresentation) => void
  /** La vista «Por puesto» (RIE-02). Sin ella el conmutador sigue con dos presentaciones. */
  positionView?: ReactNode
  tree: ActivityNode[]; filtered: boolean; editable: boolean
  incomplete: ReadonlySet<string>; observed: ReadonlySet<string>; changes: Map<string, EntryChange>; issuesByEntry: Map<string, CompletenessIssue[]>
  onNewTask: () => void
  /** Quita todos los filtros de la matriz (la CTA del estado vacío filtrado, regla A4). */
  onClearFilters: () => void
  /** La barra de filtros la arma el workspace (necesita la URL); queda como ranura para probar la vista sin ella. */
  toolbar?: (state: { filtered: boolean }) => ReactNode
  /** Acciones masivas (Fase D): sólo con edición y en resultados, con o sin filtros. */
  bulk?: BulkContext
}) {
  const byPosition = presentation === "puesto" && positionView !== undefined
  const results = !byPosition && (presentation ? presentation === "resultados" : filtered)
  // Abrir una tarea desmonta la matriz: lo plegado se recuerda por matriz en
  // `sessionStorage`. Se lee en un efecto de layout —antes de pintar, sin
  // desfasar la hidratación— y se escribe en cada cambio.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  useLayoutEffect(() => { setCollapsed(readCollapsedActivities(matrixId)) }, [matrixId])
  useRestoreWorkspaceScroll()
  const update = (next: Set<string>) => { setCollapsed(next); writeCollapsedActivities(matrixId, next) }
  const collapsedAll = tree.length > 0 && tree.every((activity) => collapsed.has(activity.key))
  const toggleAll = () => update(collapsedAll ? new Set() : new Set(tree.map((activity) => activity.key)))
  const toggle = (key: string) => { const next = new Set(collapsed); if (next.has(key)) next.delete(key); else next.add(key); update(next) }
  // La presentación de resultados expone todos los riesgos del árbol (con o sin filtros).
  const matching = useMemo(() => (results ? tree.flatMap((activity) => activity.tasks.flatMap((task) => task.matching)) : []), [results, tree])
  const selection = useRiskSelection(matching)
  // Volver a estructura termina la selección; quitar filtros no cambia una presentación explícita.
  const [wasResults, setWasResults] = useState(results)
  if (wasResults !== results) {
    setWasResults(results)
    if (!results) selection.stop()
  }
  const selecting = Boolean(bulk) && results && selection.selecting
  return (
    <div className="space-y-3">
      {/* Los filtros son de la matriz por actividad y la lista: «Por puesto» muestra todos los puestos. */}
      {!byPosition && toolbar?.({ filtered })}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{byPosition ? "Por puesto" : results ? "Lista de riesgos" : "Por actividades y tareas"}</h2>
          <p className="text-xs text-[var(--color-text-muted)]">{byPosition ? "Los riesgos de cada puesto y su cargo en la nómina de la faena." : results ? `${countOf(matching.length, "riesgo")}${filtered ? " con los filtros actuales" : " en toda la matriz"}` : filtered ? "Actividades y tareas con riesgos que coinciden con los filtros." : "Abre una tarea para consultar y completar sus riesgos."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onPresentationChange && <SegmentedControl variant="segmented" ariaLabel="Presentación de la matriz" items={[
            { key: "estructura", label: "Por actividad", active: !results && !byPosition, onClick: () => onPresentationChange("estructura") },
            { key: "resultados", label: "Lista de riesgos", active: results, onClick: () => onPresentationChange("resultados") },
            ...(positionView !== undefined ? [{ key: "puesto", label: "Por puesto", active: byPosition, onClick: () => onPresentationChange("puesto") }] : []),
          ]} />}
          {!results && !byPosition && tree.length > 0 && <Button size="sm" variant="secondary" onClick={toggleAll}>{collapsedAll ? "Expandir todo" : "Contraer todo"}</Button>}
          {!byPosition && bulk && tree.length > 0 && (results || onPresentationChange) && <Button size="sm" variant="secondary" onClick={() => {
            if (selecting) selection.stop()
            else { onPresentationChange?.("resultados"); selection.start() }
          }}>{selecting ? "Terminar selección" : "Seleccionar riesgos"}</Button>}
          {selecting && <Button size="sm" variant="ghost" onClick={selection.selectAll}>Seleccionar los {matching.length} resultados</Button>}
        </div>
      </div>
      {byPosition ? positionView : tree.length === 0 ? (
        filtered
          // La barra ya ofrece «Limpiar filtros»: el CTA del vacío dice lo que logra, no repite el nombre (QA A2, fila 6).
          ? <EmptyState title="Ningún riesgo coincide con los filtros" description="Quita algún filtro o cambia la búsqueda." action={<Button variant="secondary" onClick={onClearFilters}>Ver todos los riesgos</Button>} />
          : <EmptyState title="Esta MIPER todavía no tiene riesgos" description="Empieza por una tarea: indica la actividad, la tarea y el puesto, y después sus peligros." action={editable ? <Button onClick={onNewTask}>Nueva tarea</Button> : undefined} />
      ) : tree.map((activity) => (
        <ActivitySection key={activity.key} activity={activity} expanded={results || !collapsed.has(activity.key)} onToggle={() => toggle(activity.key)}
          filtered={results} incomplete={incomplete} observed={observed} changes={changes} issuesByEntry={issuesByEntry} selection={selecting ? selection : null} />
      ))}
      {bulk && selecting && <BulkBar selected={selection.selected} context={bulk} onClear={selection.clear} />}
    </div>
  )
}
