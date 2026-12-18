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
import { IT_TICKET_PRIORITY_META } from "@/lib/services/ti/constants"
import { formatTicketSpan, TICKET_PRIORITIES } from "@/lib/services/ti/ticket-sla"
import type { TiSettingRange, TiSettingRanges, TiSettings } from "@/lib/settings/ti"
import { saveTiSettingsAction } from "./actions"

interface TiSettingsFormProps {
  current: TiSettings
  /** Rangos y defaults resueltos en el servidor (el cliente no lee la base). */
  ranges: TiSettingRanges
}

/** Horas → «24 h», «2 días»: el plazo en el idioma en que lo muestra la ficha. */
function hoursHelper(range: TiSettingRange, current: number): string {
  const min = range.min ?? 1
  const max = range.max ?? 8_760
  return `Predeterminado: ${formatTicketSpan(range.default * 3_600_000)}. Rango permitido: ${min} a ${max} horas. Hoy: ${formatTicketSpan(current * 3_600_000)}.`
}

function daysHelper(range: TiSettingRange, current: number): string {
  const min = range.min ?? 1
  const max = range.max ?? 365
  return `Predeterminado: ${range.default} días. Rango permitido: ${min} a ${max} días. Hoy: ${current} días.`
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
    hint: "Días en reparación a partir de los cuales un equipo se considera demorado. Es el mismo umbral del tablero, del cron y del filtro del inventario.",
  },
  {
    field: "staleTicketDays" as const,
    label: "Ticket estancado",
    hint: "Días sin actualización para avisar que un ticket abierto quedó abandonado. Los tickets en espera del usuario o del proveedor no cuentan aquí: los cubre el SLA.",
  },
]

export function TiSettingsForm({ current, ranges }: TiSettingsFormProps) {
  const [state, formAction, , , justSucceeded] = useFormAction(saveTiSettingsAction, { initialState: INITIAL_STATE })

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

      <Section
        title="Plazo de atención (SLA)"
        description="Horas de compromiso según la prioridad del ticket. Se aplican al crear el ticket: cambiar el SLA afecta a los nuevos y no recalcula los vencimientos ya guardados."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {TICKET_PRIORITIES.map((priority) => {
            const field = `sla${priority.charAt(0).toUpperCase()}${priority.slice(1)}`
            return (
              <Field
                key={priority}
                label={IT_TICKET_PRIORITY_META[priority]?.label ?? priority}
                htmlFor={field}
                helper={hoursHelper(ranges.sla[priority], current.sla.hours[priority])}
                error={state.fieldErrors?.[field]?.[0]}
              >
                <Input
                  id={field}
                  name={field}
                  type="number"
                  min={ranges.sla[priority].min}
                  max={ranges.sla[priority].max}
                  step={1}
                  inputMode="numeric"
                  defaultValue={String(current.sla.hours[priority])}
                  error={!!state.fieldErrors?.[field]}
                />
              </Field>
            )
          })}
        </div>

        <Field
          label="Aviso «por vencer»"
          htmlFor="slaWarning"
          helper={hoursHelper(ranges.warning, current.sla.warningHours)}
          error={state.fieldErrors?.slaWarning?.[0]}
        >
          <Input
            id="slaWarning"
            name="slaWarning"
            type="number"
            min={ranges.warning.min}
            max={ranges.warning.max}
            step={1}
            inputMode="numeric"
            defaultValue={String(current.sla.warningHours)}
            error={!!state.fieldErrors?.slaWarning}
          />
        </Field>
      </Section>

      <Section
        title="Avisos diarios"
        description="Cuándo la mesa de ayuda avisa que algo está por vencer o se quedó quieto. Es la única fuente de cada umbral: el cron, el tablero y los filtros usan estos días."
      >
        {ALERT_FIELDS.map(({ field, label, hint }) => (
          <Field
            key={field}
            label={label}
            htmlFor={field}
            helper={`${hint} ${daysHelper(ranges.alerts[field], current.alerts[field])}`}
            error={state.fieldErrors?.[field]?.[0]}
          >
            <Input
              id={field}
              name={field}
              type="number"
              min={ranges.alerts[field].min}
              max={ranges.alerts[field].max}
              step={1}
              inputMode="numeric"
              defaultValue={String(current.alerts[field])}
              error={!!state.fieldErrors?.[field]}
            />
          </Field>
        ))}
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Descartar cambios</Button>
        <SubmitButton label="Guardar parámetros" loadingLabel="Guardando..." done={justSucceeded} />
      </div>
    </form>
  )
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="mb-1 text-sm font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">{description}</p>
      <FieldGroup className="gap-4">{children}</FieldGroup>
    </Card>
  )
}
