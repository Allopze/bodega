"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { HR_TEXT_MAX } from "@/lib/hr/text"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { approveAbsenceAction, cancelTeamAbsenceAction, rejectAbsenceAction } from "../actions"
import { MI_BUTTON, MI_PAIR } from "./mi-screen"

interface Target {
  absenceId: string
  version: number
}

/** Aprobar de un toque; rechazar abre el motivo. Qué se ofrece lo dice `AbsenceView.can`. */
export function DecisionButtons({ absenceId, version, canApprove, canReject }: Target & { canApprove: boolean; canReject: boolean }) {
  const [rejecting, setRejecting] = React.useState(false)
  const approve = useOperation({ feedback: "toast" })

  if (!canApprove && !canReject) return null

  if (rejecting) {
    return (
      <ReasonForm
        absenceId={absenceId}
        version={version}
        label="Por qué se rechaza"
        confirm="Rechazar"
        action={rejectAbsenceAction}
        onBack={() => setRejecting(false)}
      />
    )
  }

  return (
    <div className={cn("grid gap-2", MI_PAIR)}>
      {canReject && (
        <Button type="button" variant="secondary" size="lg" className={MI_BUTTON} disabled={approve.pending} onClick={() => setRejecting(true)}>
          Rechazar
        </Button>
      )}
      {canApprove && (
        <Button
          type="button"
          size="lg"
          className={MI_BUTTON}
          loading={approve.pending}
          onClick={() => approve.run(() => approveAbsenceAction({ absenceId, expectedVersion: version }))}
        >
          Aprobar
        </Button>
      )}
    </div>
  )
}

/** Anular la ausencia de alguien del equipo, con el motivo. */
export function CancelButton({ absenceId, version }: Target) {
  const [open, setOpen] = React.useState(false)
  if (open) {
    return (
      <ReasonForm
        absenceId={absenceId}
        version={version}
        label="Por qué se anula"
        confirm="Anular"
        action={cancelTeamAbsenceAction}
        onBack={() => setOpen(false)}
      />
    )
  }
  return <Button type="button" variant="ghost-danger" size="lg" className={MI_BUTTON} onClick={() => setOpen(true)}>Anular</Button>
}

function ReasonForm({ absenceId, version, label, confirm, action, onBack }: Target & {
  label: string
  confirm: string
  action: typeof rejectAbsenceAction
  onBack: () => void
}) {
  const [state, formAction, pending, fieldError] = useFormAction(async (prev, data: FormData) => {
    const next = await action(prev, data)
    // En un aviso y no aquí: al guardar, o si otra persona la resolvió antes, este formulario se va con la pantalla vieja.
    if (!next.message || next.fieldErrors) return next
    ;(next.ok ? toast.success : toast.error)(next.message)
    return { ...next, message: undefined }
  })
  const reasonId = `reason-${absenceId}`
  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
      <input type="hidden" name="absenceId" value={absenceId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <Field label={label} htmlFor={reasonId} helper="La persona lo va a leer." error={fieldError("reason")}>
        <Textarea id={reasonId} name="reason" rows={3} maxLength={HR_TEXT_MAX} autoFocus />
      </Field>
      {!state.ok && state.message && !fieldError("reason") && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <div className={cn("grid gap-2", MI_PAIR)}>
        <Button type="button" variant="secondary" size="lg" className={MI_BUTTON} onClick={onBack}>Volver</Button>
        <Button type="submit" variant="destructive" size="lg" className={MI_BUTTON} loading={pending}>{confirm}</Button>
      </div>
    </form>
  )
}
