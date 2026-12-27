"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { HR_TEXT_MAX } from "@/lib/hr/schemas"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { approveAbsenceAction, rejectAbsenceAction } from "../actions"

/** Aprobar de un toque; rechazar abre el motivo. Qué se ofrece lo dice `AbsenceView.can`. */
export function DecisionButtons({ absenceId, version, canApprove, canReject }: {
  absenceId: string
  version: number
  canApprove: boolean
  canReject: boolean
}) {
  const [rejecting, setRejecting] = React.useState(false)
  const approve = useOperation({ feedback: "toast" })
  const [state, formAction, pending, fieldError] = useFormAction(async (prev, data: FormData) => {
    const next = await rejectAbsenceAction(prev, data)
    if (next.ok && next.message) toast.success(next.message)
    return next
  })
  const reasonId = `reason-${absenceId}`

  if (!canApprove && !canReject) return null

  if (rejecting) {
    return (
      <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-3">
        <input type="hidden" name="absenceId" value={absenceId} />
        <input type="hidden" name="expectedVersion" value={version} />
        <Field label="Por qué se rechaza" htmlFor={reasonId} helper="La persona lo va a leer." error={fieldError("reason")}>
          <Textarea id={reasonId} name="reason" rows={3} maxLength={HR_TEXT_MAX} autoFocus />
        </Field>
        {!state.ok && state.message && !fieldError("reason") && <Callout tone="danger" role="alert">{state.message}</Callout>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" onClick={() => setRejecting(false)}>Volver</Button>
          <Button type="submit" variant="destructive" size="lg" className="h-12 sm:h-12" loading={pending}>Rechazar</Button>
        </div>
      </form>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      {canReject && (
        <Button type="button" variant="secondary" size="lg" className="h-12 sm:h-12" disabled={approve.pending} onClick={() => setRejecting(true)}>
          Rechazar
        </Button>
      )}
      {canApprove && (
        <Button
          type="button"
          size="lg"
          className={canReject ? "h-12 sm:h-12" : "col-span-2 h-12 sm:h-12"}
          loading={approve.pending}
          onClick={() => approve.run(() => approveAbsenceAction({ absenceId, expectedVersion: version }))}
        >
          Aprobar
        </Button>
      )}
    </div>
  )
}
