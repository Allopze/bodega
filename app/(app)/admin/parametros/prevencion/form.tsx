"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import {
  CAPA_ESCALATION_DAYS_MAX,
  CAPA_ESCALATION_DAYS_MIN,
  CAPA_TARGET_DAYS_MAX,
  CAPA_TARGET_DAYS_MIN,
} from "@/lib/prevention/inspections"
// Sólo el tipo: `lib/settings/prevention` importa `@/db` y no puede entrar al bundle del cliente.
import type { CapaTargetField } from "@/lib/settings/prevention"
import { savePreventionCapaSettingsAction } from "./actions"

/** Lo que la page lee de la base; el formulario sólo lo pinta. */
export interface PreventionCapaSettingsValues {
  targets: Record<CapaTargetField, number>
  escalationDays: number
}

/**
 * Los cuatro plazos, en el orden en que se degrada la gravedad del hallazgo.
 * `name` es el que lee la acción; `field` es la clave del ajuste y del error.
 */
const TARGET_INPUTS: { field: CapaTargetField; name: string; label: string; helper: string }[] = [
  { field: "critical", name: "targetDaysCritical", label: "Crítica", helper: "Daño potencial fatal: la tarea se detiene en el acto y la acción se cierra con evidencia." },
  { field: "high", name: "targetDaysHigh", label: "Alta", helper: "Daño grave, con consecuencia probable si no se corrige." },
  { field: "medium", name: "targetDaysMedium", label: "Media", helper: "Daño moderado: seguimiento formal, sin detención inmediata." },
  { field: "low", name: "targetDaysLow", label: "Baja", helper: "Daño leve o desviación de forma." },
]

export function PreventionCapaForm({ current }: { current: PreventionCapaSettingsValues }) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(savePreventionCapaSettingsAction, prev, formData)
      if (result.ok) {
        toast.success(result.message ?? "Plazos de CAPA guardados")
      } else if (result.message) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )

  return (
    <form action={formAction} className="space-y-6">
      {state.message && !state.ok && (
        <div className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]" role="alert">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Plazo para cerrar la acción correctiva</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Días que tiene quien responde para cerrar la CAPA que nace de un hallazgo, según su criticidad.
          Las CAPA ya derivadas conservan la fecha comprometida: el ajuste gobierna las CAPA nuevas.
        </p>
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {TARGET_INPUTS.map(({ field, name, label, helper }) => (
              <Field
                key={field}
                label={`Gravedad ${label.toLowerCase()} (días)`}
                htmlFor={name}
                helper={helper}
                error={state.fieldErrors?.[field]?.[0]}
              >
                <Input
                  id={name}
                  name={name}
                  type="number"
                  inputMode="numeric"
                  min={CAPA_TARGET_DAYS_MIN}
                  max={CAPA_TARGET_DAYS_MAX}
                  step={1}
                  required
                  defaultValue={String(current.targets[field])}
                  error={!!state.fieldErrors?.[field]}
                />
              </Field>
            ))}
          </div>
        </FieldGroup>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Escalamiento a jefatura</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Desde cuántos días de atraso el recordatorio diario avisa además a quien puede cerrar la acción.
          Con 0 escala apenas la acción vence. Las CAPA de prioridad alta y crítica escalan siempre, sin esperar este plazo.
        </p>
        <FieldGroup className="gap-4">
          <Field
            label="Días de atraso para escalar"
            htmlFor="escalationDays"
            helper={`Predeterminado: 3. Rango permitido: ${CAPA_ESCALATION_DAYS_MIN} a ${CAPA_ESCALATION_DAYS_MAX} días.`}
            error={state.fieldErrors?.escalationDays?.[0]}
          >
            <Input
              id="escalationDays"
              name="escalationDays"
              type="number"
              inputMode="numeric"
              min={CAPA_ESCALATION_DAYS_MIN}
              max={CAPA_ESCALATION_DAYS_MAX}
              step={1}
              required
              defaultValue={String(current.escalationDays)}
              error={!!state.fieldErrors?.escalationDays}
            />
          </Field>
        </FieldGroup>
      </Card>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Restablecer</Button>
        <SubmitButton label="Guardar plazos" loadingLabel="Guardando..." />
      </div>
    </form>
  )
}
