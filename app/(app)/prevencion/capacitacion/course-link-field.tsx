"use client"

import * as React from "react"
import { getPdtpInstrumentLinksAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { ImputedActivities, usePdtpFactImputation } from "@/components/prevention/pdtp-fact-imputation"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import type { PdtpActivityLinkSummary } from "@/lib/services/pdtp/instrument-links-contract"
import { todayInChile } from "@/lib/utils"
import { listTrainingCoursesAction } from "./actions"
import { describeCourseImputation } from "./course-imputation"
import type { CourseListItem } from "./training-view"

/** Páginas que se piden de una vez: un programa anual tiene decenas de cursos, no miles. */
const MAX_PAGES = 10

type LinkLoad =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; links: PdtpActivityLinkSummary[] }
  | { status: "unavailable" }

/** Lo que se dice si el curso no cuenta en esta faena y no se pudo ver por qué (quien registra y no ve el programa). */
export const NOT_COUNTED_TEXT = "Este curso no está vinculado al programa preventivo en esta faena."

/**
 * «Curso» (opcional) del formulario de registrar una sesión: a qué curso del
 * año pertenece, y —con curso y faena elegidos— a qué actividades del programa
 * preventivo va a contar. No obliga a nada: sin curso, la sesión se registra
 * como siempre, y un curso sin vincular también (el texto lo dice).
 *
 * A qué actividades cuenta lo responde el motor (`getPdtpFactImputationAction`),
 * con el permiso de ver el programa O el de registrar capacitación: lo ve también
 * quien registra sin acceso al PDTP. Cuando no cuenta en ninguna, el porqué
 * (curso sin vincular, o vinculado a otras faenas o fechas) sólo lo distingue quien
 * puede leer los vínculos; los demás reciben el texto general. Si la consulta falla
 * no se dice nada: callar es mejor que afirmar «no está vinculado» sin haberlo visto.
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
  const sessionDate = onDate || todayInChile()
  const imputation = usePdtpFactImputation({
    instrument: value ? { sourceType: "capacitacion_ocurrencia", sourceId: value, eventType: "close" } : null,
    worksiteId,
    date: onDate || null,
  })
  const countsNowhere = imputation.status === "ready" && imputation.activities.length === 0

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

  // Los vínculos del curso, sólo para explicar POR QUÉ no cuenta cuando no cuenta en ninguna actividad: «sin vincular»
  // y «vinculado a otras faenas o fechas» son dos situaciones distintas. Se pide una vez por curso.
  React.useEffect(() => {
    if (!value || !countsNowhere) { setLinks({ status: "idle" }); return }
    let cancelled = false
    setLinks({ status: "loading" })
    getPdtpInstrumentLinksAction({ sourceType: "capacitacion_ocurrencia", sourceId: value, eventType: "close" })
      .then((result) => {
        if (cancelled) return
        setLinks(result.ok ? { status: "ready", links: result.data.links } : { status: "unavailable" })
      })
      .catch(() => { if (!cancelled) setLinks({ status: "unavailable" }) })
    return () => { cancelled = true }
  }, [value, countsNowhere])

  const options = React.useMemo<ComboboxOption[]>(
    () => (courses ?? []).map((course) => ({ value: course.id, label: course.title, hint: course.code })),
    [courses],
  )

  // Los tres estados de siempre cuando se pueden distinguir: sin vincular, vinculado a otras faenas o fechas, o
  // cuenta aquí. Sin permiso para leer los vínculos, la ausencia de actividades se dice en general. Si los vínculos
  // dijeran que sí cubre pero el motor no encontró actividad (un instrumento que aún no está vigente, por ejemplo),
  // manda el motor: es lo que va a acreditar.
  const explained = links.status === "ready"
    ? describeCourseImputation(links.links, { worksiteId, onDate: sessionDate })
    : null
  const noCountText = !explained || explained.state === "linked" ? NOT_COUNTED_TEXT : explained.text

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
      {value && imputation.status === "loading" && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">Comprobando el programa preventivo…</p>
      )}
      {value && !worksiteId && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">Elige la faena para ver a qué actividades del programa preventivo cuenta.</p>
      )}
      {value && worksiteId && imputation.status === "ready" && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">
          {imputation.activities.length > 0
            ? <ImputedActivities activities={imputation.activities} prefix="Se imputará a" />
            : links.status === "loading" ? "Comprobando el programa preventivo…" : noCountText}
        </p>
      )}
    </div>
  )
}
