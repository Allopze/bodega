import { createHash } from "node:crypto"
import { and, eq } from "drizzle-orm"
import sharp from "sharp"
import { db } from "@/db"
import { fuelVehicles, mantRecordPhotos, mantRecords } from "@/db/schema"
import { MimeType, validateFileBuffer } from "@/lib/file-validation"
import { MANT_PHOTO_MAX_BYTES, photoMetaSchema, type PhotoMeta } from "@/lib/mantencion/contracts"
import { readExif, type ExifData } from "@/lib/mantencion/client/exif"
import { createMantencionFilePath, resolveMantencionDir, resolveMantencionFile } from "@/lib/storage/config"
import { mkdirp, readBuffer, removeFile, writeBuffer } from "@/lib/storage/helpers"
import { canSeeRecord, recordVisibility, type MantViewer } from "./access"
import type { SyncContext } from "./sync-auth"

/**
 * Fotos de respaldo del registro (§8-9, §15).
 *
 * El teléfono las sube ANTES que el registro, una a una y con su id (`PUT`
 * idempotente). Quedan huérfanas (`record_id` nulo) hasta que llega el registro
 * que las nombra. Aquí no se confía en nada del cliente: tipo por *magic bytes*,
 * huella recalculada, dimensiones leídas del propio archivo.
 */

export const PHOTO_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type PhotoOutcome =
  | { status: 200; body: { ok: true; id: string; duplicate: boolean } }
  | { status: 409 | 422; body: { ok: false; code: "rejected" | "invalid" | "retry"; message: string } }

/**
 * La huella no coincide: el archivo se alteró o llegó cortado EN EL CAMINO (señal débil, un
 * proxy). El teléfono sigue teniendo la foto buena, así que reenviar la arregla: 409 `retry`,
 * que el cliente trata como reintento (con espera) y no como rechazo definitivo del registro.
 */
const retryable = (message: string): PhotoOutcome => ({ status: 409, body: { ok: false, code: "retry", message } })

const invalid = (message: string): PhotoOutcome => ({ status: 422, body: { ok: false, code: "invalid", message } })

const EXTENSION_BY_MIME: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" }

export interface PhotoUpload {
  photoId: string
  file: File | null
  /** JSON del campo `meta` del multipart. */
  metaRaw: string | null
}

type StoredPhoto = { id: string; uploadedBy: string; sha256: string; storageKey: string }

async function findPhoto(id: string): Promise<StoredPhoto | null> {
  const [row] = await db
    .select({ id: mantRecordPhotos.id, uploadedBy: mantRecordPhotos.uploadedBy, sha256: mantRecordPhotos.sha256, storageKey: mantRecordPhotos.storageKey })
    .from(mantRecordPhotos)
    .where(eq(mantRecordPhotos.id, id))
    .limit(1)
  return row ?? null
}

/** Mismo id: del mismo autor y misma huella es el reintento de siempre (200); cualquier otro caso es un choque (409). */
function existingOutcome(existing: StoredPhoto, userId: string, sha256: string): PhotoOutcome {
  if (existing.uploadedBy === userId && existing.sha256 === sha256) {
    return { status: 200, body: { ok: true, id: existing.id, duplicate: true } }
  }
  return { status: 409, body: { ok: false, code: "rejected", message: "Ese identificador de foto ya existe con otro contenido." } }
}

/**
 * EXIF que se guarda (APP-2). Lo que trae el archivo es evidencia y va sin prefijo. Lo que declara el teléfono se
 * guarda aparte, con el prefijo «declarado.», y nunca cuenta como fecha tomada: `takenAtExif` sólo viene del archivo.
 * El teléfono recomprime la foto en un canvas, que descarta el EXIF; por eso en la práctica casi todo lo que llega
 * es declarado y así queda rotulado.
 */
export function storedExif(fromFile: ExifData | null, declared: Pick<PhotoMeta, "takenAtExif" | "exif">): Record<string, string> | null {
  const stored: Record<string, string> = { ...(fromFile?.fields ?? {}) }
  if (declared.takenAtExif) stored["declarado.takenAtExif"] = declared.takenAtExif
  for (const [key, value] of Object.entries(declared.exif ?? {})) stored[`declarado.${key}`] = value
  return Object.keys(stored).length > 0 ? stored : null
}

