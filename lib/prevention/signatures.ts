/**
 * Firmas de Prevención (plan normativo, Tanda 1): reglas puras y etiquetas.
 *
 * Una firma es una fila de `prevention_signatures` por firmante y documento.
 * Tres maneras de dejarla:
 * - **pantalla:** la persona firma con el dedo o el mouse en el equipo de quien
 *   registra; queda la imagen PNG y su huella.
 * - **papel:** se firma un impreso y se sube el escaneo o la foto.
 * - **no pudo firmar:** queda el motivo y el registro sigue pendiente de firma.
 *
 * Es prueba de presencia, no firma electrónica avanzada: así se rotula en la
 * pantalla y en los impresos, y el papel firmado queda como respaldo.
 */
import { z } from "zod"
import type { Permission } from "@/modules/permissions"

export const SIGNATURE_METHODS = ["pantalla", "papel", "no_pudo_firmar"] as const
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number]

export const SIGNATURE_METHOD_LABELS: Record<SignatureMethod, string> = {
  pantalla: "Firma en pantalla",
  papel: "Firma en papel (escaneo)",
  no_pudo_firmar: "No pudo firmar",
}

export const SIGNATURE_ROLES = [
  "trabajador", "informante", "supervisor", "prevencionista", "representante_legal", "receptor", "asistente", "relator", "experto",
] as const
export type SignatureRole = (typeof SIGNATURE_ROLES)[number]

export const SIGNATURE_ROLE_LABELS: Record<SignatureRole, string> = {
  trabajador: "Persona trabajadora",
  informante: "Quien informa",
  supervisor: "Supervisor",
  prevencionista: "Prevencionista",
  representante_legal: "Representante legal",
  receptor: "Quien recibe",
  asistente: "Asistente",
  relator: "Relator o facilitador",
  experto: "Experto en prevención",
}

/**
 * Qué documentos se firman. No tiene CHECK en la base a propósito: cada tanda
 * suma uno (Tanda 1: información de riesgos, curso, acuse del RIOHS; Tanda 2:
 * entrega de EPP, actas del CPHS, consentimiento de alcohol; Tanda 3:
 * liberación de equipos, cierre de inspección). Se valida aquí.
 */
export const SIGNATURE_SUBJECT_TYPES = [
  "risk_information",
  "course_attendance",
  "riohs_receipt",
  "sst_evaluation",
  "epp_delivery",
  "committee_delivery",
  "committee_minutes",
  "alcohol_consent",
  "inspection_close",
  "equipment_release",
] as const
export type SignatureSubjectType = (typeof SIGNATURE_SUBJECT_TYPES)[number]

/**
 * Quién puede subir una firma (`POST /api/prevencion/firmas`): basta con poder
 * registrar alguno de los documentos que se firman. Cada tanda que suma un
 * documento firmado suma aquí su permiso de registro.
 */
export const SIGNATURE_CAPTURE_PERMISSIONS = [
  "prevention:risk_information:record",
  "sst:create",
  "sst:close",
  "prevention:training:record",
  "prevention:docs:distribute",
  "prevention:docs:ack",
  // Tanda 2: consentimiento del control de alcohol, actas y entregas al CPHS, entrega de EPP.
  "prevention:alcotest:register",
  "prevention:cphs:manage",
  "deliveries:create",
  // Tanda 3: cierre de inspección y liberación del «No operar» de un equipo.
  "prevention:inspections:execute",
  "prevention:inspections:review",
] as const

/**
 * Quién puede abrir la imagen de una firma, según lo que se firmó (además, la
 * firma debe ser de una faena de su alcance). Por documento y no una lista
 * común: el consentimiento del control de alcohol no lo ve quien sólo ve
 * evaluaciones SST.
 */
export const SIGNATURE_VIEW_PERMISSIONS_BY_SUBJECT: Record<SignatureSubjectType, readonly Permission[]> = {
  risk_information:   ["prevention:risk_information:view", "sst:view"],
  course_attendance:  ["prevention:training:view"],
  riohs_receipt:      ["prevention:docs:view"],
  sst_evaluation:     ["sst:view", "prevention:risk_information:view"],
  epp_delivery:       ["deliveries:view", "prevention:epp:view"],
  committee_delivery: ["prevention:cphs:view"],
  committee_minutes:  ["prevention:cphs:view"],
  alcohol_consent:    ["prevention:alcotest:view"],
  inspection_close:   ["prevention:inspections:view"],
  equipment_release:  ["prevention:inspections:view"],
}

