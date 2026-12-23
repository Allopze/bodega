"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { ChoiceChips } from "@/components/ui/choice-chips"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SCHEDULE_CHOICE_COPY } from "@/lib/prevention/pdtp/creator-copy"
import {
  FREQUENCY_PRESETS,
  frequencyPresetOf,
  scheduleChoiceOf,
  type FrequencyUnit,
  type ScheduleChoice,
} from "@/lib/prevention/pdtp/schedule-choice"
import type { ScheduleDetailsProps, ScheduleFields, ScheduleSectionProps } from "./types"

export type ScheduleMode = ScheduleFields["scheduleMode"]
export type ScheduleValue = ScheduleFields

const CHOICES: readonly ScheduleChoice[] = ["deadline", "repeat", "on_demand", "event"]

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((label, index) => ({ value: String(index + 1), label }))

const UNIT_LABELS: Record<FrequencyUnit, string> = { day: "días", week: "semanas", month: "meses", year: "años" }

const TOUCH = "pointer-coarse:min-h-11"

/** Módulos cuyos hechos gatillan más actividades: van primero en «¿Qué tiene que ocurrir?». */
const FREQUENT_TRIGGERS = new Set(["worker", "incidents"])

const numberFrom = (text: string) => (text === "" ? 0 : Number(text))

/** «¿En cuánto tiempo hay que resolverlo?»: cantidad y unidad (días u horas). */
function DueFields({ id, helper, value, onChange, errors }: Pick<ScheduleSectionProps, "value" | "onChange" | "errors"> & { id: string; helper: string }) {
  const byDay = value.dueUnit === "day"
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,8rem)] items-start gap-3 sm:max-w-md">
      <Field label="¿En cuánto tiempo hay que resolverlo?" htmlFor={id} helper={helper} error={errors?.due}>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min="1"
          max={byDay ? 3650 : 8760}
          value={(byDay ? value.dueDays : value.dueHours) || ""}
          onChange={(event) => onChange(byDay ? "dueDays" : "dueHours", numberFrom(event.target.value))}
        />
      </Field>
      <Field label="Unidad" htmlFor={`${id}-unit`}>
        <Select value={value.dueUnit} onValueChange={(next) => onChange("dueUnit", next as ScheduleFields["dueUnit"])}>
          <SelectTrigger id={`${id}-unit`} className={TOUCH}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="day">días</SelectItem>
            <SelectItem value="hour">horas</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  )
}

