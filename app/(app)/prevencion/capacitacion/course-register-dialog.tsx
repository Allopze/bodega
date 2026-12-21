"use client"

import * as React from "react"
import { GraduationCap } from "@phosphor-icons/react"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  ART16_TOPICS,
  ART16_TOPICS_NOTE,
  COURSE_KIND_LABELS,
  EPP_MIN_MINUTES,
  formatMinutes,
  type CourseKind,
} from "@/lib/prevention/courses"
import { createCourseSessionAction } from "./actions"
import { CourseLinkField } from "./course-link-field"
import {
  CourseSessionFields,
  courseSessionDraftProblem,
  courseSessionPayload,
  emptyCourseSessionDraft,
  type CourseSessionDraft,
} from "./course-session-fields"
import type { CourseListItem } from "./training-view"

const KINDS: CourseKind[] = ["curso_art16", "epp_art13", "especifica"]
const DEFAULT_TITLES: Record<string, string> = {
  curso_art16: "Curso de prevención de riesgos (art. 16)",
  epp_art13: "Capacitación de uso y mantención de EPP",
}

/**
 * Tipo de sesión de un curso del catálogo: CAP-03 es la capacitación de EPP del
 * art. 13 y cualquier otro curso es una capacitación específica (la misma regla
 * del servidor, `courseKindForCatalogCode`, que no se importa acá porque arrastra
 * la base de datos). Una sesión de un curso propio nunca debe quedar como «curso
 * del art. 16»: contaría en el estado legal de cada persona.
 */
function kindForCourse(course: Pick<CourseListItem, "code">): CourseKind {
  return course.code === "CAP-03" ? "epp_art13" : "especifica"
}

/**
 * «Registrar sesión»: un módulo del curso de 8 h del art. 16, una capacitación de
 * EPP del art. 13 o un curso previo acreditado por el organismo administrador.
 * Cada persona de la nómina queda con sus minutos y su evaluación; el estado del
 * curso (vigente, por vencer, vencido…) se calcula con todas sus sesiones.
 */
