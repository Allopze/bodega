"use client"

import { useActionState } from "react"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import type { AlertSettingSpec, AlertsSettings } from "@/lib/settings/alerts"
import { saveAlertsSettingsAction } from "./actions"

interface AlertsSettingsFormProps {
  current: AlertsSettings
  /** Clave, rango, predeterminado y rótulo de cada día de aviso: la pantalla no repite números. */
  specs: readonly AlertSettingSpec[]
  /** Sólo para nombrar la ventana de flota, que se edita en su propia pantalla. */
  fleetWarningDays: number
}

export function AlertsSettingsForm({ current, specs, fleetWarningDays }: AlertsSettingsFormProps) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveAlertsSettingsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Días de aviso guardados")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  return (
    <form action={formAction} className="space-y-6">
      {state.message && !state.ok && (
        <div className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Días antes del vencimiento</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Desde cuántos días antes se avisa «por vencer». Pasado el plazo, el aviso cambia a «vencido» y no depende de
          este número. La flota y las licencias de conducir conservan su propia ventana ({fleetWarningDays} días).
        </p>
        <FieldGroup className="gap-4">
          {specs.map((spec) => (
            <Field
              key={spec.key}
              label={`${spec.label} (días)`}
              htmlFor={spec.key}
              helper={`${spec.description} Predeterminado: ${spec.defaultValue}. Rango permitido: ${spec.min} a ${spec.max} días.`}
              error={state.fieldErrors?.[spec.key]?.[0]}
            >
              <Input
                id={spec.key}
                name={spec.key}
                type="number"
                min={spec.min}
                max={spec.max}
                step={1}
                inputMode="numeric"
                defaultValue={String(current[spec.key])}
                error={!!state.fieldErrors?.[spec.key]}
              />
            </Field>
          ))}
        </FieldGroup>
      </Card>

      <div className="flex justify-end pt-2">
        <SubmitButton label="Guardar parámetros" loadingLabel="Guardando..." />
      </div>
    </form>
  )
}
