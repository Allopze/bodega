"use client"

import { useEffect, useRef, useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { countOf, formatCLP } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { PURCHASE_FIELDS } from "../parametros-operativos/ops-fields"
import { formatInt, settingHelp } from "./number-field"
import { saveOperationAction } from "./operation-actions"

interface OperationProps {
  days: number
  defaultDays: number
  dayRange: { min: number; max: number }
  pct: number
  defaultPct: number
  pctRange: { min: number; max: number }
  tolerance: number
  defaultTolerance: number
  threshold: number
  defaultThreshold: number
}

export function OperationForm(incoming: OperationProps) {
  // Una actualización de la ruta no debe mover la versión de referencia mientras se edita.
  const [props, setSnapshot] = useState(incoming)
  const form = useRef<HTMLFormElement>(null)
  const fields = [
    {
      name: "deliveryBackdatingDays", title: "Bodega", label: "Días de retroactividad admitidos",
      description: "Una entrega a un trabajador puede registrarse con la fecha del comprobante. El plazo solo afecta a entregas nuevas.",
      value: props.days, range: props.dayRange, grouped: false,
      helper: settingHelp({ defaultText: countOf(props.defaultDays, "día"), range: props.dayRange, unit: "días", extra: "Con 0 solo se admite la fecha de hoy." }),
    },
    {
      name: "nextThresholdPct", title: "Mantención", label: "Porcentaje restante del intervalo (%)",
      description: `Un equipo pasa a «Próxima» cuando queda este porcentaje o menos de su pauta. Con el valor vigente, para una pauta de 10.000 km se avisa desde los ${formatInt(10_000 * (1 - props.pct / 100))} km.`,
      value: props.pct, range: props.pctRange, grouped: false,
      helper: settingHelp({ defaultText: `${props.defaultPct} %`, range: props.pctRange, unit: "%", extra: "Las fechas ya calculadas se mantienen." }),
    },
    {
      name: "repuestosQuotationThresholdClp", title: "Repuestos", label: "Monto bajo el cual se eximen las cotizaciones (CLP)",
      description: "Bajo este monto se puede enviar una solicitud de repuestos con una cotización o solo con precios estimados.",
      value: props.threshold, range: PURCHASE_FIELDS.repuestosQuotationThresholdClp, grouped: true,
      helper: settingHelp({ defaultText: formatCLP(props.defaultThreshold), range: PURCHASE_FIELDS.repuestosQuotationThresholdClp, extra: "Con 0 siempre se exigen cotizaciones." }),
    },
    {
      name: "purchasingClpTolerance", title: "Conciliación de compras", label: "Diferencia admitida (CLP)",
      description: "Si la diferencia entre el total de la orden de compra y la factura supera este monto, se marca una discrepancia.",
      value: props.tolerance, range: PURCHASE_FIELDS.purchasingClpTolerance, grouped: true,
      helper: settingHelp({ defaultText: formatCLP(props.defaultTolerance), range: PURCHASE_FIELDS.purchasingClpTolerance, extra: "El vínculo automático exige montos iguales." }),
    },
  ]
  const [state, action, , fieldError, done] = useFormAction(saveOperationAction, {
    initialState: INITIAL_STATE, keep: fields.map((field) => field.name),
  })
  const kept = keptValues(state)
  const conflicts = state.data?.conflicts as Record<string, number> | undefined
  const [lastResult, setLastResult] = useState(state)
  if (lastResult !== state) {
    setLastResult(state)
    if (state.ok) setSnapshot(incoming)
  }
  useEffect(() => {
    if (state.fieldErrors) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [state])

  return (
    <form ref={form} action={action} noValidate className="grid gap-4 xl:grid-cols-2">
      {!state.ok && state.message && (
        <p role="alert" className="text-sm text-(--color-danger-ink) xl:col-span-2">{state.message}</p>
      )}
      {fields.map(({ name, title, description, value, range, grouped, label, helper }) => (
        <Card key={name} className="flex flex-col p-5">
          <h2 className="mb-1 text-sm font-semibold">{title}</h2>
          <p className="mb-4 grow text-xs text-(--color-text-muted)">{description}</p>
          <input type="hidden" name={`original.${name}`} value={value} />
          <Field className="max-sm:[&_[id$=-helper]]:leading-[1.4]" label={label} htmlFor={name} required helper={helper} error={fieldError(name)}>
            <Input
              id={name}
              name={name}
              {...(grouped ? { autoComplete: "off" } : { type: "number", ...range, step: 1 })}
              inputMode="numeric"
              required
              defaultValue={kept(name) ?? (grouped ? formatInt(value) : String(value))}
              error={!!fieldError(name)}
              className={grouped ? "max-w-48" : "max-w-36"}
            />
          </Field>
          {conflicts?.[name] !== undefined && (
            <Checkbox
              key={conflicts[name]}
              name={`confirm.${name}`}
              value={conflicts[name]}
              label={`Reemplazar el valor vigente (${formatInt(conflicts[name])}) por el que escribí`}
            />
          )}
        </Card>
      ))}
      <div className="flex flex-col gap-3 xl:col-span-2 xl:flex-row xl:items-center xl:justify-between">
        <p className="max-w-prose text-sm text-(--color-text-muted)">
          <strong>Los cambios se aplican a todas las faenas.</strong> Al guardar, rigen para las nuevas entregas y solicitudes de repuestos, los próximos cálculos de avisos y las siguientes conciliaciones.
        </p>
        <SettingsFormFooter done={done} className="shrink-0" />
      </div>
    </form>
  )
}
