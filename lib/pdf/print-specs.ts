/**
 * Cómo se imprime cada documento que también se archiva. La ruta de descarga y
 * el archivado leen la misma especificación, así que el PDF que queda en
 * Cloudreve es el mismo que baja el usuario. La copia del acta SST en
 * Documentación antes salía sin márgenes ni pie numerado porque repetía el
 * render a mano.
 *
 * Módulo puro: sin navegador ni `next/*`.
 */
import { a4PdfOptions, type PdfMargin } from "./page-options"

export type PrintDocumentId = "entrega" | "inspeccion" | "sst" | "re20" | "mantencion" | "mantencion_ot" | "mantencion_informe" | "mantencion_historial"

export interface PrintDocumentSpec {
  id: PrintDocumentId
  /** Ruta de la página de impresión del documento. */
  path: (entityId: string) => string
  waitUntil: "domcontentloaded" | "networkidle"
  /** Espera (acotada) a que carguen las imágenes servidas por HTTP. */
  waitForImages: boolean
  margin?: PdfMargin
}

/**
 * Atributo que la página de impresión pone cuando renderizó el documento. El
 * archivado exige verlo: una redirección al login o un 404 también responden
 * HTML, y sin esta marca se habrían guardado como si fueran el documento.
 */
export const PRINT_READY_ATTRIBUTE = "data-print-ready"

export const PRINT_DOCUMENT_SPECS: Record<PrintDocumentId, PrintDocumentSpec> = {
  entrega: {
    id: "entrega",
    path: (id) => `/entregas/${encodeURIComponent(id)}/print`,
    waitUntil: "domcontentloaded",
    waitForImages: false,
    // El comprobante tiene su propia caja (más angosta): debe coincidir con el
    // @page de delivery-print-styles.ts.
    margin: { top: "12mm", right: "14mm", bottom: "20mm", left: "14mm" },
  },
  inspeccion: {
    id: "inspeccion",
    path: (id) => `/prevencion/inspecciones/${encodeURIComponent(id)}/print`,
    waitUntil: "domcontentloaded",
    // El acta puede traer miniaturas de evidencia servidas por HTTP: con
    // `domcontentloaded` a secas el PDF sale antes de que carguen.
    waitForImages: true,
  },
  sst: {
    id: "sst",
    path: (id) => `/sst/${encodeURIComponent(id)}/print`,
    waitUntil: "domcontentloaded",
    waitForImages: false,
  },
  re20: {
    id: "re20",
    path: (id) => `/prevencion/incidentes/${encodeURIComponent(id)}/re20/print`,
    waitUntil: "domcontentloaded",
    waitForImages: false,
  },
  mantencion: {
    id: "mantencion",
    path: (id) => `/mantencion/registros/${encodeURIComponent(id)}/print`,
    waitUntil: "domcontentloaded",
    // El PDF lleva las fotos con su sello: sin esperarlas saldría con cuadros vacíos.
    waitForImages: true,
  },
  /**
   * Orden de trabajo del taller. A diferencia de `mantencion`, NO se archiva: la
   * OT cambia (ingreso, salida, recepciones), así que la ruta de descarga la
   * imprime al vuelo cada vez. El talonario no lleva fotos.
   */
  mantencion_ot: {
    id: "mantencion_ot",
    path: (id) => `/mantencion/ot/${encodeURIComponent(id)}/print`,
    waitUntil: "domcontentloaded",
    waitForImages: false,
  },
  /** Informe del Panel de mantención (Trinorma): sin entidad; faena, equipo y período viajan en la query. No se archiva. */
  mantencion_informe: {
    id: "mantencion_informe",
    path: () => "/mantencion/informe",
    waitUntil: "domcontentloaded",
    waitForImages: false,
  },
  /** Historial de mantenciones de un equipo (completo o resumen, en `?vista=`). Cambia con cada trabajo: no se archiva. */
  mantencion_historial: {
    id: "mantencion_historial",
    path: (id) => `/mantencion/equipos/${encodeURIComponent(id)}/historial/print`,
    waitUntil: "domcontentloaded",
    waitForImages: false,
  },
}

export function printPdfOptions(spec: PrintDocumentSpec) {
  return a4PdfOptions(spec.margin)
}
