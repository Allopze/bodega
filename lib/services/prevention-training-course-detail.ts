/**
 * lib/services/prevention-training-course-detail.ts
 *
 * Lectura de la ficha de un curso de Capacitación: sus datos, las sesiones que
 * se registraron a su nombre y quiénes asistieron. La alimenta el panel «Cursos»
 * de `/prevencion/capacitacion`. Sólo lee: crear, activar y anular asistencias
 * viven en `prevention-training-catalog.ts` y `prevention-courses.ts`.
 *
 * Una sesión pertenece al curso por su columna `training_catalog_item_id` o, en
 * las anteriores a esa columna, por la ocurrencia del programa anual que
 * acreditó. El alcance por faena se aplica a las sesiones: quien ve el curso no
 * ve las sesiones de faenas fuera de su alcance.
 */
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionCourseAttendees,
  preventionCourseSessions,
  preventionTrainingCatalogItems,
  preventionTrainingOccurrences,
  workers,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import type { CourseAccess } from "@/lib/services/prevention-courses"
import { ATTENDANCE_ANNULLED_NOTE_PREFIX } from "@/lib/services/pdtp-adapters/training-session-accreditation-connector"

/** Cuántas sesiones se traen (las más recientes) y cuántas personas por sesión. */
export const COURSE_DETAIL_SESSION_LIMIT = 20
export const COURSE_DETAIL_ATTENDEE_LIMIT = 100

export type TrainingCourseAttendee = {
  workerId: string
  name: string
  rut: string | null
  /** `false` cuando la asistencia se anuló o nunca se marcó: no aporta. */
  attended: boolean
  evaluationResult: string | null
  /** El motivo, si la asistencia se anuló después de registrarse (`null` = no se anuló). */
  annulmentReason: string | null
}

export type TrainingCourseSession = {
  id: string
  worksiteId: string
  worksiteName: string
  title: string
  kind: string
  startsOn: string
  durationMinutes: number
  facilitatorName: string
  status: string
  attendeeCount: number
  attendees: TrainingCourseAttendee[]
}

export type TrainingCourseDetail = {
  id: string
  code: string
  title: string
  itemType: "course" | "campaign"
  audience: string
  origin: "catalog" | "user"
  isActive: boolean
  catalogVersion: string
  /** Año del programa, leído de la versión del catálogo (`programa-capacitacion-2026-v1`). */
  year: number | null
  sessions: TrainingCourseSession[]
  /** Hay más sesiones que las mostradas. */
  sessionsTruncated: boolean
}

const NOT_FOUND = "Curso no encontrado o fuera de alcance."

function scopeFilter(scope: WorksiteScope, column: Parameters<typeof inArray>[0]) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

/** `programa-capacitacion-2026-v1` → 2026. */
export function yearOfCatalogVersion(catalogVersion: string): number | null {
  const match = /-(\d{4})-v\d+$/.exec(catalogVersion)
  return match ? Number(match[1]) : null
}

export async function getTrainingCourseDetail(courseId: string, access: CourseAccess): Promise<TrainingCourseDetail | null> {
  if (!access.permissions.includes("prevention:training:view")) throw new Error(NOT_FOUND)
  const id = courseId.trim()
  if (!id) return null

  const [item] = await db.select({
    id: preventionTrainingCatalogItems.id,
    code: preventionTrainingCatalogItems.code,
    title: preventionTrainingCatalogItems.title,
    itemType: preventionTrainingCatalogItems.itemType,
    audience: preventionTrainingCatalogItems.audience,
    origin: preventionTrainingCatalogItems.origin,
    isActive: preventionTrainingCatalogItems.isActive,
    catalogVersion: preventionTrainingCatalogItems.catalogVersion,
  }).from(preventionTrainingCatalogItems).where(eq(preventionTrainingCatalogItems.id, id)).limit(1)
  if (!item) return null

  const sessionRows = await db.select({
    id: preventionCourseSessions.id,
    worksiteId: preventionCourseSessions.worksiteId,
    worksiteName: worksites.name,
    title: preventionCourseSessions.title,
    kind: preventionCourseSessions.kind,
    startsOn: preventionCourseSessions.startsOn,
    durationMinutes: preventionCourseSessions.durationMinutes,
    facilitatorName: preventionCourseSessions.facilitatorName,
    status: preventionCourseSessions.status,
  })
    .from(preventionCourseSessions)
    .innerJoin(worksites, eq(preventionCourseSessions.worksiteId, worksites.id))
    .leftJoin(preventionTrainingOccurrences, eq(preventionCourseSessions.trainingOccurrenceId, preventionTrainingOccurrences.id))
    .where(and(
      or(
        eq(preventionCourseSessions.trainingCatalogItemId, id),
        and(isNull(preventionCourseSessions.trainingCatalogItemId), eq(preventionTrainingOccurrences.catalogItemId, id)),
      ),
      ne(preventionCourseSessions.status, "anulada"),
      scopeFilter(access.scope, preventionCourseSessions.worksiteId),
    ))
    .orderBy(desc(preventionCourseSessions.startsOn), desc(preventionCourseSessions.createdAt))
    // Una de más: dice si había otras sin traerlas.
    .limit(COURSE_DETAIL_SESSION_LIMIT + 1)

  const sessionsTruncated = sessionRows.length > COURSE_DETAIL_SESSION_LIMIT
  const visibleSessions = sessionRows.slice(0, COURSE_DETAIL_SESSION_LIMIT)

  const attendeeRows = visibleSessions.length === 0 ? [] : await db.select({
    sessionId: preventionCourseAttendees.sessionId,
    workerId: preventionCourseAttendees.workerId,
    firstName: workers.firstName,
    lastName: workers.lastName,
    rut: workers.rut,
    attended: preventionCourseAttendees.attended,
    evaluationResult: preventionCourseAttendees.evaluationResult,
    evaluationNote: preventionCourseAttendees.evaluationNote,
  })
    .from(preventionCourseAttendees)
    .innerJoin(workers, eq(preventionCourseAttendees.workerId, workers.id))
    .where(inArray(preventionCourseAttendees.sessionId, visibleSessions.map((session) => session.id)))
    .orderBy(asc(workers.lastName), asc(workers.firstName))

  const attendeesBySession = new Map<string, TrainingCourseAttendee[]>()
  for (const row of attendeeRows) {
    const list = attendeesBySession.get(row.sessionId) ?? []
    list.push({
      workerId: row.workerId,
      name: `${row.firstName} ${row.lastName}`.trim(),
      rut: row.rut,
      attended: row.attended,
      evaluationResult: row.evaluationResult,
      annulmentReason: !row.attended && row.evaluationNote?.startsWith(ATTENDANCE_ANNULLED_NOTE_PREFIX)
        ? row.evaluationNote.slice(ATTENDANCE_ANNULLED_NOTE_PREFIX.length)
        : null,
    })
    attendeesBySession.set(row.sessionId, list)
  }

  return {
    id: item.id,
    code: item.code,
    title: item.title,
    itemType: item.itemType === "campaign" ? "campaign" : "course",
    audience: item.audience,
    origin: item.origin === "user" ? "user" : "catalog",
    isActive: item.isActive,
    catalogVersion: item.catalogVersion,
    year: yearOfCatalogVersion(item.catalogVersion),
    sessions: visibleSessions.map((session) => {
      const attendees = attendeesBySession.get(session.id) ?? []
      return {
        ...session,
        attendeeCount: attendees.length,
        attendees: attendees.slice(0, COURSE_DETAIL_ATTENDEE_LIMIT),
      }
    }),
    sessionsTruncated,
  }
}
