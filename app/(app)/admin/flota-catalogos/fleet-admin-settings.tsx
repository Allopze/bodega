"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { saveFleetAdminSettingsAction } from "./actions"
import { useFormAction } from "@/lib/hooks/use-form-action"

interface FleetAdminSettingsProps {
  warningDays: number
}

/**
 * El estado predeterminado del alta se retiró (2026-12-02): un equipo nuevo nace operativo y su estado lo marca
 * la OT en taller. Ya no hay selector.
 */
export function FleetAdminSettings({ warningDays }: FleetAdminSettingsProps) {
  const [state, formAction, , , justSucceeded] = useFormAction(saveFleetAdminSettingsAction, { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])
  return (
    <section aria-labelledby="fleet-settings-title" className="mt-8">
    {/* Con su propio título fuera de la tarjeta: sin él, el formulario se leía como una tarjeta más de navegación. */}
    <h2 id="fleet-settings-title" className="mb-3 text-h2 text-[var(--color-text)]">Parámetros administrativos</h2>
    <Card className="max-w-xl p-5">
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">
        Reglas de los recordatorios de los documentos de la flota, que también usa el barrido diario de vencimientos.
      </p>
      {state.message && !state.ok && !state.fieldErrors && (
        <div className="mb-3 rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}
      <form action={formAction} noValidate className="space-y-4">
        <FieldGroup className="gap-4">
          <Field
            label="Días de aviso antes de vencimiento"
            htmlFor="warningDays"
            helper="Predeterminado: 30. Rango: 1 a 365 días."
            error={state.fieldErrors?.warningDays?.[0]}
          >
            <Input
              id="warningDays"
              name="warningDays"
              type="number"
              min={1}
              max={365}
              step={1}
              defaultValue={String(warningDays)}
              className="w-32"
              aria-required="true"
              error={!!state.fieldErrors?.warningDays}
            />
          </Field>
        </FieldGroup>
        <div className="flex justify-end pt-2">
          <SubmitButton label="Guardar cambios" loadingLabel="Guardando..." done={justSucceeded} />
        </div>
      </form>
    </Card>
    </section>
  )
}
