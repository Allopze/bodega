/** El cliente del lector local (llama-server) con `fetch` simulado: lo que manda y cómo falla. */
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  PaperReaderError,
  paperReaderHealthy,
  paperReaderUrl,
  parseReaderContent,
  transcribeHeaderMosaic,
} from "./paper-reader-client"

const URL = "http://lector-manuscrito:8080"

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("configuración", () => {
  it("vacía u `off` apaga el lector; la barra final no importa", () => {
    for (const off of ["", "  ", "off", "OFF", "false", "0", "apagado"]) {
      vi.stubEnv("PAPER_READER_URL", off)
      expect(paperReaderUrl(), off).toBeNull()
    }
    vi.stubEnv("PAPER_READER_URL", `${URL}/`)
    expect(paperReaderUrl()).toBe(URL)
  })

  it("/health: sano con 200; con 503 (cargando el modelo) o sin red, no", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", fetchMock)
    expect(await paperReaderHealthy(URL)).toBe(true)
    expect(await paperReaderHealthy(URL)).toBe(false)
    expect(await paperReaderHealthy(URL)).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith(`${URL}/health`, expect.objectContaining({ cache: "no-store" }))
  })

  it("/health acepta un tope propio (la cola y la revisión no esperan 5 s)", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })))
    await paperReaderHealthy(URL, 1_500)
    expect(timeout).toHaveBeenCalledWith(1_500)
    timeout.mockRestore()
  })
})

describe("transcripción del mosaico", () => {
  it("manda la imagen y el esquema con temperatura 0, y devuelve los campos con el nombre del modelo", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply({
      model: "/models/Qwen3VL-2B-Instruct-Q4_K_M.gguf",
      choices: [{ message: { content: JSON.stringify({ fecha: "8-12-26", codigo_equipo: "H-13", turno: "D", horometro_inicio: "6702", horometro_termino: null }) } }],
    }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await transcribeHeaderMosaic(URL, Buffer.from("jpeg"))

    expect(result.values).toEqual({ fecha: "8-12-26", equipo: "H-13", turno: "D", inicio: "6702", termino: null })
    expect(result.model).toBe("Qwen3VL-2B-Instruct-Q4_K_M.gguf")
    const [endpoint, init] = fetchMock.mock.calls[0]!
    expect(endpoint).toBe(`${URL}/v1/chat/completions`)
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ temperature: 0, max_tokens: 200, response_format: { type: "json_schema" } })
    expect(body.response_format.json_schema.schema.required).toEqual(["fecha", "codigo_equipo", "turno", "horometro_inicio", "horometro_termino"])
    expect(body.messages[0].content[0]).toEqual({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from("jpeg").toString("base64")}` } })
    expect(body.messages[0].content[1].text).toContain("Reporte de Equipos")
  })

  it("un error HTTP, una caída o una respuesta sin texto son PaperReaderError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ error: "x" }, 500)))
    await expect(transcribeHeaderMosaic(URL, Buffer.from("x"))).rejects.toThrow(new PaperReaderError("El lector de letra manuscrita respondió 500."))

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))
    await expect(transcribeHeaderMosaic(URL, Buffer.from("x"))).rejects.toThrow(/no está disponible/)

    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" })
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeout))
    await expect(transcribeHeaderMosaic(URL, Buffer.from("x"))).rejects.toThrow(/no respondió a tiempo/)

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply({ choices: [] })))
    await expect(transcribeHeaderMosaic(URL, Buffer.from("x"))).rejects.toThrow(/no devolvió texto/)
  })

  it("el contenido tiene que ser un objeto JSON; los valores se recortan a 80 caracteres", () => {
    expect(() => parseReaderContent("no es json")).toThrow(PaperReaderError)
    expect(() => parseReaderContent("null")).toThrow(/inesperado/)
    const values = parseReaderContent(JSON.stringify({ fecha: "x".repeat(200), codigo_equipo: 13 }))
    expect(values.fecha).toHaveLength(80)
    expect(values.equipo).toBe("13")
    expect(values.turno).toBeNull()
  })
})
