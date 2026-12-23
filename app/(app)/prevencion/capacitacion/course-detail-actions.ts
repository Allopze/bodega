"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getTrainingCourseDetail, type TrainingCourseDetail } from "@/lib/services/prevention-training-course-detail"

/**
 * La ficha de un curso (datos, sesiones y asistentes) para el panel que se abre
 * desde «Cursos». Sólo lectura: las acciones que escriben están en `./actions`.
 */
export async function getTrainingCourseDetailAction(
  courseId: string,
): Promise<{ ok: true; data: TrainingCourseDetail } | { ok: false; message: string }> {
  const guard = await guardPermission("prevention:training:view")
  if (guard.error) return { ok: false, message: guard.error.message }
  try {
    const detail = await getTrainingCourseDetail(String(courseId ?? ""), {
      userId: guard.session.user.id,
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    if (!detail) return { ok: false, message: "No encontramos ese curso. Puede que se haya quitado del catálogo." }
    return { ok: true, data: detail }
  } catch (error) {
    return actionErrorResult(error, "No se pudo cargar el curso.")
  }
}
