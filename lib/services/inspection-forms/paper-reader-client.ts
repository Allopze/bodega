import type { HeaderValues } from "./header-read"

/**
 * Cliente del lector de letra manuscrita LOCAL: un `llama-server` (llama.cpp)
 * con Qwen3-VL-2B que corre como servicio aparte en la misma red de Docker
 * (`lector-manuscrito` en docker-compose.yml, que el deploy instala y levanta).
 * Decisión del usuario (2026-12-09/10): nada sale del servidor, sin APIs externas.
 *
 * `PAPER_READER_URL` sin valor u `off` = lector apagado: las páginas se cargan
 * igual y lo manuscrito se teclea, como antes. El compose la fija por defecto
 * en el servicio local; `off` es el apagado explícito (un valor vacío no
 * sobrevive al respaldo del .env). El modelo lo decide el servicio (los
 * archivos GGUF que monta), no la app: cambiarlo no toca este código, pero sí
 * obliga a volver a medir contra las transcripciones.
 */

const OFF_VALUES = new Set(["off", "false", "0", "no", "apagado"])

export function paperReaderUrl(): string | null {
  const url = process.env.PAPER_READER_URL?.trim()
  if (!url || OFF_VALUES.has(url.toLowerCase())) return null
  return url.replace(/\/+$/, "")
}

/** Tope de una lectura. En la A1 de Oracle (4 núcleos) una página tarda ~20 s; con la CPU ocupada, hasta ~45 s. */
const READ_TIMEOUT_MS = Number(process.env.PAPER_READER_TIMEOUT_MS) || 180_000
const HEALTH_TIMEOUT_MS = 5_000

/** `true` si el servidor responde y tiene el modelo cargado (`/health` da 503 mientras carga). */
export async function paperReaderHealthy(url: string, timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" })
    return response.ok
  } catch {
    return false
  }
}

/** El texto con que se midió (2026-12-09): el modelo ve los cinco renglones numerados del mosaico. */
const PROMPT = `La imagen tiene cinco renglones recortados de un formulario chileno «Reporte de Equipos» llenado a mano.
A la izquierda va el nombre impreso del campo y a la derecha lo manuscrito en ese campo.
Transcribe exactamente lo manuscrito de cada renglón:
- fecha: renglón 1 (día-mes-año).
- codigo_equipo: renglón 2 (por ejemplo H-14 o KPL-133).
- turno: renglón 3.
- horometro_inicio: renglón 4, un número.
- horometro_termino: renglón 5, un número.
Ignora el texto impreso y lo que asome del renglón de arriba. Si un renglón está en blanco o no se puede leer, usa null. No inventes valores.`

const SCHEMA = {
  type: "object",
  properties: {
    fecha: { type: ["string", "null"] },
    codigo_equipo: { type: ["string", "null"] },
    turno: { type: ["string", "null"] },
    horometro_inicio: { type: ["string", "null"] },
    horometro_termino: { type: ["string", "null"] },
  },
  required: ["fecha", "codigo_equipo", "turno", "horometro_inicio", "horometro_termino"],
} as const

export class PaperReaderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PaperReaderError"
  }
}

const asText = (value: unknown): string | null => (value == null ? null : String(value).slice(0, 80))

/** La respuesta del modelo como valores por campo. Exportada para las pruebas. */
export function parseReaderContent(content: string): HeaderValues {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new PaperReaderError("El lector no devolvió JSON.")
  }
  if (!parsed || typeof parsed !== "object") throw new PaperReaderError("El lector devolvió un JSON inesperado.")
  const value = parsed as Record<string, unknown>
  return {
    fecha: asText(value.fecha),
    equipo: asText(value.codigo_equipo),
    turno: asText(value.turno),
    inicio: asText(value.horometro_inicio),
    termino: asText(value.horometro_termino),
  }
}

/** Transcribe el mosaico del encabezado. Lanza `PaperReaderError` si el servidor falla o responde mal. */
export async function transcribeHeaderMosaic(url: string, mosaic: Buffer): Promise<{ values: HeaderValues; model: string | null; ms: number }> {
  const started = Date.now()
  let response: Response
  try {
    response = await fetch(`${url}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      body: JSON.stringify({
        model: "lector-manuscrito",
        temperature: 0,
        max_tokens: 200,
        response_format: { type: "json_schema", json_schema: { name: "campos", schema: SCHEMA } },
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${mosaic.toString("base64")}` } },
            { type: "text", text: PROMPT },
          ],
        }],
      }),
    })
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "no respondió a tiempo" : "no está disponible"
    throw new PaperReaderError(`El lector de letra manuscrita ${reason}.`)
  }
  if (!response.ok) throw new PaperReaderError(`El lector de letra manuscrita respondió ${response.status}.`)
  const body = await response.json().catch(() => null) as {
    model?: unknown
    choices?: { message?: { content?: unknown } }[]
  } | null
  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== "string") throw new PaperReaderError("El lector no devolvió texto.")
  // llama-server informa la ruta del GGUF: basta el nombre del archivo.
  const model = typeof body?.model === "string" ? body.model.split("/").pop() ?? null : null
  return { values: parseReaderContent(content), model, ms: Date.now() - started }
}
