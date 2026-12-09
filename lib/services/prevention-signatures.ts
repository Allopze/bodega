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
}

/** Verifica que el archivo exista, sea del dominio de firmas, lo haya subido quien registra y (si se pide) tenga esa huella. */
async function assertSignatureUpload(client: Client, input: { path: string; userId: string; worksiteId: string | null; sha256?: string }) {
  if (input.worksiteId) {
    await claimPreventionEvidenceUpload(client, { path: input.path, domain: "signature", worksiteId: input.worksiteId, userId: input.userId })
  }
  const [row] = await client.select().from(preventionEvidenceUploads).where(eq(preventionEvidenceUploads.path, input.path)).limit(1)
  if (!row || row.domain !== "signature") throw new PreventionSignatureError("La firma debe ser un archivo subido desde este formulario.")
  if (!input.worksiteId && row.uploadedByUserId !== input.userId) {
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
    await assertSignatureUpload(client, { path: signature.imagePath, userId: input.capturedByUserId, worksiteId: input.worksiteId, sha256: signature.imageSha256 })
  } else if (signature.method === "papel") {
    await assertSignatureUpload(client, { path: signature.paperEvidencePath, userId: input.capturedByUserId, worksiteId: input.worksiteId })
  }

  const now = new Date().toISOString()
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
    createdAt: now,
  }).returning()
  return row!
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
