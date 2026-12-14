"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { MEETING_TYPE_LABELS } from "@/lib/prevention/cphs"
import { EXTRAORDINARY_MEETING_REASON_LABEL, type ExtraordinaryMeetingReason } from "@/lib/prevention/cphs-deliveries"
import { toLocalInputValue } from "@/lib/utils"
import { scheduleCommitteeMeetingAction } from "../actions"
import { readConvening } from "./committee-convening"
import { useReportConvening } from "./committee-convening-host"

/** Lo que precarga una sugerencia pendiente (accidente grave o fatal, riesgo grave e inminente). */
export interface MeetingSuggestionPrefill {
  suggestionId: string
  reason: ExtraordinaryMeetingReason
  triggerRef: string
}

export const EXTRAORDINARY_REASON_OPTIONS = (Object.keys(EXTRAORDINARY_MEETING_REASON_LABEL) as ExtraordinaryMeetingReason[])
  .map((value) => ({ value, label: EXTRAORDINARY_MEETING_REASON_LABEL[value] }))

/**
 * Convocatoria de sesión. Una extraordinaria (art. 39 DS 44) pide su motivo y,
 * si se quiere, el hecho que la gatilló; si nace de una sugerencia pendiente la
 * precarga y, al citarla, la sugerencia queda resuelta con esta reunión.
 */
export function ScheduleMeetingDialog({ committeeId, prefill, triggerLabel = "Convocar sesión", triggerVariant }: {
  committeeId: string
  prefill?: MeetingSuggestionPrefill
  triggerLabel?: string
  triggerVariant?: "secondary"
}) {
  const [open, setOpen] = React.useState(false)
  const [defaultValue, setDefaultValue] = React.useState("")
  const [meetingType, setMeetingType] = React.useState(prefill ? "extraordinary" : "ordinary")
  const [reason, setReason] = React.useState<string>(prefill?.reason ?? "")
  const operation = useOperation()
  const reportConvening = useReportConvening()
  const extraordinary = meetingType === "extraordinary"

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const triggerRef = String(form.get("triggerRef") ?? "").trim()
    operation.run(() => scheduleCommitteeMeetingAction({
      committeeId,
      meetingType,
      scheduledFor: new Date(String(form.get("scheduledFor"))).toISOString(),
      agenda: form.get("agenda"),
      extraordinaryReason: extraordinary ? reason || null : null,
      triggerRef: extraordinary && triggerRef ? triggerRef : null,
      suggestionId: extraordinary ? prefill?.suggestionId ?? null : null,
    }), (result) => {
      setOpen(false)
      // PV-9b: dice a cuántos integrantes avisó la plataforma y a quiénes hay que avisarles por fuera.
      reportConvening(readConvening(result.data))
    })
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setDefaultValue(toLocalInputValue(new Date())); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" variant={triggerVariant} className="min-h-11 sm:min-h-0">{triggerLabel}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Convocar sesión</DialogTitle>
            <DialogDescription>Convoca a todos los integrantes activos y avisa desde la plataforma a quienes tienen cuenta. La asistencia se marca al cerrar el acta.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Tipo" htmlFor="cphs-meeting-type">
              <OptionSelect
                id="cphs-meeting-type"
                value={meetingType}
                onValueChange={setMeetingType}
                disabled={Boolean(prefill)}
                options={Object.entries(MEETING_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </Field>
            <Field label="Fecha y hora" htmlFor="cphs-scheduled-for"><DateTimePicker id="cphs-scheduled-for" name="scheduledFor" defaultValue={defaultValue} /></Field>
          </div>
          {extraordinary && (
            <>
              <Field label="Motivo de la reunión extraordinaria" htmlFor="cphs-extra-reason" required>
                <OptionSelect id="cphs-extra-reason" value={reason} onValueChange={setReason} placeholder="Elige el motivo" options={EXTRAORDINARY_REASON_OPTIONS} disabled={Boolean(prefill)} />
              </Field>
              <Field label="Hecho que la origina" htmlFor="cphs-trigger-ref" hint="Opcional. Por ejemplo, el código del incidente.">
                <Input id="cphs-trigger-ref" name="triggerRef" maxLength={200} defaultValue={prefill?.triggerRef ?? ""} readOnly={Boolean(prefill)} />
              </Field>
            </>
          )}
          <Field label="Tabla / agenda" hint="Mínimo 10 caracteres."><Textarea name="agenda" required minLength={10} maxLength={5000} /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || (extraordinary && !reason)}>Convocar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
