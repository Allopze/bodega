"use client"

import { useEffect } from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { IT_TICKET_PRIORITY_META } from "@/lib/services/ti/constants"
import { TICKET_PRIORITIES } from "@/lib/services/ti/ticket-sla"
import { countOf } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import type { TiSettingRange, TiSettingRanges, TiSettings } from "@/lib/settings/ti"
import { settingHelp } from "../number-field"
import { saveTiSettingsAction } from "./actions"

interface TiSettingsFormProps {
  current: TiSettings
  /** Rangos y defaults resueltos en el servidor (el cliente no lee la base). */
  ranges: TiSettingRanges
}

/** Los plazos del SLA se piden y se muestran en horas, en la etiqueta y en la ayuda. */
function hoursHelp(range: TiSettingRange, extra?: string): string {
  return settingHelp({ defaultText: countOf(range.default, "hora"), range, unit: "horas", extra })
}

function daysHelp(range: TiSettingRange, extra: string): string {
  return settingHelp({ defaultText: countOf(range.default, "día"), range, unit: "días", extra })
}

const ALERT_FIELDS = [
  {
    field: "warrantyDays" as const,
    label: "Garantía por vencer",
    hint: "Con cuántos días de anticipación se avisa que la garantía de un activo está por terminar. El inventario y la pantalla de Garantías siguen mostrando sus ventanas de 30/60/90 días.",
  },
  {
    field: "licenseDays" as const,
    label: "Licencia por renovar",
    hint: "Con cuántos días de anticipación se avisa que una licencia vence. Una licencia ya vencida se avisa siempre.",
  },
  {
    field: "repairDays" as const,
    label: "Reparación demorada",
    hint: "Días en reparación a partir de los cuales un equipo se considera demorado. Es el mismo umbral del tablero, del aviso diario y del filtro del inventario.",
  },
  {
    field: "staleTicketDays" as const,
    label: "Ticket estancado",
    hint: "Días sin actualización para avisar que un ticket abierto quedó abandonado. Los tickets en espera del usuario o del proveedor no cuentan aquí: los cubre el plazo de atención.",
  },
]

const SLA_FIELD_NAMES = TICKET_PRIORITIES.map((priority) => `sla${priority.charAt(0).toUpperCase()}${priority.slice(1)}`)
const FIELD_NAMES = [...SLA_FIELD_NAMES, "slaWarning", ...ALERT_FIELDS.map(({ field }) => field)]

export function TiSettingsForm({ current, ranges }: TiSettingsFormProps) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveTiSettingsAction, {
    initialState: INITIAL_STATE,
    keep: FIELD_NAMES,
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
        <h2 className="mb-1 text-sm font-semibold">Plazo de atención (SLA)</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Horas de compromiso según la prioridad del ticket. Se aplican al crear el ticket: cambiar el plazo afecta a
          los nuevos y no recalcula los vencimientos ya guardados.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {TICKET_PRIORITIES.map((priority) => {
            const field = `sla${priority.charAt(0).toUpperCase()}${priority.slice(1)}`
            return (
              <Field
                key={priority}
                label={`${IT_TICKET_PRIORITY_META[priority]?.label ?? priority} (horas)`}
                htmlFor={field}
                required
                helper={hoursHelp(ranges.sla[priority])}
                error={fieldError(field)}
              >
                <Input
                  id={field}
                  name={field}
                  type="number"
                  min={ranges.sla[priority].min}
                  max={ranges.sla[priority].max}
                  step={1}
                  inputMode="numeric"
                  required
                  defaultValue={kept(field) ?? String(current.sla.hours[priority])}
                  error={!!fieldError(field)}
                  className="max-w-36"
                />
              </Field>
            )
          })}
        </div>

        <div className="mt-4">
          <Field
            label="Aviso «por vencer» (horas)"
            htmlFor="slaWarning"
            required
            helper={hoursHelp(ranges.warning, "Cuántas horas antes del vencimiento se avisa.")}
            error={fieldError("slaWarning")}
          >
            <Input
              id="slaWarning"
              name="slaWarning"
              type="number"
              min={ranges.warning.min}
              max={ranges.warning.max}
              step={1}
              inputMode="numeric"
              required
              defaultValue={kept("slaWarning") ?? String(current.sla.warningHours)}
              error={!!fieldError("slaWarning")}
              className="max-w-36"
            />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Avisos diarios</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Cuándo la mesa de ayuda avisa que algo está por vencer o se quedó quieto. Es la única fuente de cada umbral:
          el aviso diario, el tablero y los filtros usan estos días.
        </p>
        <div className="flex flex-col gap-4">
          {ALERT_FIELDS.map(({ field, label, hint }) => (
            <Field
              key={field}
              label={`${label} (días)`}
              htmlFor={field}
              required
              helper={daysHelp(ranges.alerts[field], hint)}
              error={fieldError(field)}
            >
              <Input
                id={field}
                name={field}
                type="number"
                min={ranges.alerts[field].min}
                max={ranges.alerts[field].max}
                step={1}
                inputMode="numeric"
                required
                defaultValue={kept(field) ?? String(current.alerts[field])}
                error={!!fieldError(field)}
                className="max-w-36"
              />
            </Field>
          ))}
        </div>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
