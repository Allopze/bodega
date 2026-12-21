"use client"

import * as React from "react"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import type { CreatorConnectorOption } from "./types"

export type ScheduleMode = "scheduled" | "on_demand" | "triggered"

export type ScheduleValue = {
  scheduleMode: ScheduleMode
  scheduleKind: "one_time" | "recurring"
  oneTimeDate: string
  startDate: string
  endDate: string
  recurrenceEvery: number
  recurrenceUnit: "day" | "week" | "month" | "year"
  plannedQuantity: number
  dayOfMonth: number
  weekdays: number[]
  triggerConnectorKey: string
  triggerEventKey: string
  triggerDescription: string
  dueUnit: "hour" | "day"
  dueDays: number
  dueHours: number
}

const MODE_OPTIONS: Array<{ value: ScheduleMode; label: string; description: string }> = [
  { value: "scheduled", label: "Con frecuencia", description: "Se repite semanal, mensual o en otro intervalo." },
  { value: "on_demand", label: "Cuando se necesite", description: "Permanece disponible sin inventar una meta semanal." },
  { value: "triggered", label: "Cuando ocurra un evento", description: "Nace una obligación con plazo al ocurrir un hecho." },
]

/**
 * «¿Cuándo debe realizarse?»: con frecuencia, cuando se necesite o cuando
 * ocurra un evento, con los campos propios de cada una.
 */
