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
 */
export async function exportWorkerFolderAction(workerId: string): Promise<ExportActionResult> {
  const guard = await guardPermission("prevention:training:export")
  if (guard.error) return guard.error
  try {
    if (typeof workerId !== "string" || !workerId) return { ok: false, message: "Persona no indicada." }
    const file = await getWorkerPreventiveFile(guard.session, workerId)
    if (!file) return { ok: false, message: "Persona no encontrada o fuera de tu alcance." }

    const sheets = workerFolderSheets(file)
    const buffer = await buildXlsxBuffer({
      filenameBase: "carpeta-preventiva",
      worksheetName: sheets[0]!.worksheetName,
      headers: [],
      rows: [],
      sheets,
    }, { session: guard.session, filters: { workerId } })

    await recordAudit({
      userId: guard.session.user.id,
      userEmail: guard.session.user.email ?? undefined,
      action: "export",
      entityType: "prevention_worker_folder_export",
      entityId: nanoid(),
      newState: { workerId, worksiteId: file.worker.worksiteId },
    })
    const safeName = file.worker.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "persona"
    return { ok: true, data: { base64: Buffer.from(buffer).toString("base64"), filename: `carpeta-preventiva-${safeName}-${todayInChile()}.xlsx` } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo exportar la carpeta. Inténtalo de nuevo.")
  }
}
