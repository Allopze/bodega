"use client"

import * as React from "react"
import Link from "next/link"
import { ProgramaPreventivoSection } from "@/components/prevention/pdtp-links/programa-preventivo-section"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { RowActions } from "@/components/ui/row-actions"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { useOperation } from "@/lib/hooks/use-operation"
import { COURSE_KIND_LABELS, EVALUATION_RESULT_LABELS, formatMinutes, type CourseKind, type EvaluationResult } from "@/lib/prevention/courses"
import type { TrainingCourseAttendee, TrainingCourseDetail, TrainingCourseSession } from "@/lib/services/prevention-training-course-detail"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import { annulCourseAttendeeAction, annulCourseSessionAction } from "./actions"
import { useCourseActiveToggle } from "./course-active"
import { getTrainingCourseDetailAction } from "./course-detail-actions"
import { courseOriginLabel } from "./training-view"

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; detail: TrainingCourseDetail }

/**
 * La ficha de un curso: cómo cuenta en el programa preventivo, qué sesiones se
 * registraron y quiénes asistieron. Se abre con `?curso=<id>`, de modo que el
 * enlace sirve tal cual: el creador de actividades del programa lo usa para
 * mandar a vincular un curso recién creado.
 *
 * «Programa preventivo» va primero: es lo que Prevención viene a resolver aquí.
 * Las sesiones son la lectura de siempre y quedan debajo.
 */
