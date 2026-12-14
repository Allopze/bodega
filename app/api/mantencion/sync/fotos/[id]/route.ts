export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { MANT_PHOTO_MAX_BYTES } from "@/lib/mantencion/contracts"
import { UNTRUSTED_FILE_HEADERS } from "@/lib/security/file-response"
import { encodeContentDisposition } from "@/lib/utils"
import { loadSyncPhotoFile, savePhoto, type PhotoFile } from "@/lib/services/mantencion/photos"
import { authenticateSyncRequest, syncErrorResponse, syncFailureResponse } from "@/lib/services/mantencion/sync-auth"
import { invalidResponse, jsonResponse, payloadTooLargeResponse } from "@/lib/services/mantencion/sync-http"
import { logSyncRejection } from "@/lib/services/mantencion/sync-rejections"

/** El multipart suma el JSON de `meta` y los separadores a los 10 MB de la foto. */
const MULTIPART_OVERHEAD_BYTES = 256 * 1024

/** Lee el cuerpo completo cortando apenas supera `limit` bytes. */
async function readBodyWithLimit(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | "too_large"> {
  if (!request.body) return new Uint8Array(new ArrayBuffer(0))
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      // Se suelta el lector sin cancelar: cancelar cerraba el flujo mientras su productor
      // seguía escribiendo («ReadableStream is already closed», rechazo sin manejar).
      try { reader.releaseLock() } catch { /* ya liberado */ }
      return "too_large"
    }
    chunks.push(value)
  }
  const out = new Uint8Array(new ArrayBuffer(total))
  let offset = 0
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength }
  return out
}

/**
 * Miniaturas ya generadas, por id de foto. Generarlas redimensiona con sharp en CPU y la
 * galería del historial pide decenas a la vez (APP-9). El id nunca cambia de contenido, así
 * que la miniatura tampoco. Tope en bytes, por proceso: una miniatura pesa unas decenas de KB.
 */
const THUMB_CACHE_MAX_BYTES = 16 * 1024 * 1024
const THUMB_CACHE_ENTRY_MAX_BYTES = 256 * 1024
const thumbCache = new Map<string, PhotoFile>()
let thumbCacheBytes = 0

function forgetThumb(id: string): void {
  const previous = thumbCache.get(id)
  if (!previous) return
  thumbCache.delete(id)
  thumbCacheBytes -= previous.buffer.byteLength
}

function rememberThumb(id: string, photo: PhotoFile): void {
  if (photo.buffer.byteLength > THUMB_CACHE_ENTRY_MAX_BYTES) return
  forgetThumb(id)
  thumbCache.set(id, photo)
  thumbCacheBytes += photo.buffer.byteLength
  // El Map conserva el orden de inserción: lo primero es lo más viejo.
  for (const [oldId] of thumbCache) {
    if (thumbCacheBytes <= THUMB_CACHE_MAX_BYTES) break
    forgetThumb(oldId)
  }
}

/**
 * Miniatura de una foto. La validez (registro vigente, de cualquier faena) se mira en CADA
 * petición, también con la miniatura en memoria: una foto anulada o borrada contesta 404 aunque
 * su miniatura siga guardada. Con la caché, esa comprobación trae el original, pero no pasa por sharp.
 */
async function loadThumb(id: string): Promise<PhotoFile | null> {
  const cached = thumbCache.get(id)
  if (!cached) {
    const thumb = await loadSyncPhotoFile(id, "thumb")
    if (thumb) rememberThumb(id, thumb)
    return thumb
  }
  const valid = await loadSyncPhotoFile(id, "full")
  if (!valid) {
    forgetThumb(id)
    return null
  }
  return cached
}

