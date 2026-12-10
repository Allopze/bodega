"use client"

import * as React from "react"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import {
  COURSE_EXECUTOR_LABELS,
  COURSE_EXECUTOR_TYPES,
  COURSE_MODALITIES,
  COURSE_MODALITY_LABELS,
  EVALUATION_RESULTS,
  EVALUATION_RESULT_LABELS,
  formatMinutes,
  type CourseExecutorType,
  type CourseModality,
  type EvaluationResult,
} from "@/lib/prevention/courses"
import { todayInChile } from "@/lib/utils"
import { listWorksiteWorkersAction } from "./actions"

/** Lo que el formulario junta de una sesión con nómina; viaja a las acciones tal cual. */
export interface CourseSessionDraft {
  startsOn: string
  endsOn: string
  durationMinutes: string
  modality: CourseModality
  executorType: CourseExecutorType
  executorName: string
  facilitatorName: string
  facilitatorRut: string
  facilitatorTitle: string
  certificatePath: string
  /** workerId → resultado de la evaluación de esa persona. */
  attendees: Record<string, EvaluationResult>
}

export function emptyCourseSessionDraft(): CourseSessionDraft {
  return {
    startsOn: "",
    endsOn: "",
    durationMinutes: "",
    modality: "presencial",
    executorType: "empresa",
    executorName: "",
    facilitatorName: "",
    facilitatorRut: "",
    facilitatorTitle: "",
    certificatePath: "",
    attendees: {},
  }
}

/** Primer problema que se le puede avisar a la persona antes de enviar; el servidor vuelve a validar todo. */
export function courseSessionDraftProblem(draft: CourseSessionDraft): string | null {
  if (!draft.startsOn) return "Indica la fecha en que se realizó."
  if (!(Number(draft.durationMinutes) > 0)) return "Indica la duración en minutos."
  if (draft.facilitatorName.trim().length < 2) return "Indica quién dictó la capacitación."
  if (Object.keys(draft.attendees).length === 0) return "Selecciona al menos una persona asistente."
  return null
}

export function courseSessionPayload(draft: CourseSessionDraft) {
  return {
    startsOn: draft.startsOn,
    endsOn: draft.endsOn || null,
    durationMinutes: Number(draft.durationMinutes),
    modality: draft.modality,
    executorType: draft.executorType,
    executorName: draft.executorName.trim() || null,
    facilitatorName: draft.facilitatorName.trim(),
    facilitatorRut: draft.facilitatorRut.trim() || null,
    facilitatorTitle: draft.facilitatorTitle.trim() || null,
    certificatePath: draft.certificatePath || null,
    attendees: Object.entries(draft.attendees).map(([workerId, evaluationResult]) => ({ workerId, attended: true, evaluationResult })),
  }
}

type WorkerOption = { id: string; name: string; rut: string | null; position: string | null }

/**
 * Campos comunes de una sesión de capacitación con nómina: fecha real, duración,
 * relator, ejecutor, certificado y asistentes de la dotación activa de la faena.
 * Lo usan «Marcar hecha» y «Registrar sesión del curso».
 */
