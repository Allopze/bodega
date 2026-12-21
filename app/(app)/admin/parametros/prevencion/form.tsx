"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { INITIAL_STATE } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import {
  CAPA_ESCALATION_DAYS_DEFAULT,
  CAPA_ESCALATION_DAYS_MAX,
  CAPA_ESCALATION_DAYS_MIN,
  CAPA_TARGET_DAYS_MAX,
  CAPA_TARGET_DAYS_MIN,
  DEFAULT_CAPA_TARGETS,
} from "@/lib/prevention/inspections"
// Sólo el tipo: `lib/settings/prevention` importa `@/db` y no puede entrar al bundle del cliente.
import type { CapaTargetField } from "@/lib/settings/prevention"
import { settingHelp } from "../number-field"
import { savePreventionCapaSettingsAction } from "./actions"

/** Lo que la page lee de la base; el formulario sólo lo pinta. */
export interface PreventionCapaSettingsValues {
  targets: Record<CapaTargetField, number>
  escalationDays: number
}

/**
 * Los cuatro plazos, en el orden en que se degrada la gravedad del hallazgo.
 * `field` es la clave del ajuste, la del error y el `name` del campo.
 */
const TARGET_INPUTS: { field: CapaTargetField; label: string; helper: string }[] = [
  { field: "critical", label: "Crítica", helper: "Daño potencial fatal: la tarea se detiene en el acto y la acción se cierra con evidencia." },
  { field: "high", label: "Alta", helper: "Daño grave, con consecuencia probable si no se corrige." },
  { field: "medium", label: "Media", helper: "Daño moderado: seguimiento formal, sin detención inmediata." },
  { field: "low", label: "Baja", helper: "Daño leve o desviación de forma." },
]

const FIELD_NAMES = [...TARGET_INPUTS.map(({ field }) => field), "escalationDays"]

export function PreventionCapaForm({ current }: { current: PreventionCapaSettingsValues }) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(savePreventionCapaSettingsAction, {
    initialState: INITIAL_STATE,
    keep: FIELD_NAMES,
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-[2fr_1fr]">
      {state.message && !state.ok && !state.fieldErrors && (
        <div className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)] xl:col-span-2" role="alert">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Plazo para cerrar la acción correctiva</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Días que tiene quien responde para cerrar la CAPA que nace de un hallazgo, según su criticidad.
          Las CAPA ya derivadas conservan la fecha comprometida: el ajuste gobierna las CAPA nuevas.
        </p>
        <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
          {TARGET_INPUTS.map(({ field, label, helper }) => (
            <Field
              key={field}
              label={`Gravedad ${label.toLowerCase()} (días)`}
              htmlFor={`capa-${field}`}
              required
              helper={settingHelp({
                defaultText: countOf(DEFAULT_CAPA_TARGETS[field], "día"),
                range: { min: CAPA_TARGET_DAYS_MIN, max: CAPA_TARGET_DAYS_MAX },
                unit: "días",
                extra: helper,
              })}
              error={fieldError(field)}
            >
              <Input
                id={`capa-${field}`}
                name={field}
                type="number"
                inputMode="numeric"
                min={CAPA_TARGET_DAYS_MIN}
                max={CAPA_TARGET_DAYS_MAX}
                step={1}
                required
                defaultValue={kept(field) ?? String(current.targets[field])}
                error={!!fieldError(field)}
                className="max-w-36"
              />
            </Field>
          ))}
        </FieldGroup>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Escalamiento a jefatura</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Desde cuántos días de atraso el recordatorio diario avisa además a quien puede cerrar la acción.
          Con 0 escala apenas la acción vence. Las CAPA de prioridad alta y crítica escalan siempre, sin esperar este plazo.
        </p>
        <Field
          label="Días de atraso para escalar"
          htmlFor="escalationDays"
          required
          helper={settingHelp({
            defaultText: countOf(CAPA_ESCALATION_DAYS_DEFAULT, "día"),
            range: { min: CAPA_ESCALATION_DAYS_MIN, max: CAPA_ESCALATION_DAYS_MAX },
            unit: "días",
          })}
          error={fieldError("escalationDays")}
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
            defaultValue={kept("escalationDays") ?? String(current.escalationDays)}
            error={!!fieldError("escalationDays")}
            className="max-w-36"
          />
        </Field>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