export async function savePhoto(upload: PhotoUpload, context: SyncContext): Promise<PhotoOutcome> {
  if (!PHOTO_ID_PATTERN.test(upload.photoId)) return invalid("El identificador de la foto no es válido.")
  if (!upload.file) return invalid("Falta el archivo de la foto (file).")
  if (!upload.metaRaw) return invalid("Faltan los datos de la foto (meta).")

  let metaJson: unknown
  try { metaJson = JSON.parse(upload.metaRaw) } catch { return invalid("Los datos de la foto (meta) no son JSON válido.") }
  const parsed = photoMetaSchema.safeParse(metaJson)
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? "Los datos de la foto no son válidos.")
  const meta = parsed.data

  if (upload.file.size > MANT_PHOTO_MAX_BYTES) return invalid("La foto pesa más de 10 MB.")
  const bytes = new Uint8Array(await upload.file.arrayBuffer())
  const checked = validateFileBuffer(bytes, upload.file.size, MimeType.IMAGE, upload.file.name)
  if (checked.error) return invalid(checked.error)

  const sha256 = createHash("sha256").update(bytes).digest("hex")
  if (sha256 !== meta.sha256.toLowerCase()) {
    return retryable("La foto llegó alterada o incompleta (la huella no coincide). Se vuelve a enviar sola.")
  }

  // Las dimensiones se leen del archivo: lo que declare el teléfono no se guarda sin verificar.
  let width: number | undefined
  let height: number | undefined
  try {
    const info = await sharp(bytes, { failOn: "error" }).metadata()
    width = info.width
    height = info.height
  } catch {
    return invalid("No se pudo leer la imagen: el archivo está dañado.")
  }
  if (!width || !height) return invalid("No se pudo leer el tamaño de la imagen.")
  if (width !== meta.width || height !== meta.height) {
    return invalid(`Las dimensiones declaradas (${meta.width}×${meta.height}) no coinciden con las de la imagen (${width}×${height}).`)
  }
  // La fecha «tomada» es evidencia sólo si sale del propio archivo (su EXIF). Lo que declara el teléfono no lo es.
  const fromFile = readExif(bytes)

  const userId = context.viewer.userId
  const existing = await findPhoto(upload.photoId)
  if (existing) return existingOutcome(existing, userId, sha256)

  // El nombre lleva parte de la huella: dos envíos del mismo id con distinto contenido nunca pisan el mismo archivo.
  const storageName = `${upload.photoId.toLowerCase()}-${sha256.slice(0, 12)}.${EXTENSION_BY_MIME[checked.mimeType] ?? "jpg"}`
  const storageKey = createMantencionFilePath(storageName)
  const absolutePath = resolveMantencionFile(storageKey)
  if (!absolutePath) throw new Error("Ruta de foto inválida")
  await mkdirp(resolveMantencionDir())
  await writeBuffer(absolutePath, Buffer.from(bytes))

  try {
    const [created] = await db.insert(mantRecordPhotos).values({
      id: upload.photoId,
      recordId: null,
      kind: meta.kind,
      storageKey,
      mimeType: checked.mimeType,
      sha256,
      bytes: bytes.length,
      width,
      height,
      exif: storedExif(fromFile, meta),
      takenAtExif: fromFile?.takenAt ?? null,
      stampedAt: meta.stampedAt,
      uploadedBy: userId,
      // El dispositivo que la credencial acredita, no el que declara el cuerpo.
      deviceId: context.deviceId,
    }).onConflictDoNothing().returning({ id: mantRecordPhotos.id })
    if (created) return { status: 200, body: { ok: true, id: created.id, duplicate: false } }
  } catch (error) {
    await removeFile(absolutePath).catch(() => undefined)
    throw error
  }

  // Perdió la carrera por el id: otro PUT idéntico confirmó primero.
  const winner = await findPhoto(upload.photoId)
  if (!winner) throw new Error("La foto desapareció durante la carga")
  if (winner.storageKey !== storageKey) await removeFile(absolutePath).catch(() => undefined)
  return existingOutcome(winner, userId, sha256)
}

export interface PhotoFile {
  buffer: Buffer
  mimeType: string
  fileName: string
}

/**
 * Foto para `GET /api/mantencion/fotos/[id]` (con sesión). Sólo se entrega si el
 * lector puede ver el registro al que pertenece; una foto huérfana sólo es de
 * quien la subió. `null` para «no existe» y para «no puedes verla» por igual:
 * no se revela si el id existe.
 */
