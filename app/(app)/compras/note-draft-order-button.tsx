"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { RowActions } from "@/components/ui/row-actions"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { createNoteDraftOrderAction } from "./actions/note-draft-order"

/**
 * «Crear OC en borrador» (NP-7, F17, D32): la solicitud que compra líneas de una nota de pedido aprobada ya trae proveedor, precio y
 * catálogo, así que el formulario sólo repetiría lo que la nota dijo. Un clic crea la OC EN BORRADOR y lleva a ella; emitirla sigue
 * siendo un paso aparte, después de revisarla. El formulario de siempre queda en el menú de la fila (TB4). Si el servidor dice que el
 * atajo ya no procede (otro comprador armó la OC, un proveedor se desactivó), el motivo sale en un aviso y el formulario sigue ahí.
 */
export function NoteDraftOrderButton({ requestId, requestCode, formHref, layout = "row" }: {
  requestId: string
  requestCode: string
  /** El formulario general de nueva OC, con los ítems de la solicitud marcados. */
  formHref: string
  layout?: "row" | "card"
}) {
  const router = useRouter()
  const [state, formAction] = useFormAction(createNoteDraftOrderAction, { initialState: INITIAL_STATE })

  React.useEffect(() => {
    if (state !== INITIAL_STATE && state.message && !state.ok) toast.error(state.message)
  }, [state])

  const form = (
    <form action={formAction} className={layout === "card" ? "w-full" : undefined}>
      <input type="hidden" name="requestId" value={requestId} />
      <SubmitButton
        label="Crear OC en borrador"
        loadingLabel="Creando…"
        variant={layout === "card" ? "primary" : "secondary"}
        size="sm"
        className={layout === "card" ? "w-full" : undefined}
        aria-label={`Crear OC en borrador de ${requestCode}`}
      />
    </form>
  )

  if (layout === "card") {
    return (
      <div className="mt-3 flex flex-col gap-1">
        {form}
        <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => router.push(formHref)}>
          Armar en el formulario
        </Button>
      </div>
    )
  }
  return (
    <div className="flex items-center justify-end gap-1">
      {form}
      <RowActions
        label={`solicitud ${requestCode}`}
        actions={[{ label: "Armar en el formulario", onSelect: () => router.push(formHref) }]}
      />
    </div>
  )
}
