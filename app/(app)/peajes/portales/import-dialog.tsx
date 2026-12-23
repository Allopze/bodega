"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { SubmitButton } from "@/components/ui/submit-button"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import type { ActionState } from "@/lib/validation/masters"
import { importBatches } from "../actions"

/** Carga cobros leídos antes fuera de la plataforma. */
export function ImportButton() {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>Cargar cobros anteriores</Button>
      {open && <ImportDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const upload = React.useCallback(
    async (prev: ActionState, data: FormData) => {
      const result = await importBatches(prev, data)
      if (result.ok) {
        toast.success("Cobros cargados")
        onClose()
      }
      return result
    },
    [onClose],
  )
  const [state, action, pending] = useFormAction(upload)
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cargar cobros anteriores</DialogTitle>
          <DialogDescription>Para meses que se leyeron fuera de la plataforma. Lo que entregue un portal siempre pesa más.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <Field label="Archivos JSON" htmlFor="batch" helper="Puedes elegir varios a la vez. Repetir uno no duplica cobros." error={!state.ok ? state.message : undefined}>
            <FileInput id="batch" name="file" accept=".json" multiple required />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>Cancelar</Button>
            <SubmitButton label="Cargar cobros" pending={pending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