/** Todos los permisos que abren alguna firma: la primera puerta de la ruta. */
export const SIGNATURE_VIEW_PERMISSIONS: readonly Permission[] = [...new Set(Object.values(SIGNATURE_VIEW_PERMISSIONS_BY_SUBJECT).flat())]

export function canViewSignatureSubject(permissions: readonly string[], subjectType: string): boolean {
  const allowed = SIGNATURE_VIEW_PERMISSIONS_BY_SUBJECT[subjectType as SignatureSubjectType]
  return Boolean(allowed?.some((permission) => permissions.includes(permission)))
}

export const SIGNATURE_PRESENCE_NOTICE =
  "La firma en pantalla deja constancia de que la persona estuvo presente y firmó en este equipo. No es firma electrónica avanzada: si se necesita valor probatorio mayor, firma el impreso y súbelo como respaldo."

export const MIN_UNABLE_REASON_LENGTH = 5

/** Largo mínimo del nombre de quien firma: bajo esto la firma no está completa (lo pide el servidor y lo mide el captador). */
export const MIN_SIGNER_NAME_LENGTH = 3

const STORAGE_PATH = /^storage\/signature-evidence\/[A-Za-z0-9_-]+\.(png|jpe?g|pdf|webp)$/
const SHA256 = /^[0-9a-f]{64}$/

/** Lo que manda el formulario por una firma, ya sin decidir quién ni sobre qué. */
export const signatureCaptureSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("pantalla"),
    signerName: z.string().trim().min(MIN_SIGNER_NAME_LENGTH, "Escribe el nombre de quien firma."),
    imagePath: z.string().regex(STORAGE_PATH, "La firma no quedó guardada. Vuelve a firmar."),
    imageSha256: z.string().regex(SHA256, "La firma no quedó guardada. Vuelve a firmar."),
  }),
  z.object({
    method: z.literal("papel"),
    signerName: z.string().trim().min(MIN_SIGNER_NAME_LENGTH, "Escribe el nombre de quien firma."),
    paperEvidencePath: z.string().regex(STORAGE_PATH, "Sube el escaneo o la foto del impreso firmado."),
  }),
  z.object({
    method: z.literal("no_pudo_firmar"),
    signerName: z.string().trim().min(MIN_SIGNER_NAME_LENGTH, "Escribe el nombre de quien debía firmar."),
    unableReason: z.string().trim().min(MIN_UNABLE_REASON_LENGTH, "Explica por qué no pudo firmar."),
  }),
])
export type SignatureCaptureInput = z.infer<typeof signatureCaptureSchema>

/**
 * Lee una firma de un `FormData` con el prefijo que usó `SignatureCapture`
 * (`<prefijo>.method`, `<prefijo>.signerName`, ...). Devuelve `null` si el
 * formulario no trae firma para ese prefijo.
 */
export function readSignatureFromForm(formData: FormData, prefix: string): ReturnType<typeof signatureCaptureSchema.safeParse> | null {
  const method = formData.get(`${prefix}.method`)
  if (typeof method !== "string" || method === "") return null
  const field = (key: string) => {
    const value = formData.get(`${prefix}.${key}`)
    return typeof value === "string" ? value : undefined
  }
  return signatureCaptureSchema.safeParse({
    method,
    signerName: field("signerName"),
    imagePath: field("imagePath"),
    imageSha256: field("imageSha256"),
    paperEvidencePath: field("paperEvidencePath"),
    unableReason: field("unableReason"),
  })
}

/** Una firma «cuenta» si quedó en pantalla o en papel y no está anulada. «No pudo firmar» deja el documento pendiente. */
export function isEffectiveSignature(signature: { method: string; voidedAt: string | null }): boolean {
  return signature.voidedAt === null && (signature.method === "pantalla" || signature.method === "papel")
}

/** ¿Están todas las firmas pedidas? `required` son roles; cada uno necesita una firma efectiva. */
export function missingSignatureRoles(
  required: readonly SignatureRole[],
  signatures: ReadonlyArray<{ role: string; method: string; voidedAt: string | null }>,
): SignatureRole[] {
  return required.filter((role) => !signatures.some((signature) => signature.role === role && isEffectiveSignature(signature)))
}
