"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { incidentIdFromTriggerRef, MEETING_TYPE_LABELS } from "@/lib/prevention/cphs"
import { EXTRAORDINARY_MEETING_REASON_LABEL } from "@/lib/prevention/cphs-deliveries"
import { toast } from "@/lib/toast"
import { formatDate, toLocalInputValue } from "@/lib/utils"
import { recordHeldCommitteeMeetingAction } from "../actions"
import { heldMeetingDraftKey } from "./committee-minutes-draft"
import { postAccidentIssue, postAccidentToastLine, readPostAccident } from "./committee-post-accident"
import {
  MinutesCloseGuard,
  MinutesDraftStatus,
  MinutesFields,
  useMinutesForm,
  type MinutesAssignee,
  type MinutesMember,
} from "./committee-minutes-dialog"
import { triggerLabel, type MeetingSuggestionInfo } from "./committee-suggestions"
import { EXTRAORDINARY_REASON_OPTIONS } from "./committee-schedule-dialog"

/** Los campos propios de una sesión ya realizada viajan en el borrador bajo estas claves. */
const KIND = "meetingType"
const REASON = "reason"
const TRIGGER = "triggerRef"
const AGENDA = "agenda"
/** La sugerencia elegida. Sólo se guarda lo que la persona cambió: la preselección no es una edición del borrador. */
const SUGGESTION = "suggestionId"
const NO_SUGGESTION = "none"

/**
 * «Registrar sesión realizada» (CPHS-5, F50): la sesión de ayer se registra y se cierra su acta en UN paso, sin convocarla
 * antes —no se avisa a nadie de algo que ya pasó— y sin un segundo cuadro. Comparte con «Cerrar acta» todos los campos del acta
 * y su borrador local: lo tecleado sobrevive a Esc, a una recarga o a una señal caída, y no se envía solo.
 *
 * Si la sesión de hoy ya está convocada, se cierra su acta desde su fila («Cerrar acta»), que sí conserva el aviso previo.
 */
