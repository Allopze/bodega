"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { EXTRAORDINARY_MEETING_REASON_LABEL, type ExtraordinaryMeetingReason } from "@/lib/prevention/cphs-deliveries"
import { formatDate } from "@/lib/utils"
import { dismissMeetingSuggestionAction } from "../actions"
import { ScheduleMeetingDialog } from "./committee-schedule-dialog"

export interface MeetingSuggestionInfo {
  id: string
  reason: ExtraordinaryMeetingReason
  sourceRef: string
  createdAt: string
}

/** Texto para quien lee: el gatillo sale del código interno, no se muestra crudo. */
export function triggerLabel(sourceRef: string): string {
  if (sourceRef.startsWith("incident:")) return "Incidente reportado"
  if (sourceRef.startsWith("imminent_risk:")) return "Riesgo grave e inminente declarado"
  return "Hecho registrado"
}

/**
 * Reuniones extraordinarias que el comité aún debe decidir (art. 39 DS 44):
 * se cita la reunión, que resuelve la sugerencia, o se descarta con motivo.
 */
export function CommitteeSuggestions({ committeeId, suggestions, canManage, active }: {
  committeeId: string
  suggestions: MeetingSuggestionInfo[]
  canManage: boolean
  active: boolean
}) {
  if (suggestions.length === 0) return null
  return (
    <section id="reuniones-pendientes" className="space-y-3">
      <Callout tone="warning" role="alert" title={`Reunión extraordinaria por decidir (${suggestions.length})`}>
        El comité se reúne en forma extraordinaria ante un accidente grave o fatal, un riesgo grave e inminente o una petición conjunta (art. 39 DS 44).
      </Callout>
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="text-sm">
              <p className="font-medium">{EXTRAORDINARY_MEETING_REASON_LABEL[suggestion.reason]}</p>
              <p className="text-xs text-[var(--color-text-subtle)]">{triggerLabel(suggestion.sourceRef)} · {formatDate(suggestion.createdAt)}</p>
            </div>
            {canManage && active && (
              <div className="flex flex-wrap gap-2">
                <ScheduleMeetingDialog
                  committeeId={committeeId}
                  triggerLabel="Citar reunión"
                  prefill={{ suggestionId: suggestion.id, reason: suggestion.reason, triggerRef: suggestion.sourceRef }}
                />
                <DismissSuggestionDialog suggestionId={suggestion.id} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function DismissSuggestionDialog({ suggestionId }: { suggestionId: string }) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(() => dismissMeetingSuggestionAction({ suggestionId, reason }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0">Descartar</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Descartar la reunión extraordinaria</DialogTitle>
            <DialogDescription>Queda registrado el motivo por el que el comité no se reúne.</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor={`cphs-dismiss-${suggestionId}`} required hint="Mínimo 5 caracteres.">
            <Textarea id={`cphs-dismiss-${suggestionId}`} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={1000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || reason.trim().length < 5}>Descartar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
