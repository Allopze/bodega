"use client"

import { useEffect } from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { formatCLP } from "@/lib/utils"
import type { AnalyticsSettingRange, AnalyticsSettings } from "@/lib/settings/analytics"
import { saveAnalyticsSettingsAction } from "./actions"

interface AnalyticsSettingsFormProps {
  current: AnalyticsSettings
  /** Rangos y defaults resueltos en el servidor (el cliente no lee la base). */
  ranges: Record<keyof AnalyticsSettings, AnalyticsSettingRange>
}

function rangeText(range: AnalyticsSettingRange): string {
  if (range.max === undefined) return `Predeterminado: ${range.default}. Sin tope; 0 desactiva el filtro por monto.`
  return `Predeterminado: ${range.default}. Rango permitido: ${range.min ?? 0} a ${range.max}.`
}

export function AnalyticsSettingsForm({ current, ranges }: AnalyticsSettingsFormProps) {
  const [state, formAction, , , justSucceeded] = useFormAction(saveAnalyticsSettingsAction, { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} className="space-y-6">
      {state.message && !state.ok && !state.fieldErrors && (
        <p role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)]">
          {state.message}
        </p>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Umbrales de alerta</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Con estos valores el tablero marca las tres alertas transversales del período. Aplican al
          calcular las alertas de ahora en adelante; no reescriben un análisis ya revisado.
        </p>

        <FieldGroup className="gap-4">
          <Field
            label="Gasto mensual por vehículo (CLP)"
            htmlFor="vehicleMonthlyAnomalyAmount"
            helper={`${rangeText(ranges.vehicleMonthlyAnomalyAmount)} Hoy: ${formatCLP(current.vehicleMonthlyAnomalyAmount)}. Un vehículo cuyo gasto de combustible en el período lo supere aparece como anomalía.`}
            error={state.fieldErrors?.vehicleMonthlyAnomalyAmount?.[0]}
          >
            <Input
              id="vehicleMonthlyAnomalyAmount"
              name="vehicleMonthlyAnomalyAmount"
              type="number"
              min={ranges.vehicleMonthlyAnomalyAmount.min}
              max={ranges.vehicleMonthlyAnomalyAmount.max}
              step={100_000}
              inputMode="numeric"
              defaultValue={String(current.vehicleMonthlyAnomalyAmount)}
              error={!!state.fieldErrors?.vehicleMonthlyAnomalyAmount}
            />
          </Field>

          <Field
            label="Concentración de proveedor (%)"
            htmlFor="supplierConcentrationPct"
            helper={`${rangeText(ranges.supplierConcentrationPct)} Hoy: ${current.supplierConcentrationPct} %. Un proveedor con esa participación o más del gasto del período aparece como concentrado.`}
            error={state.fieldErrors?.supplierConcentrationPct?.[0]}
          >
            <Input
              id="supplierConcentrationPct"
              name="supplierConcentrationPct"
              type="number"
              min={ranges.supplierConcentrationPct.min}
              max={ranges.supplierConcentrationPct.max}
              step={1}
              inputMode="numeric"
              defaultValue={String(current.supplierConcentrationPct)}
              error={!!state.fieldErrors?.supplierConcentrationPct}
            />
          </Field>

          <Field
            label="Entregas de EPP para considerar recurrencia"
            htmlFor="eppRecurringDeliveryCount"
            helper={`${rangeText(ranges.eppRecurringDeliveryCount)} Hoy: ${current.eppRecurringDeliveryCount}. Un trabajador con esa cantidad de entregas del mismo producto en el período aparece como recurrente.`}
            error={state.fieldErrors?.eppRecurringDeliveryCount?.[0]}
          >
            <Input
              id="eppRecurringDeliveryCount"
              name="eppRecurringDeliveryCount"
              type="number"
              min={ranges.eppRecurringDeliveryCount.min}
              max={ranges.eppRecurringDeliveryCount.max}
              step={1}
              inputMode="numeric"
              defaultValue={String(current.eppRecurringDeliveryCount)}
              error={!!state.fieldErrors?.eppRecurringDeliveryCount}
            />
          </Field>
        </FieldGroup>
      </Card>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Descartar cambios</Button>
        <SubmitButton label="Guardar parámetros" loadingLabel="Guardando..." done={justSucceeded} />
      </div>
    </form>
  )
}
