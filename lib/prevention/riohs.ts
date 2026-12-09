/**
 * Reglamento Interno de Higiene y Seguridad (RIOHS).
 *
 * DS 44/2024 título III párrafo 5, arts. 56 a 61. El art. 58 fija el contenido
 * mínimo y es una lista cerrada: un reglamento al que le falta cualquiera de
 * estos capítulos no cumple, por bien redactado que esté el resto.
 *
 * No lleva tablas propias. El RIOHS es un documento versionado con distribución
 * nominativa, y la biblioteca documental (`sstDocuments` + `sstDocumentVersions`
 * + `sstDocumentDistributionTargets`) ya hace exactamente eso. Lo único que
 * agrega este archivo es la estructura exigida y cómo medir qué falta; el
 * estado se guarda en `sstDocuments.extraMetadata`.
 */

import {
  assessDocumentSections,
  DOCUMENT_PAGE_REF_MAX,
  RIOHS_DOCUMENT_TYPE_CODE,
  RIOHS_SECTIONS,
  sanitizeSectionPages,
  type DocumentSection,
} from "./document-sections"

// El catálogo y el motor genérico viven en `document-sections.ts` (GOB-26: el
// PTS usa el mismo mecanismo). Se reexportan aquí para no romper a quien ya
// importa el RIOHS desde este archivo.
export { assessDocumentSections, RIOHS_DOCUMENT_TYPE_CODE, RIOHS_SECTIONS }
export type RiohsSection = DocumentSection

export const RIOHS_SECTION_IDS = RIOHS_SECTIONS.map((section) => section.id)

/** Estado que se guarda en `sstDocuments.extraMetadata`. */
export interface RiohsMetadata {
  riohsSections?: string[]
  /** Página o capítulo del archivo donde está cada ítem (id de sección a texto corto). */
  riohsSectionPages?: Record<string, string>
  sentToDtOn?: string | null
  sentToSeremiOn?: string | null
}

export interface RiohsCompleteness {
  checked: string[]
  missing: RiohsSection[]
  percent: number
  complete: boolean
  /** Obligatorios declarados y total de obligatorios, para «N de M». */
  declaredCount: number
  mandatoryCount: number
}

export const RIOHS_PAGE_REF_MAX = DOCUMENT_PAGE_REF_MAX

/** Limpia las referencias de página: sólo ids conocidos, texto corto, sin vacíos. */
export function sanitizeRiohsPages(pages: Record<string, string> | null | undefined): Record<string, string> {
  return sanitizeSectionPages(RIOHS_SECTIONS, pages)
}

/**
 * Qué capítulos del art. 58 están declarados y cuáles faltan.
 *
 * Se ignoran los ids desconocidos: si mañana se retira un capítulo del
 * catálogo, un reglamento viejo no debe quedar con un porcentaje inflado por
 * marcas que ya no corresponden a nada.
 */
export function assessRiohsCompleteness(checked: readonly string[] | null | undefined): RiohsCompleteness {
  const valid = new Set((checked ?? []).filter((id) => RIOHS_SECTION_IDS.includes(id)))
  const mandatory = RIOHS_SECTIONS.filter((section) => section.mandatory)
  const missing = mandatory.filter((section) => !valid.has(section.id))
  return {
    checked: RIOHS_SECTION_IDS.filter((id) => valid.has(id)),
    missing,
    percent: mandatory.length === 0 ? 100 : Math.round(((mandatory.length - missing.length) / mandatory.length) * 100),
    complete: missing.length === 0,
    declaredCount: mandatory.length - missing.length,
    mandatoryCount: mandatory.length,
  }
}

export const RIOHS_DOCUMENT_CATEGORY_SLUG = "legal_normativa"
