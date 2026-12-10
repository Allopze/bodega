"use client"

import { useActionState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { toast } from "@/lib/toast"
import { formatCLP } from "@/lib/utils"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { savePurchasingRulesAction } from "./actions"

interface RulesFormProps {
  current: {
    quotationMinCount: number
    servicesQuotationThresholdClp: number
    ocOverdueDays: number
  }
  defaults: {
    quotationMinCount: number
    servicesQuotationThresholdClp: number
    ocOverdueDays: number
  }
}

/**
 * Los tres números de Compras: mínimo de cotizaciones, umbral de servicios y
 * días para considerar atrasada una OC. Es un formulario de parámetros, así que
 * va siempre visible (excepción declarada a A3 para las pantallas de ajustes,
 * igual que `/admin/parametros-operativos`), no detrás de un diálogo.
 */
export function RulesForm({ current, defaults }: RulesFormProps) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(savePurchasingRulesAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Reglas guardadas")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  return (
    <form action={formAction} className="space-y-6">
      {state.message && !state.ok && (
        <div className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Regla de cotizaciones</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Cuántas cotizaciones se exigen para enviar una solicitud de repuestos o servicios, y desde qué monto en
          servicios el monto reemplaza a las cotizaciones. El umbral de repuestos sigue en{" "}
          <Link className="underline" href="/admin/parametros-operativos">Parámetros operativos</Link>.
        </p>
        <FieldGroup className="gap-4">
          <Field
            label="Cotizaciones exigidas"
            htmlFor="quotationMinCount"
            helper={`Predeterminado: ${defaults.quotationMinCount}. Rango permitido: 1 a 10. Con menos cotizaciones la solicitud sólo se envía con una justificación en Notas generales.`}
            error={state.fieldErrors?.quotationMinCount?.[0]}
            required
          >
            <Input
              id="quotationMinCount"
              name="quotationMinCount"
              type="number"
              min={1}
              max={10}
              step={1}
              defaultValue={String(current.quotationMinCount)}
              error={!!state.fieldErrors?.quotationMinCount}
            />
          </Field>
          <Field
            label="Umbral de servicios (CLP)"
            htmlFor="servicesQuotationThresholdClp"
            helper={`Predeterminado: ${formatCLP(defaults.servicesQuotationThresholdClp)} (0 = nunca exime). Rango: 0 a 50.000.000. Bajo este monto una solicitud de servicios puede enviarse con lo estimado, sin cotizaciones.`}
            error={state.fieldErrors?.servicesQuotationThresholdClp?.[0]}
            required
          >
            <Input
              id="servicesQuotationThresholdClp"
              name="servicesQuotationThresholdClp"
              type="number"
              min={0}
              max={50_000_000}
              step={1}
              defaultValue={String(current.servicesQuotationThresholdClp)}
              error={!!state.fieldErrors?.servicesQuotationThresholdClp}
            />
          </Field>
        </FieldGroup>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Órdenes de compra atrasadas</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Una OC con entrega estimada vencida avisa a Compras de su faena cuando pasan estos días después de la fecha
          prometida. El aviso corre una vez al día y no se repite para la misma OC el mismo día.
        </p>
        <FieldGroup className="gap-4">
          <Field
            label="Días de atraso para avisar"
            htmlFor="ocOverdueDays"
            helper={`Predeterminado: ${defaults.ocOverdueDays}. Rango permitido: 1 a 90 días.`}
            error={state.fieldErrors?.ocOverdueDays?.[0]}
            required
          >
            <Input
              id="ocOverdueDays"
              name="ocOverdueDays"
              type="number"
              min={1}
              max={90}
              step={1}
              defaultValue={String(current.ocOverdueDays)}
              error={!!state.fieldErrors?.ocOverdueDays}
            />
          </Field>
        </FieldGroup>
      </Card>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
          Restablecer
        </Button>
        <SubmitButton label="Guardar reglas" loadingLabel="Guardando..." />
      </div>
    </form>
  )
}
