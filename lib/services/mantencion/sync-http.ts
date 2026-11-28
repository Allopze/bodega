import type { ZodError } from "zod"

/**
 * Piezas HTTP comunes de los handlers `/api/mantencion/sync/*`. Los handlers
 * quedan delgados: autenticar, leer y validar el cuerpo, llamar al servicio y
 * serializar su resultado. Todas las respuestas llevan la forma `{ ok, code,
 * message, field? }` que la app ya sabe interpretar (`SyncRecordResponse`).
 */

export const NO_STORE = { "Cache-Control": "no-store" } as const

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE })
}

/** 422: el envío no cumple el contrato. Definitivo: la app lo deja «Rechazado» con este mensaje. */
export function invalidResponse(message: string, field?: string): Response {
  return jsonResponse({ ok: false, code: "invalid", message, ...(field ? { field } : {}) }, 422)
}

/** 413: el cuerpo declarado supera el tope; se contesta sin leerlo. Definitivo, como el resto de los 4xx. */
export function payloadTooLargeResponse(message: string): Response {
  return jsonResponse({ ok: false, code: "invalid", message }, 413)
}

export function issueResponse(error: ZodError): Response {
  const issue = error.issues[0]
  return invalidResponse(issue?.message ?? "Los datos enviados no son válidos.", issue?.path.join(".") || undefined)
}

/** Tope del cuerpo JSON de un envío: el registro firmado más grande (50 repuestos, 300 ítems, textos acotados) cabe holgado. */
export const SYNC_JSON_MAX_BYTES = 256 * 1024
/** La OT admite más operaciones e ítems por envío que un registro. */
export const SYNC_OT_JSON_MAX_BYTES = 1024 * 1024

/**
 * Lee el cuerpo sin pasar de `max` bytes. No confía en `Content-Length` (un proxy puede
 * mandarlo en modo chunked): cuenta los bytes del flujo y corta apenas supera el tope.
 * `null` si lo supera. Mismo patrón que `app/api/pwa/aviso/route.ts`.
 */
async function readBoundedText(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > max) return null
  if (!request.body) return ""
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

/** Lee y parsea el JSON del envío. Un cuerpo que supera `maxBytes` se contesta 413 sin parsearlo. */
export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number } = {},
): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  const max = options.maxBytes ?? SYNC_JSON_MAX_BYTES
  const text = await readBoundedText(request, max)
  if (text === null) return { ok: false, response: payloadTooLargeResponse(`El envío pesa más de ${Math.round(max / 1024)} KB.`) }
  try {
    return { ok: true, body: JSON.parse(text) }
  } catch {
    return { ok: false, response: invalidResponse("El cuerpo del envío no es JSON válido.") }
  }
}
