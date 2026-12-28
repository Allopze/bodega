"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { nanoid } from "@/lib/id"
import { toast } from "@/lib/toast"
import { adjustBalanceAction } from "../actions"

export function AdjustBalance({ workerId, today }: { workerId: string; today: string }) {
  const [open, setOpen] = React.useState(false)
  const close = React.useCallback(() => setOpen(false), [])
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>Ajustar saldo</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajustar saldo de vacaciones</DialogTitle>
            <DialogDescription>Suma o resta días. Queda con tu nombre y el motivo.</DialogDescription>
          </DialogHeader>
          {open && <AdjustForm workerId={workerId} today={today} onSaved={close} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function AdjustForm({ workerId, today, onSaved }: { workerId: string; today: string; onSaved: () => void }) {
  const [state, action, pending, fieldError] = useFormAction(adjustBalanceAction)
  const [bucket, setBucket] = React.useState("normal")
  // El mismo ajuste enviado dos veces (la respuesta se perdió y se reintenta) no se suma dos veces.
  const [entryId] = React.useState(() => `hrvac-${nanoid()}`)

  React.useEffect(() => {
    if (!state.ok) return
    toast.success(state.message ?? "Saldo ajustado.")
    onSaved()
  }, [state, onSaved])

  return (
    <form onSubmit={submitWithoutReset(action)} className="space-y-4">
      <input type="hidden" name="workerId" value={workerId} />
      <input type="hidden" name="entryId" value={entryId} />
      {!state.ok && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <Field label="Saldo" htmlFor="adj-bucket">
        <OptionSelect
          id="adj-bucket" name="bucket" value={bucket} onValueChange={setBucket}
          options={[{ value: "normal", label: "Vacaciones normales" }, { value: "progresivo", label: "Días progresivos" }]}
        />
      </Field>
      <Field label="Días" htmlFor="adj-days" required helper="Usa el signo menos para restar. Ejemplo: -2" error={fieldError("days")}>
        <Input id="adj-days" name="days" inputMode="text" className="max-w-32" />
      </Field>
      <Field label="Desde cuándo" htmlFor="adj-date" required error={fieldError("effectiveOn")}>
        <DatePicker id="adj-date" ariaLabel="Desde cuándo" name="effectiveOn" defaultValue={today} />
      </Field>
      <Field label="Motivo" htmlFor="adj-reason" required error={fieldError("reason")}>
        <Textarea id="adj-reason" name="reason" maxLength={500} />
      </Field>
      <DialogFooter>
        <SubmitButton label="Guardar ajuste" pending={pending} variant="primary" />
      </DialogFooter>
    </form>
  )
}
