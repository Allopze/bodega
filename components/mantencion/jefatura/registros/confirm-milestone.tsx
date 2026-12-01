"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatReading } from "@/lib/mantencion/format"
import { MIN_JUMP_REASON } from "@/lib/mantencion/milestones"
import type { MantUnit } from "@/lib/mantencion/types"
import { toast } from "@/lib/toast"
import { confirmRecordMilestoneAction } from "@/app/(app)/mantencion/registros/[id]/actions"

/**
 * «Confirmar hito» (UI-PAN-6): jefatura elige qué hito cubrió una preventiva que quedó «por confirmar» y deja su motivo. Es un
 * handler imperativo (no hay `<form action>`), así que usa `useOperation`. El servidor vuelve a pedir `mant:schedules:manage` y
 * a validar que el hito sea del servicio que se hizo; aquí sólo se ofrecen los candidatos que le corresponden, los más cercanos a
 * la lectura primero.
 */
export function ConfirmMilestone({ recordId, unit, candidates, folio }: { recordId: string; unit: MantUnit; candidates: readonly number[]; folio: string | null }) {
  const [open, setOpen] = React.useState(false)
  const [covered, setCovered] = React.useState("")
  const [reason, setReason] = React.useState("")
  const op = useOperation({ feedback: "message" })
  const options = candidates.map((value) => ({ value: String(value), label: formatReading(value, unit) }))
  const ready = covered !== "" && reason.trim().length >= MIN_JUMP_REASON

  function close() {
    if (op.pending) return
    setOpen(false)
    setCovered("")
    setReason("")
    op.setMessage("")
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(
      () => confirmRecordMilestoneAction({ recordId, covered: Number(covered), reason }),
      (result) => {
        setOpen(false)
        setCovered("")
        setReason("")
        toast.success(result.message ?? "Hito confirmado.")
      },
    )
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => { op.setMessage(""); setOpen(true) }}>Confirmar hito</Button>
      <Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); else close() }}>
        <DialogContent>
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>Confirmar el hito de {folio ?? "la preventiva"}</DialogTitle>
              <DialogDescription>
                Elige qué hito cubrió esta mantención. Queda con tu nombre, la fecha y el motivo, y cambia la próxima mantención del equipo.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <Field label="Hito que cubrió" htmlFor="mant-milestone-covered" required helper="Las lecturas del servicio que se hizo, las más cercanas primero.">
                <OptionSelect
                  id="mant-milestone-covered" emptyLabel="Elige el hito" value={covered} onValueChange={setCovered} options={options}
                  disabled={options.length === 0}
                />
              </Field>
              <Field label="Motivo" htmlFor="mant-milestone-reason" required helper={`Al menos ${MIN_JUMP_REASON} caracteres.`}>
                <Textarea id="mant-milestone-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={500} placeholder="Ej: lo revisé con el mecánico y la factura del taller." />
              </Field>
            </div>
            {op.message && <p role="alert" className="mt-2 text-sm text-[var(--color-danger-ink)]">{op.message}</p>}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close} disabled={op.pending}>Cancelar</Button>
              <Button type="submit" loading={op.pending} disabled={!ready}>Confirmar hito</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
