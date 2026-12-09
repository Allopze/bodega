/**
 * lib/services/prevention-signatures.ts
 *
 * Firmas de Prevención (plan normativo, Tanda 1). Guarda una firma por
 * firmante y documento en `prevention_signatures`; las reglas puras y las
 * etiquetas viven en `lib/prevention/signatures.ts`.
 *
 * Este servicio NO decide quién puede firmar qué: lo llama el servicio dueño
 * del documento (información de riesgos, curso, acuse del RIOHS…) dentro de
 * su propia transacción, después de verificar sus permisos y su alcance. Aquí
 * sólo se valida que la firma sea coherente y que la imagen o el escaneo sean
 * archivos subidos a la plataforma por quien registra.
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { preventionEvidenceUploads, preventionSignatures, type PreventionSignature } from "@/db/schema"
import { nanoid } from "@/lib/id"
import {
  SIGNATURE_SUBJECT_TYPES,
  signatureCaptureSchema,
  type SignatureCaptureInput,
  type SignatureRole,
  type SignatureSubjectType,
} from "@/lib/prevention/signatures"
import { clipUserAgent, readSignatureClientTrace, truncateClientIp } from "@/lib/prevention/signature-client"
import { claimPreventionEvidenceUpload } from "@/lib/services/prevention-evidence-upload"

export class PreventionSignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PreventionSignatureError"
  }
}

type Client = typeof db | Tx

export type CaptureSignatureInput = {
  subjectType: SignatureSubjectType
  subjectId: string
  role: SignatureRole
  signature: SignatureCaptureInput
  /** Persona del padrón que firma (trabajador), si corresponde. */
  signerWorkerId?: string | null
  /** Usuario de la plataforma que firma (informante, relator), si corresponde. */
  signerUserId?: string | null
  /** Faena del documento. Sin faena (documento de toda la empresa) el archivo no se liga a ninguna. */
  worksiteId: string | null
  /** Quien opera el equipo donde se firma. */
  capturedByUserId: string
  /** Hora de la firma; por defecto, ahora. */
  signedAt?: string
  /**
   * Rastro del dispositivo. Opcionales y compatibles: sin ellos se toman de
   * los headers de la petición en curso (IP truncada, agente a 200 caracteres).
   */
  clientIp?: string | null
  userAgent?: string | null
}

/** Verifica que el archivo exista, sea del dominio de firmas, lo haya subido quien registra y (si se pide) tenga esa huella. */
async function assertSignatureUpload(client: Client, input: { path: string; userId: string; worksiteId: string | null; sha256?: string; screen?: boolean }) {
  if (input.worksiteId) {
    await claimPreventionEvidenceUpload(client, { path: input.path, domain: "signature", worksiteId: input.worksiteId, userId: input.userId })
  }
  const [row] = await client.select().from(preventionEvidenceUploads).where(eq(preventionEvidenceUploads.path, input.path)).limit(1)
  if (!row || row.domain !== "signature") throw new PreventionSignatureError("La firma debe ser un archivo subido desde este formulario.")
  // Una firma en pantalla es la imagen que dejó el lienzo del propio equipo: sólo
  // quien la subió puede registrarla y no puede reusar la de otro (el escaneo en
  // papel sí se comparte: una nómina lleva varias firmas).
  if ((input.screen || !input.worksiteId) && row.uploadedByUserId !== input.userId) {
    throw new PreventionSignatureError("Sólo quien subió la firma puede registrarla.")
  }
  if (input.sha256 && row.mimeType !== "image/png") {
    throw new PreventionSignatureError("La firma en pantalla debe ser la imagen que deja el lienzo. Vuelve a firmar.")
  }
  if (input.sha256 && row.sha256 !== input.sha256) {
    throw new PreventionSignatureError("La imagen de la firma no coincide con la que se subió. Vuelve a firmar.")
  }
}

/**
 * Registra una firma. Llamar dentro de la transacción del documento que se
 * firma. Devuelve la fila creada.
 */
