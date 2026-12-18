"use server"

import type { Session } from "next-auth"
import { z } from "zod"
import { requireAnyPermission, requirePermission } from "@/lib/auth/can"
import { recordAudit } from "@/lib/audit"
import { resolveIndicatorPeriod } from "@/lib/indicators/period"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { FORMS_CUTOVER_DATE, FORMS_LAST_COUNTED_DATE } from "@/lib/mantencion/forms-cutover"
import { buildBoardDataWorkbookBase64, chartExportFilename } from "@/lib/reports/chart-data-export"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { WORK_SHEET_COLUMN_FORMATS, WORK_SHEET_HEADERS, workSheetRow } from "@/lib/services/mantencion/maintenance-work-sheet"
import { buildHoyBoardTables } from "@/lib/services/mantencion/panel"
import { formatDate, todayInChile } from "@/lib/utils"
import type { ExportActionResult } from "@/components/ui/export-button"
import { createHoyTracker, hoyFlags, hoyScopeLabels, loadHoyPanelData, resolveHoyScope } from "./hoy-tab"

/**
 * «Exportar Excel» del Panel de mantención (pestaña «Hoy»). El libro se ARMA AQUÍ: el navegador sólo manda el período,
 * la faena y el equipo. Las hojas salen de los mismos cargadores que la pantalla (`loadHoyPanelData`) con el alcance de
 * quien exporta, así que no hay fila que venga del cliente (UI-PAN-43). Si alguna consulta no se puede leer, el libro
 * no sale: un Excel con una hoja que falta en silencio sería peor que ninguno.
 *
 * Hojas: «Resumen» (período, faena y las cifras de la franja), una por cada tabla «Ver datos» que la pantalla muestra
 * con su mismo título, y «Trabajos» (cada trabajo del período). Los reportes de turno sólo salen con
 * `prevention:inspections:view`, igual que en pantalla.
 */

const PANEL_TITLE = "Panel de mantención"
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

const hoyExportSchema = z.object({
  from: z.string().regex(PLAIN_DATE),
  to: z.string().regex(PLAIN_DATE),
  faena: z.string().max(64).nullable().optional(),
  equipo: z.string().max(64).nullable().optional(),
})

export type PanelExportInput = z.input<typeof hoyExportSchema>

/** Tope de filas de la hoja «Trabajos»: sobre eso el período es demasiado ancho para una hoja útil. */
const WORK_SHEET_MAX_ROWS = 20_000

export async function exportPanelBoardAction(input: PanelExportInput): Promise<ExportActionResult> {
  const parsed = hoyExportSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "El tablero no se pudo exportar: sus datos no son válidos." }
  const { from, to } = parsed.data
  const faena = parsed.data.faena || undefined
  const equipo = parsed.data.equipo || undefined

  // Poder leer el Panel y exportar: el mismo gate de la página, y `mant:export` para el libro.
  let session: Session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"])
    await requirePermission("mant:export")
  } catch {
    return { ok: false, message: "Sin permisos" }
  }

  const today = todayInChile()
  // Mismas reglas que la pantalla: un rango al revés, futuro o de más de cinco años no se mide (UI-PAN-38).
  const requested = resolveIndicatorPeriod({ desde: from, hasta: to }, today)
  if (requested.invalid) {
    return { ok: false, message: "El rango de fechas no es válido: el inicio no puede ser posterior al término, ni estar en el futuro, ni abarcar más de cinco años." }
  }

  try {
    const viewer = viewerFromSession(session)
    const scope = await resolveHoyScope(viewer, { desde: from, hasta: to, ...(faena ? { faena } : {}), ...(equipo ? { equipo } : {}) }, today)
    const flags = hoyFlags(session)
    const tracker = createHoyTracker()
    const loaded = await loadHoyPanelData(viewer, scope, flags, tracker)
    if (tracker.degraded.length > 0 || !loaded.work) {
      return { ok: false, message: "No se pudo exportar el tablero: no se pudieron leer algunas cifras. Intenta nuevamente." }
    }

    const labels = hoyScopeLabels(viewer, scope)
    const tables = buildHoyBoardTables(loaded, { periodo: labels.periodo, faena: labels.faena, equipo: labels.equipo })
    const trabajos = loaded.work.rows.filter((row) => row.date >= scope.period.from && row.date <= scope.period.to)
    const rows = trabajos.slice(0, WORK_SHEET_MAX_ROWS)
    const lastForms = formatDate(FORMS_LAST_COUNTED_DATE)
    const cutover = formatDate(FORMS_CUTOVER_DATE)
    const notes = [
      `Fuente: ${loaded.formsInPeriod
        ? loaded.work.includesOrders
          ? `historial de formularios hasta el ${lastForms} (sin filas de prueba), órdenes de trabajo no anuladas que entraron a taller y registros de la plataforma desde el ${cutover}`
          : `historial de formularios hasta el ${lastForms} (sin filas de prueba) y registros de la plataforma desde el ${cutover}; este perfil no ve todas las órdenes de trabajo de su alcance`
        : loaded.work.includesOrders
        ? "órdenes de trabajo no anuladas que entraron a taller y registros de la plataforma"
        : "registros de la plataforma; este perfil no ve todas las órdenes de trabajo de su alcance"}.`,
      "«Sin clasificar» = el trabajo no indica el tipo de acción. Una celda vacía es un dato que el trabajo no trae, no un cero.",
      ...(trabajos.length > rows.length ? [`La hoja se cortó en ${rows.length} de ${trabajos.length} trabajos: acota el período.`] : []),
    ]

    const base64 = await buildBoardDataWorkbookBase64(
      session,
      {
        title: PANEL_TITLE,
        scope: { Período: labels.periodo, Faena: labels.faena, ...(labels.equipo ? { Equipo: labels.equipo } : {}) },
        range: { from: scope.period.from, to: scope.period.to },
        tables: tables.map((table, index) => ({
          permission: "mant:export" as const,
          title: table.title,
          headers: table.headers,
          rows: table.rows,
          // Un equipo elegido que trabaja en otra faena se descartó: el libro lo dice en Metadatos, bajo «Resumen».
          ...(index === 0 && scope.equipmentElsewhereNotice ? { notes: [scope.equipmentElsewhereNotice] } : {}),
        })),
      },
      [{ title: "Trabajos", headers: [...WORK_SHEET_HEADERS], rows: rows.map(workSheetRow), columnFormats: WORK_SHEET_COLUMN_FORMATS, notes }],
    )

    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "export",
      entityType: "board_data_export",
      entityId: nanoid(),
      newState: {
        title: PANEL_TITLE,
        from: scope.period.from,
        to: scope.period.to,
        faena: faena ?? null,
        equipo: equipo ?? null,
        tables: [...tables.map((table) => ({ title: table.title, rowCount: table.rows.length })), { title: "Trabajos", rowCount: rows.length }],
        permissions: ["mant:export", ...(flags.canViewInspections ? ["prevention:inspections:view"] : [])],
      },
    })
    return { ok: true, data: { base64, filename: chartExportFilename(PANEL_TITLE, today) } }
  } catch (error) {
    logger.error("[exportPanelBoardAction]", error)
    return { ok: false, message: "No se pudo exportar el tablero. Intenta nuevamente." }
  }
}
