"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { formatQty } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { formatInt, settingHelp } from "../number-field"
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
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveMantSettingsAction, {
    initialState: INITIAL_STATE,
    keep: ["nextThresholdPct"],
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      {state.message && !state.ok && !state.fieldErrors && (
        <div role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)] xl:col-span-2">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Cuándo una mantención está «Próxima»</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Un equipo pasa a «Próxima» cuando le falta ese porcentaje o menos del intervalo base de su pauta. Por
          ejemplo, con {current.nextThresholdPct} % y una pauta de 10.000 km, un equipo está «Próxima» desde los{" "}
          {formatQty(10_000 * (1 - current.nextThresholdPct / 100), undefined, { maximumFractionDigits: 0 })} km.
        </p>
        <Field
          label="Porcentaje restante del intervalo (%)"
          htmlFor="nextThresholdPct"
          required
          helper={settingHelp({
            defaultText: `${formatInt(defaults.nextThresholdPct)} %`,
            range,
            unit: "%",
            extra: "Afecta los cálculos nuevos: la próxima mantención de un equipo no cambia de fecha por mover este número.",
          })}
          error={fieldError("nextThresholdPct")}
        >
          <Input
            id="nextThresholdPct"
            name="nextThresholdPct"
            type="number"
            min={range.min}
            max={range.max}
            step={1}
            inputMode="numeric"
            required
            defaultValue={kept("nextThresholdPct") ?? String(current.nextThresholdPct)}
            error={!!fieldError("nextThresholdPct")}
            className="max-w-36"
          />
        </Field>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