function RepeatFields({ value, onChange, errors }: Pick<ScheduleSectionProps, "value" | "onChange" | "errors">) {
  // «Otro intervalo» puede elegirse con un valor que coincide con uno habitual: hay que recordarlo.
  const [customChosen, setCustomChosen] = React.useState(false)
  const preset = customChosen ? "custom" : frequencyPresetOf(value.recurrenceEvery, value.recurrenceUnit)

  function choose(next: string) {
    const found = FREQUENCY_PRESETS.find((option) => option.key === next)
    setCustomChosen(!found)
    if (!found) return
    onChange("recurrenceEvery", found.every)
    onChange("recurrenceUnit", found.unit)
  }

  return (
    <div className="space-y-3">
      <Field label="¿Cada cuánto?" htmlFor="guided-frequency" error={errors?.empty}>
        <Select value={preset} onValueChange={choose}>
          <SelectTrigger id="guided-frequency" className={`sm:max-w-xs ${TOUCH}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {FREQUENCY_PRESETS.map((option) => <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>)}
            <SelectItem value="custom">Otro intervalo</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {preset === "custom" && (
        <div role="group" aria-label="Otro intervalo" className="grid grid-cols-[minmax(0,6rem)_minmax(0,1fr)] gap-3 sm:max-w-xs">
          <Field label="Cada" htmlFor="guided-every" error={errors?.every}>
            <Input id="guided-every" type="number" inputMode="numeric" min="1" max="366" value={value.recurrenceEvery || ""} onChange={(event) => onChange("recurrenceEvery", numberFrom(event.target.value))} />
          </Field>
          <Field label="Unidad" htmlFor="guided-unit">
            <Select value={value.recurrenceUnit} onValueChange={(next) => onChange("recurrenceUnit", next as FrequencyUnit)}>
              <SelectTrigger id="guided-unit" className={TOUCH}><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(UNIT_LABELS).map(([unit, label]) => <SelectItem key={unit} value={unit}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>
      )}
      {value.recurrenceUnit === "week" && (
        <Field label="¿Qué días?" helper="Si no marcas ninguno, se repite el mismo día de la semana en que parte.">
          <ChoiceChips
            mono={false}
            options={WEEKDAYS}
            value={value.weekdays.map(String)}
            onChange={(days) => onChange("weekdays", days.map(Number))}
          />
        </Field>
      )}
    </div>
  )
}

function EventFields({ value, onChange, connectors, errors }: Pick<ScheduleSectionProps, "value" | "onChange" | "connectors" | "errors">) {
  const selected = value.triggerConnectorKey && value.triggerEventKey ? `${value.triggerConnectorKey}:${value.triggerEventKey}` : ""
  // El servidor rechaza un disparador de un módulo que la persona no puede configurar. El ya guardado se muestra, sin poder elegirse.
  const groups = connectors.filter((connector) => connector.supportedEvents.length > 0
    && (connector.canConfigure !== false || connector.key === value.triggerConnectorKey))
    // Primero lo más habitual: el ingreso de un trabajador era el último de la lista.
    .sort((a, b) => Number(FREQUENT_TRIGGERS.has(b.key)) - Number(FREQUENT_TRIGGERS.has(a.key)))
  const current = connectors.find((connector) => connector.key === value.triggerConnectorKey)

  function choose(next: string) {
    const separator = next.indexOf(":")
    if (separator < 0) return
    onChange("triggerConnectorKey", next.slice(0, separator))
    onChange("triggerEventKey", next.slice(separator + 1))
  }

  return (
    <div className="space-y-3">
      <Field
        label="¿Qué tiene que ocurrir?"
        htmlFor="guided-trigger-event"
        required
        error={errors?.event}
        helper={selected && current?.canConfigure === false ? `No tienes permiso para configurar ${current.label}: pídeselo a quien lo administra o elige otra cosa.` : undefined}
      >
        <Select value={selected} onValueChange={choose}>
          <SelectTrigger id="guided-trigger-event" className={TOUCH}><SelectValue placeholder="Elige qué tiene que ocurrir" /></SelectTrigger>
          <SelectContent>
            {groups.map((connector) => (
              <SelectGroup key={connector.key}>
                <SelectLabel>{connector.label}</SelectLabel>
                {connector.supportedEvents.map((event) => (
                  <SelectItem key={event.key} value={`${connector.key}:${event.key}`} disabled={connector.canConfigure === false}>{event.label}</SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <DueFields id="guided-due-value" helper="Se cuenta desde que ocurre." value={value} onChange={onChange} errors={errors} />
    </div>
  )
}

/**
 * «¿Para cuándo?»: una fecha límite, se repite, cuando se necesite o cuando
 * ocurra algo, con lo imprescindible de cada respuesta. Lo que casi nunca se
 * cambia está en `ScheduleDetails`.
 */
export function ScheduleSection(props: ScheduleSectionProps) {
  const { value, onChange, onChoose, labelledBy, programPeriodStart, programPeriodEnd, errors, notice } = props
  const errorId = React.useId()
  const choice = scheduleChoiceOf(value)

  return (
    <div className="space-y-3">
      <div data-invalid={errors?.choice ? "true" : undefined}>
        <ChoiceCardGroup
          aria-labelledby={labelledBy}
          aria-describedby={errors?.choice ? errorId : undefined}
          options={CHOICES.map((key) => ({ value: key, ...SCHEDULE_CHOICE_COPY[key] }))}
          value={choice}
          onChange={onChoose}
          className="sm:grid-cols-2"
        />
        {errors?.choice && <p id={errorId} data-field-error="" role="alert" className="mt-1.5 text-xs leading-tight text-[var(--color-danger)]">{errors.choice}</p>}
      </div>

      {notice && <Callout tone="info" className="text-xs">{notice}</Callout>}

      {choice === "deadline" && (
        // `DatePicker` no admite `aria-invalid`: la marca va fuera para que el foco llegue al campo.
        <div data-invalid={errors?.deadline ? "true" : undefined} className="sm:max-w-xs">
          <Field label="Fecha límite" htmlFor="guided-one-time-date" required error={errors?.deadline}>
            <DatePicker
              id="guided-one-time-date"
              ariaLabel="Fecha límite"
              value={value.oneTimeDate}
              onChange={(date) => onChange("oneTimeDate", date)}
              min={programPeriodStart ?? undefined}
              max={programPeriodEnd ?? undefined}
              error={Boolean(errors?.deadline)}
              className={TOUCH}
            />
          </Field>
        </div>
      )}
      {choice === "repeat" && <RepeatFields value={value} onChange={onChange} errors={errors} />}
      {choice === "on_demand" && (
        <DueFields id="guided-on-demand-due" helper="Se cuenta desde que aparece cada caso. Sin casos, no se exige nada." value={value} onChange={onChange} errors={errors} />
      )}
      {choice === "event" && <EventFields {...props} />}
    </div>
  )
}

/** Los ajustes de «¿Para cuándo?» que van en «Ajustar detalles»; sólo los de la respuesta elegida. */
export function ScheduleDetails({ value, onChange, programPeriodStart, programPeriodEnd, errors }: ScheduleDetailsProps) {
  const choice = scheduleChoiceOf(value)
  const min = programPeriodStart ?? undefined
  const max = programPeriodEnd ?? undefined

  if (choice === "event") {
    return (
      <Field label="Explica el caso (opcional)" htmlFor="guided-trigger">
        <Input id="guided-trigger" value={value.triggerDescription} onChange={(event) => onChange("triggerDescription", event.target.value)} placeholder="Ej.: ingreso de una persona a conducir" />
      </Field>
    )
  }
  if (choice !== "repeat") return null

  return (
    <div className="space-y-3">
      <div data-invalid={errors?.range ? "true" : undefined} className="grid gap-3 sm:grid-cols-2">
        <Field label="Desde" htmlFor="guided-start-date" error={errors?.range}>
          <DatePicker id="guided-start-date" ariaLabel="Se repite desde" value={value.startDate} onChange={(date) => onChange("startDate", date)} min={min} max={max} error={Boolean(errors?.range)} className={TOUCH} />
        </Field>
        <Field label="Hasta" htmlFor="guided-end-date">
          <DatePicker id="guided-end-date" ariaLabel="Se repite hasta" value={value.endDate} onChange={(date) => onChange("endDate", date)} min={min} max={max} error={Boolean(errors?.range)} className={TOUCH} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(value.recurrenceUnit === "month" || value.recurrenceUnit === "year") && (
          <Field label="Día del mes" htmlFor="guided-day-of-month" error={errors?.dayOfMonth} helper="Si el mes no tiene ese día, se usa su último día.">
            <Input id="guided-day-of-month" type="number" inputMode="numeric" min="1" max="31" value={value.dayOfMonth || ""} onChange={(event) => onChange("dayOfMonth", numberFrom(event.target.value))} />
          </Field>
        )}
        <Field label="¿Cuántas veces en cada fecha?" htmlFor="guided-quantity" error={errors?.quantity}>
          <Input id="guided-quantity" type="number" inputMode="decimal" min="0.25" step="0.25" value={value.plannedQuantity || ""} onChange={(event) => onChange("plannedQuantity", numberFrom(event.target.value))} />
        </Field>
      </div>
    </div>
  )
}
