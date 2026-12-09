"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { EXPERT_TRANSITORY_CUTOFF } from "@/lib/prevention/department"
import { endExpertAction, registerExpertAction } from "./actions"

type Option = { value: string; label: string }

export function RegisterExpertDialog({ categories, contracts, today, hasActive }: {
  categories: Option[]
  contracts: Option[]
  today: string
  hasActive: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(registerExpertAction, {
    keep: ["fullName", "rut", "seremiRegistration", "weeklyHours"],
  })
  const kept = keptValues(state)
  const [category, setCategory] = React.useState("")
  const [contract, setContract] = React.useState("")
  const [path, setPath] = React.useState("")
  const handled = React.useRef<typeof state | null>(null)

  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Experto registrado.")
    setOpen(false)
    setPath("")
    router.refresh()
  }, [state, router])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={hasActive ? "secondary" : "primary"} className="min-h-11 sm:min-h-0">Registrar experto</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Registrar experto en prevención</DialogTitle>
          <DialogDescription>
            {hasActive
              ? "Al registrar uno nuevo, la designación vigente termina el día anterior a la fecha de inicio."
              : "Debe estar inscrito en la SEREMI de Salud (arts. 50 y 55 DS 44)."}
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Nombre completo" required error={fieldError("fullName")}>
              <Input name="fullName" required maxLength={200} defaultValue={kept("fullName")} />
            </Field>
            <Field label="RUT" error={fieldError("rut")}>
              <Input name="rut" maxLength={20} placeholder="12.345.678-9" defaultValue={kept("rut")} />
            </Field>
            <Field label="N° de inscripción en la SEREMI" required error={fieldError("seremiRegistration")}>
              <Input name="seremiRegistration" required maxLength={100} defaultValue={kept("seremiRegistration")} />
            </Field>
            <Field label="Categoría" required error={fieldError("category")}>
              <OptionSelect name="category" value={category} onValueChange={setCategory} placeholder="Selecciona" options={categories} />
            </Field>
            <Field label="Horas semanales" helper="De 1 a 60. La dedicación exigida (art. 55) se verifica en la tabla oficial." error={fieldError("weeklyHours")}>
              <Input name="weeklyHours" inputMode="numeric" maxLength={2} defaultValue={kept("weeklyHours")} />
            </Field>
            <Field label="Tipo de contrato" required error={fieldError("contractKind")}>
              <OptionSelect name="contractKind" value={contract} onValueChange={setContract} placeholder="Selecciona" options={contracts} />
            </Field>
            <Field label="Designado desde" required error={fieldError("validFrom")}>
              <DatePicker name="validFrom" defaultValue={today} />
            </Field>
          </div>
          <input type="hidden" name="seremiRegistrationPath" value={path} />
          <EvidenceField
            label="Constancia de inscripción (archivo)"
            helper="PDF o imagen. Queda disponible para quien consulte el Departamento."
            uploadUrl="/api/prevencion/departamento/evidence"
            value={path}
            onChange={setPath}
          />
          <Checkbox
            name="transitoryArt1"
            label={`Contratado antes del ${EXPERT_TRANSITORY_CUTOFF.split("-").reverse().join("-")} bajo el reglamento anterior (art. 1° transitorio DS 44)`}
          />
          <div className="flex justify-end">
            <SubmitButton label="Registrar" loadingLabel="Registrando…" pending={pending} disabled={!category || !contract} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function EndExpertDialog({ expertId, expertName, today, validFrom }: {
  expertId: string
  expertName: string
  today: string
  validFrom: string
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(endExpertAction, { keep: ["reason"] })
  const kept = keptValues(state)
  const handled = React.useRef<typeof state | null>(null)

  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Designación terminada.")
    setOpen(false)
    router.refresh()
  }, [state, router])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="min-h-11 sm:min-h-0">Terminar designación</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Terminar la designación de {expertName}</DialogTitle>
          <DialogDescription>Queda en el historial con su motivo. Sin experto vigente, el Departamento queda sin dirección.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="expertId" value={expertId} />
          <Field label="Último día de la designación" required error={fieldError("endedOn")}>
            <DatePicker name="endedOn" defaultValue={today} min={validFrom} />
          </Field>
          <Field label="Motivo" required helper="Mínimo 5 caracteres." error={fieldError("reason")}>
            <Textarea name="reason" required minLength={5} maxLength={500} defaultValue={kept("reason")} />
          </Field>
          <div className="flex justify-end">
            <SubmitButton label="Terminar" loadingLabel="Guardando…" pending={pending} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
