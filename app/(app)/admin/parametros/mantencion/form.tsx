"use client"

import { useActionState } from "react"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { formatQty } from "@/lib/utils"
import { saveMantSettingsAction } from "./actions"

interface MantSettingsFormProps {
  current: { nextThresholdPct: number }
  defaults: { nextThresholdPct: number }
  range: { min: number; max: number }
}

/**
 * El umbral de «Próxima», con su efecto explicado con el valor vigente: el mismo número que usan la
 * marca de la barra del Panel y el estado de la lista de equipos.
 */
export function MantSettingsForm({ current, defaults, range }: MantSettingsFormProps) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveMantSettingsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Umbral guardado")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  return (
    <Card className="p-5">
      <h2 className="mb-1 text-sm font-semibold">Umbral de «Próxima»</h2>
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">
        Un equipo pasa a «Próxima» cuando le falta ese porcentaje o menos del intervalo base de su pauta. Por
        ejemplo, con {current.nextThresholdPct} % y una pauta de 10.000 km, un equipo está «Próxima» desde los{" "}
        {formatQty(10_000 * (1 - current.nextThresholdPct / 100), undefined, { maximumFractionDigits: 0 })} km.
      </p>
      {state.message && !state.ok && (
        <div className="mb-3 rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}
      <form action={formAction} className="space-y-4">
        <FieldGroup className="gap-4">
          <Field
            label="Umbral de «Próxima» (%)"
            htmlFor="nextThresholdPct"
            helper={`Predeterminado: ${defaults.nextThresholdPct}. Rango permitido: ${range.min} a ${range.max} %. Afecta los cálculos nuevos: la próxima mantención de un equipo no cambia de fecha por mover este número.`}
            error={state.fieldErrors?.nextThresholdPct?.[0]}
          >
            <Input
              id="nextThresholdPct"
              name="nextThresholdPct"
              type="number"
              min={range.min}
              max={range.max}
              step={1}
              inputMode="numeric"
              defaultValue={String(current.nextThresholdPct)}
              error={!!state.fieldErrors?.nextThresholdPct}
            />
          </Field>
        </FieldGroup>
        <div className="flex justify-end pt-2">
          <SubmitButton label="Guardar parámetro" loadingLabel="Guardando..." />
        </div>
      </form>
    </Card>
  )
}
