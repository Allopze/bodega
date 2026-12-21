"use client"

import * as React from "react"
import Link from "next/link"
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
  type MeasurementDraft,
  type MeasurementErrors,
  type PdtpMeasurementMode,
  type PdtpScheduleModeKey,
} from "@/lib/prevention/pdtp/accreditation-preview"
import type { CreatorCapabilityOption } from "./types"

/**
 * «¿Cómo se mide?»: cantidad planificada, cobertura de personas o casos
 * cerrados a tiempo, según el calendario de la actividad. Al editar muestra lo
 * guardado y no lo pisa: una forma de medir anterior que esta pantalla no
 * ofrece se conserva tal cual hasta que la persona elija otra.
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
}: {
  editing: boolean
  scheduleMode: PdtpScheduleModeKey
  value: MeasurementDraft
  onChange: (patch: Partial<MeasurementDraft>) => void
  capabilities: CreatorCapabilityOption[]
  /** Población guardada, para seguir ofreciéndola aunque no sea de personas. */
  savedSubjectSource: string | null | undefined
  savedMode: string | null | undefined
  errors: MeasurementErrors
}) {
  const headingId = React.useId()
  const modes = measurementModesFor(scheduleMode, savedMode)
  const sources = subjectSourceOptions(savedSubjectSource, editing)
  const coverage = value.mode === "coverage"
  const nominal = isNominalSubjectSource(value.subjectSource)
  const capabilityOptions = capabilities.map((capability) => ({ value: capability.code, label: capability.name }))
  const sourceLabel = sources.find((option) => option.value === value.subjectSource)?.label

  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-lg border border-[var(--color-border)] p-3">
      <div>
        <h4 id={headingId} className="text-sm font-semibold text-[var(--color-text)]">¿Cómo se mide?</h4>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">Cómo se calcula el cumplimiento de esta actividad.</p>
      </div>

      {value.mode === "legacy" && (
        <Callout tone="info" className="text-xs">
          Esta actividad se mide con «{measurementModeLabel(value.legacyMode)}», una configuración anterior que se conserva mientras no elijas otra forma.
        </Callout>
      )}

      <ChoiceCardGroup
        aria-labelledby={headingId}
        options={modes.map((mode: PdtpMeasurementMode) => ({
          value: mode,
          title: MEASUREMENT_MODE_LABELS[mode],
          description: MEASUREMENT_MODE_DESCRIPTIONS[mode],
        }))}
        value={value.mode === "legacy" ? null : value.mode}
        onChange={(mode) => onChange({ mode })}
        variant="compact"
      />

      {coverage && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Grupo de personas" htmlFor="creator-population" required error={errors.source}>
              <Select value={value.subjectSource} onValueChange={(subjectSource) => onChange({ subjectSource })}>
                <SelectTrigger id="creator-population"><SelectValue placeholder="Elige el grupo" /></SelectTrigger>
                <SelectContent>
                  {sources.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Meta de cobertura (%)"
              htmlFor="creator-target"
              required
              error={errors.target}
              helper="Porcentaje del grupo que debe cumplir. 100 = todas las personas."
            >
              <Input
                id="creator-target"
                type="number"
                inputMode="decimal"
                step="any"
                value={value.targetPercent}
                onChange={(event) => onChange({ targetPercent: event.target.value })}
                aria-invalid={Boolean(errors.target) || undefined}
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

          {nominal && (
            <details className="rounded-lg border border-[var(--color-border)] px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-[var(--color-text)]">
                Más opciones
                <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">
                  {value.countDistinct ? "Cuenta una vez a cada persona" : "Suma las ejecuciones"}
                  {sourceLabel ? ` · ${sourceLabel}` : ""}
                </span>
              </summary>
              <div className="mt-3">
                <Checkbox
                  label="Contar a cada persona una sola vez en el ciclo"
                  checked={value.countDistinct}
                  onChange={(event) => onChange({ countDistinct: event.target.checked })}
                />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Recomendado: una persona que repite el curso no sube la cobertura. Si lo desmarcas, se suman las ejecuciones registradas.
                </p>
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