export function CourseRegisterDialog({ worksites, defaultWorksiteId, year, triggerLabel = "Registrar curso o sesión" }: {
  worksites: { id: string; name: string }[]
  defaultWorksiteId?: string
  /** Año del programa: de ahí salen los cursos que se pueden elegir. */
  year: number
  /** «Registrar sesión» en la vista de cursos, donde «Nuevo curso» está al lado. */
  triggerLabel?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [key, setKey] = React.useState(0)
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setKey((value) => value + 1) }}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" className="min-h-11 sm:min-h-0">
          <GraduationCap size={16} aria-hidden className="mr-1" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby="course-register-description" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <RegisterForm key={key} worksites={worksites} defaultWorksiteId={defaultWorksiteId} year={year} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function RegisterForm({ worksites, defaultWorksiteId, year, onClose }: {
  worksites: { id: string; name: string }[]
  defaultWorksiteId?: string
  year: number
  onClose: () => void
}) {
  const operation = useOperation({ feedback: "toast" })
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId && worksites.some((w) => w.id === defaultWorksiteId) ? defaultWorksiteId : "")
  const [kind, setKind] = React.useState<CourseKind>("curso_art16")
  const [courseId, setCourseId] = React.useState("")
  const [title, setTitle] = React.useState<string>(DEFAULT_TITLES.curso_art16 ?? "")
  const [isPriorRecord, setIsPriorRecord] = React.useState(false)
  const [topics, setTopics] = React.useState<string[]>([])
  const [draft, setDraft] = React.useState<CourseSessionDraft>(emptyCourseSessionDraft)
  const [problem, setProblem] = React.useState<string | null>(null)

  function submit() {
    const issue = !worksiteId ? "Elige la faena." : title.trim().length < 3 ? "Indica el nombre del curso o módulo." : isPriorRecord && !draft.certificatePath ? "Un curso previo acreditado exige adjuntar el certificado." : courseSessionDraftProblem(draft)
    setProblem(issue)
    if (issue) return
    operation.run(
      () => createCourseSessionAction({
        worksiteId,
        kind,
        title: title.trim(),
        trainingCatalogItemId: courseId || null,
        isPriorRecord,
        topics: kind === "curso_art16" ? ART16_TOPICS.filter((topic) => topics.includes(topic.id)).map((topic) => topic.label) : [],
        ...courseSessionPayload(draft),
      }),
      onClose,
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Registrar curso o sesión de capacitación</DialogTitle>
        <DialogDescription id="course-register-description">
          Cada persona queda con su asistencia y su evaluación. El curso del art. 16 pide 8 horas como mínimo, completadas en 3 meses, y vale 2 años.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Faena" htmlFor="course-worksite" required>
            <OptionSelect
              id="course-worksite"
              value={worksiteId}
              onValueChange={(value) => { setWorksiteId(value); setDraft((current) => ({ ...current, attendees: {} })) }}
              options={worksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
              placeholder="Elige la faena"
              disabled={operation.pending}
            />
          </Field>
          <Field label="Tipo de sesión" htmlFor="course-kind">
            <OptionSelect
              id="course-kind"
              value={kind}
              onValueChange={(value) => { setKind(value as CourseKind); setTitle(DEFAULT_TITLES[value] ?? title); if (value !== "curso_art16") setIsPriorRecord(false) }}
              options={KINDS.map((value) => ({ value, label: COURSE_KIND_LABELS[value] }))}
              disabled={operation.pending}
            />
          </Field>
        </div>
        <CourseLinkField
          id="course-catalog-item"
          year={year}
          worksiteId={worksiteId}
          onDate={draft.startsOn}
          value={courseId}
          disabled={operation.pending}
          onChange={(nextId, course) => {
            setCourseId(nextId)
            if (!course) return
            // Elegir el curso fija de qué se trata: su nombre y el tipo de sesión que le corresponde.
            setTitle(course.title)
            setKind(kindForCourse(course))
            setIsPriorRecord(false)
          }}
        />
        <Field label="Nombre del curso o módulo" htmlFor="course-title" required>
          <Input id="course-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} disabled={operation.pending} />
        </Field>
        {kind === "epp_art13" && (
          <p className="text-xs text-[var(--color-text-muted)]">
            Quien asiste a una sesión de EPP de {formatMinutes(EPP_MIN_MINUTES)} o más queda acreditado por persona en la actividad N°63 / CAP-03 del programa preventivo (una vez por año, sin duplicar la casilla del acta de ingreso). Si la sesión es la ocurrencia CAP-03 de la faena, regístrala con «Marcar hecha» en el calendario: ahí se acredita la faena.
          </p>
        )}
        {kind === "curso_art16" && (
          <>
            <Checkbox
              label="Es un curso previo acreditado por el organismo administrador (vale 2 años desde su fecha)"
              checked={isPriorRecord}
              onChange={(event) => setIsPriorRecord(event.target.checked)}
            />
            <fieldset className="space-y-1" disabled={operation.pending}>
              <legend className="text-sm font-medium text-[var(--color-text)]">Temas que cubrió esta sesión</legend>
              {ART16_TOPICS.map((topic) => (
                <Checkbox
                  key={topic.id}
                  label={topic.label}
                  checked={topics.includes(topic.id)}
                  onChange={(event) => setTopics((current) => event.target.checked ? [...current, topic.id] : current.filter((id) => id !== topic.id))}
                />
              ))}
              <p className="text-xs text-[var(--color-text-muted)]">{ART16_TOPICS_NOTE}</p>
            </fieldset>
          </>
        )}
        {worksiteId ? (
          <CourseSessionFields
            // Al cambiar de faena se recarga la dotación: la nómina no puede arrastrar personas de otra.
            key={worksiteId}
            idPrefix="course"
            worksiteId={worksiteId}
            draft={draft}
            onChange={setDraft}
            disabled={operation.pending}
            requireCertificate={isPriorRecord}
          />
        ) : (
          <p className="text-xs text-[var(--color-text-muted)]">Elige la faena para ver su dotación y completar la sesión.</p>
        )}
        {problem && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{problem}</p>}
        <OperationMessage operation={operation} />
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={operation.pending}>Cancelar</Button>
        <Button type="button" onClick={submit} loading={operation.pending}>Registrar sesión</Button>
      </DialogFooter>
    </>
  )
}