export function CourseSheet({ courseId, canRecord, returnHref, onClose }: {
  courseId: string | null
  canRecord: boolean
  /** «Volver al programa preventivo»: a dónde seguir cuando se vino de armar una actividad. */
  returnHref: string | null
  onClose: () => void
}) {
  const [load, setLoad] = React.useState<Load>({ status: "loading" })
  // Las acciones que escriben revalidan la página (la lista se actualiza sola); la ficha se relee a mano.
  const [reloadKey, setReloadKey] = React.useState(0)
  const reload = React.useCallback(() => setReloadKey((value) => value + 1), [])
  const toggle = useCourseActiveToggle({ onChanged: reload })

  React.useEffect(() => {
    if (!courseId) return
    let cancelled = false
    setLoad((current) => (current.status === "ready" && current.detail.id === courseId ? current : { status: "loading" }))
    getTrainingCourseDetailAction(courseId)
      .then((result) => {
        if (cancelled) return
        setLoad(result.ok ? { status: "ready", detail: result.data } : { status: "error", message: result.message })
      })
      .catch(() => { if (!cancelled) setLoad({ status: "error", message: "No se pudo cargar el curso. Revisa tu conexión e inténtalo de nuevo." }) })
    return () => { cancelled = true }
  }, [courseId, reloadKey])

  const detail = load.status === "ready" ? load.detail : null

  return (
    <Sheet open={courseId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent className="sm:max-w-2xl" aria-describedby="course-sheet-description">
        <SheetHeader>
          <div className="min-w-0">
            {detail && <p className="font-mono text-xs font-semibold tracking-wide text-[var(--color-text-subtle)]">{detail.code}</p>}
            <SheetTitle className="flex flex-wrap items-center gap-2">
              {detail?.title ?? "Curso"}
              {detail && !detail.isActive && <MetaBadge meta={{ label: "Inactivo", variant: "default" }} />}
            </SheetTitle>
            <SheetDescription id="course-sheet-description">
              {detail
                ? [courseOriginLabel(detail.origin), detail.audience, detail.year ? `Programa ${detail.year}` : null].filter(Boolean).join(" · ")
                : "Programa preventivo y sesiones del curso."}
            </SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>

        <SheetBody className="space-y-6">
          {load.status === "loading" && (
            <div className="space-y-3" role="status" aria-live="polite">
              <span className="sr-only">Cargando el curso…</span>
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}
          {load.status === "error" && (
            <div role="alert" className="space-y-2 text-sm">
              <p className="text-[var(--color-danger-ink)]">{load.message}</p>
              <Button type="button" variant="secondary" size="sm" onClick={reload}>Reintentar</Button>
            </div>
          )}
          {detail && (
            <>
              <ProgramaPreventivoSection
                instrument={{ sourceType: "capacitacion_ocurrencia", sourceId: detail.id, eventType: "close" }}
                instrumentLabel={`${detail.code} · ${detail.title}`}
                kindLabel="Curso"
              />
              <CourseSessions detail={detail} canRecord={canRecord} onAnnulled={reload} />
            </>
          )}
        </SheetBody>

        {/* En el teléfono caben dos botones por línea: la acción de volver pasa abajo en vez de salirse. */}
        <SheetFooter className="flex-wrap">
          {/* Los cursos del programa anual no se activan ni se desactivan desde aquí (lo rechaza el servidor). */}
          {detail && canRecord && detail.origin === "user" && (
            <Button
              type="button"
              variant="secondary"
              className="mr-auto"
              loading={toggle.pending}
              onClick={() => toggle.request({ id: detail.id, code: detail.code, title: detail.title, isActive: detail.isActive })}
            >
              {detail.isActive ? "Desactivar curso" : "Activar curso"}
            </Button>
          )}
          <Button type="button" variant={returnHref ? "secondary" : "primary"} onClick={onClose}>Cerrar</Button>
          {returnHref && (
            <Button asChild>
              <Link href={returnHref}>Volver al programa preventivo</Link>
            </Button>
          )}
        </SheetFooter>
        {toggle.dialog}
      </SheetContent>
    </Sheet>
  )
}

/* ── Sesiones y asistentes ────────────────────────────────────────────────── */

type AnnulTarget =
  | { kind: "attendee"; session: TrainingCourseSession; attendee: TrainingCourseAttendee }
  | { kind: "session"; session: TrainingCourseSession }

function CourseSessions({ detail, canRecord, onAnnulled }: {
  detail: TrainingCourseDetail
  canRecord: boolean
  onAnnulled: () => void
}) {
  const [annul, setAnnul] = React.useState<AnnulTarget | null>(null)
  const operation = useOperation()

  function open(target: AnnulTarget) {
    operation.setMessage("")
    setAnnul(target)
  }

  function confirmAnnul(reason: string) {
    if (!annul) return
    operation.run(
      () => annul.kind === "attendee"
        ? annulCourseAttendeeAction({ sessionId: annul.session.id, workerId: annul.attendee.workerId, reason })
        : annulCourseSessionAction({ sessionId: annul.session.id, reason }),
      (result) => {
        setAnnul(null)
        toast.success(result.message ?? (annul.kind === "attendee" ? "Asistencia anulada." : "Sesión anulada."))
        onAnnulled()
      },
    )
  }

  return (
    <section aria-labelledby="course-sessions-title" className="space-y-2">
      <h2 id="course-sessions-title" className="text-sm font-semibold text-[var(--color-text)]">
        Sesiones registradas <span className="font-normal text-[var(--color-text-muted)]">({detail.sessions.length}{detail.sessionsTruncated ? "+" : ""})</span>
      </h2>
      {detail.sessions.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] px-3 py-4 text-sm text-[var(--color-text-muted)]">
          Todavía no hay sesiones de este curso. Se registran con «Registrar sesión», eligiendo este curso, y cada asistencia cuenta en las actividades vinculadas.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)] rounded-[var(--radius-md)] border border-[var(--color-border)]">
          {detail.sessions.map((session) => (
            <li key={session.id}>
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-[var(--color-surface-2)] sm:min-h-0">
                  <span className="min-w-0">
                    <span className="font-medium text-[var(--color-text)]">{formatDate(session.startsOn)}</span>
                    <span className="text-[var(--color-text-muted)]"> · {session.worksiteName}</span>
                  </span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {session.attendeeCount} {session.attendeeCount === 1 ? "persona" : "personas"} · {formatMinutes(session.durationMinutes)}
                    {session.status === "borrador" ? " · Borrador" : ""}
                  </span>
                </summary>
                <div className="space-y-2 border-t border-[var(--color-border)] px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {COURSE_KIND_LABELS[session.kind as CourseKind] ?? session.kind} · Dictó {session.facilitatorName}
                    </p>
                    {canRecord && session.status === "cerrada" && (
                      <RowActions
                        label={`sesión del ${formatDate(session.startsOn)}`}
                        actions={[{ label: "Anular sesión", tone: "danger", onSelect: () => open({ kind: "session", session }) }]}
                      />
                    )}
                  </div>
                  <ul className="divide-y divide-[var(--color-border)]">
                    {session.attendees.map((attendee) => (
                      <li key={attendee.workerId} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="min-w-0 text-sm">
                          <span className="text-[var(--color-text)]">{attendee.name}</span>
                          {attendee.rut && <span className="ml-2 text-xs text-[var(--color-text-muted)]">{attendee.rut}</span>}
                          {attendee.annulmentReason && <span className="block text-xs text-[var(--color-text-muted)]">Motivo: {attendee.annulmentReason}</span>}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {attendee.attended
                            ? attendee.evaluationResult && <span className="text-xs text-[var(--color-text-muted)]">{EVALUATION_RESULT_LABELS[attendee.evaluationResult as EvaluationResult] ?? attendee.evaluationResult}</span>
                            : <MetaBadge meta={{ label: attendee.annulmentReason ? "Anulada" : "Sin asistencia", variant: "outline" }} />}
                          {canRecord && attendee.attended && session.status === "cerrada" && (
                            <RowActions
                              label={`asistente ${attendee.name}`}
                              actions={[{ label: "Anular asistencia", tone: "danger", onSelect: () => open({ kind: "attendee", session, attendee }) }]}
                            />
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {session.attendeeCount > session.attendees.length && (
                    <p className="text-xs text-[var(--color-text-muted)]">Se muestran {session.attendees.length} de {session.attendeeCount} personas.</p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {detail.sessionsTruncated && (
        <p className="text-xs text-[var(--color-text-muted)]">Se muestran las {detail.sessions.length} sesiones más recientes.</p>
      )}
      <ConfirmDialog
        open={annul !== null}
        onOpenChange={(next) => { if (!next) { setAnnul(null); operation.setMessage("") } }}
        title={annul?.kind === "session" ? "Anular sesión" : "Anular asistencia"}
        description={annul
          ? annul.kind === "attendee"
            ? `Se anula la asistencia de ${annul.attendee.name} a la sesión del ${formatDate(annul.session.startsOn)}: deja de aportar a las actividades del programa preventivo vinculadas a este curso. La sesión y el historial se conservan.`
            : `Se anula la sesión del ${formatDate(annul.session.startsOn)} en ${annul.session.worksiteName}: deja de contar y se revoca lo que aportó a las actividades del programa preventivo. El registro y su historial se conservan.`
          : ""}
        variant="destructive"
        confirmLabel={annul?.kind === "session" ? "Anular sesión" : "Anular asistencia"}
        reasonLabel="Motivo"
        reasonPlaceholder="Ej.: la sesión se registró por error en otra faena."
        loading={operation.pending}
        error={operation.messageTone === "error" ? operation.message : undefined}
        onConfirm={confirmAnnul}
      />
    </section>
  )
}
