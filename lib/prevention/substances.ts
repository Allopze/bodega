/**
 * lib/prevention/substances.ts
 *
 * Reglas puras de «Sustancias y lodos» (RIE-17): clases de peligro SGA, número
 * ONU, estado de la hoja de datos de seguridad (HDS) y vencimiento de la
 * autorización sanitaria de un generador de lodos.
 *
 * Respaldo (skill de prevención, §7.19 y §7.20):
 * - HDS en formato SGA (DS 57/2019) disponible en el puesto y trasladada a la
 *   información de riesgos (art. 15 N°4 DS 44).
 * - Transporte: DS 298/1994 MTT, texto modificado por el DS 40/2022 MTT. El
 *   transportista no recibe la carga sin la HDS del expedidor y deja constancia
 *   en la guía de despacho o la factura (art. 31).
 * - Lodos: DS 4/2009 SEGPRES; vehículo estanco y cerrado (art. 15); antes de
 *   cargar se exige la clase del lodo y la autorización sanitaria vigente, y el
 *   destino debe estar autorizado (art. 16).
 *
 * No hay norma respaldada que fije una antigüedad máxima de la HDS: por eso la
 * plataforma sólo avisa «Sin HDS» y no inventa un «HDS antigua».
 */

import { expiryState, type ExpiryStatus } from "@/lib/expiry"

export const SUBSTANCE_STATUSES = ["vigente", "retirada"] as const
export type SubstanceStatus = (typeof SUBSTANCE_STATUSES)[number]

/** Clases de peligro del Sistema Globalmente Armonizado (DS 57/2019), en el lenguaje de la faena. */
export const HAZARD_CLASS_LABEL = {
  explosivo: "Explosivo",
  inflamable: "Inflamable",
  comburente: "Comburente (oxidante)",
  gas_presion: "Gas a presión",
  corrosivo: "Corrosivo",
  toxico_agudo: "Tóxico agudo",
  irritante: "Irritante o nocivo",
  peligro_salud: "Peligro grave para la salud (cancerígeno, mutágeno o tóxico para la reproducción)",
  sensibilizante_respiratorio: "Sensibilizante respiratorio",
  peligro_aspiracion: "Peligro por aspiración",
  peligro_acuatico: "Peligroso para el medio acuático",
} as const
export type HazardClass = keyof typeof HAZARD_CLASS_LABEL
export const HAZARD_CLASSES = Object.keys(HAZARD_CLASS_LABEL) as HazardClass[]

export function hazardClassLabel(value: string): string {
  return (HAZARD_CLASS_LABEL as Record<string, string>)[value] ?? value
}

/** Sólo las clases conocidas, sin repetir y en el orden del catálogo. */
export function normalizeHazardClasses(values: readonly string[]): HazardClass[] {
  const given = new Set(values)
  return HAZARD_CLASSES.filter((value) => given.has(value))
}

const UN_PATTERN = /^(?:UN)?\s*(\d{4})$/i

/** «un 1993», «1993» o «UN1993» → «UN1993»; vacío → null; otra cosa → undefined (inválido). */
export function normalizeUnNumber(raw: string | null | undefined): string | null | undefined {
  const value = (raw ?? "").trim()
  if (value === "") return null
  const match = UN_PATTERN.exec(value)
  return match ? `UN${match[1]}` : undefined
}

export const UN_NUMBER_HELP = "Cuatro dígitos, por ejemplo UN1993. Figura en la hoja de datos de seguridad."

export type SdsState = "con_hds" | "sin_hds"

export const SDS_STATE_LABEL: Record<SdsState, string> = {
  con_hds: "Con HDS",
  sin_hds: "Sin HDS",
}

/** Hay HDS cuando el archivo está adjunto. La antigüedad no se juzga: ninguna norma respaldada fija un plazo. */
export function sdsState(substance: { sdsPath: string | null | undefined }): SdsState {
  return substance.sdsPath ? "con_hds" : "sin_hds"
}

export const SDS_AGE_NOTICE =
  "La hoja de datos de seguridad (HDS) debe estar en formato SGA (DS 57/2019). La plataforma no marca una HDS como antigua porque ninguna norma respaldada fija un plazo: revisa la fecha de emisión y pide la versión vigente al proveedor."

export const SDS_DELIVERY_BASIS =
  "Art. 31 DS 298/1994 MTT (texto modificado por el DS 40/2022 MTT): el transportista no recibe la carga sin la HDS del expedidor y deja constancia en la guía de despacho o en la factura."

