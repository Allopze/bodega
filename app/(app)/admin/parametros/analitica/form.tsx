"use client"

import { useEffect } from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { formatCLP } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import type { AnalyticsSettingRange, AnalyticsSettings } from "@/lib/settings/analytics"
import { formatInt, settingHelp } from "../number-field"
import { saveAnalyticsSettingsAction } from "./actions"

interface AnalyticsSettingsFormProps {
  current: AnalyticsSettings
  /** Rangos y defaults resueltos en el servidor (el cliente no lee la base). */
  ranges: Record<keyof AnalyticsSettings, AnalyticsSettingRange>
}

const FIELDS = ["vehicleMonthlyAnomalyAmount", "supplierConcentrationPct", "eppRecurringDeliveryCount"] as const

export function AnalyticsSettingsForm({ current, ranges }: AnalyticsSettingsFormProps) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveAnalyticsSettingsAction, {
    initialState: INITIAL_STATE,
    keep: FIELDS,
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      {state.message && !state.ok && !state.fieldErrors && (
        <p role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)] xl:col-span-2">
          {state.message}
        </p>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Gasto mensual por vehículo</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Un vehículo cuyo gasto de combustible en el período supere este monto aparece como anomalía.
        </p>
        <Field
          label="Monto (CLP)"
          htmlFor="vehicleMonthlyAnomalyAmount"
          required
          helper={settingHelp({
            defaultText: formatCLP(ranges.vehicleMonthlyAnomalyAmount.default),
            range: ranges.vehicleMonthlyAnomalyAmount,
            extra: "Sin tope; 0 desactiva el filtro por monto.",
          })}
          error={fieldError("vehicleMonthlyAnomalyAmount")}
        >
          {/* Texto con separador de miles: «5.000.000» se lee de un vistazo y el servidor acepta cualquier entero. */}
          <Input
            id="vehicleMonthlyAnomalyAmount"
            name="vehicleMonthlyAnomalyAmount"
            inputMode="numeric"
            autoComplete="off"
            required
            defaultValue={kept("vehicleMonthlyAnomalyAmount") ?? formatInt(current.vehicleMonthlyAnomalyAmount)}
            error={!!fieldError("vehicleMonthlyAnomalyAmount")}
            className="max-w-48"
          />
        </Field>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Concentración de proveedor</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Un proveedor con esa participación o más del gasto del período aparece como concentrado.
        </p>
        <Field
          label="Participación (%)"
          htmlFor="supplierConcentrationPct"
          required
          helper={settingHelp({
            defaultText: `${formatInt(ranges.supplierConcentrationPct.default)} %`,
            range: ranges.supplierConcentrationPct,
            unit: "%",
          })}
          error={fieldError("supplierConcentrationPct")}
        >
          <Input
            id="supplierConcentrationPct"
            name="supplierConcentrationPct"
            type="number"
            min={ranges.supplierConcentrationPct.min}
            max={ranges.supplierConcentrationPct.max}
            step={1}
            inputMode="numeric"
            required
            defaultValue={kept("supplierConcentrationPct") ?? String(current.supplierConcentrationPct)}
            error={!!fieldError("supplierConcentrationPct")}
            className="max-w-36"
          />
        </Field>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Entregas de EPP recurrentes</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Un trabajador con esa cantidad de entregas del mismo producto en el período aparece como recurrente.
        </p>
        <Field
          label="Entregas del mismo producto"
          htmlFor="eppRecurringDeliveryCount"
          required
          helper={settingHelp({
            defaultText: formatInt(ranges.eppRecurringDeliveryCount.default),
            range: ranges.eppRecurringDeliveryCount,
          })}
          error={fieldError("eppRecurringDeliveryCount")}
        >
          <Input
            id="eppRecurringDeliveryCount"
            name="eppRecurringDeliveryCount"
            type="number"
            min={ranges.eppRecurringDeliveryCount.min}
            max={ranges.eppRecurringDeliveryCount.max}
            step={1}
            inputMode="numeric"
            required
            defaultValue={kept("eppRecurringDeliveryCount") ?? String(current.eppRecurringDeliveryCount)}
            error={!!fieldError("eppRecurringDeliveryCount")}
            className="max-w-36"
          />
        </Field>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