/**
 * PUT /api/mantencion/sync/fotos/{id} — sube una foto (multipart: `file` +
 * `meta` JSON). Idempotente por id: el mismo contenido del mismo autor vuelve a
 * contestar 200; otro contenido con el mismo id es un 409. Autenticación: sólo
 * `Authorization: Bearer`. Una foto que el servidor rechaza (formato, tamaño, dimensiones) deja la fila en la bitácora de la
 * plataforma (`logSyncRejection`) —el registro que la lleva queda «Rechazado» en el teléfono—; la foto que llegó alterada
 * (`retry`) y el 409 «ya existe con otro contenido» (idempotencia del PUT) no entran en la bitácora.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateSyncRequest(request, { pathname: new URL(request.url).pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)
  const { id } = await params
  // El único 409 de una foto es «ese id ya existe con otro contenido» (idempotencia del PUT): no es un envío que perder, sólo un id
  // repetido, y no entra en la bitácora (MEC-REJ-1). Los 422 (formato, tamaño, dimensiones, multipart) sí.
  const reject = (response: Response) => (response.status === 409 ? response : logSyncRejection("photo", auth.context, { id }, response))

  // El tope se decide SIN leer todo a memoria: con `Content-Length` se corta antes de leer; sin
  // él (un túnel o proxy puede reenviar el cuerpo en modo chunked) se lee el flujo contando bytes
  // y se corta apenas pasa el tope. Exigir la cabecera (411) habría dejado «Por corregir» todas las
  // fotos si algún tramo la quita (revisión final 2026-11-11).
  const limit = MANT_PHOTO_MAX_BYTES + MULTIPART_OVERHEAD_BYTES
  const lengthHeader = request.headers.get("content-length")
  const declared = lengthHeader !== null && /^\d+$/.test(lengthHeader.trim()) ? Number(lengthHeader) : null
  if (declared !== null && declared > limit) return reject(payloadTooLargeResponse("La foto pesa más de 10 MB."))
  const body = await readBodyWithLimit(request, limit)
  if (body === "too_large") return reject(payloadTooLargeResponse("La foto pesa más de 10 MB."))

  let form: FormData
  try {
    form = await new Request(request.url, {
      method: "PUT",
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      body,
    }).formData()
  } catch {
    return reject(invalidResponse("El envío debe ser multipart/form-data con los campos «file» y «meta»."))
  }
  const file = form.get("file")
  const meta = form.get("meta")

  try {
    const outcome = await savePhoto(
      { photoId: id, file: file instanceof File ? file : null, metaRaw: typeof meta === "string" ? meta : null },
      auth.context,
    )
    return reject(jsonResponse(outcome.body, outcome.status))
  } catch (error) {
    return syncErrorResponse("fotos", error)
  }
}

/**
 * GET /api/mantencion/sync/fotos/{id}[?v=thumb] — foto de un registro del
 * historial de la flota, para la app. Sólo `Authorization: Bearer`. Se entrega
 * únicamente si la foto pertenece a un registro vigente (de cualquier faena);
 * huérfana, anulada o inexistente contestan el mismo 404. `?v=thumb` trae una
 * miniatura JPEG de 480 px de ancho. Siempre `attachment` + `nosniff`: la app
 * la pinta desde un blob, el navegador nunca la abre como página.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const url = new URL(request.url)
  const auth = await authenticateSyncRequest(request, { pathname: url.pathname })
  if (!auth.ok) return syncFailureResponse(auth.failure)

  const variant = url.searchParams.get("v")
  if (variant !== null && variant !== "thumb" && variant !== "full") return invalidResponse("La variante pedida no existe (usa «thumb» o «full»).", "v")

  try {
    const { id } = await params
    const photo = variant === "thumb" ? await loadThumb(id) : await loadSyncPhotoFile(id, "full")
    if (!photo) return Response.json({ ok: false, code: "not_found", message: "La foto no existe." }, { status: 404, headers: { "Cache-Control": "no-store" } })
    return new Response(new Uint8Array(photo.buffer), {
      headers: {
        "Content-Type": photo.mimeType,
        "Content-Disposition": encodeContentDisposition(photo.fileName, "attachment"),
        // El id nunca cambia de contenido (el PUT con otro contenido es un 409): se puede guardar un día.
        "Cache-Control": "private, max-age=86400",
        ...UNTRUSTED_FILE_HEADERS,
      },
    })
  } catch (error) {
    return syncErrorResponse("fotos", error)
  }
}
