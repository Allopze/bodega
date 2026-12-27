"use client"

import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { updateMyContactAction } from "../actions"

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
  const [state, formAction, pending, fieldError, justSucceeded] = useFormAction(updateMyContactAction)
  return (
    <form onSubmit={submitWithoutReset(formAction)} className="flex flex-col gap-4">
      <input type="hidden" name="expectedVersion" value={version} />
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
      <SubmitButton size="lg" className="h-12 sm:h-12" pending={pending} done={justSucceeded} label="Guardar cambios" />
    </form>
  )
}
