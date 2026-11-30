"use client"

import * as React from "react"
import { assignWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"

// ── Asignar / reasignar ──────────────────────────────────────────────────────

export function AssignDialog({
  open, onOpenChange, base, folio, mechanics, currentUserId,
}: DialogProps & { mechanics: Array<{ id: string; name: string; worksiteNames: string[] }>; currentUserId: string | null }) {
  const frozen = useFrozenBase(base)
  const [mechanicId, setMechanicId] = React.useState("")
  const op = useOtAction(() => onOpenChange(false))
  const reassigning = !!currentUserId
  const options = mechanics.map((mechanic) => ({
    value: mechanic.id,
    label: mechanic.worksiteNames.length ? `${mechanic.name} · ${mechanic.worksiteNames.join(", ")}` : mechanic.name,
    textValue: mechanic.name,
  }))
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => assignWorkOrderAction({ ...frozen, assignedToUserId: mechanicId }), reassigning ? "Mecánico reasignado" : "Mecánico asignado")
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{reassigning ? "Reasignar" : "Asignar"} {folio}</DialogTitle>
            <DialogDescription>Puedes asignarla a un mecánico de cualquier faena. Le avisamos por la app.</DialogDescription>
          </DialogHeader>
          <Field label="Mecánico" htmlFor="ot-assign-mechanic" required>
            <OptionSelect id="ot-assign-mechanic" placeholder="Elige un mecánico" options={options} value={mechanicId} onValueChange={setMechanicId} />
          </Field>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={reassigning ? "Reasignar" : "Asignar"} disabled={!mechanicId || mechanicId === currentUserId} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
