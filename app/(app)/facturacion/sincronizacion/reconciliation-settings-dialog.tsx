"use client"

import { useActionState, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { saveReconciliationSettingsAction } from "./actions"

/**
 * Tolerancia y ventana de la conciliación de pagos.
 *
 * `current` es lo que el motor usa hoy: lo guardado en la plataforma o, si no
 * hay nada guardado, lo que declara el `.env` del servidor. Guardar fija el
 * valor en la plataforma y deja de depender del despliegue.
 */
export function ReconciliationSettingsDialog({
  current,
  defaults,
}: {
  current: { amountToleranceClp: number; dateWindowDays: number }
  defaults: { amountToleranceClp: number; dateWindowDays: number }
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveReconciliationSettingsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Parámetros de conciliación guardados")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  useEffect(() => {
    if (state.ok && state.message) {
      setOpen(false)
      router.refresh()
    }
  }, [state, router])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm">Configurar conciliación</Button>
      </DialogTrigger>
      <DialogContent>
        <form action={formAction} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Conciliación de pagos</DialogTitle>
            <DialogDescription>
              Con qué criterio el motor propone que un movimiento bancario corresponde a una factura.
              Igual es sólo una sugerencia: alguien con permiso de confirmar pagos decide.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Tolerancia de monto (CLP)"
              htmlFor="reconciliation-amount"
              helper={`Predeterminado: ${defaults.amountToleranceClp.toLocaleString("es-CL")} (o el .env del servidor). Rango: 0 a 100.000.`}
              error={state.fieldErrors?.amountToleranceClp?.[0]}
            >
              <Input
                id="reconciliation-amount"
                name="amountToleranceClp"
                type="number"
                inputMode="numeric"
                min={0}
                max={100_000}
                step={1}
                defaultValue={String(current.amountToleranceClp)}
                error={!!state.fieldErrors?.amountToleranceClp?.[0]}
                className="max-w-40 font-mono tabular-nums"
              />
            </Field>
            <Field
              label="Ventana de fechas (días)"
              htmlFor="reconciliation-window"
              helper={`Predeterminado: ${defaults.dateWindowDays} (o el .env del servidor). Rango: 1 a 365 días alrededor del vencimiento.`}
              error={state.fieldErrors?.dateWindowDays?.[0]}
            >
              <Input
                id="reconciliation-window"
                name="dateWindowDays"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                step={1}
                defaultValue={String(current.dateWindowDays)}
                error={!!state.fieldErrors?.dateWindowDays?.[0]}
                className="max-w-40 font-mono tabular-nums"
              />
            </Field>
          </div>

          <p className="text-xs text-[var(--color-text-subtle)]">
            La tolerancia acepta diferencias de redondeo, no un pago parcial: el monto propuesto nunca
            supera el saldo de la factura. La ventana no descarta un candidato con el monto exacto; sólo
            deja de contar como evidencia de fecha.
          </p>

          {state.message && !state.ok ? (
            <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>
          ) : null}

          <DialogFooter>
            <Button type="submit" size="sm">{state.ok ? "Guardado" : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
