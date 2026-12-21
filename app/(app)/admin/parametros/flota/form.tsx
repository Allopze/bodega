"use client"

import { useState, type ReactNode } from "react"
import { X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { Switch } from "@/components/ui/switch"
import { useFormAction } from "@/lib/hooks/use-form-action"
import type {
  FleetReportSectionKey,
  FleetReportSections,
  FleetReportSectionSpec,
  FleetReportThresholds,
  FleetReportThresholdSpec,
} from "@/lib/settings/fleet-report"
import { toast } from "@/lib/toast"
import { keptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import { saveFleetReportSettingsAction } from "./actions"

export interface FleetReportPerson {
  id: string
  name: string
  email: string
  emailNotifications: boolean
  isActive: boolean
}

interface FleetReportSettingsFormProps {
  enabled: boolean
  /** Lista vigente: la guardada o, si nunca se guardó, la del rol `jefa_chome`. */
  recipientIds: string[]
  /** `true` mientras nadie haya guardado una lista: el rol decide. */
  recipientsFromRole: boolean
  /** Usuarios activos con correo, más los de la lista que ya no lo están. */
  people: FleetReportPerson[]
  sections: FleetReportSections
  sectionSpecs: readonly FleetReportSectionSpec[]
  thresholds: FleetReportThresholds
  thresholdSpecs: readonly FleetReportThresholdSpec[]
  /** Qué pasó en la última corrida de las 07:00, ya redactado por la página. */
  lastRunNote: ReactNode
  /** La meta de ralentí con su enlace a Flota › Turnos, donde se edita. */
  idleTargetNote: ReactNode
}

const THRESHOLD_GROUPS: Array<{ key: FleetReportThresholdSpec["group"]; title: string }> = [
  { key: "speeding", title: "Excesos de velocidad" },
  { key: "route", title: "Salida de ruta habitual" },
  { key: "gps", title: "Señal GPS" },
]

function formatNumber(value: number): string {
  return String(value).replace(".", ",")
}

/** La unidad como se dice en voz alta: «h» es «horas». Los demás ya se leen bien («min», «km», «días»). */
function unitText(unit: string): string {
  return unit === "h" ? "horas" : unit
}

/** «Separación entre alertas (min)»; sin unidad cuando la etiqueta ya la dice («Episodios en el detalle»). */
function thresholdLabel(spec: FleetReportThresholdSpec): string {
  const unit = unitText(spec.unit)
  return spec.label.toLowerCase().includes(unit.toLowerCase()) ? spec.label : `${spec.label} (${unit})`
}

/** Igual que en las demás pantallas de ajustes: «Predeterminado: 5 min. Rango permitido: 1 a 30 min.» */
function thresholdHelp(spec: FleetReportThresholdSpec): string {
  const unit = unitText(spec.unit)
  return [
    spec.description,
    spec.alsoIndicators ? "También cambia Flota › Indicadores." : "",
    `Predeterminado: ${formatNumber(spec.defaultValue)} ${unit}.`,
    `Rango permitido: ${formatNumber(spec.min)} a ${formatNumber(spec.max)} ${unit}.`,
  ].filter(Boolean).join(" ")
}

function personWarning(person: FleetReportPerson): string | null {
  if (!person.isActive) return "Usuario desactivado: no le llegará."
  if (!person.email) return "Sin correo registrado: no le llegará."
  if (!person.emailNotifications) return "Tiene los correos apagados en su perfil: no le llegará."
  return null
}

export function FleetReportSettingsForm({
  enabled: initialEnabled,
  recipientIds: initialRecipients,
  recipientsFromRole,
  people,
  sections: initialSections,
  sectionSpecs,
  thresholds,
  thresholdSpecs,
  lastRunNote,
  idleTargetNote,
}: FleetReportSettingsFormProps) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [recipients, setRecipients] = useState<string[]>(initialRecipients)
  const [sections, setSections] = useState<FleetReportSections>(initialSections)
  const [adding, setAdding] = useState("")

  const [state, formAction, , fieldError, justSucceeded] = useFormAction<ActionState>(
    async (prev, formData) => {
      const result = await saveFleetReportSettingsAction(prev, formData)
      // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
      if (!result.ok && result.message && !result.fieldErrors) toast.error(result.message)
      return result
    },
    { keep: thresholdSpecs.map((spec) => spec.key) },
  )
  const kept = keptValues(state)

  const byId = new Map(people.map((person) => [person.id, person]))
  const selected = recipients.map((id) => byId.get(id)).filter((person): person is FleetReportPerson => Boolean(person))
  const addable = people
    .filter((person) => person.isActive && !recipients.includes(person.id))
    .map((person) => ({
      value: person.id,
      label: person.name,
      hint: person.emailNotifications ? person.email : `${person.email} · correos apagados`,
    }))

  function addRecipient(id: string) {
    if (id && !recipients.includes(id)) setRecipients((current) => [...current, id])
    setAdding("")
  }

  function toggleSection(key: FleetReportSectionKey, checked: boolean) {
    setSections((current) => ({ ...current, [key]: checked }))
  }

  return (
    // Dos columnas desde `xl`: a la izquierda a quién y qué se envía; a la derecha los umbrales,
    // que son cifras cortas y caben en una grilla. En una sola columna de 900 px la página
    // dejaba media pantalla vacía y cada número ocupaba un campo de ancho completo. «Guardar»
    // va en el pie de todo el formulario, a todo el ancho y a la derecha, igual que en las demás
    // pantallas de ajustes: bajo una sola columna no se entendía que guardaba también los umbrales.
    <form action={formAction} noValidate className="grid gap-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">
        {state.message && !state.ok && !state.fieldErrors && (
          <div role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)]">
            {state.message}
          </div>
        )}
        <Card className="flex grow flex-col p-5">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">Envío</h2>
            <p className="text-xs">{lastRunNote}</p>
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Enviar el informe diario</p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Sale todos los días a las 07:00 con lo ocurrido el día anterior.{" "}
                {enabled ? "Está encendido." : "Está apagado: no se envía a nadie hasta encenderlo."}
              </p>
            </div>
            <Switch id="enabled" checked={enabled} onCheckedChange={setEnabled} label="Enviar el informe diario" />
            {enabled && <input type="hidden" name="enabled" value="on" />}
          </div>

          <div className="mt-6 flex grow flex-col">
            <Field
              label="Destinatarios"
              htmlFor="recipient-add"
              helper={recipientsFromRole
                ? "Hoy lo reciben quienes tienen el rol Jefa Chome. Al guardar, esta lista queda fija y el rol deja de decidir."
                : "Sólo le llega a quien está activo y tiene los correos encendidos en su perfil."}
              error={fieldError("recipientIds")}
            >
              <Combobox
                id="recipient-add"
                options={addable}
                value={adding}
                onChange={addRecipient}
                placeholder="Busca a una persona para agregarla"
              />
            </Field>
            {selected.length === 0 ? (
              <p className="mt-3 h-40 grow text-sm text-[var(--color-text-muted)]">Nadie en la lista.</p>
            ) : (
              <ul className="mt-3 h-40 grow divide-y overflow-y-auto divide-[var(--color-border)] rounded-[var(--radius)] border border-[var(--color-border)]" aria-label="Destinatarios elegidos">
                {selected.map((person) => {
                  const warning = personWarning(person)
                  return (
                    <li key={person.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <input type="hidden" name="recipientIds" value={person.id} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{person.name}</p>
                        <p className="truncate text-xs text-[var(--color-text-muted)]">{person.email || "sin correo"}</p>
                        {warning && <p className="text-xs text-[var(--color-warning-ink)]">{warning}</p>}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Quitar a ${person.name}`}
                        onClick={() => setRecipients((current) => current.filter((id) => id !== person.id))}
                      >
                        <X size={14} aria-hidden="true" /> Quitar
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Qué incluye el correo</h2>
          <p className="mb-4 text-xs text-[var(--color-text-muted)]">
            Una sección apagada no aparece en el correo ni en su resumen. Flota › Indicadores sigue mostrando todo.
          </p>
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {sectionSpecs.map((spec) => (
              <div key={spec.key}>
                <Checkbox
                  id={`section_${spec.key}`}
                  name={`section_${spec.key}`}
                  checked={sections[spec.key]}
                  onChange={(event) => toggleSection(spec.key, event.target.checked)}
                  label={spec.label}
                />
                <p className="ml-6 text-xs text-[var(--color-text-muted)]">{spec.description}</p>
              </div>
            ))}
          </div>
          {fieldError("sections") && (
            <p role="alert" className="mt-3 text-xs text-[var(--color-danger-ink)]">{fieldError("sections")}</p>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-1 text-sm font-semibold">Umbrales</h2>
        <p className="mb-4 text-xs text-[var(--color-text-muted)]">
          Afectan a los correos siguientes; los ya enviados no cambian.
        </p>
        <div className="space-y-6">
          {THRESHOLD_GROUPS.map((group) => (
            <fieldset key={group.key}>
              <legend className="mb-3 text-xs font-semibold text-[var(--color-text-muted)]">{group.title}</legend>
              <FieldGroup className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                {thresholdSpecs.filter((spec) => spec.group === group.key).map((spec) => (
                  <Field
                    key={spec.key}
                    label={thresholdLabel(spec)}
                    htmlFor={spec.key}
                    required
                    helper={thresholdHelp(spec)}
                    error={fieldError(spec.key)}
                  >
                    <Input
                      id={spec.key}
                      name={spec.key}
                      type="number"
                      min={spec.min}
                      max={spec.max}
                      step={spec.integer ? 1 : 0.1}
                      inputMode={spec.integer ? "numeric" : "decimal"}
                      required
                      defaultValue={kept(spec.key) ?? String(thresholds[spec.key])}
                      error={!!fieldError(spec.key)}
                      className="max-w-36"
                    />
                  </Field>
                ))}
              </FieldGroup>
            </fieldset>
          ))}
        </div>
        <p className="mt-6 border-t border-[var(--color-border)] pt-4 text-xs text-[var(--color-text-muted)]">{idleTargetNote}</p>
      </Card>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}
