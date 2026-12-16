"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { discardIntakePageAction } from "../actions"
import { DISCARD_REASONS, discardReasonText, type DiscardReasonValue } from "@/lib/services/prevention-inspections/paper-intake-form"

/**
 * Descartar una página: no es un reporte, está duplicada, es ilegible u otro motivo. El motivo queda
 * en el registro de la página; «otro» exige decir cuál. Descartar no borra la foto.
 */
export function DiscardDialog({ open, onOpenChange, pageId, onDiscarded }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pageId: string
  /** Se llama con la acción ya aplicada y la siguiente página pendiente (si hay); la pantalla decide a dónde ir. */
  onDiscarded: (nextPendingPageId: string | null) => void
}) {
  const operation = useOperation()
  const [reason, setReason] = React.useState<DiscardReasonValue>("no_es_reporte")
  const [detail, setDetail] = React.useState("")
  const [error, setError] = React.useState("")

  function confirm() {
    const text = discardReasonText(reason, detail)
    if (!text) {
      setError("Cuenta brevemente cuál es el motivo.")
      return
    }
    setError("")
    operation.run(
      () => discardIntakePageAction({ pageId, reason: text }),
      (result) => {
        const next = (result.data as { nextPendingPageId?: string | null } | undefined)?.nextPendingPageId ?? null
        toast.success("Página descartada")
        onOpenChange(false)
        onDiscarded(next)
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!operation.pending) onOpenChange(next) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Descartar esta página</DialogTitle>
          <DialogDescription>La página sale de la cola de pendientes. Queda en «Descartados» con el motivo.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-1">
          <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">Motivo</legend>
          {DISCARD_REASONS.map((option) => (
            <label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-8">
              <input
                type="radio"
                name="discard-reason"
                value={option.value}
                checked={reason === option.value}
                onChange={() => { setReason(option.value); setError("") }}
                className="size-4 accent-[var(--color-primary)]"
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <Field label={reason === "otro" ? "¿Cuál?" : "Detalle (opcional)"} required={reason === "otro"} error={error || undefined} className="mt-3">
          <Input value={detail} maxLength={200} onChange={(event) => { setDetail(event.target.value); setError("") }} />
        </Field>
        {operation.message && <p role="alert" className="mt-3 text-sm text-[var(--color-danger-ink)]">{operation.message}</p>}
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={operation.pending} onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" variant="destructive" loading={operation.pending} onClick={confirm}>Descartar página</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
