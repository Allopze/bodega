import { z } from "zod"
import { civilDate } from "./dates"

/**
 * Taxonomía de documentos de flota.
 *
 * Antes la lista vivía sólo en el componente y el servidor aceptaba cualquier
 * string: un POST directo creaba tipos inventados que después no calzaban con
 * ningún filtro ni alerta de vencimiento, y nadie los veía como error.
 */
/*
 * Los valores son las etiquetas que la ficha viene escribiendo desde siempre;
 * son también lo que hay guardado en `fleet_vehicle_documents.document_type`.
 * No se migran a slugs para no dejar el histórico fuera de su propia taxonomía.
 */
export const FLEET_DOCUMENT_TYPES = [
  "SOAP",
  "Revisión técnica",
  "Permiso de circulación",
  "Seguro",
  "Padrón",
  "Certificado de emisiones",
  "Manual del vehículo",
  // Izaje (Tanda 3, CTL-01): certificación del equipo y de sus accesorios, con vencimiento.
  "Certificación de grúa",
  "Certificación de accesorio de izaje",
  "Otro",
] as const

export type FleetDocumentType = (typeof FLEET_DOCUMENT_TYPES)[number]

export const fleetDocumentMetadataSchema = z.object({
  vehicleId: z.string().trim().min(1, "Vehículo requerido"),
  documentType: z.string().trim().min(1, "Tipo de documento requerido")
    .pipe(z.enum(FLEET_DOCUMENT_TYPES, { message: "Tipo de documento no reconocido" })),
  expiresAt: civilDate("Fecha de vencimiento inválida").nullable().optional(),
})

export type FleetDocumentMetadata = z.infer<typeof fleetDocumentMetadataSchema>

/**
 * Tipos documentales que duplican una columna del equipo.
 *
 * La columna es la fuente canónica: es la que edita la ficha y la que alimenta
 * las alertas desde siempre. El documento vigente sólo aporta su vencimiento
 * cuando esa columna está vacía, para no contar dos veces el mismo hecho ni
 * dejar que una póliza subida sin actualizar la ficha mueva la vigencia sola.
 */
export const DOCUMENT_TYPE_CANONICAL_FIELD = {
  "SOAP": "soapExpiresAt",
  "Revisión técnica": "technicalReviewExpiresAt",
  "Permiso de circulación": "circulationPermitExpiresAt",
  "Seguro": "insuranceExpiresAt",
} as const satisfies Partial<Record<FleetDocumentType, string>>

export type CanonicalExpiryField = (typeof DOCUMENT_TYPE_CANONICAL_FIELD)[keyof typeof DOCUMENT_TYPE_CANONICAL_FIELD]

/**
 * Vencimiento vigente de un equipo: las columnas declaradas, más el documento
 * vigente de cada tipo cuya columna no esté declarada.
 */
export function resolveExpiryCandidates(
  declared: Partial<Record<CanonicalExpiryField, string | null>>,
  currentDocuments: Array<{ documentType: string; expiresAt: string | null }>,
): string[] {
  const candidates = Object.values(declared).filter((value): value is string => Boolean(value))
  for (const document of currentDocuments) {
    if (!document.expiresAt) continue
    const field = DOCUMENT_TYPE_CANONICAL_FIELD[document.documentType as keyof typeof DOCUMENT_TYPE_CANONICAL_FIELD]
    if (field && declared[field]) continue
    candidates.push(document.expiresAt)
  }
  return candidates
}

export const CANONICAL_FIELD_LABEL: Record<CanonicalExpiryField, string> = {
  soapExpiresAt: "SOAP",
  technicalReviewExpiresAt: "Revisión técnica",
  circulationPermitExpiresAt: "Permiso de circulación",
  insuranceExpiresAt: "Seguro",
}

/**
 * Tipos documentales vencidos de un equipo, con la misma precedencia que
 * `resolveExpiryCandidates`: la columna declarada manda y el documento vigente
 * sólo aporta cuando esa columna está vacía.
 */
