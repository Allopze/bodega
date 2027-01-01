"use client"

import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"

export interface ClientChoice { id: string; name: string }

/** Para qué mandante es. Sólo se pregunta desde la lista, y si hay más de uno: en la ficha y en su fila ya se sabe. */
export function ClientField({ clients, value, onChange, error }: {
  clients: ClientChoice[]
  value: string
  onChange: (clientId: string) => void
  error?: string
}) {
  if (clients.length === 1) return null
  return (
    <Field label="Mandante" required error={value ? undefined : error}>
      <OptionSelect
        value={value}
        onValueChange={onChange}
        options={clients.map(({ id, name }) => ({ value: id, label: name }))}
        placeholder="Elige el mandante"
        aria-label="Mandante"
      />
    </Field>
  )
}
