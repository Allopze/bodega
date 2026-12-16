/** El cliente del lector con `fetch` simulado: lo que manda a cada proveedor y cómo falla. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  commandCodeEndpoint,
  forgetCommandCodeCatalog,
  PaperReaderError,
  paperReaderHealthy,
  parseCommandCodeCatalog,
  parseDetailContent,
  parseReaderContent,
  testPaperReader,
  transcribeDetailMosaic,
  transcribeHeaderMosaic,
} from "./paper-reader-client"
import type { PaperReaderConfig } from "./paper-reader-settings"

const URL = "http://lector-manuscrito:8080"
const LOCAL: PaperReaderConfig = { provider: "local", url: URL }
const ANTHROPIC: PaperReaderConfig = { provider: "anthropic", apiKey: "sk-ant-prueba", model: "claude-opus-5-5", effort: "low" }
const CMD_CLAUDE: PaperReaderConfig = { provider: "commandcode", apiKey: "cc-prueba", model: "claude-sonnet-5-5", effort: "" }
const CMD_GEMINI: PaperReaderConfig = { provider: "commandcode", apiKey: "cc-prueba", model: "google/gemini-3.8-flash", effort: "high" }

const FIELDS = { fecha: "8-12-26", codigo_equipo: "H-13", turno: "D", horometro_inicio: "6702", horometro_termino: null }
const VALUES = { fecha: "8-12-26", equipo: "H-13", turno: "D", inicio: "6702", termino: null }

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

function anthropicReply(text: string, extra: Record<string, unknown> = {}) {
  return reply({
    id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5",
    content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 }, ...extra,
  })
}

/** La respuesta de la API de Anthropic por streaming (SSE): así lee la app desde el 2026-12-16. */
function anthropicStream(text: string, extra: { stop_reason?: string; model?: string } = {}) {
  const model = extra.model ?? "claude-opus-5-5"
  const events: [string, unknown][] = [
    ["message_start", {
      type: "message_start",
      message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } },
    }],
    ...(text ? [
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ] as [string, unknown][] : []),
    ["message_delta", { type: "message_delta", delta: { stop_reason: extra.stop_reason ?? "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } }],
    ["message_stop", { type: "message_stop" }],
  ]
  const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("")
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
}

/** URL, cabeceras y cuerpo de la llamada `n` del `fetch` simulado (el SDK pasa un `Request` o url + init). */
function call(fetchMock: ReturnType<typeof vi.fn>, n = 0) {
  const [input, init] = fetchMock.mock.calls[n]!
  const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input)
  // El SDK entrega un `Headers` propio: se lee con su `get`, no copiándolo.
  const raw = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  const headers = raw && typeof raw.get === "function" ? raw as Headers : new Headers(raw)
  const body = init?.body ? JSON.parse(String(init.body)) : null
  return { url, headers, body }
}

