/** Qué lector rige según lo guardado y el `.env` (sin BD: `settingsFromValues` es puro). */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

const { autoRegisterActive, localReaderUrl, paperReaderEnvValues, settingsFromValues } = await import("./paper-reader-settings")

const EMPTY = { provider: "", enabled: "", model: "", effort: "", autoRegister: "", anthropicApiKey: "", commandcodeApiKey: "" }
const ENV = { PAPER_READER_URL: "http://lector-manuscrito:8080/" }

describe("lector de letra: configuración vigente", () => {
  it("sin nada guardado rige el lector local de siempre", () => {
    expect(settingsFromValues({ ...EMPTY, enabled: "true" }, ENV)).toEqual({
      provider: "local", enabled: true, model: "", effort: "", autoRegister: true,
      config: { provider: "local", url: "http://lector-manuscrito:8080" },
    })
  })

  it("`off` o vacío en el .env deja al local sin URL; apagado no hay config", () => {
    for (const off of ["", "off", "OFF", "apagado"]) expect(localReaderUrl({ PAPER_READER_URL: off }), off).toBeNull()
    expect(settingsFromValues({ ...EMPTY, enabled: "true" }, { PAPER_READER_URL: "off" }).config).toBeNull()
    expect(settingsFromValues({ ...EMPTY, enabled: "false" }, ENV)).toMatchObject({ enabled: false, config: null })
  })

  it("Anthropic con llave lee con el modelo y el razonamiento guardados; sin modelo, el de omisión", () => {
    const stored = { ...EMPTY, provider: "anthropic", enabled: "true", model: "claude-haiku-5-5", effort: "high", anthropicApiKey: "sk-ant" }
    expect(settingsFromValues(stored, ENV).config).toEqual({ provider: "anthropic", apiKey: "sk-ant", model: "claude-haiku-5-5", effort: "high" })
    expect(settingsFromValues({ ...stored, model: "" }, ENV).config).toMatchObject({ model: "claude-opus-5-5" })
    // El lector externo no depende de la URL del local.
    expect(settingsFromValues(stored, { PAPER_READER_URL: "" }).config).not.toBeNull()
  })

  it("con Anthropic y sin razonamiento elegido rige el recomendado: Claude Opus 5.5 alto", () => {
    const stored = { ...EMPTY, provider: "anthropic", enabled: "true", anthropicApiKey: "sk-ant" }
    expect(settingsFromValues(stored, ENV)).toMatchObject({
      model: "claude-opus-5-5", effort: "high",
      config: { provider: "anthropic", model: "claude-opus-5-5", effort: "high" },
    })
    // Lo que se elija explícitamente se respeta.
    expect(settingsFromValues({ ...stored, effort: "medium" }, ENV).config).toMatchObject({ effort: "medium" })
    // Command Code sigue con el del modelo: no todos sus modelos aceptan el parámetro.
    const command = { ...EMPTY, provider: "commandcode", enabled: "true", commandcodeApiKey: "cc" }
    expect(settingsFromValues(command, ENV).config).toMatchObject({ effort: "" })
  })

  it("un proveedor externo sin su llave no lee; la llave del otro no sirve", () => {
    const stored = { ...EMPTY, provider: "commandcode", enabled: "true", anthropicApiKey: "sk-ant" }
    expect(settingsFromValues(stored, ENV)).toMatchObject({ provider: "commandcode", config: null })
    expect(settingsFromValues({ ...stored, commandcodeApiKey: "cc" }, ENV).config).toMatchObject({ provider: "commandcode", apiKey: "cc" })
  })

  it("valores desconocidos caen a lo seguro: proveedor local y razonamiento del modelo", () => {
    expect(settingsFromValues({ ...EMPTY, provider: "openai", effort: "turbo", enabled: "true" }, ENV)).toMatchObject({ provider: "local", effort: "" })
  })

  it("el .env es el respaldo: proveedor, modelo, razonamiento y llaves (el GGUF local no se confunde con el modelo)", () => {
    const env = {
      PAPER_READER_URL: "http://lector-manuscrito:8080",
      PAPER_READER_PROVIDER: " Anthropic ",
      PAPER_READER_AI_MODEL: "claude-haiku-5-5",
      PAPER_READER_MODEL: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
      PAPER_READER_EFFORT: "LOW",
      PAPER_READER_ANTHROPIC_API_KEY: "sk-ant-env",
      PAPER_READER_COMMANDCODE_API_KEY: "cc-env",
    }
    const values = paperReaderEnvValues(env)
    expect(values).toEqual({
      enabled: "true", provider: "anthropic", model: "claude-haiku-5-5", effort: "low", autoRegister: undefined,
      anthropicApiKey: "sk-ant-env", commandcodeApiKey: "cc-env",
    })
    // Así lo combina `readSettingsGroup` cuando no hay nada guardado.
    const resolved = { ...EMPTY, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? ""])) }
    expect(settingsFromValues(resolved, env).config).toEqual({ provider: "anthropic", apiKey: "sk-ant-env", model: "claude-haiku-5-5", effort: "low" })
    expect(paperReaderEnvValues({ PAPER_READER_URL: "off" })).toMatchObject({ enabled: "false", provider: undefined, anthropicApiKey: undefined })
  })

  it("registrar solas las páginas limpias: encendido salvo que se apague, y sólo rige con Claude", () => {
    const anthropic = { ...EMPTY, provider: "anthropic", enabled: "true", anthropicApiKey: "sk-ant" }
    expect(autoRegisterActive(settingsFromValues(anthropic, ENV))).toBe(true)
    expect(autoRegisterActive(settingsFromValues({ ...anthropic, autoRegister: "false" }, ENV))).toBe(false)
    // Sin llave no hay lector, y con el lector apagado tampoco se registra nada solo.
    expect(autoRegisterActive(settingsFromValues({ ...anthropic, anthropicApiKey: "" }, ENV))).toBe(false)
    expect(autoRegisterActive(settingsFromValues({ ...anthropic, enabled: "false" }, ENV))).toBe(false)
    // Con el lector local o con Command Code no se midió contra los papeles: no aplica aunque esté encendido.
    expect(settingsFromValues({ ...EMPTY, enabled: "true" }, ENV).autoRegister).toBe(true)
    expect(autoRegisterActive(settingsFromValues({ ...EMPTY, enabled: "true" }, ENV))).toBe(false)
    expect(autoRegisterActive(settingsFromValues({ ...EMPTY, provider: "commandcode", enabled: "true", commandcodeApiKey: "cc" }, ENV))).toBe(false)
    // El .env lo apaga con los mismos valores que el interruptor del lector.
    for (const off of ["off", "false", "0", "no", "apagado"]) expect(paperReaderEnvValues({ PAPER_READER_AUTO_REGISTER: off }).autoRegister, off).toBe("false")
    expect(paperReaderEnvValues({ PAPER_READER_AUTO_REGISTER: "on" }).autoRegister).toBe("true")
    expect(paperReaderEnvValues({}).autoRegister).toBeUndefined()
  })
})