export async function loadPhotoFile(photoId: string, viewer: MantViewer): Promise<PhotoFile | null> {
  if (!PHOTO_ID_PATTERN.test(photoId)) return null
  const [row] = await db
    .select({
      id: mantRecordPhotos.id,
      kind: mantRecordPhotos.kind,
      storageKey: mantRecordPhotos.storageKey,
      mimeType: mantRecordPhotos.mimeType,
      uploadedBy: mantRecordPhotos.uploadedBy,
      recordId: mantRecordPhotos.recordId,
      folio: mantRecords.folio,
      worksiteId: mantRecords.worksiteId,
      registeredBy: mantRecords.registeredBy,
      executorUserId: mantRecords.executorUserId,
      // Faena ACTUAL del equipo: la hoja de vida sigue al equipo, y sus fotos con ella.
      vehicleWorksiteId: fuelVehicles.worksiteId,
    })
    .from(mantRecordPhotos)
    .leftJoin(mantRecords, eq(mantRecords.id, mantRecordPhotos.recordId))
    .leftJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .where(eq(mantRecordPhotos.id, photoId))
    .limit(1)
  if (!row) return null

  const allowed = row.recordId === null || row.worksiteId === null || row.registeredBy === null
    ? row.uploadedBy === viewer.userId
    : canSeeRecord(recordVisibility(viewer), { worksiteId: row.worksiteId, registeredBy: row.registeredBy, executorUserId: row.executorUserId, vehicleWorksiteId: row.vehicleWorksiteId })
  if (!allowed) return null

  const absolutePath = resolveMantencionFile(row.storageKey)
  if (!absolutePath) return null
  try {
    const buffer = await readBuffer(absolutePath)
    const extension = EXTENSION_BY_MIME[row.mimeType] ?? "jpg"
    return { buffer, mimeType: row.mimeType, fileName: `${row.folio ?? row.id}-${row.kind}.${extension}` }
  } catch {
    return null
  }
}

/** Ancho de la miniatura (`?v=thumb`): basta para la tarjeta del historial y pesa una fracción del original. */
export const PHOTO_THUMB_WIDTH = 480

/**
 * Foto para la app del mecánico (`GET /api/mantencion/sync/fotos/[id]`, con
 * Bearer). El historial de la flota es de lectura abierta a toda la app, así que
 * la regla no es el alcance de faena sino el estado: sólo se entrega una foto
 * anclada a un registro VIGENTE (cualquier faena, cualquier autor). Una huérfana
 * o la de un registro anulado contestan igual que una que no existe.
 *
 * `variant: "thumb"` devuelve una miniatura JPEG; si no se puede generar, cae al original.
 */
export async function loadSyncPhotoFile(photoId: string, variant: "full" | "thumb" = "full"): Promise<PhotoFile | null> {
  if (!PHOTO_ID_PATTERN.test(photoId)) return null
  const [row] = await db
    .select({
      id: mantRecordPhotos.id, kind: mantRecordPhotos.kind, storageKey: mantRecordPhotos.storageKey,
      mimeType: mantRecordPhotos.mimeType, folio: mantRecords.folio,
    })
    .from(mantRecordPhotos)
    .innerJoin(mantRecords, and(eq(mantRecords.id, mantRecordPhotos.recordId), eq(mantRecords.status, "vigente")))
    .where(eq(mantRecordPhotos.id, photoId))
    .limit(1)
  if (!row) return null

  const absolutePath = resolveMantencionFile(row.storageKey)
  if (!absolutePath) return null
  let buffer: Buffer
  try {
    buffer = await readBuffer(absolutePath)
  } catch {
    return null
  }
  const base = row.folio ?? row.id
  if (variant === "thumb") {
    try {
      const thumb = await sharp(buffer, { failOn: "error" })
        .rotate()
        .resize({ width: PHOTO_THUMB_WIDTH, withoutEnlargement: true })
        .jpeg({ quality: 70 })
        .toBuffer()
      return { buffer: thumb, mimeType: "image/jpeg", fileName: `${base}-${row.kind}-thumb.jpg` }
    } catch {
      // Sin miniatura se sirve el original: más pesado, pero la foto no se pierde.
    }
  }
  return { buffer, mimeType: row.mimeType, fileName: `${base}-${row.kind}.${EXTENSION_BY_MIME[row.mimeType] ?? "jpg"}` }
}
