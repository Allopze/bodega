"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"
import { recordAudit } from "@/lib/audit"
import { guardPermission } from "@/lib/auth/can"
import { nanoid } from "@/lib/id"
import { buildXlsxBuffer } from "@/lib/reports/export"
import { getWorkerPreventiveFile, workerFolderSheets } from "@/lib/services/prevention-worker-folder"
import { todayInChile } from "@/lib/utils"
import type { ExportActionResult } from "@/components/ui/export-button"

/**
 * PER-11: «Exportar carpeta» de la persona, en Excel con una hoja por bloque
 * (art. 72 DS 44: el registro debe estar a disposición del fiscalizador). Cada
 * bloque se incluye sólo si quien exporta tiene el permiso de ese bloque; los
 * demás salen como «Sin acceso». Pide `prevention:training:export`, el permiso
 * de exportación del área de personas.
 *
 * La hoja «Habilitación» lleva datos de salud (tipo, vigencia y estado apto, nunca
 * el diagnóstico) cuando quien exporta tiene `prevention:health:view_restrictions`.
 * Esa salida se audita como `export` en la auditoría de accesos sensibles —no como
 * una consulta de pantalla— y la bitácora general deja dicho si el archivo los
 * incluye.
 */
export async function exportWorkerFolderAction(workerId: string): Promise<ExportActionResult> {
  const guard = await guardPermission("prevention:training:export")
  if (guard.error) return guard.error
  try {
    if (typeof workerId !== "string" || !workerId) return { ok: false, message: "Persona no indicada." }
    const file = await getWorkerPreventiveFile(guard.session, workerId, { healthAuditAction: "export" })
    if (!file) return { ok: false, message: "Persona no encontrada o fuera de tu alcance." }

    const sheets = workerFolderSheets(file)
    const buffer = await buildXlsxBuffer({
      filenameBase: "carpeta-preventiva",
      worksheetName: sheets[0]!.worksheetName,
      headers: [],
      rows: [],
      sheets,
    }, { session: guard.session, filters: { workerId } })

    // «Incluye salud» es lo que quedó escrito en el archivo: con el permiso pero sin registros no hay dato de salud que declarar.
    const healthRecords = file.health?.records.length ?? 0
    const surveillanceControls = file.health?.surveillance.length ?? 0
    const includesHealth = healthRecords + surveillanceControls > 0
    await recordAudit({
      userId: guard.session.user.id,
      userEmail: guard.session.user.email ?? undefined,
      action: "export",
      entityType: "prevention_worker_folder_export",
      entityId: nanoid(),
      worksiteId: file.worker.worksiteId,
      newState: { workerId, worksiteId: file.worker.worksiteId, includesHealth, healthRecords, surveillanceControls },
      reason: includesHealth
        ? "Exportación de la carpeta preventiva; el archivo incluye datos de salud ocupacional (tipo, vigencia y estado apto)"
        : "Exportación de la carpeta preventiva; el archivo no incluye datos de salud",
    })
    const safeName = file.worker.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "persona"
    return { ok: true, data: { base64: Buffer.from(buffer).toString("base64"), filename: `carpeta-preventiva-${safeName}-${todayInChile()}.xlsx` } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo exportar la carpeta. Inténtalo de nuevo.")
  }
}
