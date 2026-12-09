"use server"

import { revalidatePath } from "next/cache"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { recordTrainingOccurrenceStatus } from "@/lib/services/prevention-training-occurrences"
import {
  completeOccurrenceWithCourse,
  createCourseSession,
  listCourseGaps,
  listWorksiteWorkers,
} from "@/lib/services/prevention-courses"
import { COURSE_GAP_STATUSES, COURSE_STATUS_LABELS, formatMinutes } from "@/lib/prevention/courses"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { addExportMetadataSheet } from "@/lib/reports/export-metadata"
import { EXCEL_DATE_FORMAT, excelPlainDate } from "@/lib/reports/excel-dates"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import { todayInChile } from "@/lib/utils"
import type { ExportActionResult } from "@/components/ui/export-button"
import type { Session } from "next-auth"
import type { ActionState } from "@/lib/validation/prevention"

const BASE = "/prevencion/capacitacion"

// Un mapa y no un ternario: con dos ramas, «No aplica» caía en «no hecha» y el
// aviso contradecía lo que la persona acababa de declarar.
const STATUS_MESSAGES: Record<string, string> = {
  completed: "Capacitación marcada como hecha.",
  not_completed: "Capacitación marcada como no hecha.",
  not_applicable: "Capacitación declarada como no aplicable.",
}

/**
 * La única acción del módulo: marcar una ocurrencia como hecha o no hecha.
 *
 * Hasta el 2026-09-19 acá vivían además trece acciones del modelo por persona
 * —alta de cursos, ciclo de versiones, sesiones, asistencia, acuse,
 * convalidación y revocación de competencias, escalamiento de brechas a CAPA—.
 * Se retiraron con ese modelo.
 */
export async function recordTrainingOccurrenceStatusAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:training:record")
  if (guard.error) return guard.error
  try {
    const result = await recordTrainingOccurrenceStatus(input, {
      userId: guard.session.user.id,
      scope: resolveWorksiteScope(guard.session),
      permissions: guard.session.user.permissions,
    })
    revalidatePath(BASE)
    return { ok: true, message: STATUS_MESSAGES[result.status] ?? "Capacitación actualizada." }
  } catch (error) {
    return actionErrorResult(error, "No se pudo actualizar la capacitación.")
  }
}

function courseAccess(session: Session) {
  return {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
}

/**
 * «Marcar hecha» con fecha real, duración, relator, asistentes y resultado en un
 * solo paso (FR-16). Crea la sesión por persona y acredita la ocurrencia por el
 * mismo camino que `recordTrainingOccurrenceStatusAction`.
 */
export async function completeOccurrenceWithCourseAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:training:record")
  if (guard.error) return guard.error
  try {
    await completeOccurrenceWithCourse(input, courseAccess(guard.session))
    revalidatePath(BASE)
    return { ok: true, message: STATUS_MESSAGES.completed }
  } catch (error) {
    return actionErrorResult(error, "No se pudo marcar la capacitación como hecha.")
  }
}

/** Registra un módulo del curso del art. 16, una capacitación de EPP o un curso previo acreditado. */
export async function createCourseSessionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:training:record")
  if (guard.error) return guard.error
  try {
    await createCourseSession(input, courseAccess(guard.session))
    revalidatePath(BASE)
    revalidatePath("/prevencion/trabajador")
    return { ok: true, message: "Sesión registrada con su nómina." }
  } catch (error) {
    return actionErrorResult(error, "No se pudo registrar la sesión.")
  }
}

/** Dotación activa de la faena para el selector de asistentes. */
export async function listWorksiteWorkersAction(worksiteId: string) {
  const guard = await guardPermission("prevention:training:record")
  if (guard.error) return { ok: false as const, message: guard.error.message }
  try {
    const rows = await listWorksiteWorkers(String(worksiteId ?? ""), courseAccess(guard.session))
    return { ok: true as const, workers: rows }
  } catch (error) {
    return { ok: false as const, message: actionErrorResult(error, "No se pudo cargar la dotación.").message ?? "No se pudo cargar la dotación." }
  }
}

const EXPORT_LIMIT = 10_000

/** «Personas sin curso o con curso vencido» en Excel. */
export async function exportCourseGapsAction(filters: { worksiteId?: string; includeExpiring?: boolean }): Promise<ExportActionResult> {
  const guard = await guardPermission("prevention:training:export")
  if (guard.error) return guard.error
  try {
    const worksiteId = typeof filters?.worksiteId === "string" && filters.worksiteId.trim() ? filters.worksiteId.trim() : undefined
    const statuses = filters?.includeExpiring ? [...COURSE_GAP_STATUSES, "por_vencer" as const] : undefined
    const result = await listCourseGaps(courseAccess(guard.session), { worksiteId, statuses })
    const truncated = result.rows.length > EXPORT_LIMIT
    const rows = result.rows.slice(0, EXPORT_LIMIT)

    const ExcelJS = await import("exceljs")
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet("Curso art. 16")
    sheet.columns = [
      { header: "Faena", key: "worksite", width: 28 },
      { header: "Persona", key: "name", width: 32 },
      { header: "RUT", key: "rut", width: 14 },
      { header: "Cargo", key: "position", width: 26 },
      { header: "Estado del curso", key: "status", width: 24 },
      { header: "Horas acumuladas", key: "hours", width: 16 },
      { header: "Completado el", key: "completedOn", width: 16, style: { numFmt: EXCEL_DATE_FORMAT } },
      { header: "Vence el", key: "expiresOn", width: 16, style: { numFmt: EXCEL_DATE_FORMAT } },
    ]
    for (const row of rows) {
      sheet.addRow({
        worksite: row.worksiteName,
        name: row.workerName,
        rut: row.rut ?? "",
        position: row.position ?? "",
        status: COURSE_STATUS_LABELS[row.status],
        hours: formatMinutes(row.totalMinutes),
        completedOn: row.completedOn ? excelPlainDate(row.completedOn) : "",
        expiresOn: row.expiresOn ? excelPlainDate(row.expiresOn) : "",
      })
    }
    sheet.getRow(1).font = { bold: true }
    sheet.views = [{ state: "frozen", ySplit: 1 }]
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } }
    await addExportMetadataSheet(workbook, guard.session, { filters: { worksiteId, includeExpiring: Boolean(filters?.includeExpiring) }, rowCount: rows.length })
    const base64 = await xlsxToBase64(workbook)
    await recordAudit({
      userId: guard.session.user.id,
      userEmail: guard.session.user.email ?? undefined,
      action: "export",
      entityType: "prevention_course_gaps_export",
      entityId: nanoid(),
      newState: { worksiteId: worksiteId ?? null, rowCount: rows.length, truncated },
    })
    return { ok: true, data: { base64, filename: `curso_art16_${todayInChile()}.xlsx`, truncated, rowLimit: EXPORT_LIMIT } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo exportar. Inténtalo de nuevo.")
  }
}
