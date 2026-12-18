"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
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
}: {
  currentDays: number
  defaultDays: number
}) {
  const [state, formAction, , , justSucceeded] = useFormAction(saveWarehouseSettingsAction, { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} className="space-y-6">
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Entregas a trabajadores</h2>
        <p className="mb-4 mt-1 text-xs text-[var(--color-text-muted)]">
          Una entrega se registra con la fecha del comprobante, que puede ser anterior a hoy si el
          papel llegó con rezago. Este plazo es el máximo hacia atrás que se acepta.
        </p>
        <Field
          label="Días de retroactividad admitidos"
          htmlFor="deliveryBackdatingDays"
          helper={`Predeterminado: ${defaultDays}. Rango permitido: 0 a 365. 0 = sólo se admite la fecha de hoy.`}
          error={state.fieldErrors?.deliveryBackdatingDays?.[0]}
        >
          <Input
            id="deliveryBackdatingDays"
            name="deliveryBackdatingDays"
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            step={1}
            defaultValue={String(currentDays)}
            error={!!state.fieldErrors?.deliveryBackdatingDays?.[0]}
            className="max-w-32 font-mono tabular-nums"
          />
        </Field>
        {state.message && !state.ok ? (
          <p role="alert" className="mt-3 text-sm text-[var(--color-danger-ink)]">{state.message}</p>
        ) : null}
        <div className="mt-5 flex justify-end">
          <SubmitButton label="Guardar" loadingLabel="Guardando…" done={justSucceeded} />
        </div>
        <p className="mt-2 text-xs text-[var(--color-text-subtle)]">
          Aplica a las entregas nuevas: el formulario de Entregas deja elegir desde hoy hasta el
          límite, y el servidor rechaza una fecha más antigua aunque venga de una importación o de un
          script. Las entregas ya registradas no cambian.
        </p>
      </Card>
    </form>
  )
}
