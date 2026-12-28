import Anthropic from "@anthropic-ai/sdk"
import { formatDate } from "@/lib/utils"
import type { HeaderValues } from "./header-read"
import { DETAIL_FIELDS, type DetailValues } from "./detail-read"
import { ANTHROPIC_READER_MODELS, type PaperReaderEffort, type PaperReaderModelOption } from "./paper-reader-options"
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
 * Los tres reciben el mismo mosaico y el mismo texto, y devuelven los campos
 * tal cual: las reglas de `header-read.ts` (encabezado) y `detail-read.ts`
 * (operador, área, control de mantención, observaciones; 2026-12-16) deciden
 * qué se propone. Son dos consultas por página, cada una con su mosaico, para
 * que la del encabezado siga siendo exactamente la que se midió.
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

/** El objeto JSON de la respuesta, también envuelto en un bloque de código o con texto alrededor. */
function parseJsonObject(content: string): Record<string, unknown> {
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
  return parsed as Record<string, unknown>
}

/**
 * La respuesta del modelo como valores por campo. Acepta el JSON envuelto en
 * un bloque de código o con texto alrededor (modelos sin salida estructurada).
 * Exportada para las pruebas.
 */
export function parseReaderContent(content: string): HeaderValues {
  const value = parseJsonObject(content)
  return {
    fecha: asText(value.fecha),
    equipo: asText(value.codigo_equipo),
    turno: asText(value.turno),
    inicio: asText(value.horometro_inicio),
    termino: asText(value.horometro_termino),
  }
}

/** Topes de largo de lo que se guarda del detalle: un nombre o una casilla, y el texto libre. */
const DETAIL_SHORT = 120
const DETAIL_LONG = 2000

const textUpTo = (value: unknown, max: number): string | null => (value == null ? null : String(value).slice(0, max))

/** La respuesta de la consulta del detalle (exportada para las pruebas). `area_trabajo` se guarda como `area`. */
export function parseDetailContent(content: string): DetailValues {
  const value = parseJsonObject(content)
  const out = {} as DetailValues
  for (const field of DETAIL_FIELDS) {
    const raw = field === "area" ? value.area_trabajo : value[field]
    out[field] = textUpTo(raw, field === "observaciones" || field === "solucionado" ? DETAIL_LONG : DETAIL_SHORT)
  }
  return out
}

/* ── Qué se le pide al modelo ─────────────────────────────────────────────── */

/**
 * El texto con que se midió el detalle (2026-12-16, Claude Opus 5.5 sobre las 56
 * páginas): el modelo ve los cuatro recortes, cada uno con sus rótulos impresos.
 * Corrige la ortografía de lo libre porque, transcrito tal cual («parabriza»,
 * «paribrisas no fuciona»), queda ilegible en el reporte y el cruce con las
 * filas no lo encuentra; el nombre y los números no se tocan.
 */
const DETAIL_PROMPT = `La imagen tiene cuatro recortes de un formulario chileno «Reporte de Equipos» llenado a mano, separados por rayas grises. Cada recorte trae impresos sus rótulos. Transcribe lo manuscrito de cada campo:
1. Recorte de arriba (FAENA, OPERADOR, ÁREA DE TRABAJO, HORÓMETRO INICIO): operador es lo escrito en el renglón OPERADOR (el nombre de una persona) y area_trabajo lo escrito en el renglón ÁREA DE TRABAJO. Ignora la faena y los horómetros.
2 y 3. La tabla CONTROL DE MANTENCIÓN, partida en dos mitades: cada valor va en la fila de abajo, bajo su rótulo. faltante_ac_motor (AC. MOTOR), faltante_ac_transmision (AC. TRANSMISIÓN), faltante_ac_corona (AC. CORONA) y faltante_otro (OTRO) son las HR/KM faltantes para la próxima mantención; lavado_hora_1 y lavado_hora_2 (LAVADO, HORA 1 y HORA 2); sopleteo_hora_1, sopleteo_hora_2 y sopleteo_hora_3 (SOPLETEO, HORA 1 a 3); engrase_hora_1 (ENGRASE, HORA 1); carga_combustible (CARGA COMBUSTIBLE, LITROS).
4. Recorte de abajo: observaciones es todo lo escrito bajo OBSERVACIONES y solucionado todo lo escrito bajo SOLUCIONADO DURANTE EL TURNO, renglón por renglón, separados por un salto de línea.
En las observaciones, lo solucionado y el área de trabajo, escribe lo que dice con la ortografía corregida (tildes, s/z/c, letras que faltan o sobran, palabras pegadas o partidas), sin cambiar el sentido ni agregar nada que no esté escrito. El nombre del operador y los números van tal como están escritos. Ignora el texto impreso, las rayas y las firmas. Si un campo está en blanco o no se puede leer, usa null. No inventes valores.`

