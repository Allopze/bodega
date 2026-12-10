"use client"

import { useActionState } from "react"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { toast } from "@/lib/toast"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { saveFleetAdminSettingsAction } from "./actions"
import { runFormAction } from "@/lib/hooks/use-form-action"

interface FleetAdminSettingsProps {
  warningDays: number
}

/**
 * El estado predeterminado del alta se retiró (2026-12-02): un equipo nuevo nace operativo y su estado lo marca
 * la OT en taller. Ya no hay selector.
 */
export function FleetAdminSettings({ warningDays }: FleetAdminSettingsProps) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveFleetAdminSettingsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Parámetros guardados")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )
  return (
    <Card className="mt-6 p-5">
      <h2 className="mb-1 text-sm font-semibold">Parámetros administrativos</h2>
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">
        Reglas de los recordatorios de los documentos de la flota, que también usa el barrido diario de vencimientos.
      </p>
      {state.message && !state.ok && (
        <div className="mb-3 rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}
      <form action={formAction} className="space-y-4">
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                error={!!state.fieldErrors?.warningDays}
              />
            </Field>
          </div>
        </FieldGroup>
        <div className="flex justify-end pt-2">
          <SubmitButton label="Guardar parámetros de flota" loadingLabel="Guardando..." />
        </div>
      </form>
    </Card>
  )
}
