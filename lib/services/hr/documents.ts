/**
 * Documentos laborales cifrados (`docs/rrhh/contrato.md` § 11).
 *
 * El archivo va al almacén de datos sensibles (dominio `hr`) y `hr_documents` dice qué es. No se usa
 * `readPreventionSensitiveFile`: trata todo lo que no es de salud como caso reservado.
 */
import { createHash } from "node:crypto"
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { and, asc, desc, eq, inArray, notExists, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  hrAbsences,
  hrDocuments,
  hrPeople,
  preventionSensitiveAccessAudit,
  preventionSensitiveFiles,
  users,
  workers,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { validateFileBuffer } from "@/lib/file-validation"
import { isHealthAbsence, isReservedAbsence, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { absencePeriod } from "@/lib/hr/format"
import { HR_FILE_MAX_BYTES } from "@/lib/hr/document-file"
import { uploadHrDocumentSchema, type UploadHrDocumentInput } from "@/lib/hr/schemas"
import { HR_TEXT_MAX } from "@/lib/hr/text"
import type { AbsenceSpan, AbsenceType, HrActor, HrDocumentKind, HrSource, LegalKind } from "@/lib/hr/types"
import { nanoid } from "@/lib/id"
import { decryptPreventionBuffer, encryptPreventionBuffer } from "@/lib/security/prevention-field-encryption"
import {
  createPreventionSensitiveFilePath,
  resolvePreventionSensitiveFile,
  resolvePreventionSensitiveFilesDir,
} from "@/lib/storage/config"
import { assertNotSelf, HR_NOT_FOUND, HrError, hrCan, mayBeSelf, type HrClient } from "./actor"

/** De dónde viene la petición: queda en el registro de accesos. */
export interface HrRequestContext { ip?: string | null; userAgent?: string | null }

export interface HrFile { fileName: string; mimeType: string; buffer: Buffer }

export interface HrDocumentView {
  id: string
  workerId: string
  kind: HrDocumentKind
  title: string
  period: string | null
  status: "vigente" | "anulado"
  absenceId: string | null
  fileName: string
  mimeType: string
  fileSize: number
  source: HrSource
  visibleToWorker: boolean
  uploadedByName: string | null
  createdAt: string
  /** `/api/rrhh/documentos/<id>`. */
  href: string
  canVoid: boolean
}

const WEBP_MIME = "image/webp"
const BINARY_MIMES = new Set(["application/pdf", "image/jpeg", "image/png"])
const EXTENSIONS: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  [WEBP_MIME]: [".webp"],
}
const WRONG_TYPE = "El archivo tiene que ser un PDF o una imagen JPG, PNG o WebP."

function sha256(buffer: Uint8Array) {
  return createHash("sha256").update(buffer).digest("hex")
}

/** El tipo sale de los primeros bytes: el que declara el navegador no se usa. */
function detectMime(buffer: Buffer): string {
  if (buffer.byteLength === 0) throw new HrError("El archivo está vacío. Elige otro.")
  if (buffer.byteLength > HR_FILE_MAX_BYTES) throw new HrError("El archivo pesa más de 10 MB. Sube uno más liviano.")
  if (buffer.byteLength >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return WEBP_MIME
  const checked = validateFileBuffer(buffer, buffer.byteLength, BINARY_MIMES)
  if (checked.error) throw new HrError(WRONG_TYPE)
  return checked.mimeType
}

/** Sólo para mostrar y descargar. La extensión termina siendo la del contenido real. */
function cleanFileName(name: string, mimeType: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(-180) || "documento"
  const extensions = EXTENSIONS[mimeType]!
  return extensions.some((extension) => base.toLowerCase().endsWith(extension)) ? base : `${base}${extensions[0]}`
}

async function recordAccess(args: {
  documentId: string
  workerId: string
  worksiteId: string
  actorUserId: string
  action: "create" | "read_hr_document"
  outcome: "granted" | "denied"
  reasonCode?: string
  context?: HrRequestContext
}, client: Pick<typeof db, "insert"> = db) {
  await client.insert(preventionSensitiveAccessAudit).values({
    id: `psa-${nanoid()}`,
    domain: "hr",
    entityId: args.documentId,
    subjectWorkerId: args.workerId,
    worksiteId: args.worksiteId,
    actorUserId: args.actorUserId,
    action: args.action,
    // El registro lo lee quien audita privacidad: nunca dice qué documento es.
    purpose: args.action === "create" ? "Subir documento laboral" : "Ver documento laboral",
    outcome: args.outcome,
    reasonCode: args.reasonCode ?? null,
    ip: args.context?.ip ?? null,
    userAgent: args.context?.userAgent ?? null,
    createdAt: new Date().toISOString(),
  })
}

/**
 * Guarda cifrado y registra el alta. Sin control de acceso: lo llaman la subida de RR. HH., el certificado de la
 * persona y la descarga nocturna. Con `externalId` repetido no hace nada y devuelve `created: false`.
 * Un certificado nuevo de una ausencia anula el anterior.
 */
export async function storeHrDocument(input: {
  workerId: string
  kind: HrDocumentKind
  title: string
  period?: string | null
  absenceId?: string | null
  visibleToWorker?: boolean
  source: HrSource
  externalId?: string | null
  file: HrFile
  actorUserId: string
  /** Lo sube la propia persona: el certificado con que ya se aprobó su permiso no lo cambia ella. */
  own?: boolean
  context?: HrRequestContext
}): Promise<{ documentId: string; created: boolean }> {
  const mimeType = detectMime(input.file.buffer)
  const documentId = `hrd-${nanoid()}`
  const fileId = `psf-${nanoid()}`
  const relativePath = createPreventionSensitiveFilePath(`${fileId}.bin`)
  const absolutePath = resolvePreventionSensitiveFile(relativePath)!
  const temporaryPath = `${absolutePath}.tmp-${nanoid(6)}`
  let wrote = false
  try {
    return await db.transaction(async (tx) => {
      if (input.externalId) {
        // Dos descargas a la vez: la segunda espera aquí y encuentra la fila, sin llegar a escribir.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`hr-document:${input.externalId}`}))`)
        const [existing] = await tx.select({ id: hrDocuments.id }).from(hrDocuments)
          .where(eq(hrDocuments.externalId, input.externalId)).limit(1)
        if (existing) return { documentId: existing.id, created: false }
      }
      const [worker] = await tx.select({ worksiteId: workers.worksiteId }).from(workers)
        .where(eq(workers.id, input.workerId)).limit(1)
      if (!worker) throw new HrError(HR_NOT_FOUND, "not_found")
      if (input.absenceId) {
        const [absence] = await tx.select({ workerId: hrAbsences.workerId, status: hrAbsences.status }).from(hrAbsences)
          .where(eq(hrAbsences.id, input.absenceId)).for("update").limit(1)
        if (absence?.workerId !== input.workerId) throw new HrError(HR_NOT_FOUND, "not_found")
        if (input.kind === "certificado") {
          if (absence.status !== "solicitada" && absence.status !== "aprobada") {
            throw new HrError("Esta ausencia ya no está vigente, así que no admite certificado.", "conflict")
          }
          if (input.own && absence.status === "aprobada" && (await certificatesByAbsence([input.absenceId], tx)).size > 0) {
            throw new HrError("Este permiso ya se aprobó con su certificado. Si hay que cambiarlo, pídelo a Recursos Humanos.", "conflict")
          }
        }
      }

      const encrypted = encryptPreventionBuffer(input.file.buffer, `sensitive-file:${fileId}`)
      await mkdir(resolvePreventionSensitiveFilesDir(), { recursive: true })
      wrote = true
      await writeFile(temporaryPath, encrypted.encryptedBuffer, { flag: "wx", mode: 0o600 })
      await rename(temporaryPath, absolutePath)

      const now = new Date().toISOString()
      await tx.insert(preventionSensitiveFiles).values({
        id: fileId,
        domain: "hr",
        entityId: documentId,
        subjectWorkerId: input.workerId,
        worksiteId: worker.worksiteId,
        fileName: cleanFileName(input.file.fileName, mimeType),
        mimeType,
        fileSize: input.file.buffer.byteLength,
        encryptedFilePath: relativePath,
        sourceChecksum: sha256(input.file.buffer),
        encryptedChecksum: sha256(encrypted.encryptedBuffer),
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        keyVersion: encrypted.keyVersion,
        createdByUserId: input.actorUserId,
        createdAt: now,
      })
      if (input.kind === "certificado" && input.absenceId) {
        const replaced = await tx.update(hrDocuments)
          .set({ status: "anulado", voidedAt: now, voidedByUserId: input.actorUserId, voidReason: "Reemplazado" })
          .where(and(eq(hrDocuments.absenceId, input.absenceId), eq(hrDocuments.kind, "certificado"), eq(hrDocuments.status, "vigente")))
          .returning({ id: hrDocuments.id })
        for (const previous of replaced) {
          await recordAudit({
            userId: input.actorUserId, action: "cancel", entityType: "hr_document", entityId: previous.id,
            worksiteId: worker.worksiteId, reason: "Reemplazado", newState: { status: "anulado", replacedBy: documentId },
          }, tx)
        }
      }
      await tx.insert(hrDocuments).values({
        id: documentId,
        workerId: input.workerId,
        kind: input.kind,
        title: input.title.trim().slice(0, 200),
        period: input.period ?? null,
        absenceId: input.absenceId ?? null,
        fileId,
        visibleToWorker: input.visibleToWorker ?? true,
        source: input.source,
        externalId: input.externalId ?? null,
        uploadedByUserId: input.actorUserId,
      })
      await recordAccess({
        documentId, workerId: input.workerId, worksiteId: worker.worksiteId, actorUserId: input.actorUserId,
        action: "create", outcome: "granted", context: input.context,
      }, tx)
      await recordAudit({
        userId: input.actorUserId, action: "create", entityType: "hr_document", entityId: documentId, worksiteId: worker.worksiteId,
        newState: { workerId: input.workerId, kind: input.kind, source: input.source, absenceId: input.absenceId ?? null },
      }, tx)
      return { documentId, created: true }
    })
  } catch (error) {
    // La transacción no se confirmó: no puede quedar un archivo cifrado sin fila.
    if (wrote) await Promise.allSettled([unlink(temporaryPath), unlink(absolutePath)])
    throw error
  }
}

async function findAbsence(absenceId: string) {
  const [row] = await db.select({
    id: hrAbsences.id,
    workerId: hrAbsences.workerId,
    type: hrAbsences.type,
    legalKind: hrAbsences.legalKind,
    absencesSource: hrPeople.absencesSource,
  }).from(hrAbsences)
    .leftJoin(hrPeople, eq(hrPeople.workerId, hrAbsences.workerId))
    .where(eq(hrAbsences.id, absenceId)).limit(1)
  return row ? { ...row, type: row.type as AbsenceType, legalKind: row.legalKind as LegalKind | null } : null
}

const isLicense = (type: AbsenceType) => type === "licencia_medica" || type === "licencia_maternal"
const LICENSE_WITHOUT_FILE = "En una licencia no se adjunta ningún documento: se guardan sólo el tipo y las fechas."

/** Para quien no puede saber de qué es, una ausencia reservada no existe: un error distinto ya se lo diría. */
function seesAbsence(actor: HrActor, absence: { workerId: string; type: AbsenceType; legalKind: LegalKind | null }): boolean {
  return absence.workerId === actor.workerId || hrCan(actor, "rrhh:health:view") || !isReservedAbsence(absence)
}

export async function uploadHrDocument(actor: HrActor, input: UploadHrDocumentInput, file: HrFile, context: HrRequestContext): Promise<{ documentId: string }> {
  if (!hrCan(actor, "rrhh:documents:view")) throw new HrError(HR_NOT_FOUND, "not_found")
  const data = uploadHrDocumentSchema.parse(input)
  let title = data.title
  if (data.absenceId) {
    const absence = await findAbsence(data.absenceId)
    if (!absence || absence.workerId !== data.workerId || !seesAbsence(actor, absence)) throw new HrError(HR_NOT_FOUND, "not_found")
    if (isLicense(absence.type)) throw new HrError(LICENSE_WITHOUT_FILE)
    // Lo que se escriba como nombre no puede contar que la ausencia es de salud.
    if (isHealthAbsence(absence)) title = "Certificado"
  }
  const { documentId } = await storeHrDocument({
    ...data, title, source: "chome", file, actorUserId: actor.userId, own: mayBeSelf(actor, data.workerId), context,
  })
  return { documentId }
}

/** La persona adjunta el certificado de SU permiso; RR. HH., el de cualquiera. */
export async function attachAbsenceCertificate(actor: HrActor, absenceId: string, file: HrFile, context: HrRequestContext): Promise<{ documentId: string }> {
  const absence = await findAbsence(absenceId)
  const own = !!absence && absence.workerId === actor.workerId && hrCan(actor, "rrhh:self:use")
  if (!absence || !seesAbsence(actor, absence) || (!own && !hrCan(actor, "rrhh:documents:view"))) throw new HrError(HR_NOT_FOUND, "not_found")
  const health = isHealthAbsence(absence)
  if (isLicense(absence.type)) throw new HrError(LICENSE_WITHOUT_FILE)
  const certificate = absence.legalKind ? LEGAL_KIND_RULES[absence.legalKind].certificate : null
  if (!certificate) throw new HrError("Este permiso no pide certificado.")
  if (absence.absencesSource !== "chome") throw new HrError("Las ausencias de esta persona todavía se registran en Talana.", "conflict")
  const { documentId } = await storeHrDocument({
    workerId: absence.workerId, kind: "certificado", title: health ? "Certificado" : certificate, absenceId,
    source: "chome", file, actorUserId: actor.userId, own: mayBeSelf(actor, absence.workerId), context,
  })
  return { documentId }
}

async function selectDocuments(workerId: string) {
  return db.select({
    document: hrDocuments,
    fileName: preventionSensitiveFiles.fileName,
    mimeType: preventionSensitiveFiles.mimeType,
    fileSize: preventionSensitiveFiles.fileSize,
    uploadedByName: users.name,
    absenceType: hrAbsences.type,
    absenceKind: hrAbsences.legalKind,
  }).from(hrDocuments)
    .innerJoin(preventionSensitiveFiles, eq(preventionSensitiveFiles.id, hrDocuments.fileId))
    .leftJoin(users, eq(users.id, hrDocuments.uploadedByUserId))
    .leftJoin(hrAbsences, eq(hrAbsences.id, hrDocuments.absenceId))
    .where(eq(hrDocuments.workerId, workerId))
    .orderBy(desc(hrDocuments.createdAt), desc(hrDocuments.id))
}

type DocumentRow = Awaited<ReturnType<typeof selectDocuments>>[number]

/** Respaldo de una ausencia reservada: pide además `rrhh:health:view`. */
function isReservedDocument(row: { absenceType: string | null; absenceKind: string | null }): boolean {
  return !!row.absenceType && isReservedAbsence({ type: row.absenceType as AbsenceType, legalKind: row.absenceKind as LegalKind | null })
}

function toView(row: DocumentRow, canVoid: boolean): HrDocumentView {
  const { document } = row
  return {
    id: document.id,
    workerId: document.workerId,
    kind: document.kind as HrDocumentKind,
    title: document.title,
    period: document.period,
    status: document.status as HrDocumentView["status"],
    absenceId: document.absenceId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    source: document.source as HrSource,
    visibleToWorker: document.visibleToWorker,
    uploadedByName: row.uploadedByName,
    createdAt: document.createdAt,
    href: `/api/rrhh/documentos/${document.id}`,
    canVoid: canVoid && document.status === "vigente",
  }
}

export async function listWorkerDocuments(actor: HrActor, workerId: string): Promise<HrDocumentView[]> {
  if (!hrCan(actor, "rrhh:documents:view")) throw new HrError(HR_NOT_FOUND, "not_found")
  const rows = await selectDocuments(workerId)
  // El certificado de una reservada ni se lista sin el permiso: un «Certificado» sin nombre también lo contaría.
  const seesReserved = hrCan(actor, "rrhh:health:view") || workerId === actor.workerId
  return rows.filter((row) => seesReserved || !isReservedDocument(row)).map((row) => toView(row, !mayBeSelf(actor, workerId)))
}

/** Vacaciones aprobadas sin comprobante. Al subir uno se dice de cuál es, y así deja de contarse entre los que faltan. */
export async function listVacationsWithoutReceipt(actor: HrActor, workerId: string): Promise<Array<{ absenceId: string; period: string }>> {
  if (!hrCan(actor, "rrhh:documents:view")) throw new HrError(HR_NOT_FOUND, "not_found")
  const { id, startsOn, endsOn, unit, halfDayPart } = hrAbsences
  const receipts = db.select({ id: hrDocuments.id }).from(hrDocuments).where(and(
    eq(hrDocuments.absenceId, id), eq(hrDocuments.kind, "comprobante_vacaciones"), eq(hrDocuments.status, "vigente"),
  ))
  const rows = await db.select({ id, startsOn, endsOn, unit, halfDayPart }).from(hrAbsences)
    .where(and(eq(hrAbsences.workerId, workerId), eq(hrAbsences.type, "vacaciones"), eq(hrAbsences.status, "aprobada"), notExists(receipts)))
    .orderBy(desc(startsOn), desc(id))
  return rows.map((row) => ({ absenceId: row.id, period: absencePeriod(row as AbsenceSpan) }))
}

export async function listMyDocuments(actor: HrActor): Promise<HrDocumentView[]> {
  if (!actor.workerId || !hrCan(actor, "rrhh:self:use")) return []
  const rows = await selectDocuments(actor.workerId)
  return rows.filter((row) => row.document.status === "vigente" && row.document.visibleToWorker).map((row) => toView(row, false))
}

async function findDocument(documentId: string, client: HrClient = db) {
  const [row] = await client.select({
    document: hrDocuments,
    file: preventionSensitiveFiles,
    absenceType: hrAbsences.type,
    absenceKind: hrAbsences.legalKind,
  }).from(hrDocuments)
    .innerJoin(preventionSensitiveFiles, eq(preventionSensitiveFiles.id, hrDocuments.fileId))
    .leftJoin(hrAbsences, eq(hrAbsences.id, hrDocuments.absenceId))
    .where(eq(hrDocuments.id, documentId)).limit(1)
  return row ?? null
}

/** Descifra, comprueba la huella y registra la lectura, también la denegada. */
export async function readHrDocument(actor: HrActor, documentId: string, context: HrRequestContext): Promise<HrFile> {
  const row = await findDocument(documentId)
  if (!row) throw new HrError(HR_NOT_FOUND, "not_found")
  const { document, file } = row
  const own = document.workerId === actor.workerId && hrCan(actor, "rrhh:self:use")
    && document.visibleToWorker && document.status === "vigente"
  const staff = hrCan(actor, "rrhh:documents:view") && (!isReservedDocument(row) || hrCan(actor, "rrhh:health:view"))
  const access = {
    documentId: document.id, workerId: document.workerId, worksiteId: file.worksiteId, actorUserId: actor.userId,
    action: "read_hr_document" as const, context,
  }
  if (!own && !staff) {
    await recordAccess({ ...access, outcome: "denied", reasonCode: "permission_denied" })
    throw new HrError(HR_NOT_FOUND, "not_found")
  }
  let buffer: Buffer
  try {
    const absolutePath = resolvePreventionSensitiveFile(file.encryptedFilePath)
    if (!absolutePath) throw new Error("Ruta de documento no válida.")
    const encryptedBuffer = await readFile(absolutePath)
    if (sha256(encryptedBuffer) !== file.encryptedChecksum) throw new Error("El archivo cifrado no supera la verificación de integridad.")
    buffer = decryptPreventionBuffer(
      { encryptedBuffer, iv: file.iv, authTag: file.authTag, keyVersion: file.keyVersion }, `sensitive-file:${file.id}`,
    )
    if (sha256(buffer) !== file.sourceChecksum) throw new Error("El archivo descifrado no coincide con el original.")
  } catch (error) {
    await recordAccess({ ...access, outcome: "denied", reasonCode: "file_unavailable" })
    throw error
  }
  await recordAccess({ ...access, outcome: "granted" })
  return { fileName: file.fileName, mimeType: file.mimeType, buffer }
}

export async function voidHrDocument(actor: HrActor, input: { documentId: string; reason: string }): Promise<void> {
  if (!hrCan(actor, "rrhh:documents:view")) throw new HrError(HR_NOT_FOUND, "not_found")
  const reason = input.reason.trim()
  if (reason.length < 3) throw new HrError("Escribe el motivo de la anulación.")
  if (reason.length > HR_TEXT_MAX) throw new HrError(`El motivo admite hasta ${HR_TEXT_MAX} caracteres.`)
  await db.transaction(async (tx) => {
    const row = await findDocument(input.documentId, tx)
    const reserved = !!row && isReservedDocument(row)
    if (!row || (reserved && !hrCan(actor, "rrhh:health:view"))) throw new HrError(HR_NOT_FOUND, "not_found")
    assertNotSelf(actor, row.document.workerId, "Tus documentos los anula otra persona de Recursos Humanos.")
    const [voided] = await tx.update(hrDocuments)
      .set({ status: "anulado", voidedAt: new Date().toISOString(), voidedByUserId: actor.userId, voidReason: reason })
      .where(and(eq(hrDocuments.id, input.documentId), eq(hrDocuments.status, "vigente")))
      .returning({ id: hrDocuments.id })
    if (!voided) throw new HrError("Este documento ya estaba anulado.", "conflict")
    await recordAudit({
      userId: actor.userId, action: "cancel", entityType: "hr_document", entityId: voided.id, worksiteId: row.file.worksiteId,
      // El motivo escrito podría nombrar la enfermedad: en una reservada no pasa a la auditoría.
      reason: reserved ? undefined : reason, newState: { status: "anulado" },
    }, tx)
  })
}

/** Al cambiar las fechas de una ausencia, su certificado pasa a la que la reemplaza: no se vuelve a pedir. */
export async function moveCertificate(
  tx: Tx, input: { fromAbsenceId: string; toAbsenceId: string; actorUserId: string; worksiteId: string },
): Promise<void> {
  const moved = await tx.update(hrDocuments).set({ absenceId: input.toAbsenceId })
    .where(and(eq(hrDocuments.absenceId, input.fromAbsenceId), eq(hrDocuments.kind, "certificado"), eq(hrDocuments.status, "vigente")))
    .returning({ id: hrDocuments.id })
  for (const { id } of moved) {
    await recordAudit({
      userId: input.actorUserId, action: "update", entityType: "hr_document", entityId: id, worksiteId: input.worksiteId,
      oldState: { absenceId: input.fromAbsenceId }, newState: { absenceId: input.toAbsenceId },
    }, tx)
  }
}

/** Certificado vigente de cada ausencia. Lo usa `absence-view.ts` para `needsCertificate`. */
export async function certificatesByAbsence(absenceIds: string[], client: HrClient = db): Promise<Map<string, string>> {
  if (absenceIds.length === 0) return new Map()
  const rows = await client.select({ id: hrDocuments.id, absenceId: hrDocuments.absenceId }).from(hrDocuments)
    .where(and(inArray(hrDocuments.absenceId, absenceIds), eq(hrDocuments.kind, "certificado"), eq(hrDocuments.status, "vigente")))
    .orderBy(asc(hrDocuments.createdAt))
  return new Map(rows.map((row) => [row.absenceId!, row.id]))
}
