"use client"

import { useState } from "react"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  DIFFERENTIATED_MEASURE_MAX, DIFFERENTIATED_MEASURE_MIN, hasDifferentiatedMeasure, SENSITIVE_GROUP_LABEL, SENSITIVE_GROUPS,
  type MiperEntryView, type SensitiveGroup,
} from "@/lib/prevention/miper/entry-extras"
import { isManualLoadRisk, MANUAL_LOAD_HELPER } from "@/lib/prevention/miper/manual-load"
import type { MiperEntryValues } from "@/lib/validation/prevention-module/miper"
import type { StepProps } from "./types"

/**
 * Personas especialmente sensibles (RIE-06, art. 7 inc. 2-3 y art. 11 DS 44; arts. 211-H, 211-I
 * y 211-J del Código del Trabajo para la carga manual). Quien marca un grupo describe la medida
 * diferenciada: las dos cosas se guardan juntas, así que mientras la medida está incompleta
 * lo marcado queda en el formulario y no viaja al servidor.
 */
export function SensitiveSection({ entry: snapshotEntry, editable, autosave, issues }: StepProps) {
  const entry = snapshotEntry as MiperEntryView
  const savedGroups = entry.sensitiveGroups ?? []
  const [groups, setGroups] = useState<SensitiveGroup[] | null>(null)
  const [measure, setMeasure] = useState<string | null>(null)
  const currentGroups = groups ?? savedGroups
  const currentMeasure = measure ?? entry.differentiatedMeasure ?? ""
  const missing = issues.find((issue) => issue.severity === "error" && issue.field === "differentiatedMeasure")?.message
  const error = autosave.fieldError(entry.id, "sensitiveGroups") ?? autosave.fieldError(entry.id, "differentiatedMeasure")
  const manualLoad = isManualLoadRisk(entry)

  const send = async (nextGroups: SensitiveGroup[], nextMeasure: string) => {
    const values = nextGroups.length === 0
      ? { sensitiveGroups: [], differentiatedMeasure: null }
      : { sensitiveGroups: nextGroups, differentiatedMeasure: nextMeasure.trim() }
    const ok = await autosave.commit(entry, values as MiperEntryValues)
    if (!ok) { setGroups(null); setMeasure(null) }
  }
  const toggle = (group: SensitiveGroup, checked: boolean) => {
    const next = SENSITIVE_GROUPS.filter((value) => (value === group ? checked : currentGroups.includes(value)))
    setGroups(next)
    if (next.length === 0 || hasDifferentiatedMeasure(next, currentMeasure)) void send(next, currentMeasure)
  }
  const commitMeasure = () => {
    if (currentGroups.length === 0 || measure === null || measure.trim() === (entry.differentiatedMeasure ?? "")) return
    if (hasDifferentiatedMeasure(currentGroups, currentMeasure)) void send(currentGroups, currentMeasure)
  }
  const pendingLocal = currentGroups.length > 0 && !hasDifferentiatedMeasure(currentGroups, currentMeasure)

  if (!editable) {
    return (
      <section aria-labelledby={`${entry.id}-h-sensibles`} className="space-y-2">
        <h3 id={`${entry.id}-h-sensibles`} className="text-sm font-semibold">Personas especialmente sensibles</h3>
        {savedGroups.length === 0
          ? <p className="text-sm text-[var(--color-text-subtle)]">No se marcaron grupos especialmente sensibles.</p>
          : <p className="text-sm"><span className="font-medium">{savedGroups.map((group) => SENSITIVE_GROUP_LABEL[group] ?? group).join(", ")}.</span> Medida diferenciada: {entry.differentiatedMeasure ?? "sin describir"}</p>}
      </section>
    )
  }
  return (
    <section aria-labelledby={`${entry.id}-h-sensibles`} className="space-y-3">
      <div className="space-y-1">
        <h3 id={`${entry.id}-h-sensibles`} className="text-sm font-semibold">Personas especialmente sensibles</h3>
        <p className="text-sm text-[var(--color-text-subtle)]">Marca los grupos que este riesgo afecta de forma distinta (art. 11 DS 44). Si marcas alguno, describe la medida diferenciada.</p>
      </div>
      {manualLoad && (
        <Callout tone="info" title="Manejo manual de carga">
          {MANUAL_LOAD_HELPER}
        </Callout>
      )}
      <fieldset className="space-y-1">
        <legend className="sr-only">Grupos especialmente sensibles expuestos</legend>
        {SENSITIVE_GROUPS.map((group) => (
          <Checkbox key={group} id={`${entry.id}-sensible-${group}`} label={SENSITIVE_GROUP_LABEL[group]} checked={currentGroups.includes(group)} onChange={(event) => toggle(group, event.target.checked)} />
        ))}
      </fieldset>
      {currentGroups.length > 0 && (
        <Field label="Medida diferenciada" htmlFor={`${entry.id}-medida-diferenciada`} required error={error} helper={pendingLocal ? `${missing ?? "Describe la medida para guardar los grupos marcados."} Mínimo ${DIFFERENTIATED_MEASURE_MIN} caracteres.` : missing}>
          <Textarea id={`${entry.id}-medida-diferenciada`} rows={3} maxLength={DIFFERENTIATED_MEASURE_MAX} value={currentMeasure} onChange={(event) => setMeasure(event.target.value)} onBlur={commitMeasure}
            placeholder="Ej.: Reasignar a tareas sin carga manual durante el embarazo; tope de 20 kg para menores de 18 años." />
        </Field>
      )}
      {currentGroups.length === 0 && error && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{error}</p>}
    </section>
  )
}
