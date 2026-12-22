"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { PdtpCompletionPolicy, PdtpEvidenceKind } from "@/lib/services/pdtp/connectors"
import { countOf, pluralize } from "@/lib/utils"
import type { ReminderDraft } from "./types"

const EVIDENCE_LABELS: Record<PdtpEvidenceKind, string> = {
  file: "Archivo",
  photo: "Fotografía",
  checklist: "Checklist",
  signature: "Firma",
  generated_record: "Registro del módulo",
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
  /** Un mensaje por recordatorio, en el mismo orden. */
  reminders?: Array<string | undefined>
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

function reminderWords({ offsetValue, offsetUnit, pending }: ReminderDraft): string {
  if (offsetValue === 0 && pending) return "un aviso sin número"
  if (offsetValue === 0) return "avisa el mismo día"
  const amount = Math.abs(offsetValue)
  return `avisa ${amount} ${pluralize(amount, offsetUnit === "day" ? "día" : "hora")} ${offsetValue < 0 ? "antes" : "después"}`
}

/**
 * Lo configurado, en palabras, para no obligar a abrir el bloque a quien sólo
 * quiere confirmarlo. Sin `policies` (destino aún sin elegir) no se nombra el
 * criterio de cumplimiento.
 */
export function summarizeMoreOptions(value: MoreOptionsValue, policies: readonly PdtpCompletionPolicy[]): string[] {
  const reminders = value.reminderRules.length === 0
    ? "sin avisos"
    : value.reminderRules.length === 1
      ? reminderWords(value.reminderRules[0]!)
      : countOf(value.reminderRules.length, "aviso", "avisos")
  return [
    policies.length > 0 ? POLICY_LABELS[value.completionPolicy].toLocaleLowerCase("es-CL") : null,
    value.evidenceRequired ? "pide respaldo" : "sin respaldo obligatorio",
    reminders,
    value.audienceRoles.trim() ? "con audiencias adicionales" : null,
    value.notes.trim() ? "con notas" : null,
  ].filter((part): part is string => Boolean(part))
}

type When = "before" | "same" | "after"

/** «Avisar 5 días antes» / «el mismo día»: la misma regla `offsetValue`/`offsetUnit`, dicha en palabras. */
function ReminderRow({
  index,
  rule,
  onChange,
  onRemove,
  error,
}: {
  index: number
  error?: string
  rule: ReminderDraft
  onChange: (patch: Partial<ReminderDraft>) => void
  onRemove: () => void
}) {
  const errorId = React.useId()
  // Con 0 el signo no dice nada: `pending` recuerda lo elegido mientras falta el número.
  const when: When = rule.offsetValue < 0 ? "before" : rule.offsetValue > 0 ? "after" : rule.pending ?? "same"
  const amount = Math.abs(rule.offsetValue)
  const signed = (magnitude: number, direction: When) => (direction === "before" && magnitude !== 0 ? -magnitude : direction === "after" ? magnitude : 0)
  const n = index + 1

  return (
    <div role="group" aria-label={`Recordatorio ${n}`} className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-[var(--color-text)]">Avisar</span>
      {when !== "same" && (
        <>
          <Input
            aria-label={`Cuánto antes o después, recordatorio ${n}`}
            type="number"
            inputMode="numeric"
            min="1"
            max="8760"
            className="w-20"
            error={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            value={amount === 0 ? "" : amount}
            onChange={(event) => {
              const next = event.target.value === "" ? 0 : Math.abs(Number(event.target.value))
              onChange({ offsetValue: signed(next, when), pending: next === 0 ? when : undefined })
            }}
          />
          <div className="w-28">
            <Select value={rule.offsetUnit} onValueChange={(next) => onChange({ offsetUnit: next as ReminderDraft["offsetUnit"] })}>
              <SelectTrigger aria-label={`Unidad del recordatorio ${n}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="hour">horas</SelectItem>
                <SelectItem value="day">días</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </>
      )}
      <div className="w-40">
        <Select
          value={when}
          onValueChange={(next) => {
            const direction = next as When
            onChange({ offsetValue: signed(amount || 1, direction), pending: undefined })
          }}
        >
          <SelectTrigger aria-label={`Momento del recordatorio ${n}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="before">antes</SelectItem>
            <SelectItem value="same">el mismo día</SelectItem>
            <SelectItem value="after">después</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button type="button" variant="ghost" size="sm" className="pointer-coarse:min-h-11" onClick={onRemove} aria-label={`Quitar recordatorio ${n}`}>
        Quitar
      </Button>
      {error && <p id={errorId} data-field-error="" role="alert" className="w-full text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  )
}

/**
 * Lo que casi nunca se cambia al crear una actividad: criterio de
 * cumplimiento, respaldo, recordatorios, audiencias y notas. No se pliega solo:
 * el formulario lo reúne dentro de «Ajustar detalles». Sin `policies` (destino
 * aún sin elegir) no muestra lo que depende de él.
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
  // Cada fila conserva su identidad aunque se quite otra.
  const [keys, setKeys] = React.useState<number[]>(() => value.reminderRules.map((_, index) => index))
  if (keys.length < value.reminderRules.length) {
    const next = Math.max(-1, ...keys) + 1
    setKeys([...keys, ...Array.from({ length: value.reminderRules.length - keys.length }, (_, index) => next + index)])
  }
  function updateReminder(index: number, patch: Partial<ReminderDraft>) {
    onChange("reminderRules", value.reminderRules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule))
  }

  const dependsOnDestination = policies.length > 0

  return (
    <div className="space-y-5">
        {dependsOnDestination && (
          <Field label="Criterio de cumplimiento" htmlFor="guided-completion-policy" required error={errors.completionPolicy}>
            <Select value={value.completionPolicy} onValueChange={(next) => onChange("completionPolicy", next as PdtpCompletionPolicy)}>
              <SelectTrigger id="guided-completion-policy"><SelectValue /></SelectTrigger>
              <SelectContent>{policies.map((policy) => <SelectItem key={policy} value={policy}>{POLICY_LABELS[policy]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        )}

        <section className="space-y-4" aria-label="Evidencia para acreditar y recordatorios">
          <Checkbox label="Se requiere respaldo para acreditar" checked={value.evidenceRequired} onChange={(event) => onChange("evidenceRequired", event.target.checked)} />
          {dependsOnDestination && <fieldset aria-describedby={errors.acceptedKinds ? kindsErrorId : undefined}>
            <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">Cómo se puede respaldar</legend>
            <p className="mb-2 text-xs text-[var(--color-text-muted)]">
              Indica cómo se comprobará la ejecución. Si se hace en otro módulo, el registro queda allí.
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
          </fieldset>}
          <Field
            label="Evidencia mínima esperada"
            htmlFor="guided-evidence"
            error={errors.evidenceRequirement}
            helper="Define aquí qué debe quedar respaldado. El archivo, registro u observación se incorpora al registrar la ejecución."
          >
            <Textarea id="guided-evidence" value={value.evidenceRequirement} onChange={(event) => onChange("evidenceRequirement", event.target.value)} rows={2} maxLength={3000} />
          </Field>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-[var(--color-text)]">Recordatorios</p>
                <p className="text-xs text-[var(--color-text-muted)]">Se cuenta desde el día en que vence.</p>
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
                <ReminderRow
                  key={keys[index]}
                  index={index}
                  rule={rule}
                  error={errors.reminders?.[index]}
                  onChange={(patch) => updateReminder(index, patch)}
                  onRemove={() => {
                    setKeys(keys.filter((_, keyIndex) => keyIndex !== index))
                    onChange("reminderRules", value.reminderRules.filter((_, ruleIndex) => ruleIndex !== index))
                  }}
                />
              ))}
            </div>
          </div>
        </section>

        <div className="grid gap-4">
          <Field label="¿A quién más va dirigida? (opcional)" htmlFor="guided-audience" helper="Si son varios, sepáralos con comas." error={errors.audienceRoles}>
            <Input id="guided-audience" value={value.audienceRoles} onChange={(event) => onChange("audienceRoles", event.target.value)} placeholder="CPHS, jefatura de terreno" />
          </Field>
          <Field label="Notas" htmlFor="guided-notes" error={errors.notes}>
            <Textarea id="guided-notes" value={value.notes} onChange={(event) => onChange("notes", event.target.value)} rows={2} maxLength={5000} />
          </Field>
        </div>
    </div>
  )
}
