import type { PdtpActivityLinkSummary } from "@/lib/services/pdtp/instrument-links-contract"

/**
 * A qué actividades del programa preventivo cuenta una sesión de un curso.
 *
 * Lo decide el servidor al registrar (motor de acreditación); esto es sólo la
 * lectura anticipada que se le muestra a quien está llenando el formulario, con
 * las mismas tres condiciones que usa el motor: el vínculo cubre la faena (o es
 * de todas), está vigente en la fecha del hecho y pertenece al curso elegido.
 */

type LinkLike = Pick<PdtpActivityLinkSummary,
  "linkId" | "activityId" | "activityN" | "activityTitle" | "programId" | "programYear" | "worksiteId" | "validFrom" | "validUntil">

/** `validUntil` es exclusivo: el día en que se cierra un vínculo ya no cubre. */
export function linkIsInForce(link: Pick<LinkLike, "validFrom" | "validUntil">, onDate: string): boolean {
  return link.validFrom <= onDate && (link.validUntil === null || onDate < link.validUntil)
}

export function linkCoversWorksite(link: Pick<LinkLike, "worksiteId">, worksiteId: string): boolean {
  return link.worksiteId === null || link.worksiteId === worksiteId
}

export type CourseImputation = {
  /** `unlinked`: el curso no tiene vínculos; `not_covered`: los tiene, pero ninguno aplica a esta faena y fecha. */
  state: "linked" | "not_covered" | "unlinked"
  /** Actividades distintas a las que cuenta la sesión, en el orden del programa. */
  activities: Array<{ activityId: string; n: number; title: string; programYear: number }>
  text: string
}

const MAX_LISTED = 3

export const UNLINKED_COURSE_TEXT = "Este curso todavía no está vinculado al programa preventivo."

export function describeCourseImputation(
  links: readonly LinkLike[],
  { worksiteId, onDate }: { worksiteId: string; onDate: string },
): CourseImputation {
  if (links.length === 0) return { state: "unlinked", activities: [], text: UNLINKED_COURSE_TEXT }

  const byActivity = new Map<string, CourseImputation["activities"][number]>()
  for (const link of links) {
    if (!linkCoversWorksite(link, worksiteId) || !linkIsInForce(link, onDate)) continue
    if (!byActivity.has(link.activityId)) {
      byActivity.set(link.activityId, { activityId: link.activityId, n: link.activityN, title: link.activityTitle, programYear: link.programYear })
    }
  }
  const activities = [...byActivity.values()].sort((a, b) => a.programYear - b.programYear || a.n - b.n)
  if (activities.length === 0) {
    return {
      state: "not_covered",
      activities,
      text: "Ninguna de las actividades vinculadas a este curso cubre esta faena en la fecha de la sesión.",
    }
  }

  // El número se repite entre programas de años distintos: el año desambigua.
  const severalYears = new Set(activities.map((activity) => activity.programYear)).size > 1
  const labels = activities.map((activity) => `N° ${activity.n} ${activity.title}${severalYears ? ` (${activity.programYear})` : ""}`)
  const shown = labels.slice(0, MAX_LISTED).join("; ")
  const rest = labels.length - MAX_LISTED
  return {
    state: "linked",
    activities,
    text: `Se imputará a: ${shown}${rest > 0 ? ` y ${rest} más` : ""}.`,
  }
}