export function ScheduleSection({
  value,
  onChange,
  connectors,
  programPeriodStart,
  programPeriodEnd,
}: {
  value: ScheduleValue
  onChange: <K extends keyof ScheduleValue>(key: K, next: ScheduleValue[K]) => void
  connectors: CreatorConnectorOption[]
  programPeriodStart?: string | null
  programPeriodEnd?: string | null
}) {
  const triggerConnector = connectors.find((connector) => connector.key === value.triggerConnectorKey) ?? connectors[0]
  const availableEvents = triggerConnector?.supportedEvents ?? []
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">¿Cuándo debe realizarse?</legend>
        <div className="grid gap-2 md:grid-cols-3">
          {MODE_OPTIONS.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={value.scheduleMode === option.value} onClick={() => onChange("scheduleMode", option.value)} className={cn(
              "rounded-lg border p-3 text-left transition-colors",
              value.scheduleMode === option.value
                ? "border-[var(--color-primary)] bg-[var(--color-primary-tint)]"
                : "border-[var(--color-border)] hover:bg-[var(--color-surface-2)]",
            )}>
              <span className="block text-sm font-semibold text-[var(--color-text)]">{option.label}</span>
              <span className="mt-1 block text-xs leading-5 text-[var(--color-text-muted)]">{option.description}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {value.scheduleMode === "scheduled" && (
        <div className="space-y-4 rounded-lg bg-[var(--color-surface-2)] p-3">
          <Field label="Tipo de programación" htmlFor="guided-schedule-kind">
            <Select value={value.scheduleKind} onValueChange={(value) => onChange("scheduleKind", value as ScheduleValue["scheduleKind"])}>
              <SelectTrigger id="guided-schedule-kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="recurring">Recurrencia</SelectItem>
                <SelectItem value="one_time">Fecha específica</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {value.scheduleKind === "one_time" ? (
            <Field label="Fecha planificada" htmlFor="guided-one-time-date" required>
              <DatePicker id="guided-one-time-date" ariaLabel="Fecha planificada" value={value.oneTimeDate} onChange={(value) => onChange("oneTimeDate", value)} min={programPeriodStart ?? undefined} max={programPeriodEnd ?? undefined} />
            </Field>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Inicio" htmlFor="guided-start-date" required>
                  <DatePicker id="guided-start-date" ariaLabel="Inicio de recurrencia" value={value.startDate} onChange={(value) => onChange("startDate", value)} min={programPeriodStart ?? undefined} max={programPeriodEnd ?? undefined} />
                </Field>
                <Field label="Fin" htmlFor="guided-end-date" required>
                  <DatePicker id="guided-end-date" ariaLabel="Fin de recurrencia" value={value.endDate} onChange={(value) => onChange("endDate", value)} min={programPeriodStart ?? undefined} max={programPeriodEnd ?? undefined} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <Field label="Cada" htmlFor="guided-every">
                  <Input id="guided-every" type="number" min="1" max="366" value={value.recurrenceEvery} onChange={(event) => onChange("recurrenceEvery", Number(event.target.value))} />
                </Field>
                <Field label="Unidad" htmlFor="guided-unit">
                  <Select value={value.recurrenceUnit} onValueChange={(value) => onChange("recurrenceUnit", value as ScheduleValue["recurrenceUnit"])}>
                    <SelectTrigger id="guided-unit"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="day">días</SelectItem>
                      <SelectItem value="week">semanas</SelectItem>
                      <SelectItem value="month">meses</SelectItem>
                      <SelectItem value="year">años</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Cantidad por fecha" htmlFor="guided-quantity">
                  <Input id="guided-quantity" type="number" min="0.25" step="0.25" value={value.plannedQuantity} onChange={(event) => onChange("plannedQuantity", Number(event.target.value))} />
                </Field>
                {(value.recurrenceUnit === "month" || value.recurrenceUnit === "year") && (
                  <Field label="Día del período" htmlFor="guided-day-of-month" helper="Si el mes no tiene ese día, se usa su último día.">
                    <Input id="guided-day-of-month" type="number" min="1" max="31" value={value.dayOfMonth} onChange={(event) => onChange("dayOfMonth", Number(event.target.value))} />
                  </Field>
                )}
              </div>
              {value.recurrenceUnit === "week" && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">Días de la semana (ISO)</legend>
                  <div className="flex flex-wrap gap-2">
                    {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((label, index) => {
                      const weekday = index + 1
                      const checked = value.weekdays.includes(weekday)
                      return <label key={weekday} className="inline-flex items-center gap-2 text-sm text-[var(--color-text)]"><input type="checkbox" checked={checked} onChange={() => onChange("weekdays", checked ? value.weekdays.filter((day) => day !== weekday) : [...value.weekdays, weekday].sort())} />{label}</label>
                    })}
                  </div>
                </fieldset>
              )}
            </>
          )}
        </div>
      )}

      {value.scheduleMode === "triggered" && (
        <div className="grid gap-4 rounded-lg bg-[var(--color-surface-2)] p-3 md:grid-cols-2">
          <Field label="Conector que emite el evento" htmlFor="guided-trigger-connector" required>
            <Select value={value.triggerConnectorKey} onValueChange={(value) => { onChange("triggerConnectorKey", value); const next = connectors.find((connector) => connector.key === value)?.supportedEvents[0]; if (next) onChange("triggerEventKey", next.key) }}>
              <SelectTrigger id="guided-trigger-connector"><SelectValue /></SelectTrigger>
              <SelectContent>{connectors.filter((connector) => connector.supportedEvents.length > 0).map((connector) => <SelectItem key={connector.key} value={connector.key}>{connector.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Evento" htmlFor="guided-trigger-event" required>
            <Select value={value.triggerEventKey} onValueChange={(value) => onChange("triggerEventKey", value)}>
              <SelectTrigger id="guided-trigger-event"><SelectValue /></SelectTrigger>
              <SelectContent>{availableEvents.map((event) => <SelectItem key={event.key} value={event.key}>{event.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Evento que genera la obligación — descripción operativa" htmlFor="guided-trigger" required>
            <Input id="guided-trigger" value={value.triggerDescription} onChange={(event) => onChange("triggerDescription", event.target.value)} placeholder="Ej.: ingreso de un trabajador nuevo" required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
            <Field label="Plazo" htmlFor="guided-due-value" helper="Se cuenta desde el evento que seleccionaste.">
              <Input
                id="guided-due-value"
                type="number"
                min="1"
                max={value.dueUnit === "day" ? 3650 : 8760}
                value={value.dueUnit === "day" ? value.dueDays : value.dueHours}
                onChange={(event) => onChange(value.dueUnit === "day" ? "dueDays" : "dueHours", event.target.value === "" ? 0 : Number(event.target.value))}
              />
            </Field>
            <Field label="Unidad" htmlFor="guided-due-unit">
              <Select value={value.dueUnit} onValueChange={(value) => onChange("dueUnit", value as ScheduleValue["dueUnit"]) }>
                <SelectTrigger id="guided-due-unit"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hour">horas</SelectItem>
                  <SelectItem value="day">días</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </div>
      )}

      {value.scheduleMode === "on_demand" && (
        <div className="grid gap-4 rounded-lg bg-[var(--color-surface-2)] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
          <Field label="Plazo objetivo cuando exista un caso" htmlFor="guided-on-demand-due" helper="No se contabiliza nada mientras no existan casos reales.">
            <Input id="guided-on-demand-due" type="number" min="1" max={value.dueUnit === "day" ? 3650 : 8760} value={value.dueUnit === "day" ? value.dueDays : value.dueHours} onChange={(event) => onChange(value.dueUnit === "day" ? "dueDays" : "dueHours", event.target.value === "" ? 0 : Number(event.target.value))} />
          </Field>
          <Field label="Unidad" htmlFor="guided-on-demand-due-unit">
            <Select value={value.dueUnit} onValueChange={(value) => onChange("dueUnit", value as ScheduleValue["dueUnit"]) }>
              <SelectTrigger id="guided-on-demand-due-unit"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="hour">horas</SelectItem>
                <SelectItem value="day">días</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      )}
    </>
  )
}
