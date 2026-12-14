"use client"

import { useActionState } from "react"
import { INITIAL_STATE } from "@/lib/form-state"
import { runFormActionFor, type FormServerAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { approveItemAction, rejectItemAction, bulkApproveRequestAction } from "./actions"
import type { ActionState } from "@/lib/validation/operations"

/**
 * El resultado de una decisión se avisa desde la PROPIA acción de cliente, no desde un efecto de la fila (NP-11, F72).
 *
 * Aprobar o rechazar revalida /aprobaciones y la fila —o el grupo entero, con «Aprobar todos»— sale de la lista en la misma
 * transición en que llega el resultado. Un efecto de esa fila ya no corre: el aviso se perdía y la persona sólo veía desaparecer lo
 * que acababa de decidir («aprobé y no sé si quedó»). La acción de cliente sobrevive a la fila, así que el aviso sale siempre.
 *
 * `runFormActionFor` atrapa además el rechazo de la acción (sin conexión): vuelve como estado y se avisa, en vez de llegar al error
 * boundary. No hay «deshacer»: una aprobación no tiene reversa y fabricarla debilitaría el control; la fila y el diálogo lo dicen.
 */
function withResultToast(action: FormServerAction): FormServerAction {
  const guarded = runFormActionFor(action)
  return async (prev, formData) => {
    const result = await guarded(prev, formData)
    if (result.message) {
      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
    }
    return result
  }
}

/** La identidad de la acción no cambia entre renders: se envuelve una vez, la primera vez que se usa. */
function once(wrap: () => FormServerAction): () => FormServerAction {
  let wrapped: FormServerAction | undefined
  return () => (wrapped ??= wrap())
}
const approveWithToast = once(() => withResultToast(approveItemAction))
const rejectWithToast = once(() => withResultToast(rejectItemAction))
const bulkApproveWithToast = once(() => withResultToast(bulkApproveRequestAction))

export function useItemActions() {
  const [approveState, approveAction, approvePending] = useActionState<ActionState, FormData>(
    approveWithToast(), INITIAL_STATE,
  )
  const [rejectState, rejectAction, rejectPending] = useActionState<ActionState, FormData>(
    rejectWithToast(), INITIAL_STATE,
  )
  const decided =
    approveState.ok ? "approved" :
    rejectState.ok ? "rejected" :
    null as "approved" | "rejected" | null

  return {
    approveState, approveAction, approvePending,
    rejectState, rejectAction, rejectPending,
    decided,
  }
}

export function useBulkApproveAction() {
  const [bulkState, bulkAction, bulkPending] = useActionState<ActionState, FormData>(
    bulkApproveWithToast(), INITIAL_STATE,
  )

  return { bulkState, bulkAction, bulkPending }
}
