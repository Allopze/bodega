"use client"

import * as React from "react"
import { getPdtpInstrumentLinksAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import type { PdtpActivityLinkSummary } from "@/lib/services/pdtp/instrument-links-contract"
import { todayInChile } from "@/lib/utils"
import { listTrainingCoursesAction } from "./actions"
import { describeCourseImputation, type CourseImputation } from "./course-imputation"
import type { CourseListItem } from "./training-view"

/** Páginas que se piden de una vez: un programa anual tiene decenas de cursos, no miles. */
const MAX_PAGES = 10

type LinkLoad =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; links: PdtpActivityLinkSummary[] }
  | { status: "unavailable" }

/**
 * «Curso» (opcional) del formulario de registrar una sesión: a qué curso del
 * año pertenece, y —con curso y faena elegidos— a qué actividades del programa
 * preventivo va a contar. No obliga a nada: sin curso, la sesión se registra
 * como siempre, y un curso sin vincular también (el texto lo dice).
 *
 * Si quien registra no puede consultar el programa preventivo, el aviso se
 * omite: callar es mejor que afirmar «no está vinculado» sin haberlo podido ver.
 */
export function CourseLinkField({ id, year, worksiteId, onDate, value, onChange, disabled }: {
  id: string
  year: number
  /** Faena de la sesión; sin ella no se puede decir a qué actividades cuenta. */
  worksiteId: string
  /** Fecha de la sesión (AAAA-MM-DD) o vacío: entonces se mira hoy. */
  onDate: string
  value: string
  onChange: (courseId: string, course: CourseListItem | null) => void
  disabled?: boolean
}) {
  const [courses, setCourses] = React.useState<CourseListItem[] | null>(null)
  const [coursesError, setCoursesError] = React.useState<string | null>(null)
  const [links, setLinks] = React.useState<LinkLoad>({ status: "idle" })

  // Los cursos activos del año, todas las páginas: es un selector, no una lista.
  React.useEffect(() => {
    let cancelled = false
    setCourses(null)
    setCoursesError(null)
    void (async () => {
      const found: CourseListItem[] = []
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = await listTrainingCoursesAction({ year, page })
        if (cancelled) return
        if (!result.ok) { setCoursesError(result.message ?? "No se pudieron cargar los cursos."); return }
        found.push(...result.data.items.filter((course) => course.isActive))
        if (!result.data.hasMore) break
      }
      if (!cancelled) setCourses(found)
    })().catch(() => { if (!cancelled) setCoursesError("No se pudieron cargar los cursos.") })
    return () => { cancelled = true }
  }, [year])

  // Los vínculos del curso elegido; se piden una vez por curso y se reutilizan al cambiar faena o fecha.
  React.useEffect(() => {
    if (!value) { setLinks({ status: "idle" }); return }
    let cancelled = false
    setLinks({ status: "loading" })
    getPdtpInstrumentLinksAction({ sourceType: "capacitacion_ocurrencia", sourceId: value, eventType: "close" })
      .then((result) => {
        if (cancelled) return
        setLinks(result.ok ? { status: "ready", links: result.data.links } : { status: "unavailable" })
      })
      .catch(() => { if (!cancelled) setLinks({ status: "unavailable" }) })
    return () => { cancelled = true }
  }, [value])

  const options = React.useMemo<ComboboxOption[]>(
    () => (courses ?? []).map((course) => ({ value: course.id, label: course.title, hint: course.code })),
    [courses],
  )

  const imputation: CourseImputation | null = value && worksiteId && links.status === "ready"
    ? describeCourseImputation(links.links, { worksiteId, onDate: onDate || todayInChile() })
    : null

  return (
    <div className="space-y-1.5">
      <Field
        label="Curso"
        htmlFor={id}
        helper="Opcional. Elige un curso del programa para que la sesión cuente en sus actividades."
      >
        <Combobox
          id={id}
          options={options}
          value={value}
          onChange={(next) => onChange(next, courses?.find((course) => course.id === next) ?? null)}
          placeholder={courses === null && !coursesError ? "Cargando cursos…" : "Buscar curso"}
          clearLabel="Sin curso"
          disabled={disabled || courses === null}
        />
      </Field>
      {coursesError && <p role="alert" className="text-xs text-[var(--color-danger-ink)]">{coursesError}</p>}
      {value && links.status === "loading" && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">Comprobando el programa preventivo…</p>
      )}
      {value && !worksiteId && links.status === "ready" && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">Elige la faena para ver a qué actividades del programa preventivo cuenta.</p>
      )}
      {imputation && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">{imputation.text}</p>
      )}
    </div>
  )
}
