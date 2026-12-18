import { can, requireAnyPermission } from "@/lib/auth/can"
import { recordAudit } from "@/lib/audit"
import { PrintRenderError, printCredentialFromCookieHeader, renderPrintPageToPdf } from "@/lib/pdf/render-print-page"
import { resolvePdfRenderOrigin } from "@/lib/pdf/render-origin"
import { PRINT_DOCUMENT_SPECS } from "@/lib/pdf/print-specs"
import { loadEquipmentHistoryReport, parseReportView } from "@/lib/services/mantencion/equipment-history-report"
import { encodeContentDisposition } from "@/lib/utils"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Error en JSON `{ error }`, como lo lee `usePdfDownload`: si no, el navegador bajaría el texto como si fuera el PDF. */
function pdfError(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

const SPEC = PRINT_DOCUMENT_SPECS.mantencion_historial
const ID_PATTERN = /^[\w-]{1,64}$/

/**
 * PDF del historial de mantenciones de un equipo: `?vista=completo` (por defecto) o `?vista=resumen`. Exige exportar
 * (`mant:export`) y leer el historial, y que el equipo esté en el alcance de faenas de quien lo pide; los trabajos
 * llegan con el mismo alcance que la ficha. Se imprime al vuelo y no se archiva. Cada descarga queda en la bitácora.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"], "/mantencion/equipos")
  } catch {
    return pdfError("No autorizado", 403)
  }
  if (!can(session, "mant:export")) return pdfError("No autorizado", 403)

  const { id } = await params
  if (!ID_PATTERN.test(id)) return pdfError("No se encontró el equipo.", 404)
  const view = parseReportView(new URL(req.url).searchParams.get("vista"))

  // Valida el alcance y arma el nombre del archivo antes de montar un Chromium.
  const outcome = await loadEquipmentHistoryReport(session, id, view)
  if (!outcome.ok) {
    return outcome.reason === "forbidden" ? pdfError("No autorizado", 403) : pdfError("No se encontró el equipo.", 404)
  }
  const { report } = outcome

  let buffer: Buffer
  try {
    buffer = await renderPrintPageToPdf({
      origin: resolvePdfRenderOrigin(req),
      spec: SPEC,
      entityId: id,
      query: new URLSearchParams({ vista: view }).toString(),
      credential: printCredentialFromCookieHeader(req.headers.get("cookie")),
    })
  } catch (error) {
    if (error instanceof PrintRenderError) return pdfError("No se pudo generar el PDF del historial. Inténtalo de nuevo.", 502)
    throw error
  }

  await recordAudit({
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    action: "export",
    entityType: "mant_equipment",
    entityId: id,
    entityCode: report.equipment.code,
    newState: { export: view === "resumen" ? "historial_mantenciones_pdf_resumen" : "historial_mantenciones_pdf", rowCount: report.totalRows, bytes: buffer.length },
    worksiteId: report.equipment.worksiteId,
  })

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": encodeContentDisposition(`${report.filenameBase}.pdf`, "attachment"),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
