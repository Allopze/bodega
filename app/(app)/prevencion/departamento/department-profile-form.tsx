"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { savePreventionProfileAction } from "./actions"

export interface DepartmentProfileValues {
  adminOrganization: string | null
  additionalContributionRate: string
  legalRepresentativeName: string
  legalRepresentativeRut: string
  headcountDeclared: number | null
  preventionPhone: string
}

export function DepartmentProfileForm({ profile, organizations, canEdit }: {
  profile: DepartmentProfileValues
  organizations: Array<{ value: string; label: string }>
  canEdit: boolean
}) {
  const [state, action, pending, fieldError] = useFormAction(savePreventionProfileAction, {
    keep: ["additionalContributionRate", "legalRepresentativeName", "legalRepresentativeRut", "headcountDeclared", "preventionPhone"],
  })
  const kept = keptValues(state)
  const [organization, setOrganization] = React.useState(profile.adminOrganization ?? "")

  return (
    <form action={action} className="space-y-4">
      {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      {state.ok && state.message && <Callout tone="success">{state.message}</Callout>}

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Organismo administrador" helper="El del seguro de la Ley 16.744. Se usa en los procedimientos de emergencia.">
          <OptionSelect
            name="adminOrganization"
            value={organization}
            onValueChange={setOrganization}
            placeholder="Sin declarar"
            disabled={!canEdit}
            options={[{ value: "", label: "Sin declarar" }, ...organizations]}
          />
        </Field>
        <Field
          label="Cotización adicional genérica (%)"
          helper="Por ejemplo 0,85. Define la categoría que se pide al experto (art. 54 DS 44)."
          error={fieldError("additionalContributionRate")}
        >
          <Input name="additionalContributionRate" inputMode="decimal" maxLength={10} disabled={!canEdit}
            defaultValue={kept("additionalContributionRate") ?? profile.additionalContributionRate} />
        </Field>
        <Field label="Representante legal" error={fieldError("legalRepresentativeName")}>
          <Input name="legalRepresentativeName" maxLength={200} disabled={!canEdit}
            defaultValue={kept("legalRepresentativeName") ?? profile.legalRepresentativeName} />
        </Field>
        <Field label="RUT del representante legal" error={fieldError("legalRepresentativeRut")}>
          <Input name="legalRepresentativeRut" maxLength={20} placeholder="12.345.678-9" disabled={!canEdit}
            defaultValue={kept("legalRepresentativeRut") ?? profile.legalRepresentativeRut} />
        </Field>
        <Field
          label="Dotación total declarada"
          helper="Personas trabajadoras de la empresa. Si queda vacía se usa la suma de las faenas."
          error={fieldError("headcountDeclared")}
        >
          <Input name="headcountDeclared" inputMode="numeric" maxLength={6} disabled={!canEdit}
            defaultValue={kept("headcountDeclared") ?? (profile.headcountDeclared === null ? "" : String(profile.headcountDeclared))} />
        </Field>
        <Field
          label="Teléfono de Prevención"
          helper="Aparece como «Llamar a Prevención» en la tarjeta de aviso ante un accidente grave o fatal."
          error={fieldError("preventionPhone")}
        >
          <Input name="preventionPhone" type="tel" inputMode="tel" maxLength={20} placeholder="+56 9 1234 5678" disabled={!canEdit}
            defaultValue={kept("preventionPhone") ?? profile.preventionPhone} />
        </Field>
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <SubmitButton label="Guardar perfil" loadingLabel="Guardando…" pending={pending} className="min-h-11 sm:min-h-0" />
        </div>
      )}
    </form>
  )
}
