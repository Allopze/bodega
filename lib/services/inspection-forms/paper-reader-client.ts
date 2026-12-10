import Anthropic from "@anthropic-ai/sdk"
import type { HeaderValues } from "./header-read"
import type { PaperReaderEffort, PaperReaderModelOption } from "./paper-reader-options"
import type { PaperReaderConfig } from "./paper-reader-settings"

/**
 * Cliente del lector de la letra del encabezado. El proveedor lo elige
 * `paper-reader-settings.ts`:
 *
 * - `local`: un `llama-server` (llama.cpp) con Qwen3-VL-2B en el servicio
 *   `lector-manuscrito` de docker-compose, por su API compatible con OpenAI.
 * - `anthropic`: la API de Anthropic con el SDK oficial (salida estructurada y
 *   `effort` en `output_config`).
 * - `commandcode`: la Provider API de Command Code. Sus modelos Claude (y los
 *   que su catálogo marca así) van por `/messages`, que habla el formato de
 *   Anthropic y usa el mismo SDK; el resto por `/chat/completions`.
 *
 * Los tres reciben el mismo mosaico y el mismo texto, y devuelven los cinco
 * campos tal cual: las reglas de `header-read.ts` deciden qué se propone.
 */

/** Tope de una lectura. En la A1 de Oracle (4 núcleos) una página local tarda ~20 s; con la CPU ocupada, hasta ~45 s. */
const READ_TIMEOUT_MS = Number(process.env.PAPER_READER_TIMEOUT_MS) || 180_000
const HEALTH_TIMEOUT_MS = 5_000

export const COMMANDCODE_BASE_URL = "https://api.commandcode.ai/provider"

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

/** Los modelos sin salida estructurada no tienen esquema que los ate: se les pide el JSON por escrito. */
const JSON_ONLY = `
Responde sólo con un objeto JSON con las claves fecha, codigo_equipo, turno, horometro_inicio y horometro_termino (texto o null), sin nada antes ni después.`

const FIELD_NAMES = ["fecha", "codigo_equipo", "turno", "horometro_inicio", "horometro_termino"] as const

/** El esquema de llama.cpp y de `/chat/completions`. */
const SCHEMA = {
  type: "object",
  properties: Object.fromEntries(FIELD_NAMES.map((name) => [name, { type: ["string", "null"] }])),
  required: [...FIELD_NAMES],
} as const

/** El de las salidas estructuradas de Anthropic: objeto cerrado y nulos con `anyOf`. */
const ANTHROPIC_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(FIELD_NAMES.map((name) => [name, { anyOf: [{ type: "string" }, { type: "null" }] }])),
  required: [...FIELD_NAMES],
  additionalProperties: false,
}

/**
 * `transient`: el proveedor no estaba disponible (red, 429, 5xx). La página no
 * pierde el intento y la corrida se detiene: se reintenta en el próximo disparo.
 */
export class PaperReaderError extends Error {
  constructor(message: string, readonly transient = false) {
    super(message)
    this.name = "PaperReaderError"
  }
}

const asText = (value: unknown): string | null => (value == null ? null : String(value).slice(0, 80))

/**
 * La respuesta del modelo como valores por campo. Acepta el JSON envuelto en
 * un bloque de código o con texto alrededor (modelos sin salida estructurada).
 * Exportada para las pruebas.
 */
