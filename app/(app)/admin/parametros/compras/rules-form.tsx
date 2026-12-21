"use client"

import { useEffect } from "react"
import Link from "next/link"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { toast } from "@/lib/toast"
import { countOf, formatCLP } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { formatInt, settingHelp, type NumberRange } from "../number-field"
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
  /** Los rangos que valida el servidor, para que la ayuda diga lo mismo que la acción. */
  ranges: {
    quotationMinCount: NumberRange
    servicesQuotationThresholdClp: NumberRange
    ocOverdueDays: NumberRange
  }
}

/**
 * Los tres números de Compras: mínimo de cotizaciones, umbral de servicios y
 * días para considerar atrasada una OC. Es un formulario de parámetros, así que
 * va siempre visible (excepción declarada a A3 para las pantallas de ajustes,
 * igual que `/admin/parametros-operativos`), no detrás de un diálogo. Su botón
 * Guardar queda pegado a estas reglas: la matriz de aprobación, al lado, se
 * edita por su cuenta con sus propios diálogos.
 */
export function RulesForm({ current, defaults, ranges }: RulesFormProps) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(savePurchasingRulesAction, {
    initialState: INITIAL_STATE,
    keep: ["quotationMinCount", "servicesQuotationThresholdClp", "ocOverdueDays"],
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} noValidate className="space-y-4">
      {state.message && !state.ok && !state.fieldErrors && (
        <div role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)]">
          {state.message}
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Regla de cotizaciones</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Cuántas cotizaciones se exigen para enviar una solicitud de repuestos o servicios, y desde qué monto en
          servicios el monto reemplaza a las cotizaciones. El umbral de repuestos sigue en{" "}
          <Link className="underline" href="/admin/parametros/bodega">Parámetros de negocio › Operación</Link>.
        </p>
        <FieldGroup className="gap-4">
          <Field
            label="Cotizaciones exigidas"
            htmlFor="quotationMinCount"
            helper={settingHelp({
              defaultText: formatInt(defaults.quotationMinCount),
              range: ranges.quotationMinCount,
              extra: "Con menos cotizaciones la solicitud sólo se envía con una justificación en Notas generales.",
            })}
            error={fieldError("quotationMinCount")}
            required
          >
            <Input
              id="quotationMinCount"
              name="quotationMinCount"
              type="number"
              min={ranges.quotationMinCount.min}
              max={ranges.quotationMinCount.max ?? undefined}
              step={1}
              inputMode="numeric"
              required
              defaultValue={kept("quotationMinCount") ?? String(current.quotationMinCount)}
              error={!!fieldError("quotationMinCount")}
              className="max-w-36"
            />
          </Field>
          <Field
            label="Umbral de servicios (CLP)"
            htmlFor="servicesQuotationThresholdClp"
            helper={settingHelp({
              defaultText: `${formatCLP(defaults.servicesQuotationThresholdClp)} (0 = nunca exime)`,
              range: ranges.servicesQuotationThresholdClp,
              extra: "Bajo este monto una solicitud de servicios puede enviarse con lo estimado, sin cotizaciones.",
            })}
            error={fieldError("servicesQuotationThresholdClp")}
            required
          >
            <Input
              id="servicesQuotationThresholdClp"
              name="servicesQuotationThresholdClp"
              inputMode="numeric"
              autoComplete="off"
              required
              defaultValue={kept("servicesQuotationThresholdClp") ?? formatInt(current.servicesQuotationThresholdClp)}
              error={!!fieldError("servicesQuotationThresholdClp")}
              className="max-w-48"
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
        <Field
          label="Días de atraso para avisar"
          htmlFor="ocOverdueDays"
          helper={settingHelp({
            defaultText: countOf(defaults.ocOverdueDays, "día"),
            range: ranges.ocOverdueDays,
            unit: "días",
          })}
          error={fieldError("ocOverdueDays")}
          required
        >
          <Input
            id="ocOverdueDays"
            name="ocOverdueDays"
            type="number"
            min={ranges.ocOverdueDays.min}
            max={ranges.ocOverdueDays.max ?? undefined}
            step={1}
            inputMode="numeric"
            required
            defaultValue={kept("ocOverdueDays") ?? String(current.ocOverdueDays)}
            error={!!fieldError("ocOverdueDays")}
            className="max-w-36"
          />
        </Field>
      </Card>

      <SettingsFormFooter done={justSucceeded} />
    </form>
  )
}