export function CourseSessionFields({
  idPrefix,
  worksiteId,
  draft,
  onChange,
  disabled,
  requireCertificate,
}: {
  idPrefix: string
  worksiteId: string
  draft: CourseSessionDraft
  onChange: (next: CourseSessionDraft) => void
  disabled?: boolean
  requireCertificate?: boolean
}) {
  const [people, setPeople] = React.useState<WorkerOption[] | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState("")
  const today = todayInChile()
  const set = (patch: Partial<CourseSessionDraft>) => onChange({ ...draft, ...patch })

  React.useEffect(() => {
    let cancelled = false
    setPeople(null)
    setLoadError(null)
    void listWorksiteWorkersAction(worksiteId).then((result) => {
      if (cancelled) return
      if (result.ok) setPeople(result.workers)
      else setLoadError(result.message ?? "No se pudo cargar la dotación.")
    }).catch(() => { if (!cancelled) setLoadError("No se pudo cargar la dotación.") })
    return () => { cancelled = true }
  }, [worksiteId])

  const visible = (people ?? []).filter((person) => {
    const needle = filter.trim().toLowerCase()
    return !needle || `${person.name} ${person.rut ?? ""}`.toLowerCase().includes(needle)
  })
  const selectedCount = Object.keys(draft.attendees).length

  function toggle(personId: string, checked: boolean) {
    const next = { ...draft.attendees }
    if (checked) next[personId] = next[personId] ?? "aprobado"
    else delete next[personId]
    set({ attendees: next })
  }

  function toggleAllVisible(checked: boolean) {
    const next = { ...draft.attendees }
    for (const person of visible) {
      if (checked) next[person.id] = next[person.id] ?? "aprobado"
      else delete next[person.id]
    }
    set({ attendees: next })
  }

  const minutes = Number(draft.durationMinutes)

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fecha en que se realizó" htmlFor={`${idPrefix}-date`} required>
          <DatePicker id={`${idPrefix}-date`} value={draft.startsOn} onChange={(startsOn) => set({ startsOn })} max={today} disabled={disabled} ariaLabel="Fecha en que se realizó" />
        </Field>
        <Field
          label="Duración (minutos)"
          htmlFor={`${idPrefix}-minutes`}
          required
          helper={minutes > 0 ? `Equivale a ${formatMinutes(minutes)}.` : "Ejemplo: 480 minutos son 8 horas."}
        >
          <Input
            id={`${idPrefix}-minutes`}
            type="number"
            inputMode="numeric"
            min={1}
            value={draft.durationMinutes}
            onChange={(event) => set({ durationMinutes: event.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label="Quién la dictó" htmlFor={`${idPrefix}-facilitator`} required>
          <Input id={`${idPrefix}-facilitator`} value={draft.facilitatorName} onChange={(event) => set({ facilitatorName: event.target.value })} maxLength={200} disabled={disabled} />
        </Field>
        <Field label="RUN de quien la dictó" htmlFor={`${idPrefix}-facilitator-rut`} helper="Con dígito verificador, por ejemplo 12.345.678-5.">
          <Input id={`${idPrefix}-facilitator-rut`} value={draft.facilitatorRut} onChange={(event) => set({ facilitatorRut: event.target.value })} maxLength={20} disabled={disabled} />
        </Field>
        <Field label="Título profesional de quien la dictó" htmlFor={`${idPrefix}-facilitator-title`}>
          <Input id={`${idPrefix}-facilitator-title`} value={draft.facilitatorTitle} onChange={(event) => set({ facilitatorTitle: event.target.value })} maxLength={200} disabled={disabled} />
        </Field>
        <Field label="Modalidad" htmlFor={`${idPrefix}-modality`}>
          <OptionSelect
            id={`${idPrefix}-modality`}
            value={draft.modality}
            onValueChange={(value) => set({ modality: value as CourseModality })}
            options={COURSE_MODALITIES.map((value) => ({ value, label: COURSE_MODALITY_LABELS[value] }))}
            disabled={disabled}
          />
        </Field>
        <Field label="Quién la ejecutó" htmlFor={`${idPrefix}-executor`}>
          <OptionSelect
            id={`${idPrefix}-executor`}
            value={draft.executorType}
            onValueChange={(value) => set({ executorType: value as CourseExecutorType })}
            options={COURSE_EXECUTOR_TYPES.map((value) => ({ value, label: COURSE_EXECUTOR_LABELS[value] }))}
            disabled={disabled}
          />
        </Field>
        {draft.executorType !== "empresa" && (
          <Field label="Nombre de la OTEC o del organismo" htmlFor={`${idPrefix}-executor-name`}>
            <Input id={`${idPrefix}-executor-name`} value={draft.executorName} onChange={(event) => set({ executorName: event.target.value })} maxLength={200} disabled={disabled} />
          </Field>
        )}
      </div>

      <EvidenceField
        label={requireCertificate ? "Certificado (obligatorio)" : "Certificado o nómina firmada (opcional)"}
        helper="PDF o foto. Se guarda con la sesión y se puede descargar desde la ficha de cada persona."
        uploadUrl="/api/prevencion/cursos"
        value={draft.certificatePath}
        onChange={(certificatePath) => set({ certificatePath })}
        disabled={disabled}
      />

      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="text-sm font-medium text-[var(--color-text)]">
          Personas asistentes <span className="font-normal text-[var(--color-text-muted)]">({selectedCount} seleccionadas)</span>
        </legend>
        {loadError && <p role="alert" className="text-xs text-[var(--color-danger)]">{loadError}</p>}
        {!loadError && people === null && <p className="text-xs text-[var(--color-text-muted)]">Cargando dotación…</p>}
        {people !== null && people.length === 0 && (
          <p className="text-xs text-[var(--color-text-muted)]">Esta faena no tiene dotación activa registrada. Agrégala en Trabajadores y vuelve.</p>
        )}
        {people !== null && people.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                aria-label="Filtrar asistentes por nombre o RUT"
                placeholder="Filtrar por nombre o RUT"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                className="sm:max-w-64"
              />
              <Checkbox
                label={filter.trim() ? "Marcar las que se ven" : "Marcar a toda la dotación"}
                checked={visible.length > 0 && visible.every((person) => draft.attendees[person.id])}
                onChange={(event) => toggleAllVisible(event.target.checked)}
              />
            </div>
            <ul className="max-h-64 divide-y divide-[var(--color-border)] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)]">
              {visible.map((person) => {
                const checked = Boolean(draft.attendees[person.id])
                return (
                  <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1">
                    <Checkbox
                      id={`${idPrefix}-worker-${person.id}`}
                      checked={checked}
                      onChange={(event) => toggle(person.id, event.target.checked)}
                      label={<span>{person.name}{person.rut ? <span className="ml-2 text-xs text-[var(--color-text-muted)]">{person.rut}</span> : null}</span>}
                    />
                    {checked && (
                      <OptionSelect
                        aria-label={`Resultado de ${person.name}`}
                        value={draft.attendees[person.id]}
                        onValueChange={(value) => set({ attendees: { ...draft.attendees, [person.id]: value as EvaluationResult } })}
                        options={EVALUATION_RESULTS.map((value) => ({ value, label: EVALUATION_RESULT_LABELS[value] }))}
                        className="w-36"
                      />
                    )}
                  </li>
                )
              })}
              {visible.length === 0 && <li className="px-3 py-2 text-xs text-[var(--color-text-muted)]">Ninguna persona coincide con el filtro.</li>}
            </ul>
          </>
        )}
      </fieldset>
    </div>
  )
}