export function expiredDocumentTypes(
  declared: Partial<Record<CanonicalExpiryField, string | null>>,
  currentDocuments: Array<{ documentType: string; expiresAt: string | null }>,
  today: string,
): string[] {
  const out = new Set<string>()
  for (const [field, label] of Object.entries(CANONICAL_FIELD_LABEL) as Array<[CanonicalExpiryField, string]>) {
    const value = declared[field]
    if (value && value < today) out.add(label)
  }
  for (const document of currentDocuments) {
    if (!document.expiresAt || document.expiresAt >= today) continue
    const field = DOCUMENT_TYPE_CANONICAL_FIELD[document.documentType as keyof typeof DOCUMENT_TYPE_CANONICAL_FIELD]
    if (field && declared[field]) continue
    out.add(document.documentType)
  }
  return [...out].sort((a, b) => a.localeCompare(b))
}

/**
 * Vencimiento vigente de cada tipo documental de un equipo, con la misma
 * precedencia que `resolveExpiryCandidates`: la columna declarada manda y el
 * documento vigente sólo aporta cuando esa columna está vacía. Un tipo sin
 * columna canónica («Padrón», «Otro»…) aporta su documento vigente tal cual.
 *
 * Con `horizon`, sólo lo que vence hasta esa fecha (inclusive): es lo que el
 * aviso diario recorre. `source` dice de dónde salió la fecha, para que la
 * ficha pueda aclarar «según documento subido».
 */
export function expiringDocuments(
  declared: Partial<Record<CanonicalExpiryField, string | null>>,
  currentDocuments: Array<{ documentType: string; expiresAt: string | null }>,
  horizon?: string,
): Array<{ documentType: string; expiresAt: string; source: "vehicle" | "document" }> {
  const out = new Map<string, { documentType: string; expiresAt: string; source: "vehicle" | "document" }>()
  for (const [field, label] of Object.entries(CANONICAL_FIELD_LABEL) as Array<[CanonicalExpiryField, string]>) {
    const value = declared[field]
    if (value) out.set(label, { documentType: label, expiresAt: value, source: "vehicle" })
  }
  for (const document of currentDocuments) {
    if (!document.expiresAt) continue
    const field = DOCUMENT_TYPE_CANONICAL_FIELD[document.documentType as keyof typeof DOCUMENT_TYPE_CANONICAL_FIELD]
    if (field && declared[field]) continue
    const previous = out.get(document.documentType)
    // Dos documentos vigentes del mismo tipo no deberían existir (el versionado
    // reemplaza); si pasara, manda el que vence antes.
    if (previous && previous.expiresAt <= document.expiresAt) continue
    out.set(document.documentType, { documentType: document.documentType, expiresAt: document.expiresAt, source: "document" })
  }
  return [...out.values()]
    .filter((entry) => !horizon || entry.expiresAt <= horizon)
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt) || a.documentType.localeCompare(b.documentType))
}

/**
 * Próximo vencimiento de un equipo: la menor de sus fechas vigentes
 * (`resolveExpiryCandidates`), o `null` si no tiene ninguna.
 *
 * Es **el** criterio de vencimiento: lo usan la lista y la ficha de Flota
 * (`lib/services/fleet.ts`) y los conteos de «Requiere atención» del Panel
 * operacional (`lib/operational-control/attention.ts`). Cada cifra del panel
 * enlaza a una lista de Flota y tiene que contar lo mismo que ella, así que no
 * se re-implementa en otro lado.
 */
export function resolveNextExpiryDate(
  declared: Partial<Record<CanonicalExpiryField, string | null>>,
  currentDocuments: Array<{ documentType: string; expiresAt: string | null }>,
): string | null {
  return resolveExpiryCandidates(declared, currentDocuments)
    .sort((a, b) => a.localeCompare(b))[0] ?? null
}