const DETAIL_KEYS = DETAIL_FIELDS.map((field) => (field === "area" ? "area_trabajo" : field))

const DETAIL_JSON_ONLY = `
Responde sólo con un objeto JSON con las claves ${DETAIL_KEYS.join(", ")} (texto o null), sin nada antes ni después.`

const nullableText = (names: readonly string[]) => ({
  schema: {
    type: "object",
    properties: Object.fromEntries(names.map((name) => [name, { type: ["string", "null"] }])),
    required: [...names],
  },
  anthropic: {
    type: "object",
    properties: Object.fromEntries(names.map((name) => [name, { anyOf: [{ type: "string" }, { type: "null" }] }])),
    required: [...names],
    additionalProperties: false,
  },
})

/** Una consulta: texto, esquema y cómo se lee la respuesta. */
interface ReadTask<T> {
  /** Nombre del esquema para llama.cpp y `/chat/completions`. */
  name: string
  prompt: string
  jsonOnly: string
  schema: object
  anthropicSchema: object
  /** Tope de la respuesta del lector local (el encabezado se midió con 200). */
  localMaxTokens: number
  parse: (content: string) => T
}

const HEADER_TASK: ReadTask<HeaderValues> = {
  name: "campos", prompt: PROMPT, jsonOnly: JSON_ONLY, schema: SCHEMA, anthropicSchema: ANTHROPIC_SCHEMA, localMaxTokens: 200, parse: parseReaderContent,
}

const DETAIL_SCHEMAS = nullableText(DETAIL_KEYS)
const DETAIL_TASK: ReadTask<DetailValues> = {
  name: "detalle",
  prompt: DETAIL_PROMPT,
  jsonOnly: DETAIL_JSON_ONLY,
  schema: DETAIL_SCHEMAS.schema,
  anthropicSchema: DETAIL_SCHEMAS.anthropic,
  // Las observaciones pueden ser varios renglones.
  localMaxTokens: 900,
  parse: parseDetailContent,
}

export interface ReaderResult<T = HeaderValues> { values: T; model: string | null; ms: number }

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
export function transcribeHeaderMosaic(config: PaperReaderConfig, mosaic: Buffer): Promise<ReaderResult<HeaderValues>> {
  return transcribe(config, mosaic, HEADER_TASK)
}

/** Transcribe el mosaico del detalle (operador, área, control de mantención, observaciones y solucionado). */
export function transcribeDetailMosaic(config: PaperReaderConfig, mosaic: Buffer): Promise<ReaderResult<DetailValues>> {
  return transcribe(config, mosaic, DETAIL_TASK)
}

async function transcribe<T>(config: PaperReaderConfig, mosaic: Buffer, task: ReadTask<T>): Promise<ReaderResult<T>> {
  const started = Date.now()
  const image = mosaic.toString("base64")
  let result: Omit<ReaderResult<T>, "ms">
  if (config.provider === "local") {
    result = await chatCompletions({ url: `${config.url}/v1/chat/completions`, model: "lector-manuscrito", image, local: true, task })
    // llama-server informa la ruta del GGUF: basta el nombre del archivo.
    result.model = result.model?.split("/").pop() ?? null
  } else if (config.provider === "anthropic") {
    const effort = await anthropicEffort(config)
    result = await anthropicMessages(new Anthropic({ apiKey: config.apiKey, timeout: READ_TIMEOUT_MS, maxRetries: 1 }), { ...config, effort }, image, true, task)
  } else {
    const endpoint = await commandCodeEndpoint(config.apiKey, config.model)
    result = endpoint === "messages"
      ? await anthropicMessages(commandCodeClient(config.apiKey), config, image, isClaudeModel(config.model), task)
      : await chatCompletions({
        url: `${COMMANDCODE_BASE_URL}/v1/chat/completions`,
        model: config.model,
        image,
        apiKey: config.apiKey,
        effort: config.effort,
        task,
      })
  }
  return { ...result, ms: Date.now() - started }
}