export function RecordHeldMeetingDialog({ committeeId, members, assignees, userId, suggestions = [], triggerVariant = "secondary", buttonLabel = "Registrar sesión realizada" }: {
  committeeId: string
  members: MinutesMember[]
  assignees: MinutesAssignee[]
  userId?: string | null
  /** Reuniones extraordinarias por decidir (accidente grave o fatal, riesgo grave e inminente): registrar la sesión resuelve una. */
  suggestions?: MeetingSuggestionInfo[]
  triggerVariant?: "secondary" | "ghost"
  buttonLabel?: string
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [asking, setAsking] = React.useState(false)
  const form = useMinutesForm({ draftKey: heldMeetingDraftKey(committeeId), userId, members, assignees })
  const operation = useOperation()

  // La sugerencia que esta sesión resuelve (F47): con exactamente una por decidir, parte elegida; con varias, la persona elige.
  // Elegida una, el tipo, el motivo y el hecho son los de la sugerencia, como al citarla desde la ficha.
  const choice = form.extras[SUGGESTION] ?? (suggestions.length === 1 ? suggestions[0]!.id : NO_SUGGESTION)
  const suggestion = suggestions.find((candidate) => candidate.id === choice) ?? null
  const extraordinary = suggestion !== null || form.extras[KIND] === "extraordinary"
  const reason = suggestion ? suggestion.reason : (form.extras[REASON] ?? "")
  const triggerRef = suggestion ? suggestion.sourceRef : (form.extras[TRIGGER] ?? "")
  const agenda = form.extras[AGENDA] ?? ""
  const incidentId = extraordinary ? incidentIdFromTriggerRef(triggerRef.trim() || null) : null
  // CTL-09: una sesión registrada ahora es posterior al corte y exige el acta firmada.
  const needsSigned = true

  function requestClose() {
    if (operation.pending) return
    if (form.edited) setAsking(true)
    else setOpen(false)
  }
  function handleOpenChange(value: boolean) {
    if (!value) { requestClose(); return }
    if (!form.edited || !form.heldAt) form.setHeldAt(toLocalInputValue(new Date()))
    setOpen(true)
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.heldAt) {
      operation.setMessage("Indica cuándo se realizó la sesión.", "error")
      return
    }
    operation.run(() => recordHeldCommitteeMeetingAction({
      committeeId,
      meetingType: extraordinary ? "extraordinary" : "ordinary",
      extraordinaryReason: extraordinary ? reason || null : null,
      triggerRef: extraordinary && triggerRef.trim() ? triggerRef.trim() : null,
      suggestionId: suggestion?.id ?? null,
      agenda: agenda.trim() || null,
      heldAt: new Date(form.heldAt).toISOString(),
      ...form.payload(incidentId),
    }), (result) => {
      form.markSent()
      setOpen(false)
      const meetingId = typeof result.data?.meetingId === "string" ? result.data.meetingId : null
      const code = typeof result.data?.code === "string" ? result.data.code : null
      toast.success(code ? `Sesión ${code} registrada y acta cerrada.` : "Sesión registrada y acta cerrada.", {
        ...(meetingId ? { action: { label: "Ver acta", onClick: () => router.push(`/prevencion/cphs/reuniones/${meetingId}/print`) } } : {}),
        description: postAccidentToastLine(readPostAccident(result.data)),
      })
    })
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild><Button size="sm" variant={triggerVariant} className="min-h-11 sm:min-h-0">{buttonLabel}</Button></DialogTrigger>
        <DialogContent>
          <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Registrar sesión realizada</DialogTitle>
              <DialogDescription>
                Para una sesión que ya ocurrió: queda registrada y su acta cerrada en un solo paso. No se avisa a los integrantes.
                Sin quórum el cierre se rechaza: un suplente presente cubre a un titular ausente de su misma representación, y la
                sesión exige presencia de ambas representaciones.
              </DialogDescription>
            </DialogHeader>

            {suggestions.length > 0 && (
              <Field
                label="Reunión extraordinaria por decidir" htmlFor="cphs-held-suggestion"
                hint="Si esta sesión es la reunión que el comité debía citar, elígela: queda resuelta y sale de Mis pendientes."
              >
                <OptionSelect
                  id="cphs-held-suggestion"
                  value={suggestion?.id ?? NO_SUGGESTION}
                  onValueChange={(value) => form.setExtra(SUGGESTION, value)}
                  options={[
                    { value: NO_SUGGESTION, label: "Ninguna: es otra sesión" },
                    ...suggestions.map((candidate) => ({
                      value: candidate.id,
                      label: `${EXTRAORDINARY_MEETING_REASON_LABEL[candidate.reason]} · ${triggerLabel(candidate.sourceRef)} · ${formatDate(candidate.createdAt)}`,
                    })),
                  ]}
                />
              </Field>
            )}
            <Field label="Tipo" htmlFor="cphs-held-type">
              <OptionSelect
                id="cphs-held-type"
                disabled={suggestion !== null}
                value={extraordinary ? "extraordinary" : "ordinary"}
                onValueChange={(value) => {
                  form.setExtra(KIND, value === "extraordinary" ? "extraordinary" : "")
                  if (value !== "extraordinary") { form.setExtra(REASON, ""); form.setExtra(TRIGGER, "") }
                }}
                options={Object.entries(MEETING_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </Field>
            {extraordinary && (
              <>
                <Field label="Motivo de la reunión extraordinaria" htmlFor="cphs-held-reason" required>
                  <OptionSelect id="cphs-held-reason" value={reason} onValueChange={(value) => form.setExtra(REASON, value)} placeholder="Elige el motivo" options={EXTRAORDINARY_REASON_OPTIONS} disabled={suggestion !== null} />
                </Field>
                <Field label="Hecho que la origina" htmlFor="cphs-held-trigger" hint="Opcional. Por ejemplo, el código del incidente.">
                  <Input id="cphs-held-trigger" value={triggerRef} maxLength={200} readOnly={suggestion !== null} onChange={(event) => form.setExtra(TRIGGER, event.target.value)} />
                </Field>
              </>
            )}
            <Field label="Tabla / agenda" htmlFor="cphs-held-agenda" hint="Opcional. Mínimo 10 caracteres; sin ella queda «Sesión … realizada el …».">
              <Textarea id="cphs-held-agenda" value={agenda} maxLength={5000} rows={2} onChange={(event) => form.setExtra(AGENDA, event.target.value)} />
            </Field>

            <MinutesFields
              form={form} members={members} assignees={assignees} incidentId={incidentId}
              requiresSignedMinutes={needsSigned} disabled={operation.pending} idPrefix={`cphs-held-${committeeId}`}
            />
            <MinutesDraftStatus form={form} />
            <OperationMessage operation={operation} />
            <DialogFooter>
              <Button
                type="submit"
                disabled={operation.pending || !form.quorum.reached || !form.signedMinutesPath || (extraordinary && !reason) || (incidentId !== null && postAccidentIssue(form.extras) !== null)}
              >
                Registrar sesión
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <MinutesCloseGuard
        open={asking}
        form={form}
        what={{ title: "La sesión todavía no está registrada", pending: "Si cierras este cuadro, la sesión no queda registrada." }}
        onKeepEditing={() => setAsking(false)}
        onClose={() => { setAsking(false); setOpen(false) }}
      />
    </>
  )
}
