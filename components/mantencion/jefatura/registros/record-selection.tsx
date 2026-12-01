"use client"

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ListChecks } from "@phosphor-icons/react"
import { markRecordsReviewedAction } from "@/app/(app)/mantencion/registros/[id]/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { MAX_REVIEW_BATCH, isReviewableRecord, isSelectableForReview, summarizeRecordSelection } from "@/lib/mantencion/record-review-batch"
import { plural } from "@/lib/mantencion/format"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"

/**
 * Elegir registros de la página para marcarlos como revisados de una vez. La lista
 * (`RecordsTable`) es un componente de servidor y dibuja la tabla y las tarjetas a la vez, así
 * que la selección vive aquí, en un contexto: cada casilla de cualquiera de los dos árboles lee
 * y escribe el mismo conjunto, y la barra y «Seleccionar todos» viven una sola vez sobre la lista.
 *
 * Sin proveedor (quien no revisa) las casillas no se dibujan. La lógica de qué se puede elegir
 * y el tope son de `lib/mantencion/record-review-batch.ts`; el servidor vuelve a exigirlo todo.
 */

interface SelectableRow {
  id: string
  status: string
  review: string
  /** Quien mira puede actuar sobre el registro (su faena o lo propio). Lo de otra faena no se elige (UI-REG-7). */
  canAct: boolean
  /** Lo firmó o lo ejecutó quien mira: no se revisa lo propio (UI-REG-4). */
  ownRecord: boolean
  /**
   * Tiene alguna alerta: «Seleccionar todos» no lo incluye —se revisa de a uno— y la barra lo cuenta si se eligió a
   * mano (UI-REG-21).
   */
  alerted: boolean
}

interface SelectionContextValue {
  /** Registros de la página que admiten revisión. */
  reviewable: SelectableRow[]
  /** Los que «Seleccionar todos» elige: los que admiten revisión y no tienen alerta. */
  bulk: SelectableRow[]
  selected: ReadonlySet<string>
  toggle: (id: string, on: boolean) => void
  setAll: (on: boolean) => void
  clear: () => void
}

const SelectionContext = createContext<SelectionContextValue | null>(null)

export function RecordSelectionProvider({ rows, children }: { rows: SelectableRow[]; children: ReactNode }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const reviewable = useMemo(() => rows.filter(isSelectableForReview), [rows])
  const bulk = useMemo(() => reviewable.filter((row) => !row.alerted), [reviewable])
  // Lo que ya no está en la página, o ya no admite revisión (se revisó, cambió de pestaña), sale solo de la selección.
  const effective = useMemo(() => new Set(summarizeRecordSelection(reviewable, selected).ids), [reviewable, selected])

  const value = useMemo<SelectionContextValue>(() => ({
    reviewable,
    bulk,
    selected: effective,
    toggle: (id, on) => setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(id); else next.delete(id)
      return next
    }),
    // Lo que tiene alerta no entra en «todos»: se mira de a uno. Si ya se eligió a mano, se respeta.
    setAll: (on) => setSelected((current) => on ? new Set([...current, ...bulk.map((row) => row.id)]) : new Set()),
    clear: () => setSelected(new Set()),
  }), [reviewable, bulk, effective])

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>
}

/** La casilla de una fila. No se dibuja sin proveedor ni para un registro que no admite revisión. */
export function RecordSelectCheckbox({ row, folio }: { row: Pick<SelectableRow, "id" | "status" | "review" | "canAct" | "ownRecord">; folio: string }) {
  const selection = useContext(SelectionContext)
  if (!selection || !isSelectableForReview(row)) return null
  return (
    <Checkbox
      label={`Elegir el registro ${folio}`}
      labelHidden
      checked={selection.selected.has(row.id)}
      onChange={(event) => selection.toggle(row.id, event.target.checked)}
    />
  )
}

/**
 * Por qué una fila que admite revisión no lleva casilla: es de quien mira (UI-REG-4). Discreto, bajo el folio. Sólo
 * con proveedor (quien revisa): a quien no revisa no le falta ninguna casilla que explicar.
 */
export function RecordOwnNote({ row }: { row: Pick<SelectableRow, "status" | "review" | "canAct" | "ownRecord"> & { ownedAs?: "registro" | "ejecucion" | null } }) {
  const selection = useContext(SelectionContext)
  if (!selection || !row.ownRecord || !row.canAct || !isReviewableRecord(row)) return null
  return <span className="block text-xs font-normal text-[var(--color-text-muted)]">{row.ownedAs === "ejecucion" ? "Lo hiciste tú" : "Lo registraste tú"}</span>
}

