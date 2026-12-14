"use client"

import * as React from "react"
import { Prohibit } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog, DialogTrigger, DialogContent, DialogHeader,
  DialogTitle, DialogDescription, DialogFooter, DialogClose,
} from "@/components/ui/dialog"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { UNAVAILABLE_REASON_MIN_LENGTH } from "@/lib/services/purchasing-module/unavailable-items.constants"
import { markItemUnavailableAction } from "./actions/unavailable-item"

/**
 * «No se consigue» (A7, D35): Compras comprobó que el repuesto no existe y lo dice en la fila, en vez de anular la solicitud con otro rol.
 * El ítem queda rechazado con el motivo y, si venía de una nota de pedido, su línea también (jefatura puede reabrirla). Los demás
 * ítems de la solicitud siguen su curso.
 */
export function UnavailableItemDialog({ itemId, itemName, requestCode, fromNote }: {
  itemId: string
  itemName: string
  requestCode: string
  /** El ítem compra una línea de nota de pedido: el texto avisa que la línea queda rechazada y quién se entera. */
  fromNote: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const [state, formAction, , fieldError] = useFormAction(markItemUnavailableAction, { initialState: INITIAL_STATE, keep: ["reason"] })
  const kept = keptValues(state)

  React.useEffect(() => {
    if (state === INITIAL_STATE || !state.message) return
    if (state.ok) {
      toast.success(state.message)
      setOpen(false)
    }
  }, [state])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={`No se consigue ${itemName} de ${requestCode}`}>
          <Prohibit size={14} aria-hidden />
          No se consigue
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>¿No se consigue «{itemName}»?</DialogTitle>
          <DialogDescription>
            El ítem de {requestCode} se rechaza con tu motivo y sale de la cola de compras.
            {fromNote
              ? " Viene de una nota de pedido: su línea queda rechazada con el motivo, el mecánico recibe el aviso y jefatura puede reabrirla si aparece otra opción."
              : " Quien pidió recibe el aviso con el motivo."}
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="itemId" value={itemId} />
          <Field
            label="Motivo"
            required
            htmlFor={`unavailable-${itemId}`}
            hint={`Qué buscaste y por qué no se consigue (al menos ${UNAVAILABLE_REASON_MIN_LENGTH} caracteres).`}
            error={fieldError("reason") ?? (!state.ok && state.message ? state.message : undefined)}
          >
            <Textarea
              id={`unavailable-${itemId}`}
              name="reason"
              rows={3}
              required
              minLength={UNAVAILABLE_REASON_MIN_LENGTH}
              defaultValue={kept("reason")}
              placeholder="Ej: el proveedor descontinuó el repuesto y no hay alternativa en el mercado"
            />
          </Field>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="ghost" size="sm">Volver</Button></DialogClose>
            <SubmitButton label="No se consigue" loadingLabel="Guardando..." variant="destructive" size="sm" />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
