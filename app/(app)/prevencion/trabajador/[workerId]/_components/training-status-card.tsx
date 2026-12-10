import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Card } from "@/components/ui/card"
import {
  ART16_MIN_MINUTES,
  COURSE_KIND_LABELS,
  COURSE_STATUS_META,
  EPP_MIN_MINUTES,
  EPP_TRAINING_LABELS,
  EVALUATION_RESULT_LABELS,
  VERIFY_WITH_PREVENTION_LABEL,
  formatMinutes,
  type Art16Evaluation,
  type CourseKind,
  type EvaluationResult,
} from "@/lib/prevention/courses"
import { requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getWorkerTrainingStatus } from "@/lib/services/prevention-courses"
import { formatDate } from "@/lib/utils"

export interface TrainingStatusCardProps {
  workerId: string
  worksiteId: string
}

const CERTIFICATE_PREFIX = "storage/course-evidence/"

/** Las fechas del curso pueden faltar (p. ej. un curso sin módulos cerrados): se dicen con palabras, nunca con un guion. */
function dateText(value: string | null): string {
  return value ? formatDate(value) : "fecha no registrada"
}

/** La frase que acompaña al estado: qué falta o hasta cuándo vale. */
export function art16Sentence(course: Art16Evaluation): string {
  switch (course.status) {
    case "vigente":
      return course.isPriorRecord
        ? `Curso previo acreditado el ${dateText(course.completedOn)}; vale hasta el ${dateText(course.expiresOn)}.`
        : `Completado el ${dateText(course.completedOn)}; vale hasta el ${dateText(course.expiresOn)}.`
    case "por_vencer":
      return `Vence el ${dateText(course.expiresOn)}: programa la renovación.`
    case "vencido":
      return `Venció el ${dateText(course.expiresOn)}: la persona debe repetir el curso.`
    case "en_curso": {
      const progress = `Lleva ${formatMinutes(course.totalMinutes)} de ${formatMinutes(ART16_MIN_MINUTES)}; faltan ${formatMinutes(course.missingMinutes)}`
      // Sin plazo (ciclo anterior a la regla de 3 meses) no se inventa una fecha.
      return course.windowEndsOn
        ? `${progress} y los módulos deben cerrarse antes del ${formatDate(course.windowEndsOn)}.`
        : `${progress}. El plazo de 3 meses no se aplicó a este ciclo.`
    }
    case "no_completado_a_tiempo":
      return `Pasaron los 3 meses sin completar las 8 horas (llevaba ${formatMinutes(course.totalMinutes)}): hay que empezar el curso de nuevo.`
    default:
      return "No hay sesiones del curso de 8 horas registradas para esta persona."
  }
}

/**
 * Ficha preventiva de la persona: curso del art. 16 DS 44 (8 h, 2 años), la
 * última capacitación de EPP del art. 13 (1 h, refuerzo anual) y sus sesiones
 * recientes. La ficha ya exige `prevention:training:view`; el servicio vuelve a
 * comprobar permiso y alcance por faena.
 */
export async function TrainingStatusCard({ workerId }: TrainingStatusCardProps) {
  const session = await requireAuth()
  const status = await getWorkerTrainingStatus(workerId, {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions ?? [],
  })
  if (!status) return null

  const { art16, epp, recent } = status
  const canRecord = (session.user.permissions ?? []).includes("prevention:training:record")
  return (
    <Card variant="floating" as="section" aria-labelledby="worker-training-title" className="mb-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="worker-training-title" className="text-base font-semibold text-[var(--color-text)]">Capacitación</h2>
        {canRecord && (
          <Link href="/prevencion/capacitacion" className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
            Registrar una sesión
          </Link>
        )}
      </div>

      <dl className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <dt className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--color-text)]">
            Curso de prevención (art. 16)
            <MetaBadge meta={COURSE_STATUS_META[art16.status]} />
            {art16.verifyWindow && <MetaBadge meta={{ label: VERIFY_WITH_PREVENTION_LABEL, variant: "warning" }} />}
          </dt>
          <dd className="mt-1 text-xs text-[var(--color-text-muted)]">{art16Sentence(art16)}</dd>
        </div>
        <div>
          <dt className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--color-text)]">
            Capacitación de EPP (art. 13)
            <MetaBadge meta={{ label: EPP_TRAINING_LABELS[epp.status], variant: epp.status === "vigente" ? "success" : epp.status === "refuerzo_pendiente" ? "warning" : "neutral" }} />
          </dt>
          <dd className="mt-1 text-xs text-[var(--color-text-muted)]">
            {epp.lastOn
              ? `Última el ${formatDate(epp.lastOn)}; el refuerzo anual toca el ${dateText(epp.refreshDueOn)}.`
              : `Sin una capacitación de EPP de al menos ${formatMinutes(EPP_MIN_MINUTES)} registrada.`}
          </dd>
          <dd className="mt-1 text-xs text-[var(--color-text-muted)]">
            Una sesión de EPP de {formatMinutes(EPP_MIN_MINUTES)} o más a la que asistió la persona cuenta para la actividad N°63 del programa preventivo, una vez por año, aunque también conste la casilla del acta de ingreso.
          </dd>
        </div>
      </dl>

      <div className="mt-4">
        <h3 className="text-sm font-medium text-[var(--color-text)]">Sesiones recientes</h3>
        {recent.length === 0 ? (
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">Todavía no hay sesiones con esta persona en la nómina.</p>
        ) : (
          <ul className="mt-1 divide-y divide-[var(--color-border)]">
            {recent.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 text-xs">
                <span className="min-w-0">
                  <span className="font-medium text-[var(--color-text)]">{item.title}</span>
                  <span className="ml-2 text-[var(--color-text-muted)]">{COURSE_KIND_LABELS[item.kind as CourseKind] ?? item.kind}</span>
                </span>
                <span className="text-[var(--color-text-muted)]">
                  {formatDate(item.startsOn)} · {formatMinutes(item.minutes ?? item.durationMinutes)}
                  {!item.attended && " · no asistió"}
                  {item.evaluationResult && ` · ${EVALUATION_RESULT_LABELS[item.evaluationResult as EvaluationResult] ?? item.evaluationResult}`}
                  {item.certificatePath?.startsWith(CERTIFICATE_PREFIX) && (
                    <>
                      {" · "}
                      <a href={`/api/prevencion/cursos/${item.certificatePath.slice(CERTIFICATE_PREFIX.length)}`} className="font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline" target="_blank" rel="noreferrer">Certificado</a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