export function parseReaderContent(content: string): HeaderValues {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    const start = content.indexOf("{")
    const end = content.lastIndexOf("}")
    try {
      if (start < 0 || end <= start) throw new Error("sin objeto")
      parsed = JSON.parse(content.slice(start, end + 1))
    } catch {
      throw new PaperReaderError("El lector no devolvió JSON.")
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new PaperReaderError("El lector devolvió un JSON inesperado.")
  const value = parsed as Record<string, unknown>
  return {
    fecha: asText(value.fecha),
    equipo: asText(value.codigo_equipo),
    turno: asText(value.turno),
    inicio: asText(value.horometro_inicio),
    termino: asText(value.horometro_termino),
  }
}

export interface ReaderResult { values: HeaderValues; model: string | null; ms: number }

/** `true` si el lector puede atender. El local responde `/health` (503 mientras carga el modelo); uno externo con llave se da por disponible. */
export async function paperReaderHealthy(config: PaperReaderConfig, timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  if (config.provider !== "local") return true
  try {
    const response = await fetch(`${config.url}/health`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" })
    return response.ok
  } catch {
    return false
  }
}

/** Transcribe el mosaico del encabezado. Lanza `PaperReaderError` si el proveedor falla o responde mal. */
export async function transcribeHeaderMosaic(config: PaperReaderConfig, mosaic: Buffer): Promise<ReaderResult> {
  const started = Date.now()
  const image = mosaic.toString("base64")
  let result: Omit<ReaderResult, "ms">
  if (config.provider === "local") {
    result = await chatCompletions({ url: `${config.url}/v1/chat/completions`, model: "lector-manuscrito", image, local: true })
    // llama-server informa la ruta del GGUF: basta el nombre del archivo.
    result.model = result.model?.split("/").pop() ?? null
  } else if (config.provider === "anthropic") {
    result = await anthropicMessages(new Anthropic({ apiKey: config.apiKey, timeout: READ_TIMEOUT_MS, maxRetries: 1 }), config, image, true)
  } else {
    const endpoint = await commandCodeEndpoint(config.apiKey, config.model)
    result = endpoint === "messages"
      ? await anthropicMessages(commandCodeClient(config.apiKey), config, image, isClaudeModel(config.model))
      : await chatCompletions({
        url: `${COMMANDCODE_BASE_URL}/v1/chat/completions`,
        model: config.model,
        image,
        apiKey: config.apiKey,
        effort: config.effort,
      })
  }
  return { ...result, ms: Date.now() - started }
}

/* ── Formato OpenAI: llama.cpp local y `/chat/completions` de Command Code ── */

async function chatCompletions(options: {
  url: string
  model: string
  image: string
  local?: boolean
  apiKey?: string
  effort?: PaperReaderEffort
}): Promise<Omit<ReaderResult, "ms">> {
  const label = options.local ? "El lector de letra manuscrita" : "Command Code"
  let response: Response
  try {
    response = await fetch(options.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      body: JSON.stringify({
        model: options.model,
        // El local se midió con temperatura 0; a uno externo no se le impone.
        ...(options.local ? { temperature: 0, max_tokens: 200 } : { max_tokens: 4000 }),
        ...(options.effort ? { reasoning_effort: options.effort } : {}),
        response_format: { type: "json_schema", json_schema: { name: "campos", schema: SCHEMA } },
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${options.image}` } },
            { type: "text", text: options.local ? PROMPT : PROMPT + JSON_ONLY },
          ],
        }],
      }),
    })
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "no respondió a tiempo" : "no está disponible"
    // El local tiene `/health` antes de cada corrida: si falla a mitad, la falla gasta el intento como siempre.
    throw new PaperReaderError(`${label} ${reason}.`, !options.local)
  }
  if (!response.ok) {
    const detail = options.local ? "" : await errorDetail(response)
    throw new PaperReaderError(`${label} respondió ${response.status}${detail}.`, !options.local && (response.status === 429 || response.status >= 500))
  }
  const body = await response.json().catch(() => null) as {
    model?: unknown
    choices?: { message?: { content?: unknown } }[]
  } | null
  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== "string") throw new PaperReaderError(`${label} no devolvió texto.`)
  return { values: parseReaderContent(content), model: typeof body?.model === "string" ? body.model : options.model }
}

async function errorDetail(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: { message?: unknown } | string } | null
  const message = typeof body?.error === "string" ? body.error : body?.error?.message
  return typeof message === "string" && message ? `: ${message.slice(0, 160)}` : ""
}

/* ── Formato Anthropic: la API de Anthropic y `/messages` de Command Code ── */

const isClaudeModel = (model: string) => model.toLowerCase().startsWith("claude-")

function commandCodeClient(apiKey: string): Anthropic {
  // El SDK agrega `/v1/messages` y manda la llave como Bearer, que Command Code acepta en toda ruta.
  return new Anthropic({ apiKey, baseURL: COMMANDCODE_BASE_URL, timeout: READ_TIMEOUT_MS, maxRetries: 1 })
}

async function anthropicMessages(
  client: Anthropic,
  config: Extract<PaperReaderConfig, { provider: "anthropic" | "commandcode" }>,
  image: string,
  structured: boolean,
): Promise<Omit<ReaderResult, "ms">> {
  const label = config.provider === "anthropic" ? "La API de Anthropic" : "Command Code"
  const outputConfig: Anthropic.OutputConfig = {
    ...(structured ? { format: { type: "json_schema", schema: ANTHROPIC_SCHEMA } } : {}),
    ...(config.effort ? { effort: config.effort } : {}),
  }
  let message: Anthropic.Message
  try {
    message = await client.messages.create({
      model: config.model,
      // Holgado: en los modelos que siempre razonan, el razonamiento cuenta contra este tope.
      max_tokens: 16000,
      ...(Object.keys(outputConfig).length > 0 ? { output_config: outputConfig } : {}),
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          { type: "text", text: structured ? PROMPT : PROMPT + JSON_ONLY },
        ],
      }],
    })
  } catch (error) {
    throw anthropicError(label, error)
  }
  if (message.stop_reason === "refusal") throw new PaperReaderError(`${label} se negó a leer la página.`)
  if (message.stop_reason === "max_tokens") throw new PaperReaderError(`${label} cortó la respuesta por largo.`)
  const text = message.content.filter((block) => block.type === "text").map((block) => block.text).join("")
  if (!text) throw new PaperReaderError(`${label} no devolvió texto.`)
  return { values: parseReaderContent(text), model: message.model }
}

/** El motivo que da la API (p. ej. «invalid x-api-key»), sin nada que parezca una llave. */
function apiReason(error: InstanceType<typeof Anthropic.APIError>): string {
  const body = error.error as { error?: { message?: unknown } } | undefined
  const message = typeof body?.error?.message === "string" ? body.error.message : ""
  const clean = message.replace(/\b(sk|cc)[-_][\w-]{8,}/gi, "…").trim().slice(0, 160)
  return clean ? ` (${clean})` : ""
}

function anthropicError(label: string, error: unknown): PaperReaderError {
  if (error instanceof Anthropic.AuthenticationError) return new PaperReaderError(`${label} rechazó la llave${apiReason(error)}.`)
  if (error instanceof Anthropic.PermissionDeniedError) return new PaperReaderError(`${label} no permite usar este modelo con la llave${apiReason(error)}.`)
  if (error instanceof Anthropic.NotFoundError) return new PaperReaderError(`${label} no conoce el modelo.`)
  if (error instanceof Anthropic.RateLimitError) return new PaperReaderError(`${label} limitó las consultas.`, true)
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new PaperReaderError(`${label} no respondió a tiempo.`, true)
  if (error instanceof Anthropic.APIConnectionError) return new PaperReaderError(`${label} no está disponible.`, true)
  if (error instanceof Anthropic.InternalServerError) return new PaperReaderError(`${label} tuvo un error (${error.status}).`, true)
  if (error instanceof Anthropic.APIError) {
    return new PaperReaderError(`${label} respondió ${error.status ?? "con error"}: ${error.message.slice(0, 160)}`)
  }
  return new PaperReaderError(`${label} falló: ${error instanceof Error ? error.message.slice(0, 160) : "error desconocido"}`)
}

/* ── Catálogo de Command Code ─────────────────────────────────────────────── */

export interface CommandCodeModel extends PaperReaderModelOption {
  /** Rutas que acepta según el catálogo (`messages`, `chat_completions`); vacío si no lo dice. */
  endpoints: ("messages" | "chat_completions")[]
  /** `true`/`false` si el catálogo dice si recibe imágenes; `null` si no lo dice. */
  vision: boolean | null
}

const CATALOG_TTL_MS = 60 * 60_000
let catalogCache: { key: string; at: number; models: CommandCodeModel[] } | null = null

function endpointsOf(raw: unknown): CommandCodeModel["endpoints"] {
  const list = Array.isArray(raw) ? raw.map(String) : []
  const out: CommandCodeModel["endpoints"] = []
  if (list.some((value) => /messages/i.test(value))) out.push("messages")
  if (list.some((value) => /chat/i.test(value))) out.push("chat_completions")
  return out
}

function visionOf(entry: Record<string, unknown>): boolean | null {
  const architecture = entry.architecture as Record<string, unknown> | undefined
  const capabilities = entry.capabilities as Record<string, unknown> | undefined
  const modalities = entry.input_modalities ?? entry.modalities ?? architecture?.input_modalities
  if (Array.isArray(modalities)) return modalities.map(String).some((value) => /image|vision/i.test(value))
  for (const flag of [capabilities?.vision, capabilities?.image_input, entry.supports_vision, entry.vision]) {
    if (typeof flag === "boolean") return flag
    if (flag && typeof flag === "object" && "supported" in flag) return Boolean((flag as { supported: unknown }).supported)
  }
  return null
}

/** Exportada para las pruebas: el catálogo de `/provider/v1/models`, leído sin suponer más que un `id`. */
export function parseCommandCodeCatalog(body: unknown): CommandCodeModel[] {
  const list = Array.isArray(body) ? body : (body as { data?: unknown; models?: unknown } | null)?.data ?? (body as { models?: unknown } | null)?.models
  if (!Array.isArray(list)) return []
  return list.flatMap((item): CommandCodeModel[] => {
    if (!item || typeof item !== "object") return []
    const entry = item as Record<string, unknown>
    if (typeof entry.id !== "string" || !entry.id) return []
    const name = typeof entry.name === "string" && entry.name ? entry.name : typeof entry.display_name === "string" ? entry.display_name : entry.id
    return [{ id: entry.id, label: name, endpoints: endpointsOf(entry.supported_endpoints), vision: visionOf(entry) }]
  })
}

/** El catálogo vivo de Command Code (una hora en memoria). Lanza `PaperReaderError` si no responde o rechaza la llave. */
export async function listCommandCodeModels(apiKey: string, options: { fresh?: boolean } = {}): Promise<CommandCodeModel[]> {
  if (!options.fresh && catalogCache?.key === apiKey && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.models
  let response: Response
  try {
    response = await fetch(`${COMMANDCODE_BASE_URL}/v1/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new PaperReaderError("Command Code no está disponible.", true)
  }
  if (response.status === 401 || response.status === 403) throw new PaperReaderError("Command Code rechazó la llave.")
  if (!response.ok) throw new PaperReaderError(`Command Code respondió ${response.status}.`, response.status === 429 || response.status >= 500)
  const models = parseCommandCodeCatalog(await response.json().catch(() => null))
  catalogCache = { key: apiKey, at: Date.now(), models }
  return models
}

/** Olvida el catálogo guardado en memoria (pruebas). */
export function forgetCommandCodeCatalog(): void {
  catalogCache = null
}

/**
 * Por qué ruta se le habla a un modelo de Command Code. Manda el catálogo
 * (`supported_endpoints`), prefiriendo `/messages` si acepta las dos; sin
 * catálogo, los Claude van por `/messages` (por `/chat/completions` dan 400).
 */
export async function commandCodeEndpoint(apiKey: string, model: string): Promise<"messages" | "chat_completions"> {
  const fallback = isClaudeModel(model) ? "messages" : "chat_completions"
  const catalog = await listCommandCodeModels(apiKey).catch(() => [])
  const entry = catalog.find((item) => item.id.toLowerCase() === model.toLowerCase())
  if (!entry || entry.endpoints.length === 0) return fallback
  return entry.endpoints.includes("messages") ? "messages" : "chat_completions"
}

/* ── «Probar conexión» ────────────────────────────────────────────────────── */

/** Comprueba sin leer ninguna página que el proveedor responde, acepta la llave y conoce el modelo. Devuelve el texto para la pantalla. */
export async function testPaperReader(config: PaperReaderConfig): Promise<string> {
  if (config.provider === "local") {
    if (!(await paperReaderHealthy(config))) throw new PaperReaderError("El lector local no responde (o todavía está cargando el modelo).")
    return "El lector local responde y tiene el modelo cargado."
  }
  if (config.provider === "anthropic") {
    try {
      const model = await new Anthropic({ apiKey: config.apiKey, timeout: 10_000, maxRetries: 0 }).models.retrieve(config.model)
      return `La API de Anthropic aceptó la llave y ofrece ${model.display_name}.`
    } catch (error) {
      throw anthropicError("La API de Anthropic", error)
    }
  }
  // El catálogo de Command Code es público: responde aunque la llave sea falsa.
  // La llave se prueba con una consulta mínima de texto, que sí la exige.
  const catalog = await listCommandCodeModels(config.apiKey, { fresh: true })
  const entry = catalog.find((item) => item.id.toLowerCase() === config.model.toLowerCase())
  if (catalog.length > 0 && !entry) throw new PaperReaderError(`Command Code no ofrece el modelo ${config.model}.`)
  if (entry?.vision === false) throw new PaperReaderError(`El modelo ${config.model} de Command Code no recibe imágenes.`)
  await commandCodePing(config)
  return `Command Code aceptó la llave y respondió con ${entry?.label ?? config.model}.`
}

/** Una consulta de una palabra por la ruta del modelo: basta para que Command Code valide la llave y el modelo. */
async function commandCodePing(config: Extract<PaperReaderConfig, { provider: "commandcode" }>): Promise<void> {
  const prompt = "Responde sólo: ok"
  if ((await commandCodeEndpoint(config.apiKey, config.model)) === "messages") {
    try {
      // Un corte por largo también prueba la llave: lo que importa es que no la rechace.
      await commandCodeClient(config.apiKey).messages.create({
        model: config.model, max_tokens: 64, messages: [{ role: "user", content: prompt }],
      }, { timeout: 30_000, maxRetries: 0 })
    } catch (error) {
      throw anthropicError("Command Code", error)
    }
    return
  }
  let response: Response
  try {
    response = await fetch(`${COMMANDCODE_BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({ model: config.model, max_tokens: 64, messages: [{ role: "user", content: prompt }] }),
    })
  } catch {
    throw new PaperReaderError("Command Code no está disponible.", true)
  }
  if (response.status === 401 || response.status === 403) throw new PaperReaderError("Command Code rechazó la llave.")
  if (!response.ok) throw new PaperReaderError(`Command Code respondió ${response.status}${await errorDetail(response)}.`)
}
