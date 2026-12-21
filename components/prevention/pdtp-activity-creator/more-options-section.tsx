"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { PdtpCompletionPolicy, PdtpEvidenceKind } from "@/lib/services/pdtp/connectors"
import { countOf } from "@/lib/utils"
import type { ReminderDraft } from "./types"

const EVIDENCE_LABELS: Record<PdtpEvidenceKind, string> = {
  file: "Archivo",
  photo: "Fotografía",
  checklist: "Checklist",
  signature: "Firma",
  generated_record: "Registro del submódulo",
}

const POLICY_LABELS: Record<PdtpCompletionPolicy, string> = {
  manual_confirmed: "Confirmación manual",
  source_completed: "Registro completado",
  source_approved: "Registro aprobado",
  checklist_completed: "Checklist completado",
}

/** Errores de este bloque: del formulario (respaldo sin mecanismo) o del servidor. */
export type MoreOptionsErrors = {
  completionPolicy?: string
  acceptedKinds?: string
  evidenceRequirement?: string
  audienceRoles?: string
  notes?: string
}

export type MoreOptionsValue = {
  completionPolicy: PdtpCompletionPolicy
  evidenceRequired: boolean
  acceptedEvidenceKinds: PdtpEvidenceKind[]
  evidenceRequirement: string
  reminderRules: ReminderDraft[]
  audienceRoles: string
  notes: string
}

/** Lo configurado, en una línea, para no obligar a abrir el bloque a quien sólo quiere confirmarlo. */
export function summarizeMoreOptions(value: MoreOptionsValue): string {
  return [
    POLICY_LABELS[value.completionPolicy],
    value.evidenceRequired ? "Respaldo requerido" : "Sin respaldo obligatorio",
    value.reminderRules.length === 0 ? "Sin recordatorios" : countOf(value.reminderRules.length, "recordatorio", "recordatorios"),
  ].join(" · ")
}

/**
 * Lo que casi nunca se cambia al crear una actividad: criterio de
 * cumplimiento, respaldo, recordatorios, audiencias y notas. Va plegado, con el
 * resumen de lo configurado a la vista.
 */