/* ── Formato OpenAI: llama.cpp local y `/chat/completions` de Command Code ── */

async function chatCompletions<T>(options: {
  url: string
  model: string
  image: string
  local?: boolean
  apiKey?: string
  effort?: PaperReaderEffort
  task: ReadTask<T>
}): Promise<Omit<ReaderResult<T>, "ms">> {
  const { task } = options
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
        ...(options.local ? { temperature: 0, max_tokens: task.localMaxTokens } : { max_tokens: 4000 }),
        ...(options.effort ? { reasoning_effort: options.effort } : {}),
        response_format: { type: "json_schema", json_schema: { name: task.name, schema: task.schema } },
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/jpeg;base64,${options.image}` } },
            { type: "text", text: options.local ? task.prompt : task.prompt + task.jsonOnly },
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
  return { values: task.parse(content), model: typeof body?.model === "string" ? body.model : options.model }
}

async function errorDetail(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: { message?: unknown } | string } | null
  const message = typeof body?.error === "string" ? body.error : body?.error?.message
  return typeof message === "string" && message ? `: ${message.slice(0, 160)}` : ""
}

/* ── Formato Anthropic: la API de Anthropic y `/messages` de Command Code ── */

const isClaudeModel = (model: string) => model.toLowerCase().startsWith("claude-")

/**
 * Tope de la respuesta, en tokens. El razonamiento cuenta dentro de él: con
 * 16.000, Claude Sonnet 5.5 con razonamiento máximo gastó todo pensando y no
 * alcanzó a contestar en 4 de 56 páginas (medido 2026-12-16). Con la API de
 * Anthropic la lectura va por streaming, así que un tope alto no choca con el
 * plazo de la conexión: sin streaming, ese plazo corre durante toda la
 * generación; con streaming, sólo hasta que empiezan a llegar datos.
 * Command Code sigue sin streaming y con el tope de antes: no se probó si su
 * servicio acepta streaming ni si sus modelos admiten un tope mayor.
 */
const ANTHROPIC_MAX_TOKENS = 64_000
const COMMANDCODE_MAX_TOKENS = 16_000

function commandCodeClient(apiKey: string): Anthropic {
  // El SDK agrega `/v1/messages` y manda la llave como Bearer, que Command Code acepta en toda ruta.
  return new Anthropic({ apiKey, baseURL: COMMANDCODE_BASE_URL, timeout: READ_TIMEOUT_MS, maxRetries: 1 })
}

async function anthropicMessages<T>(
  client: Anthropic,
  config: Extract<PaperReaderConfig, { provider: "anthropic" | "commandcode" }>,
  image: string,
  structured: boolean,
  task: ReadTask<T>,
): Promise<Omit<ReaderResult<T>, "ms">> {
  const label = config.provider === "anthropic" ? "La API de Anthropic" : "Command Code"
  const outputConfig: Anthropic.OutputConfig = {
    ...(structured ? { format: { type: "json_schema", schema: task.anthropicSchema as Record<string, unknown> } } : {}),
    ...(config.effort ? { effort: config.effort } : {}),
  }
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model: config.model,
    max_tokens: config.provider === "anthropic" ? ANTHROPIC_MAX_TOKENS : COMMANDCODE_MAX_TOKENS,
    ...(Object.keys(outputConfig).length > 0 ? { output_config: outputConfig } : {}),
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
        { type: "text", text: structured ? task.prompt : task.prompt + task.jsonOnly },
      ],
    }],
  }
  let message: Anthropic.Message
  try {
    message = config.provider === "anthropic"
      ? await client.messages.stream(params).finalMessage()
      : await client.messages.create(params)
  } catch (error) {
    throw anthropicError(label, error)
  }
  if (message.stop_reason === "refusal") throw new PaperReaderError(`${label} se negó a leer la página.`)
  if (message.stop_reason === "max_tokens") throw new PaperReaderError(`${label} cortó la respuesta por largo.`)
  // Desde Opus 5.6 y Sonnet 5.6, una respuesta que no calza con el esquema termina así (con 200): puede venir
  // a medias, así que se descarta y la página se reintenta. El SDK instalado todavía no trae el valor en su tipo.
  if ((message.stop_reason as string) === "schema_enforcement_failed") throw new PaperReaderError(`${label} no devolvió los datos en el formato pedido.`)
  const text = message.content.filter((block) => block.type === "text").map((block) => block.text).join("")
  if (!text) throw new PaperReaderError(`${label} no devolvió texto.`)
  return { values: task.parse(text), model: message.model }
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

/* ── Catálogos ────────────────────────────────────────────────────────────── */

const CATALOG_TTL_MS = 60 * 60_000
let anthropicCache: { key: string; at: number; models: PaperReaderModelOption[] } | null = null

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const

/** Los niveles que acepta el modelo; `undefined` si la API no informa sus capacidades. */
function effortsOf(model: Anthropic.ModelInfo): PaperReaderEffort[] | undefined {
  const effort = model.capabilities?.effort
  if (!effort) return undefined
  return effort.supported ? EFFORT_LEVELS.filter((level) => effort[level]?.supported) : []
}

/**
 * Los modelos de la cuenta de Anthropic que sirven para leer (una hora en
 * memoria), del más nuevo al más antiguo. Quedan fuera los que la API declara
 * sin imágenes o sin salida estructurada, que la lectura exige. Lanza
 * `PaperReaderError` si la API no responde o rechaza la llave.
 */
export async function listAnthropicModels(apiKey: string): Promise<PaperReaderModelOption[]> {
  if (anthropicCache?.key === apiKey && Date.now() - anthropicCache.at < CATALOG_TTL_MS) return anthropicCache.models
  const prices = new Map(ANTHROPIC_READER_MODELS.map((model) => [model.id, model.hint]))
  const models: PaperReaderModelOption[] = []
  try {
    for await (const model of new Anthropic({ apiKey, timeout: 10_000, maxRetries: 0 }).models.list({ limit: 100 })) {
      if (model.capabilities?.image_input?.supported === false || model.capabilities?.structured_outputs?.supported === false) continue
      const hint = [
        prices.get(model.id),
        model.retires_at ? `Anthropic lo retira el ${formatDate(model.retires_at)}` : undefined,
      ].filter(Boolean).join(". ")
      const efforts = effortsOf(model)
      models.push({ id: model.id, label: model.display_name || model.id, ...(hint ? { hint } : {}), ...(efforts ? { efforts } : {}) })
    }
  } catch (error) {
    throw anthropicError("La API de Anthropic", error)
  }
  anthropicCache = { key: apiKey, at: Date.now(), models }
  return models
}

/**
 * El razonamiento que se le manda al modelo. Los de la lista de partida aceptan
 * los cinco niveles; para el resto manda el catálogo, porque la API rechaza la
 * consulta entera si el modelo no acepta el nivel. Sin catálogo, va el elegido.
 */
async function anthropicEffort(config: Extract<PaperReaderConfig, { provider: "anthropic" }>): Promise<PaperReaderEffort> {
  if (!config.effort || ANTHROPIC_READER_MODELS.some((model) => model.id === config.model)) return config.effort
  const catalog = await listAnthropicModels(config.apiKey).catch(() => [])
  const efforts = catalog.find((model) => model.id === config.model)?.efforts
  return !efforts || efforts.includes(config.effort) ? config.effort : ""
}

export interface CommandCodeModel extends PaperReaderModelOption {
  /** Rutas que acepta según el catálogo (`messages`, `chat_completions`); vacío si no lo dice. */
  endpoints: ("messages" | "chat_completions")[]
  /** `true`/`false` si el catálogo dice si recibe imágenes; `null` si no lo dice. */
  vision: boolean | null
}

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

/** Olvida los catálogos guardados en memoria (pruebas). */
export function forgetReaderCatalogs(): void {
  catalogCache = null
  anthropicCache = null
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
