"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { updateMyContactAction } from "../actions"
import { MI_BUTTON } from "./mi-screen"

const FIELDS = [
  { name: "mobile", label: "Celular", type: "tel", max: 40, autoComplete: "tel" },
  { name: "phone", label: "Otro teléfono", type: "tel", max: 40, autoComplete: "off" },
  { name: "address", label: "Dirección", type: "text", max: 300, autoComplete: "street-address" },
  { name: "commune", label: "Comuna", type: "text", max: 120, autoComplete: "address-level2" },
] as const

export function ContactForm({ contact, version }: {
  contact: Record<(typeof FIELDS)[number]["name"], string | null>
  version: number
}) {
  // La versión con que se abrió o se guardó. Tras un choque no avanza con la página: lo escrito parte de los datos de
  // antes, y guardarlo de nuevo borraría lo que cambió otra persona.
  const [expected, setExpected] = React.useState(version)
  const [state, formAction, pending, fieldError, justSucceeded] = useFormAction(async (prev, data: FormData) => {
    const next = await updateMyContactAction(prev, data)
    if (next.ok) setExpected(next.data!.version as number)
    return next
  })
  return (
    // `action` cubre a quien toca antes de que cargue la página: sin él, el navegador recargaría con sus datos en la dirección.
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="expectedVersion" value={expected} />
      {FIELDS.map((field) => (
        <Field key={field.name} label={field.label} htmlFor={field.name} error={fieldError(field.name)}>
          <Input
            id={field.name}
            name={field.name}
            type={field.type}
            maxLength={field.max}
            autoComplete={field.autoComplete}
            defaultValue={contact[field.name] ?? ""}
          />
        </Field>
      ))}
      {!state.ok && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <SubmitButton size="lg" className={MI_BUTTON} pending={pending} done={justSucceeded} label="Guardar cambios" />
    </form>
  )
}