beforeEach(() => forgetCommandCodeCatalog())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("lector local", () => {
  it("/health: sano con 200; con 503 (cargando el modelo) o sin red, no", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", fetchMock)
    expect(await paperReaderHealthy(LOCAL)).toBe(true)
    expect(await paperReaderHealthy(LOCAL)).toBe(false)
    expect(await paperReaderHealthy(LOCAL)).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith(`${URL}/health`, expect.objectContaining({ cache: "no-store" }))
  })

  it("/health acepta un tope propio (la cola y la revisión no esperan 5 s)", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })))
    await paperReaderHealthy(LOCAL, 1_500)
    expect(timeout).toHaveBeenCalledWith(1_500)
    timeout.mockRestore()
  })

  it("un proveedor externo con llave se da por disponible sin preguntar", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(await paperReaderHealthy(ANTHROPIC)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("manda la imagen y el esquema con temperatura 0, y devuelve los campos con el nombre del modelo", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({
      model: "/models/Qwen3VL-2B-Instruct-Q4_K_M.gguf",
      choices: [{ message: { content: JSON.stringify(FIELDS) } }],
    }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await transcribeHeaderMosaic(LOCAL, Buffer.from("jpeg"))

    expect(result.values).toEqual(VALUES)
    expect(result.model).toBe("Qwen3VL-2B-Instruct-Q4_K_M.gguf")
    const { url, body } = call(fetchMock)
    expect(url).toBe(`${URL}/v1/chat/completions`)
    expect(body).toMatchObject({ temperature: 0, max_tokens: 200, response_format: { type: "json_schema" } })
    expect(body.reasoning_effort).toBeUndefined()
    expect(body.response_format.json_schema.schema.required).toEqual(["fecha", "codigo_equipo", "turno", "horometro_inicio", "horometro_termino"])
    expect(body.messages[0].content[0]).toEqual({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from("jpeg").toString("base64")}` } })
    expect(body.messages[0].content[1].text).toContain("Reporte de Equipos")
  })

  it("un error HTTP, una caída o una respuesta sin texto son PaperReaderError que gastan el intento", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ error: "x" }, 500)))
    const error = await transcribeHeaderMosaic(LOCAL, Buffer.from("x")).catch((caught: unknown) => caught)
    expect(error).toEqual(new PaperReaderError("El lector de letra manuscrita respondió 500."))
    expect((error as PaperReaderError).transient).toBe(false)

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))
    await expect(transcribeHeaderMosaic(LOCAL, Buffer.from("x"))).rejects.toMatchObject({ message: expect.stringMatching(/no está disponible/), transient: false })

    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" })
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeout))
    await expect(transcribeHeaderMosaic(LOCAL, Buffer.from("x"))).rejects.toThrow(/no respondió a tiempo/)

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ choices: [] })))
    await expect(transcribeHeaderMosaic(LOCAL, Buffer.from("x"))).rejects.toThrow(/no devolvió texto/)
  })
})

describe("API de Anthropic", () => {
  it("manda la imagen, la salida estructurada y el razonamiento elegido con la llave, por streaming y con tope holgado", async () => {
    const fetchMock = vi.fn().mockResolvedValue(anthropicStream(JSON.stringify(FIELDS)))
    vi.stubGlobal("fetch", fetchMock)

    const result = await transcribeHeaderMosaic(ANTHROPIC, Buffer.from("jpeg"))

    expect(result).toMatchObject({ values: VALUES, model: "claude-opus-5-5" })
    const { url, headers, body } = call(fetchMock)
    expect(url).toBe("https://api.anthropic.com/v1/messages")
    // El SDK 1.x manda la llave como Bearer.
    expect(headers.get("authorization")).toBe("Bearer sk-ant-prueba")
    expect(body.model).toBe("claude-opus-5-5")
    expect(body.temperature).toBeUndefined()
    expect(body.output_config.effort).toBe("low")
    expect(body.output_config.format).toMatchObject({ type: "json_schema", schema: { additionalProperties: false } })
    expect(body.messages[0].content[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from("jpeg").toString("base64") } })
    // El razonamiento cuenta dentro del tope: con 16.000, Sonnet 5.5 máximo se quedaba sin respuesta.
    expect(body.stream).toBe(true)
    expect(body.max_tokens).toBe(64000)
  })

  it("con el razonamiento del modelo no manda `effort`", async () => {
    const fetchMock = vi.fn().mockResolvedValue(anthropicStream(JSON.stringify(FIELDS)))
    vi.stubGlobal("fetch", fetchMock)
    await transcribeHeaderMosaic({ ...ANTHROPIC, effort: "" }, Buffer.from("jpeg"))
    expect(call(fetchMock).body.output_config.effort).toBeUndefined()
  })

  it("llave rechazada, negativa y respuesta cortada fallan sin aplazar; el límite de consultas aplaza", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401)))
    await expect(transcribeHeaderMosaic(ANTHROPIC, Buffer.from("x"))).rejects.toMatchObject({ message: "La API de Anthropic rechazó la llave (invalid x-api-key).", transient: false })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ type: "error", error: { type: "authentication_error", message: "bad key sk-ant-api03-abcdefghijkl" } }, 401)))
    await expect(transcribeHeaderMosaic(ANTHROPIC, Buffer.from("x"))).rejects.toMatchObject({ message: "La API de Anthropic rechazó la llave (bad key …)." })

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(anthropicStream("", { stop_reason: "refusal" })))
    await expect(transcribeHeaderMosaic(ANTHROPIC, Buffer.from("x"))).rejects.toThrow(/se negó/)

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(anthropicStream("{", { stop_reason: "max_tokens" })))
    await expect(transcribeHeaderMosaic(ANTHROPIC, Buffer.from("x"))).rejects.toThrow(/cortó/)

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow" } }), {
      status: 429, headers: { "content-type": "application/json", "retry-after-ms": "0" },
    })))
    await expect(transcribeHeaderMosaic(ANTHROPIC, Buffer.from("x"))).rejects.toMatchObject({ transient: true })
  })

  it("«Probar conexión» consulta el modelo, no lee ninguna página", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({ id: "claude-opus-5-5", display_name: "Claude Opus 5.5", type: "model", created_at: "2026-01-01T00:00:00Z" }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await testPaperReader(ANTHROPIC)).toMatch(/aceptó la llave y ofrece Claude Opus 5.5/)
    expect(call(fetchMock).url).toBe("https://api.anthropic.com/v1/models/claude-opus-5-5")
  })
})

describe("Command Code", () => {
  it("un modelo Claude va por /messages con salida estructurada", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply({ data: [] }))
      .mockResolvedValueOnce(anthropicReply(JSON.stringify(FIELDS), { model: "claude-sonnet-5-5" }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await transcribeHeaderMosaic(CMD_CLAUDE, Buffer.from("jpeg"))

    expect(result).toMatchObject({ values: VALUES, model: "claude-sonnet-5-5" })
    expect(call(fetchMock, 0).url).toBe("https://api.commandcode.ai/provider/v1/models")
    const { url, headers, body } = call(fetchMock, 1)
    expect(url).toBe("https://api.commandcode.ai/provider/v1/messages")
    expect(headers.get("authorization")).toBe("Bearer cc-prueba")
    expect(body.output_config).toMatchObject({ format: { type: "json_schema" } })
    expect(body.output_config.effort).toBeUndefined()
    // Command Code sigue sin streaming y con el tope de antes: no se probó otra cosa con su servicio.
    expect(body.stream).toBeUndefined()
    expect(body.max_tokens).toBe(16000)
  })

  it("otro modelo va por /chat/completions con Bearer y `reasoning_effort`, y se acepta el JSON en un bloque de código", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply({ data: [{ id: "google/gemini-3.8-flash", supported_endpoints: ["/chat/completions"] }] }))
      .mockResolvedValueOnce(reply({ model: "google/gemini-3.8-flash", choices: [{ message: { content: "```json\n" + JSON.stringify(FIELDS) + "\n```" } }] }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await transcribeHeaderMosaic(CMD_GEMINI, Buffer.from("jpeg"))

    expect(result).toMatchObject({ values: VALUES, model: "google/gemini-3.8-flash" })
    const { url, headers, body } = call(fetchMock, 1)
    expect(url).toBe("https://api.commandcode.ai/provider/v1/chat/completions")
    expect(headers.get("authorization")).toBe("Bearer cc-prueba")
    expect(body).toMatchObject({ model: "google/gemini-3.8-flash", reasoning_effort: "high" })
    expect(body.temperature).toBeUndefined()
    expect(body.messages[0].content[1].text).toContain("Responde sólo con un objeto JSON")
  })

  it("un 5xx aplaza la página; un 400 la hace fallar con el motivo", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(reply({ data: [] }))
      .mockResolvedValueOnce(reply({ error: { message: "upstream" } }, 502)))
    await expect(transcribeHeaderMosaic(CMD_GEMINI, Buffer.from("x"))).rejects.toMatchObject({ transient: true })

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ error: { message: "model does not support images" } }, 400)))
    await expect(transcribeHeaderMosaic(CMD_GEMINI, Buffer.from("x")))
      .rejects.toMatchObject({ message: "Command Code respondió 400: model does not support images.", transient: false })
  })

  it("la ruta sale del catálogo; sin catálogo, Claude por /messages y el resto por /chat/completions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ data: [
      { id: "zai-org/glm-5.4", supported_endpoints: ["/messages"] },
      { id: "gpt-6.1-terra", supported_endpoints: ["/chat/completions", "/responses"] },
    ] })))
    expect(await commandCodeEndpoint("k", "zai-org/glm-5.4")).toBe("messages")
    expect(await commandCodeEndpoint("k", "gpt-6.1-terra")).toBe("chat_completions")

    forgetCommandCodeCatalog()
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))
    expect(await commandCodeEndpoint("k", "claude-haiku-5-5")).toBe("messages")
    expect(await commandCodeEndpoint("k", "qwen/qwen3.8-27b")).toBe("chat_completions")
  })

  it("el catálogo se lee sin suponer más que el id; reconoce si recibe imágenes", () => {
    expect(parseCommandCodeCatalog({ data: [
      { id: "a/vision", name: "Vision", input_modalities: ["text", "image"] },
      { id: "b/texto", architecture: { input_modalities: ["text"] } },
      { id: "c/nada" },
      { name: "sin id" },
    ] })).toEqual([
      { id: "a/vision", label: "Vision", endpoints: [], vision: true },
      { id: "b/texto", label: "b/texto", endpoints: [], vision: false },
      { id: "c/nada", label: "c/nada", endpoints: [], vision: null },
    ])
    expect(parseCommandCodeCatalog(null)).toEqual([])
  })

  it("«Probar conexión» avisa si el modelo no está en la cuenta o no recibe imágenes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ data: [{ id: "other/model" }] })))
    await expect(testPaperReader(CMD_GEMINI)).rejects.toThrow(/no ofrece el modelo google\/gemini-3.8-flash/)

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ data: [{ id: "google/gemini-3.8-flash", input_modalities: ["text"] }] })))
    await expect(testPaperReader(CMD_GEMINI)).rejects.toThrow(/no recibe imágenes/)
  })

  it("«Probar conexión» no se fía del catálogo (es público): prueba la llave con una consulta mínima", async () => {
    const catalog = reply({ data: [{ id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", supported_endpoints: ["/chat/completions"] }] })
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(catalog.clone())
      .mockResolvedValueOnce(reply({ error: { message: "invalid api key" } }, 401)))
    await expect(testPaperReader(CMD_GEMINI)).rejects.toThrow("Command Code rechazó la llave.")

    forgetCommandCodeCatalog()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(catalog.clone())
      .mockResolvedValueOnce(reply({ choices: [{ message: { content: "ok" } }] }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await testPaperReader(CMD_GEMINI)).toBe("Command Code aceptó la llave y respondió con Gemini 3.8 Flash.")
    const { url, headers, body } = call(fetchMock, 1)
    expect(url).toBe("https://api.commandcode.ai/provider/v1/chat/completions")
    expect(headers.get("authorization")).toBe("Bearer cc-prueba")
    expect(body).toMatchObject({ max_tokens: 64 })
    expect(JSON.stringify(body)).not.toContain("image")
  })

  it("«Probar conexión» de un Claude de Command Code va por /messages; la llave rechazada se dice", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(reply({ data: [] }))
      .mockResolvedValueOnce(reply({ type: "error", error: { type: "authentication_error", message: "bad key" } }, 401)))
    await expect(testPaperReader(CMD_CLAUDE)).rejects.toThrow("Command Code rechazó la llave (bad key).")
  })
})

describe("respuesta del modelo", () => {
  it("el contenido tiene que ser un objeto JSON; los valores se recortan a 80 caracteres", () => {
    expect(() => parseReaderContent("no es json")).toThrow(PaperReaderError)
    expect(() => parseReaderContent("null")).toThrow(/inesperado/)
    expect(() => parseReaderContent("[1]")).toThrow(/inesperado/)
    const values = parseReaderContent(JSON.stringify({ fecha: "x".repeat(200), codigo_equipo: 13 }))
    expect(values.fecha).toHaveLength(80)
    expect(values.equipo).toBe("13")
    expect(values.turno).toBeNull()
  })

  it("acepta el objeto con texto alrededor", () => {
    expect(parseReaderContent(`Aquí va: ${JSON.stringify(FIELDS)} listo.`)).toEqual(VALUES)
  })
})

describe("consulta del detalle", () => {
  const DETAIL = {
    operador: "Javier Garcés C.", area_trabajo: "Transversal", faltante_ac_motor: null, faltante_ac_transmision: null,
    faltante_ac_corona: null, faltante_otro: null, lavado_hora_1: null, lavado_hora_2: null, sopleteo_hora_1: null,
    sopleteo_hora_2: null, sopleteo_hora_3: null, engrase_hora_1: null, carga_combustible: "34",
    observaciones: "Código de falla = #522736-4.", solucionado: null,
  }

  it("al lector local le manda su propio esquema y más tope de respuesta, y guarda el área como `area`", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({ model: "/models/q.gguf", choices: [{ message: { content: JSON.stringify(DETAIL) } }] }))
    vi.stubGlobal("fetch", fetchMock)
    const result = await transcribeDetailMosaic(LOCAL, Buffer.from("jpeg"))
    expect(result.values).toMatchObject({ operador: "Javier Garcés C.", area: "Transversal", carga_combustible: "34", observaciones: "Código de falla = #522736-4." })
    const { body } = call(fetchMock)
    expect(body).toMatchObject({ temperature: 0, max_tokens: 900, response_format: { json_schema: { name: "detalle" } } })
    expect(body.response_format.json_schema.schema.required).toContain("area_trabajo")
    expect(body.response_format.json_schema.schema.required).toContain("carga_combustible")
    expect(body.messages[0].content[1].text).toContain("CONTROL DE MANTENCIÓN")
  })

  it("a la API de Anthropic le pide la salida estructurada del detalle", async () => {
    const fetchMock = vi.fn().mockResolvedValue(anthropicStream(JSON.stringify(DETAIL)))
    vi.stubGlobal("fetch", fetchMock)
    const result = await transcribeDetailMosaic(ANTHROPIC, Buffer.from("jpeg"))
    expect(result.values.operador).toBe("Javier Garcés C.")
    const { body } = call(fetchMock)
    expect(body.output_config.format.schema.required).toContain("observaciones")
    expect(body.output_config.format.schema.additionalProperties).toBe(false)
  })

  it("la respuesta del detalle: con texto alrededor, faltantes como null y tope de largo", () => {
    const values = parseDetailContent(`Listo:\n{"operador":"Ana","area_trabajo":null,"observaciones":"${"x".repeat(2500)}"}`)
    expect(values.operador).toBe("Ana")
    expect(values.area).toBeNull()
    expect(values.carga_combustible).toBeNull()
    expect(values.observaciones).toHaveLength(2000)
    expect(() => parseDetailContent("sin json")).toThrow(PaperReaderError)
  })

  it("la consulta del encabezado no cambió: mismo esquema y tope que lo medido", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({ choices: [{ message: { content: JSON.stringify(FIELDS) } }] }))
    vi.stubGlobal("fetch", fetchMock)
    await transcribeHeaderMosaic(LOCAL, Buffer.from("jpeg"))
    const { body } = call(fetchMock)
    expect(body.max_tokens).toBe(200)
    expect(body.response_format.json_schema.name).toBe("campos")
    expect(parseReaderContent(JSON.stringify(FIELDS))).toEqual(VALUES)
  })
})
