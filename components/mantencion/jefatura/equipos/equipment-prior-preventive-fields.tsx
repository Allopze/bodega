"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { milestoneChoices } from "@/components/mantencion/jefatura/registros/confirm-milestone"
import { formatReading, parseReadingInput } from "@/lib/mantencion/format"
import { candidateMilestones } from "@/lib/mantencion/milestones"
import type { MantUnit } from "@/lib/mantencion/types"
import { todayInChile } from "@/lib/utils"

const SELECT = "h-11 w-full sm:h-9"

/** Valores del formulario, como texto: lo que se escribe es lo que viaja. */
export interface PriorPreventiveValues {
  date: string
  reading: string
  interval: string
  /** Hito que cubrió (UI-PAN-6): lo elige jefatura entre los más cercanos a la lectura con ese servicio. */
  milestone: string
  evidence: string
}

export const EMPTY_PRIOR_PREVENTIVE: PriorPreventiveValues = { date: "", reading: "", interval: "", milestone: "", evidence: "" }

/**
 * «Preventiva anterior a la plataforma (declarada)» de «Editar plan de mantención»: la última preventiva
 * que se hizo antes de que el equipo estuviera en la plataforma, con su respaldo. Es una
 * declaración de jefatura, NO un registro firmado: por eso lleva siempre su rótulo y el respaldo
 * (número de orden de trabajo o factura) es obligatorio. El servidor valida todo
 * (`resolvePriorPreventive`); aquí sólo se pintan los errores que vuelven con las mismas llaves.
 * Con todo vacío se borra la declarada; sin pauta no se puede elegir el servicio.
 */
export function EquipmentPriorPreventiveFields({
  unit,
  intervals,
  cyclic = false,
  hasSchedule,
  initial,
  error,
}: {
  unit: MantUnit
  /** Intervalos de la pauta elegida (la del formulario); vacío si no tiene pauta. */
  intervals: readonly number[]
  /** La pauta elegida es cíclica: decide qué servicio le toca a cada hito. */
  cyclic?: boolean
  hasSchedule: boolean
  initial: PriorPreventiveValues
  error: (field: string) => string | undefined
}) {
  const [values, setValues] = React.useState(initial)
  const patch = (next: Partial<PriorPreventiveValues>) => setValues((current) => ({ ...current, ...next }))
  const today = todayInChile()
  // Si el servicio guardado ya no está en la pauta elegida se ofrece igual, para que no desaparezca en silencio.
  const options = [...new Set([...intervals, ...(values.interval && !intervals.includes(Number(values.interval)) ? [Number(values.interval)] : [])])]
    .sort((a, b) => a - b)
    .map((value) => ({ value: String(value), label: formatReading(value, unit) }))
  // El hito (UI-PAN-6): las lecturas nominales con ese servicio, las más cercanas a la lectura de la preventiva primero.
  const reading = parseReadingInput(values.reading).value
  const service = Number(values.interval)
  const candidates = intervals.length > 0 && service > 0 && reading !== null && intervals.includes(service)
    ? candidateMilestones(intervals, cyclic, service, reading, 6)
    : []
  // Mismo texto que «Confirmar hito»: «Hito de los 240.000 km» con su distancia a la lectura, para no confundirlo con el tipo de pauta.
  const milestoneList = [...new Set([...candidates, ...(Number(values.milestone) > 0 && !candidates.includes(Number(values.milestone)) ? [Number(values.milestone)] : [])])]
  const milestoneOptions = milestoneChoices(milestoneList, unit, reading ?? undefined).options
    .map((option) => ({ value: String(option.value), label: option.description ? `${option.title} · ${option.description}` : option.title }))

  return (
    <fieldset className="mt-6 border-t border-[var(--color-border)] pt-5">
      <legend className="mb-1 pr-2 text-sm font-semibold">Preventiva anterior a la plataforma (declarada)</legend>
      <input type="hidden" name="priorPreventiveForm" value="1" />
      <p className="mb-4 text-sub">
        Es una declaración, no un registro firmado. Déjala vacía si no hay ninguna que declarar.
      </p>
      {!hasSchedule && (
        <Callout tone="warning" className="mb-4">
          Este equipo no tiene pauta: asígnale una arriba para poder elegir el servicio de la preventiva.
        </Callout>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Fecha de la preventiva" htmlFor="eq-prior-date" error={error("priorPreventiveDate")}>
          <DatePicker id="eq-prior-date" name="priorPreventiveDate" max={today} value={values.date} onChange={(iso) => patch({ date: iso })} error={!!error("priorPreventiveDate")} />
        </Field>
        <Field label={`Lectura de la preventiva (${unit})`} htmlFor="eq-prior-reading" error={error("priorPreventiveReading")} helper="No puede ser mayor que la lectura inicial ni que la del primer registro del equipo.">
          <Input id="eq-prior-reading" name="priorPreventiveReading" inputMode="numeric" className="font-mono" value={values.reading} onChange={(e) => patch({ reading: e.target.value })} error={!!error("priorPreventiveReading")} />
        </Field>
        <Field label="Servicio de la pauta" htmlFor="eq-prior-interval" error={error("priorPreventiveInterval")}>
          <OptionSelect
            id="eq-prior-interval" name="priorPreventiveInterval" className={SELECT} emptyLabel="Sin servicio" disabled={!hasSchedule || options.length === 0}
            value={values.interval} error={!!error("priorPreventiveInterval")} onValueChange={(v) => patch({ interval: v })} options={options}
          />
        </Field>
        <Field
          label="Hito que cubrió" htmlFor="eq-prior-milestone" error={error("priorPreventiveMilestone")}
          helper={milestoneOptions.length === 0 ? "Elige primero la lectura y el servicio: aquí salen los hitos que les corresponden." : "El hito es la lectura nominal de la mantención (por ejemplo 400.000 km), no la lectura del día. Las más cercanas van primero."}
        >
          <OptionSelect
            id="eq-prior-milestone" name="priorPreventiveMilestone" className={SELECT} emptyLabel={values.milestone ? "Sin hito" : "Por confirmar"} disabled={milestoneOptions.length === 0}
            value={values.milestone} error={!!error("priorPreventiveMilestone")} onValueChange={(v) => patch({ milestone: v })} options={milestoneOptions}
          />
        </Field>
        <Field label="Respaldo" htmlFor="eq-prior-evidence" error={error("priorPreventiveEvidence")} helper="Número de orden de trabajo o de factura.">
          <Input id="eq-prior-evidence" name="priorPreventiveEvidence" maxLength={120} value={values.evidence} onChange={(e) => patch({ evidence: e.target.value })} error={!!error("priorPreventiveEvidence")} />
        </Field>
      </div>
    </fieldset>
  )
}
