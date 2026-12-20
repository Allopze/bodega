"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { countOf } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { settingHelp } from "../number-field"
import { saveWarehouseSettingsAction } from "./actions"

/**
 * Parámetros de Bodega. Hoy uno: cuántos días hacia atrás puede fecharse una
 * entrega a un trabajador. El valor llega del servidor (`getWarehouseBackdatingDays`);
 * este formulario no lee ajustes ni base, y el rango que muestra es el mismo
 * que valida la acción.
 */
export function WarehouseSettingsForm({
  currentDays,
  defaultDays,
  minDays,
  maxDays,
}: {
  currentDays: number
  defaultDays: number
  minDays: number
  maxDays: number
}) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveWarehouseSettingsAction, {
    initialState: INITIAL_STATE,
    keep: ["deliveryBackdatingDays"],
  })
  const kept = keptValues(state)

  // Un error de campo se dice una sola vez, bajo su campo. Sólo el que no es de un campo va a toast.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Entregas a trabajadores</h2>
        <p className="mb-4 mt-1 text-xs text-[var(--color-text-muted)]">
          Una entrega se registra con la fecha del comprobante, que puede ser anterior a hoy si el papel llegó con
          rezago. Este plazo es el máximo hacia atrás que se acepta. Aplica a las entregas nuevas: las ya registradas
          no cambian.
        </p>
        <Field
          label="Días de retroactividad admitidos"
          htmlFor="deliveryBackdatingDays"
          required
          helper={settingHelp({
            defaultText: countOf(defaultDays, "día"),
            range: { min: minDays, max: maxDays },
            unit: "días",
            extra: "0 = sólo se admite la fecha de hoy.",
          })}
          error={fieldError("deliveryBackdatingDays")}
        >
          <Input
            id="deliveryBackdatingDays"
            name="deliveryBackdatingDays"
            type="number"
            inputMode="numeric"
            min={minDays}
            max={maxDays}
            step={1}
            required
            defaultValue={kept("deliveryBackdatingDays") ?? String(currentDays)}
            error={!!fieldError("deliveryBackdatingDays")}
            className="max-w-36"
          />
        </Field>
        <p className="mt-4 text-xs text-[var(--color-text-subtle)]">
          El formulario de Entregas deja elegir desde hoy hasta el límite, y se rechaza una fecha más antigua aunque
          venga de una importación.
        </p>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
