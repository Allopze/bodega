"use client"

import * as React from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"

import { CheckCircle, X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { bulkApproveRequestAction } from "./actions"
import { pluralize } from "@/lib/utils"

/**
 * E-3 · Barra de acciones en lote de la bandeja de aprobaciones.
 *
 * Aparece sólo cuando hay selección, y colapsa N decisiones en una. Se apoya en
 * `bulkApproveRequestAction`, que **valida el alcance ítem por ítem**
 * (`canAccessWorksite` + rol para EPP) y descarta los no permitidos informando
 * cuántos quedaron fuera — por eso es seguro seleccionar a través de varias
 * solicitudes y no sólo dentro de una.
 *
 * Es `sticky` al pie y no `fixed`: la selección se hace recorriendo la lista, así
 * que la barra tiene que seguir visible — pero `fixed` se posiciona respecto al
 * viewport y se metería debajo del sidebar en desktop. `sticky` dentro del
 * contenedor de scroll respeta su ancho sin necesidad de conocerlo.
 */
export function BulkApproveBar({
  selectedIds,
  onClear,
}: {
  selectedIds: string[]
  onClear: () => void
}) {
  const [state, action] = useFormAction(bulkApproveRequestAction, { initialState: INITIAL_STATE })
  const handledState = React.useRef(state)

  React.useEffect(() => {
    // Cada resultado se atiende una vez: el efecto también se re-dispara cuando
    // cambia `onClear`. La guarda compara el resultado y no su texto, porque la
    // barra sigue montada y dos aprobaciones seguidas pueden decir lo mismo
    // («2 solicitudes aprobadas»): con el texto, la segunda no avisaba ni
    // limpiaba la selección. Reintentar un fallo también es un resultado nuevo.
    if (state === handledState.current) return
    handledState.current = state
    if (!state.message) return
    if (state.ok) {
      toast.success(state.message)
      onClear()
    } else {
      toast.error(state.message)
    }
  }, [state, onClear])

  const count = selectedIds.length
  const countLabel = `${count} ${pluralize(count, "ítem seleccionado", "ítems seleccionados")}`

  return (
    <>
    {/* La región con el conteo se desmonta al vaciar la selección, y un
        `aria-live` recién montado no se anuncia: el aviso vive en un nodo que
        permanece y sólo cambia de texto. */}
    <p className="sr-only" role="status" aria-live="polite">{count > 0 ? countLabel : ""}</p>
    {count > 0 && (
    <div
      role="region"
      aria-label="Acciones sobre la selección"
      className="sticky bottom-0 z-30 -mx-4 mt-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-lg)] md:-mx-8"
    >
      <div className="mx-auto flex max-w-440 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--color-text)]">
          <span className="font-mono font-semibold tabular-nums">{count}</span>
          {" "}{pluralize(count, "ítem seleccionado", "ítems seleccionados")}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <X size={14} />
            Quitar selección
          </Button>
          {/* Un clic aprueba la selección: el lote es la vía rápida de quien ya
              revisó la bandeja (decisión de producto, 2026-10-06). */}
          <form action={action}>
            <input type="hidden" name="itemIds" value={selectedIds.join(",")} />
            <SubmitButton
              label={`Aprobar ${count}`}
              loadingLabel="Aprobando..."
              variant="primary"
              size="sm"
            >
              <CheckCircle size={14} weight="bold" />
            </SubmitButton>
          </form>
        </div>
      </div>
    </div>
    )}
    </>
  )
}
