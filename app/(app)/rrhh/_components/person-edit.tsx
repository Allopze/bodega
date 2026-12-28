"use client"

import * as React from "react"
import { PencilSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ClearableDatePicker } from "@/components/ui/clearable-date-picker"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import type { HrPersonDetail } from "@/lib/services/hr/people"
import { toast } from "@/lib/toast"
import { updatePersonAction } from "../actions"

const LOGIN_CHANGED_TOAST_DURATION = 10_000

/** Qué pasa con el correo de ingreso al corregir el personal; nada que decir si no tiene cuenta. */
function emailHelper({ accountEmail, emailMovesLogin }: HrPersonDetail): string | undefined {
  if (emailMovesLogin) return "Si lo cambias, también cambia el correo con que entra a la plataforma."
  return accountEmail ? "No cambia el correo con que entra a la plataforma: ése lo cambia TI." : undefined
}

interface PersonEditProps {
  person: HrPersonDetail
  managers: ComboboxOption[]
  /** Por qué esta cuenta no cambia la jefatura ni la antigüedad de esta ficha (es la suya). */
  locked: string | null
}

export function PersonEdit({ person, managers, locked }: PersonEditProps) {
  const [open, setOpen] = React.useState(false)
  const close = React.useCallback(() => setOpen(false), [])
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        <PencilSimple size={15} aria-hidden />
        Editar ficha
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <div>
              <SheetTitle>Editar ficha</SheetTitle>
              <SheetDescription>{person.name}. Los contratos se corrigen en Talana.</SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>
          {/* Se monta al abrir: así cada vez parte de lo guardado. */}
          {open && <PersonForm person={person} managers={managers} locked={locked} onSaved={close} />}
        </SheetContent>
      </Sheet>
    </>
  )
}

function PersonForm({ person, managers, locked, onSaved }: PersonEditProps & { onSaved: () => void }) {
  const [state, action, pending, fieldError] = useFormAction(updatePersonAction)
  // La versión con que se abrió el formulario: si la página se refresca detrás, no se pisa lo que cambió otro.
  const [version] = React.useState(person.version)
  const [manager, setManager] = React.useState(person.manager ?? "")
  const [birthDate, setBirthDate] = React.useState(person.birthDate ?? "")
  const [seniorityOn, setSeniorityOn] = React.useState(person.seniorityOn ?? "")
  const form = React.useRef<HTMLFormElement>(null)

  React.useEffect(() => {
    if (state.ok) {
      // Si cambió con qué correo entra, tiene que alcanzar a leerlo para avisarle.
      toast.success(state.message ?? "Ficha guardada.", state.data?.login ? { duration: LOGIN_CHANGED_TOAST_DURATION } : undefined)
      onSaved()
      return
    }
    // El formulario es largo: el campo por corregir puede haber quedado fuera de la vista.
    form.current?.querySelector("[data-field-error]")?.parentElement?.scrollIntoView({ block: "center" })
  }, [state, onSaved])

  const options = managers.filter((option) => option.value !== `worker:${person.workerId}`)
  // La jefatura que trajo Talana puede no tener cuenta: se muestra igual para no borrarla sin querer.
  if (person.manager && !options.some((option) => option.value === person.manager)) {
    options.unshift({ value: person.manager, label: person.managerName ?? "Jefatura actual", hint: "Sin cuenta" })
  }
  const text = (
    name: "personalEmail" | "mobile" | "phone" | "address" | "commune" | "nationality", label: string, type = "text", helper?: string,
  ) => (
    <Field label={label} htmlFor={`hr-${name}`} helper={helper} error={fieldError(name)}>
      <Input id={`hr-${name}`} name={name} type={type} defaultValue={person[name] ?? ""} />
    </Field>
  )

  return (
    // Un correo tapado por el traslado no pasa la revisión del navegador, y tiene que poder quedarse como está.
    <form ref={form} onSubmit={submitWithoutReset(action)} noValidate className="flex min-h-0 flex-1 flex-col">
      <input type="hidden" name="workerId" value={person.workerId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <input type="hidden" name="manager" value={manager} />
      <SheetBody className="space-y-4">
        {locked ? (
          <>
            <Callout tone="info">{locked}</Callout>
            <input type="hidden" name="seniorityOn" value={seniorityOn} />
            <input type="hidden" name="priorYears" value={person.priorYears ?? ""} />
          </>
        ) : (
          <Field label="Jefatura directa" htmlFor="hr-manager" helper="Sólo aparecen personas con cuenta. Si no hay, resuelve quien aprueba en la faena.">
            <Combobox id="hr-manager" options={options} value={manager} onChange={setManager} clearLabel="Sin jefatura" placeholder="Buscar por nombre" />
          </Field>
        )}
        {text("personalEmail", "Correo personal", "email", emailHelper(person))}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("mobile", "Celular", "tel")}
          {text("phone", "Teléfono", "tel")}
        </div>
        {text("address", "Dirección")}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("commune", "Comuna")}
          {text("nationality", "Nacionalidad")}
        </div>
        <Field label="Fecha de nacimiento" htmlFor="hr-birth" error={fieldError("birthDate")}>
          <ClearableDatePicker id="hr-birth" ariaLabel="Fecha de nacimiento" name="birthDate" value={birthDate} onChange={setBirthDate} monthYearSelect />
        </Field>
        {!locked && (
          <>
            <Field label="Antigüedad reconocida desde" htmlFor="hr-seniority" error={fieldError("seniorityOn")}>
              <ClearableDatePicker id="hr-seniority" ariaLabel="Antigüedad reconocida desde" name="seniorityOn" value={seniorityOn} onChange={setSeniorityOn} monthYearSelect />
            </Field>
            <Field label="Años acreditados con otros empleadores" htmlFor="hr-prior" helper="Hasta 10. Déjalo vacío si no se sabe." error={fieldError("priorYears")}>
              {/* No va como `number`: con `noValidate`, lo mal escrito viajaría vacío y borraría el dato. */}
              <Input id="hr-prior" name="priorYears" inputMode="numeric" defaultValue={person.priorYears ?? ""} className="max-w-32" />
            </Field>
          </>
        )}
      </SheetBody>
      <SheetFooter className="flex-wrap">
        {!state.ok && state.message && <Callout tone="danger" role="alert" className="w-full">{state.message}</Callout>}
        <SubmitButton label="Guardar cambios" pending={pending} variant="primary" />
      </SheetFooter>
    </form>
  )
}
