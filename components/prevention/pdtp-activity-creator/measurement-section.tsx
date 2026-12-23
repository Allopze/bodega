"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { ChoiceChips } from "@/components/ui/choice-chips"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  MEASUREMENT_MODE_DESCRIPTIONS,
  MEASUREMENT_MODE_LABELS,
  isNominalSubjectSource,
  measurementModeLabel,
  measurementModesFor,
  subjectSourceOptions,
  type PdtpMeasurementMode,
} from "@/lib/prevention/pdtp/accreditation-preview"
import { CREATOR_QUESTIONS } from "@/lib/prevention/pdtp/creator-copy"
import { repeatedPeopleGoalWarning } from "@/lib/prevention/pdtp/schedule-choice"
import type { MeasurementDetailsProps, MeasurementSectionProps } from "./types"

/**
 * «¿Qué se exige?»: cumplir cada fecha, llegar a un porcentaje de personas o
 * cerrar cada caso a tiempo, según el calendario de la actividad. Al editar
 * muestra lo guardado y no lo pisa: una forma de medir anterior que esta
 * pantalla no ofrece se conserva tal cual hasta que la persona elija otra.
 */
export function MeasurementSection({
  editing,
  scheduleMode,
  value,
  onChange,
  capabilities,
  savedSubjectSource,
  savedMode,
  errors,
  repeats,
  onUseDeadline,
  unmeasured = false,
}: MeasurementSectionProps) {
  const headingId = React.useId()
  const modes = measurementModesFor(scheduleMode, savedMode)
  const sources = subjectSourceOptions(savedSubjectSource, editing)
  const coverage = value.mode === "coverage"
  const capabilityOptions = capabilities.map((capability) => ({ value: capability.code, label: capability.name }))

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h4 id={headingId} className="text-sm font-medium text-[var(--color-text)]">{CREATOR_QUESTIONS.required}</h4>

      {value.mode === "legacy" && (
        <Callout tone="info" className="text-xs">
          Esta actividad se mide con «{measurementModeLabel(value.legacyMode)}», una configuración anterior que se conserva mientras no elijas otra forma.
        </Callout>
      )}

      {modes.length === 1 && value.mode === modes[0] ? (
        // Con una sola forma posible no hay nada que elegir.
        <p className="text-sm text-[var(--color-text)]">
          Se exige {MEASUREMENT_MODE_LABELS[modes[0]!].toLocaleLowerCase("es-CL")}: {MEASUREMENT_MODE_DESCRIPTIONS[modes[0]!].toLocaleLowerCase("es-CL")}
        </p>
      ) : (
        <ChoiceCardGroup
          aria-labelledby={headingId}
          options={modes.map((mode: PdtpMeasurementMode) => ({
            value: mode,
            title: MEASUREMENT_MODE_LABELS[mode],
            description: MEASUREMENT_MODE_DESCRIPTIONS[mode],
          }))}
          value={value.mode === "legacy" ? null : value.mode}
          onChange={(mode) => onChange({ mode })}
          className="sm:grid-cols-2"
        />
      )}

      {coverage && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="¿Qué personas?" htmlFor="creator-population" required error={errors.source}>
              <Select value={value.subjectSource} onValueChange={(subjectSource) => onChange({ subjectSource })}>
                <SelectTrigger id="creator-population" className="pointer-coarse:min-h-11"><SelectValue placeholder="Elige el grupo" /></SelectTrigger>
                <SelectContent>
                  {sources.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Meta (%)" htmlFor="creator-target" required error={errors.target} helper="100 = todas esas personas.">
              <Input
                id="creator-target"
                type="number"
                inputMode="decimal"
                step="any"
                value={value.targetPercent}
                onChange={(event) => onChange({ targetPercent: event.target.value })}
                error={Boolean(errors.target)}
              />
            </Field>
          </div>

          {value.subjectSource === "trabajadores_capacidad" && (
            capabilityOptions.length > 0 ? (
              <Field
                label="Capacidades"
                required
                error={errors.capabilities}
                helper="Cuenta a las personas activas que tengan al menos una de las capacidades marcadas."
              >
                <ChoiceChips
                  mono={false}
                  options={capabilityOptions}
                  value={value.capabilityCodes}
                  onChange={(capabilityCodes) => onChange({ capabilityCodes })}
                  invalid={Boolean(errors.capabilities)}
                />
              </Field>
            ) : (
              <Callout tone="warning" className="text-xs">
                No hay capacidades configuradas para armar el grupo.{" "}
                <Link href="/admin/cargos" className="font-medium underline underline-offset-2">Créalas en Cargos</Link>
                {" "}o elige la dotación de la faena.
              </Callout>
            )
          )}

          {unmeasured && (
            <Callout tone="warning" className="space-y-2 text-xs">
              <p>Así no se mide: sin una fecha en el calendario, la meta de personas no cuenta en el cumplimiento.</p>
              <Button type="button" variant="secondary" size="sm" onClick={onUseDeadline}>Usar una sola fecha límite</Button>
            </Callout>
          )}

          {repeats && (
            <Callout tone="warning" className="space-y-2 text-xs">
              <p>{repeatedPeopleGoalWarning(value.targetPercent)}</p>
              <Button type="button" variant="secondary" size="sm" onClick={onUseDeadline}>Usar una sola fecha límite</Button>
            </Callout>
          )}
        </div>
      )}
    </section>
  )
}

/** Cómo se cuenta a las personas; sólo tiene sentido en una meta de personas. */
export function MeasurementDetails({ value, onChange }: MeasurementDetailsProps) {
  if (value.mode !== "coverage" || !isNominalSubjectSource(value.subjectSource)) return null
  return (
    <div>
      <Checkbox
        label="Contar a cada persona una sola vez en el ciclo"
        checked={value.countDistinct}
        onChange={(event) => onChange({ countDistinct: event.target.checked })}
      />
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Recomendado: una persona que repite el curso no sube el porcentaje. Si lo desmarcas, se suman las ejecuciones registradas.
      </p>
    </div>
  )
}
