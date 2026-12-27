"use client"

/** Resolver, anular y cambiar fechas, desde la fila o desde el detalle. Sólo se ofrece lo que dice `AbsenceView.can`. */
import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup } from "@/components/ui/field"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { absencePeriod } from "@/lib/hr/format"
import type { AbsenceView } from "@/lib/hr/types"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { askForCertificateAction, cancelAbsenceAction, changeAbsenceDatesAction, decideAbsenceAction } from "./actions"

function who(absence: AbsenceView) {
  return `${absence.workerName}, ${absencePeriod(absence)}`
}

function ReasonDialog({ open, onOpenChange, title, description, confirmLabel, withReason, run }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  withReason: boolean
  run: (reason: string) => Promise<{ ok: boolean; message?: string }>
}) {
  const op = useOperation()
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) op.setMessage(""); onOpenChange(next) }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      variant="destructive"
      reasonLabel={withReason ? "Motivo" : undefined}
      loading={op.pending}
      error={op.message || undefined}
      onConfirm={(reason) => op.run(() => run(reason), (result) => {
        toast.success(result.message ?? "Listo.")
        onOpenChange(false)
      })}
    />
  )
}

function RejectDialog({ absence, open, onOpenChange }: { absence: AbsenceView; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <ReasonDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Rechazar solicitud"
      description={`${who(absence)}. La persona va a leer el motivo.`}
      confirmLabel="Rechazar"
      withReason
      run={(reason) => decideAbsenceAction({ absenceId: absence.id, expectedVersion: absence.version, decision: "rechazar", reason })}
    />
  )
}

function ApproveButton({ absence }: { absence: AbsenceView }) {
  const op = useOperation({ feedback: "toast" })
  return (
    <Button
      type="button"
      size="sm"
      className="min-h-11 sm:min-h-0"
      loading={op.pending}
      aria-label={`Aprobar la solicitud de ${who(absence)}`}
      onClick={() => op.run(() => decideAbsenceAction({ absenceId: absence.id, expectedVersion: absence.version, decision: "aprobar" }))}
    >
      Aprobar
    </Button>
  )
}

export function AskCertificateButton({ absence }: { absence: AbsenceView }) {
  const op = useOperation()
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="min-h-11 sm:min-h-0"
      loading={op.pending}
      // El botón sigue ahí: el check confirma y no hace falta un toast.
      done={op.justSucceeded}
      doneLabel="Pedido"
      aria-label={`Pedir certificado a ${absence.workerName}`}
      onClick={() => op.run(
        () => askForCertificateAction(absence.id),
        () => {},
        (result) => toast.error(result.message ?? "No se pudo pedir el certificado."),
      )}
    >
      Pedir certificado
    </Button>
  )
}

/** Acciones de una fila por resolver: aprobar a la vista, rechazar en el menú. */
export function PendingRowActions({ absence }: { absence: AbsenceView }) {
  const [rejecting, setRejecting] = React.useState(false)
  return (
    <div className="flex items-center justify-end gap-1">
      {absence.can.approve && <ApproveButton absence={absence} />}
      <RowActions
        label={`la solicitud de ${absence.workerName}`}
        actions={[{ label: "Rechazar", tone: "danger", hidden: !absence.can.reject, onSelect: () => setRejecting(true) }]}
      />
      {absence.can.reject && <RejectDialog absence={absence} open={rejecting} onOpenChange={setRejecting} />}
    </div>
  )
}

function ChangeDatesForm({ absence, onDone }: { absence: AbsenceView; onDone: () => void }) {
  const router = useRouter()
  const [state, action, pending, fieldError] = useFormAction(changeAbsenceDatesAction)
  const [startsOn, setStartsOn] = React.useState(absence.startsOn)
  const [endsOn, setEndsOn] = React.useState(absence.endsOn)

  React.useEffect(() => {
    if (!state.ok) return
    toast.success(state.message ?? "Fechas cambiadas.")
    onDone()
    // La ausencia anterior queda anulada: se sigue en la que la reemplaza.
    if (typeof state.data?.id === "string") router.replace(`/rrhh/ausencias/${state.data.id}`)
  }, [state, onDone, router])

  return (
    <form onSubmit={submitWithoutReset(action)} className="contents">
      <div>
        <input type="hidden" name="absenceId" value={absence.id} />
        <input type="hidden" name="expectedVersion" value={absence.version} />
        <FieldGroup>
          <Field label="Primer día" htmlFor="change-starts" required error={fieldError("startsOn")}>
            <DatePicker id="change-starts" name="startsOn" value={startsOn} onChange={setStartsOn} />
          </Field>
          <Field label="Último día" htmlFor="change-ends" required error={fieldError("endsOn")}>
            <DatePicker id="change-ends" name="endsOn" value={endsOn} onChange={setEndsOn} min={startsOn} />
          </Field>
          <Field label="Motivo del cambio" htmlFor="change-reason" required error={fieldError("reason")}>
            <Textarea id="change-reason" name="reason" maxLength={500} required />
          </Field>
          {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger)]">{state.message}</p>}
        </FieldGroup>
      </div>
      <DialogFooter>
        <SubmitButton label="Cambiar fechas" pending={pending} />
      </DialogFooter>
    </form>
  )
}

/** Barra de acciones del detalle. `reasonToCancel` es falso sólo al retirar una solicitud propia sin resolver. */
export function DetailActions({ absence, reasonToCancel }: { absence: AbsenceView; reasonToCancel: boolean }) {
  const [dialog, setDialog] = React.useState<"reject" | "cancel" | "dates" | null>(null)
  const close = React.useCallback(() => setDialog(null), [])
  const toggle = (name: "reject" | "cancel") => (open: boolean) => setDialog(open ? name : null)
  const { can } = absence

  return (
    <div className="flex flex-wrap items-center gap-2">
      {can.approve && <ApproveButton absence={absence} />}
      {can.reject && <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setDialog("reject")}>Rechazar</Button>}
      {can.changeDates && <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setDialog("dates")}>Cambiar fechas</Button>}
      {can.cancel && <Button type="button" variant="ghost" size="sm" className="min-h-11 text-[var(--color-danger-ink)] sm:min-h-0" onClick={() => setDialog("cancel")}>Anular</Button>}

      {can.reject && <RejectDialog absence={absence} open={dialog === "reject"} onOpenChange={toggle("reject")} />}
      {can.cancel && (
        <ReasonDialog
          open={dialog === "cancel"}
          onOpenChange={toggle("cancel")}
          title="Anular ausencia"
          description={`${who(absence)}. No se puede deshacer.`}
          confirmLabel="Anular"
          withReason={reasonToCancel}
          run={(reason) => cancelAbsenceAction({ absenceId: absence.id, expectedVersion: absence.version, reason: reason || undefined })}
        />
      )}
      {can.changeDates && (
        <Dialog open={dialog === "dates"} onOpenChange={(open) => setDialog(open ? "dates" : null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Cambiar fechas</DialogTitle>
              <DialogDescription>Se anula la ausencia actual y queda otra con las fechas nuevas.</DialogDescription>
            </DialogHeader>
            <ChangeDatesForm absence={absence} onDone={close} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