export function MoreOptionsSection({
  value,
  onChange,
  policies,
  evidenceKinds,
  errors = {},
}: {
  value: MoreOptionsValue
  onChange: <K extends keyof MoreOptionsValue>(key: K, next: MoreOptionsValue[K]) => void
  policies: readonly PdtpCompletionPolicy[]
  evidenceKinds: readonly PdtpEvidenceKind[]
  errors?: MoreOptionsErrors
}) {
  const kindsErrorId = React.useId()
  function updateReminder(index: number, patch: Partial<ReminderDraft>) {
    onChange("reminderRules", value.reminderRules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule))
  }

  return (
    <details className="rounded-lg border border-[var(--color-border)] px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-[var(--color-text)]">
        Más opciones
        <span className="ml-2 text-xs font-normal text-[var(--color-text-muted)]">{summarizeMoreOptions(value)}</span>
      </summary>
      <div className="mt-4 space-y-5">
        <Field label="Criterio de cumplimiento" htmlFor="guided-completion-policy" required error={errors.completionPolicy}>
          <Select value={value.completionPolicy} onValueChange={(next) => onChange("completionPolicy", next as PdtpCompletionPolicy)}>
            <SelectTrigger id="guided-completion-policy"><SelectValue /></SelectTrigger>
            <SelectContent>{policies.map((policy) => <SelectItem key={policy} value={policy}>{POLICY_LABELS[policy]}</SelectItem>)}</SelectContent>
          </Select>
        </Field>

        <section className="space-y-4" aria-label="Evidencia para acreditar y recordatorios">
          <Checkbox label="Se requiere respaldo para acreditar" checked={value.evidenceRequired} onChange={(event) => onChange("evidenceRequired", event.target.checked)} />
          <fieldset aria-describedby={errors.acceptedKinds ? kindsErrorId : undefined}>
            <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">Cómo se puede respaldar</legend>
            <p className="mb-2 text-xs text-[var(--color-text-muted)]">
              Indica cómo se comprobará la ejecución. Si el destino es otro submódulo, el registro se genera allí.
            </p>
            {errors.acceptedKinds && (
              <p id={kindsErrorId} data-field-error="" role="alert" className="mb-2 text-xs text-[var(--color-danger)]">{errors.acceptedKinds}</p>
            )}
            <div className="flex flex-wrap gap-3">
              {evidenceKinds.map((kind) => {
                const checked = value.acceptedEvidenceKinds.includes(kind)
                return (
                  <Checkbox
                    key={kind}
                    label={EVIDENCE_LABELS[kind]}
                    aria-invalid={errors.acceptedKinds ? true : undefined}
                    aria-describedby={errors.acceptedKinds ? kindsErrorId : undefined}
                    checked={checked}
                    onChange={() => onChange("acceptedEvidenceKinds", checked ? value.acceptedEvidenceKinds.filter((item) => item !== kind) : [...value.acceptedEvidenceKinds, kind])}
                  />
                )
              })}
            </div>
          </fieldset>
          <Field
            label="Evidencia mínima esperada"
            htmlFor="guided-evidence"
            error={errors.evidenceRequirement}
            helper="Define aquí qué debe quedar respaldado. El archivo, registro u observación se incorpora al registrar la ejecución o en el submódulo seleccionado."
          >
            <Textarea id="guided-evidence" value={value.evidenceRequirement} onChange={(event) => onChange("evidenceRequirement", event.target.value)} rows={2} maxLength={3000} />
          </Field>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-[var(--color-text)]">Recordatorios</p>
                <p className="text-xs text-[var(--color-text-muted)]">Negativo = antes, cero = el día, positivo = después de vencer.</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onChange("reminderRules", [...value.reminderRules, { offsetValue: 0, offsetUnit: "day" }])}
                disabled={value.reminderRules.length >= 20}
              >
                Agregar recordatorio
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              {value.reminderRules.length === 0 && (
                <p className="rounded-md bg-[var(--color-surface-2)] px-3 py-2 text-xs text-[var(--color-text-muted)]">Sin recordatorios configurados.</p>
              )}
              {value.reminderRules.map((rule, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,8rem)_minmax(0,10rem)_auto] sm:items-end">
                  <Field label={`Desfase ${index + 1}`} htmlFor={`guided-reminder-${index}`}>
                    <Input
                      id={`guided-reminder-${index}`}
                      aria-label={`Desfase del recordatorio ${index + 1}`}
                      type="number"
                      min="-8760"
                      max="8760"
                      value={rule.offsetValue}
                      onChange={(event) => updateReminder(index, { offsetValue: event.target.value === "" ? 0 : Number(event.target.value) })}
                    />
                  </Field>
                  <Field label="Unidad" htmlFor={`guided-reminder-unit-${index}`}>
                    <Select value={rule.offsetUnit} onValueChange={(next) => updateReminder(index, { offsetUnit: next as ReminderDraft["offsetUnit"] })}>
                      <SelectTrigger id={`guided-reminder-unit-${index}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="hour">horas</SelectItem>
                        <SelectItem value="day">días</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onChange("reminderRules", value.reminderRules.filter((_, ruleIndex) => ruleIndex !== index))}
                    aria-label={`Quitar recordatorio ${index + 1}`}
                  >
                    Quitar
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div className="grid gap-4">
          <Field label="Audiencias adicionales" htmlFor="guided-audience" helper="Separa roles o grupos con comas." error={errors.audienceRoles}>
            <Input id="guided-audience" value={value.audienceRoles} onChange={(event) => onChange("audienceRoles", event.target.value)} placeholder="CPHS, jefatura de terreno" />
          </Field>
          <Field label="Notas" htmlFor="guided-notes" error={errors.notes}>
            <Textarea id="guided-notes" value={value.notes} onChange={(event) => onChange("notes", event.target.value)} rows={2} maxLength={5000} />
          </Field>
        </div>
      </div>
    </details>
  )
}
