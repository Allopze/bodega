"use client"

import * as React from "react"
import { rejectWorkOrderAction, reopenWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { type DialogProps, useFrozenBase, useOtAction, useDiscardGuard } from "./use-ot-action"
import { ErrorLine, Footer, DiscardConfirm } from "./parts"

// ── Rechazar / reabrir (con motivo) ──────────────────────────────────────────

const REJECT_DESCRIPTION = "La orden vuelve a «En taller» con el mismo mecánico, que verá tu motivo. Se borran la salida de taller y las recepciones registradas (quedan en los movimientos), el equipo vuelve a figurar en mantención y habrá que registrar de nuevo el trabajo y la salida. Avisamos a la jefatura de mantención."

const REOPEN_DESCRIPTION = "La orden cerrada vuelve a «En taller». Se borran la salida, la recepción y la conformidad (quedan en los movimientos), el equipo vuelve a figurar en mantención y lo reservado se liberó al cerrar y no se vuelve a reservar: pídelo de nuevo."

export function ReasonDialog({
  open, onOpenChange, base, folio, mode,
}: DialogProps & { mode: "reject" | "reopen" }) {
  const frozen = useFrozenBase(base)
  const [reason, setReason] = React.useState("")
  const reasonRef = React.useRef<HTMLTextAreaElement>(null)
  const op = useOtAction(() => onOpenChange(false))
  const reject = mode === "reject"
  // UI-OT-6: con motivo escrito, Esc o un clic fuera preguntan antes de descartarlo.
  const guard = useDiscardGuard(reason.trim() !== "", () => onOpenChange(false), op.pending)
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => (reject ? rejectWorkOrderAction({ ...frozen, reason: reason.trim() }) : reopenWorkOrderAction({ ...frozen, reason: reason.trim() })), reject ? "Orden devuelta al taller" : "Orden reabierta")
  }
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!next) guard.requestClose() }}>
        {/* UI-TRV-17: el foco inicial lo pone el diálogo, no un `autoFocus` que el retorno de foco no alcanza a ver. */}
        <DialogContent onOpenAutoFocus={(event) => { event.preventDefault(); reasonRef.current?.focus() }}>
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>{reject ? "Rechazar" : "Reabrir"} {folio}</DialogTitle>
              <DialogDescription>{reject ? REJECT_DESCRIPTION : REOPEN_DESCRIPTION}</DialogDescription>
            </DialogHeader>
            <Field label={reject ? "¿Qué hay que corregir?" : "Motivo de la reapertura"} htmlFor="ot-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
              <Textarea ref={reasonRef} id="ot-reason" value={reason} rows={4} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
            </Field>
            <ErrorLine message={op.message} />
            <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={reject ? "Rechazar" : "Reabrir"} disabled={!isValidReason(reason)} />
          </form>
        </DialogContent>
      </Dialog>
      <DiscardConfirm open={guard.asking} onCancel={() => guard.setAsking(false)} onDiscard={() => { guard.setAsking(false); onOpenChange(false) }} />
    </>
  )
}