/** «Seleccionar todos los de esta página»: los que admiten revisión y no tienen alerta. */
export function RecordsSelectAll() {
  const selection = useContext(SelectionContext)
  const ref = useRef<HTMLInputElement>(null)
  const bulk = selection?.bulk ?? []
  const total = bulk.length
  const all = total > 0 && bulk.every((row) => selection?.selected.has(row.id))
  const count = selection?.selected.size ?? 0
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && !all
  }, [count, all])
  if (!selection || total < 2) return null
  return (
    // En el teléfono la fila mide 44 px de alto para el pulgar; en escritorio, la de siempre.
    <div className="px-1 [&>label]:min-h-11 sm:[&>label]:min-h-6">
      <Checkbox
        ref={ref}
        label="Seleccionar todos los de esta página"
        checked={all}
        onChange={(event) => selection.setAll(event.target.checked)}
      />
    </div>
  )
}

/**
 * La barra del lote. Sin diálogo de confirmación: marcar como revisado no es destructivo (decisión
 * del usuario: sólo se confirma lo destructivo). Al terminar avisa con un toast —cuántos se marcaron
 * y cuántos se saltaron— y refresca la lista. Observar y anular siguen siendo caso por caso.
 */
export function RecordsBulkBar() {
  const selection = useContext(SelectionContext)
  const router = useRouter()
  const { pending, message, run } = useOperation()
  if (!selection || selection.selected.size === 0) return null

  const ids = summarizeRecordSelection(selection.reviewable, selection.selected)
  const count = ids.count
  // Lo que se lleva de la página con algo que mirar antes de marcarlo. Sin confirmación: marcar no es destructivo.
  const chosen = new Set(ids.ids)
  const chosenRows = selection.reviewable.filter((row) => chosen.has(row.id))
  const alerted = chosenRows.filter((row) => row.alerted).length
  const observed = chosenRows.filter((row) => row.review === "observado").length
  const attention = [alerted > 0 ? plural(alerted, "con alerta", "con alertas") : null, observed > 0 ? plural(observed, "observado", "observados") : null]
    .filter(Boolean).join(" y ")
  // Lo que tiene alerta y quedó fuera: «Seleccionar todos» no lo toma, y la barra lo dice para que no se pierda.
  const leftOut = selection.reviewable.filter((row) => row.alerted && !chosen.has(row.id)).length

  function submit() {
    if (!selection || ids.tooMany) return
    run(
      () => markRecordsReviewedAction({ recordIds: ids.ids }),
      (result) => {
        const marked = (result.data as { marked?: number } | undefined)?.marked ?? 0
        const text = result.message ?? "Registros revisados"
        if (marked > 0) toast.success(text)
        else toast.info(text)
        selection.clear()
        router.refresh()
      },
    )
  }

  return (
    <div role="region" aria-label="Registros elegidos" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-xl)] border border-[var(--color-success-line)] bg-[var(--color-success-tint)] px-4 py-3">
      <ListChecks size={18} className="shrink-0 text-[var(--color-success-ink)]" aria-hidden />
      <p className="text-sm font-semibold text-[var(--color-success-ink)]">{plural(count, "registro elegido", "registros elegidos")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="primary" onClick={submit} loading={pending} disabled={pending || ids.tooMany}>
          {count === 1 ? "Marcar 1 como revisado" : `Marcar ${count} como revisados`}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={selection.clear} disabled={pending}>Quitar selección</Button>
      </div>
      {attention ? (
        <p className="basis-full text-xs text-[var(--color-success-ink)]">
          De ellos, {attention}.{observed > 0 ? " Un observado sin respuesta del mecánico se cierra sin respuesta al marcarlo." : ""}
        </p>
      ) : null}
      {leftOut > 0 ? (
        <p className="basis-full text-xs text-[var(--color-success-ink)]">
          {leftOut === 1 ? "1 con alerta no se incluye: revísalo por separado." : `${leftOut} con alerta no se incluyen: revísalos uno a uno.`}
        </p>
      ) : null}
      {ids.tooMany ? <p className="basis-full text-xs text-[var(--color-success-ink)]">Elige hasta {MAX_REVIEW_BATCH} registros por vez.</p> : null}
      {message ? <p role="alert" className="basis-full text-sm text-[var(--color-danger-ink)]">{message}</p> : null}
    </div>
  )
}
