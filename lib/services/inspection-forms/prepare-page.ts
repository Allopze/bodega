import { analyzeReporteEquiposPage } from "./read-reporte-equipos"
import { prepareHeader, type PreparedHeader } from "./header-fields"
import { prepareDetail, type PreparedDetail } from "./detail-fields"

export interface PreparedPageCrops {
  /** `null` si no se pidió. */
  header: PreparedHeader | null
  detail: PreparedDetail | null
}

/**
 * Los recortes que lee el modelo en segundo plano (`paper-header-reads.ts`):
 * el mosaico del encabezado y el del detalle, con la tabla ubicada una sola vez.
 * `null` si no se reconoce la tabla: sin ella no hay nada que ubicar.
 */
export async function preparePageCrops(image: Buffer, parts: { header: boolean; detail: boolean }): Promise<PreparedPageCrops | null> {
  const analysis = await analyzeReporteEquiposPage(image)
  if (!analysis) return null
  return {
    header: parts.header ? await prepareHeader(image, analysis) : null,
    detail: parts.detail ? await prepareDetail(image, analysis) : null,
  }
}
