"use client"

import * as React from "react"
import { changeWorkOrderEstimateAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"

// ── Entrega estimada ─────────────────────────────────────────────────────────

export function EstimateDialog({ open, onOpenChange, base, folio, current }: DialogProps & { current: string | null }) {
  const frozen = useFrozenBase(base)
  const [estimate, setEstimate] = React.useState(current ?? "")
  const [reason, setReason] = React.useState("")
  const op = useOtAction(() => onOpenChange(false))
  const changing = !current || estimate !== current
  const reasonOk = !current || isValidReason(reason)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => changeWorkOrderEstimateAction({ ...frozen, estimatedDeliveryDate: estimate, reason: reason.trim() || null }), "Entrega estimada actualizada")
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent {...(current ? {} : { "aria-describedby": undefined })}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Cambiar la entrega estimada de {folio}</DialogTitle>
            {current && <DialogDescription>El cambio queda en los movimientos de la orden, con su motivo.</DialogDescription>}
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Nueva entrega estimada" htmlFor="ot-estimate-date" required>
              <DatePicker id="ot-estimate-date" value={estimate} onChange={setEstimate} ariaLabel="Nueva entrega estimada" />
            </Field>
            {current && (
              <Field label="Motivo del cambio" htmlFor="ot-estimate-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
                <Textarea id="ot-estimate-reason" value={reason} rows={3} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder="Ej. Llegó tarde el repuesto desde Santiago." />
              </Field>
            )}
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar fecha" disabled={!estimate || !changing || !reasonOk} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