export async function captureSignature(client: Client, input: CaptureSignatureInput): Promise<PreventionSignature> {
  if (!SIGNATURE_SUBJECT_TYPES.includes(input.subjectType)) throw new PreventionSignatureError("Ese documento no admite firmas.")
  const parsed = signatureCaptureSchema.safeParse(input.signature)
  if (!parsed.success) throw new PreventionSignatureError(parsed.error.issues[0]?.message ?? "La firma no es válida.")
  const signature = parsed.data

  if (signature.method === "pantalla") {
    await assertSignatureUpload(client, { path: signature.imagePath, userId: input.capturedByUserId, worksiteId: input.worksiteId, sha256: signature.imageSha256, screen: true })
  } else if (signature.method === "papel") {
    await assertSignatureUpload(client, { path: signature.paperEvidencePath, userId: input.capturedByUserId, worksiteId: input.worksiteId })
  }

  if (signature.method === "pantalla") {
    const [reused] = await client.select({ id: preventionSignatures.id }).from(preventionSignatures)
      .where(and(eq(preventionSignatures.imagePath, signature.imagePath), isNull(preventionSignatures.voidedAt))).limit(1)
    if (reused) throw new PreventionSignatureError("Esa imagen de firma ya se usó en otro documento. Vuelve a firmar en el lienzo.")
  }

  const trace = input.clientIp !== undefined || input.userAgent !== undefined
    ? { clientIp: input.clientIp ?? null, userAgent: input.userAgent ?? null }
    : await readSignatureClientTrace()

  const now = new Date().toISOString()
  let row: PreventionSignature | undefined
  try {
    row = await insertSignature(client, input, signature, trace, now)
  } catch (error) {
    if (isImageReuseViolation(error)) {
      throw new PreventionSignatureError("Esa imagen de firma ya se usó en otro documento. Vuelve a firmar en el lienzo.")
    }
    throw error
  }
  return row!
}

function isImageReuseViolation(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; current && depth < 4; depth++) {
    const e = current as { code?: string; constraint?: string; constraint_name?: string; message?: string; cause?: unknown }
    if (e.constraint === "prevention_signatures_image_active_unique" || e.constraint_name === "prevention_signatures_image_active_unique") return true
    if (typeof e.message === "string" && e.message.includes("prevention_signatures_image_active_unique")) return true
    current = e.cause
  }
  return false
}

async function insertSignature(
  client: Client,
  input: CaptureSignatureInput,
  signature: SignatureCaptureInput,
  trace: { clientIp: string | null; userAgent: string | null },
  now: string,
): Promise<PreventionSignature | undefined> {
  const [row] = await client.insert(preventionSignatures).values({
    id: `sig-${nanoid(16)}`,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    role: input.role,
    signerName: signature.signerName,
    signerWorkerId: input.signerWorkerId ?? null,
    signerUserId: input.signerUserId ?? null,
    method: signature.method,
    imagePath: signature.method === "pantalla" ? signature.imagePath : null,
    imageSha256: signature.method === "pantalla" ? signature.imageSha256 : null,
    paperEvidencePath: signature.method === "papel" ? signature.paperEvidencePath : null,
    unableReason: signature.method === "no_pudo_firmar" ? signature.unableReason : null,
    worksiteId: input.worksiteId,
    signedAt: input.signedAt ?? now,
    capturedByUserId: input.capturedByUserId,
    clientIp: truncateClientIp(trace.clientIp),
    userAgent: clipUserAgent(trace.userAgent),
    createdAt: now,
  }).returning()
  return row
}

/** Firmas vigentes (no anuladas) de un documento, en orden de firma. */
export async function listSignatures(subjectType: SignatureSubjectType, subjectId: string, client: Client = db): Promise<PreventionSignature[]> {
  return client.select().from(preventionSignatures)
    .where(and(eq(preventionSignatures.subjectType, subjectType), eq(preventionSignatures.subjectId, subjectId), isNull(preventionSignatures.voidedAt)))
    .orderBy(asc(preventionSignatures.signedAt))
}

/** Firmas vigentes de varios documentos del mismo tipo, agrupadas por documento (para listas). */
export async function listSignaturesBySubject(subjectType: SignatureSubjectType, subjectIds: readonly string[], client: Client = db): Promise<Map<string, PreventionSignature[]>> {
  const bySubject = new Map<string, PreventionSignature[]>()
  if (subjectIds.length === 0) return bySubject
  const rows = await client.select().from(preventionSignatures)
    .where(and(eq(preventionSignatures.subjectType, subjectType), inArray(preventionSignatures.subjectId, [...subjectIds]), isNull(preventionSignatures.voidedAt)))
    .orderBy(asc(preventionSignatures.signedAt))
  for (const row of rows) bySubject.set(row.subjectId, [...(bySubject.get(row.subjectId) ?? []), row])
  return bySubject
}

/** Anula una firma (p. ej. se firmó el registro equivocado). La fila queda, con quién y por qué. */
export async function voidSignature(client: Client, input: { signatureId: string; userId: string; reason: string }): Promise<void> {
  const reason = input.reason.trim()
  if (reason.length < 5) throw new PreventionSignatureError("Explica por qué se anula la firma.")
  const updated = await client.update(preventionSignatures)
    .set({ voidedAt: new Date().toISOString(), voidedByUserId: input.userId, voidReason: reason })
    .where(and(eq(preventionSignatures.id, input.signatureId), isNull(preventionSignatures.voidedAt)))
    .returning({ id: preventionSignatures.id })
  if (updated.length === 0) throw new PreventionSignatureError("La firma no existe o ya estaba anulada.")
}