export const SLUDGE_BASIS =
  "DS 4/2009 SEGPRES: el lodo va en vehículo estanco y cerrado (art. 15). Antes de cargar se exige al generador la clase del lodo y su autorización sanitaria vigente; el destino debe estar autorizado (art. 16)."

export const SLUDGE_VACCINATION_NOTICE =
  "No se encontró norma que exija vacunar a quienes transportan lodos: es una buena práctica, previa consulta a la mutualidad."

export const SLUDGE_CLASSES = ["A", "B", "sin_clasificar"] as const
export type SludgeClass = (typeof SLUDGE_CLASSES)[number]
export const SLUDGE_CLASS_LABEL: Record<SludgeClass, string> = {
  A: "Clase A",
  B: "Clase B",
  sin_clasificar: "Sin clasificar",
}

export const SLUDGE_STATUSES = ["vigente", "retirado"] as const
export type SludgeStatus = (typeof SLUDGE_STATUSES)[number]

export const SDS_DOCUMENT_TYPES = ["guia_despacho", "factura"] as const
export type SdsDocumentType = (typeof SDS_DOCUMENT_TYPES)[number]
export const SDS_DOCUMENT_TYPE_LABEL: Record<SdsDocumentType, string> = {
  guia_despacho: "Guía de despacho",
  factura: "Factura",
}

/** Ventana de aviso de la autorización sanitaria. */
export const SLUDGE_AUTHORIZATION_WARNING_DAYS = 30

export type SludgeAuthorizationState = "sin_autorizacion" | ExpiryStatus["state"]

export interface SludgeAuthorizationStatus {
  /** `sin_autorizacion` cuando no hay número ni archivo ni fecha: no se puede cargar. */
  state: SludgeAuthorizationState
  expiry: ExpiryStatus
}

/**
 * Estado de la autorización sanitaria de un generador. Sin número ni vencimiento
 * es «sin autorización»; con vencimiento se mide contra hoy (día civil de Chile).
 */
export function sludgeAuthorizationStatus(
  generator: { authorizationNumber: string | null; authorizationExpiresOn: string | null },
  today: string,
): SludgeAuthorizationStatus {
  const expiry = expiryState(generator.authorizationExpiresOn, today, SLUDGE_AUTHORIZATION_WARNING_DAYS)
  if (!generator.authorizationNumber && !generator.authorizationExpiresOn) return { state: "sin_autorizacion", expiry }
  return { state: expiry.state, expiry }
}

export const SLUDGE_AUTHORIZATION_LABEL: Record<SludgeAuthorizationState, string> = {
  sin_autorizacion: "Sin autorización",
  vigente: "Vigente",
  por_vencer: "Por vencer",
  vencido: "Vencida",
  sin_fecha: "Sin vencimiento",
}

/** Una línea legible para el registro del art. 15: «Diésel · UN1202 · Inflamable; Tóxico agudo · HDS v2». */
export function describeSubstance(item: {
  name: string
  unNumber: string | null
  hazardClasses: readonly string[]
  sdsPath: string | null
  sdsVersion: string | null
}): string {
  const parts = [item.name]
  if (item.unNumber) parts.push(item.unNumber)
  if (item.hazardClasses.length > 0) parts.push(item.hazardClasses.map(hazardClassLabel).join("; "))
  parts.push(item.sdsPath ? `HDS${item.sdsVersion ? ` ${item.sdsVersion}` : ""}` : "sin HDS")
  return parts.join(" · ")
}

/** Elemento del bloque N°4 que se guarda en el registro firmado. */
export interface SubstanceBlockItem {
  id: string
  name: string
  sdsPath: string | null
  sdsIssuedOn: string | null
  sdsVersion: string | null
  hazardClasses: string[]
  unNumber: string | null
}

/** Texto precargado de «Sustancias y hojas de datos entregadas» cuando el puesto tiene sustancias. */
export function substancesNotesDraft(items: readonly SubstanceBlockItem[]): string {
  return items.map((item) => describeSubstance(item)).join("\n")
}

/** Lee las sustancias de un bloque N°4 aunque el registro sea anterior a que se guardaran. */
export function substanceItemsOf(block: unknown): SubstanceBlockItem[] {
  const items = (block as { items?: unknown } | null | undefined)?.items
  return Array.isArray(items) ? (items as SubstanceBlockItem[]) : []
}

/** Ruta de descarga de una HDS o autorización guardada (`storage/substances-evidence/<archivo>`). */
export function substanceEvidenceUrl(path: string | null | undefined): string | null {
  if (!path) return null
  const name = path.split("/").pop()
  return name ? `/api/prevencion/sustancias/evidence/${name}` : null
}
