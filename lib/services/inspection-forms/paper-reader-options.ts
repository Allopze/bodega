/**
 * Las opciones del lector de letra que también usa la pantalla (proveedores,
 * modelos, niveles de razonamiento). Sin BD ni secretos: el diálogo, que es de
 * cliente, lo importa; lo de servidor vive en `paper-reader-settings.ts`.
 */

export const PAPER_READER_PROVIDERS = ["local", "anthropic", "commandcode"] as const
export type PaperReaderProvider = (typeof PAPER_READER_PROVIDERS)[number]

export const PAPER_READER_PROVIDER_LABEL: Record<PaperReaderProvider, string> = {
  local: "Modelo local",
  anthropic: "API de Anthropic",
  commandcode: "Command Code",
}

/** Razonamiento: `""` deja el del modelo. Los cinco niveles son los de la API de Anthropic. */
export const PAPER_READER_EFFORTS = ["", "low", "medium", "high", "xhigh", "max"] as const
export type PaperReaderEffort = (typeof PAPER_READER_EFFORTS)[number]

export const PAPER_READER_EFFORT_LABEL: Record<PaperReaderEffort, string> = {
  "": "El del modelo",
  low: "Bajo",
  medium: "Medio",
  high: "Alto",
  xhigh: "Muy alto",
  max: "Máximo",
}

export interface PaperReaderModelOption {
  id: string
  label: string
  hint?: string
  /** Niveles de razonamiento que acepta, según el catálogo; `[]` si no acepta ninguno y ausente si no se sabe. */
  efforts?: readonly PaperReaderEffort[]
}

/**
 * Modelos de Anthropic que leen imágenes y aceptan los cinco niveles de
 * razonamiento. Es la lista de partida: con la llave guardada la pantalla trae
 * los de la cuenta (`listAnthropicModels`), así que un modelo nuevo aparece
 * solo. De aquí salen además los precios, que la API no informa.
 */
export const ANTHROPIC_READER_MODELS: readonly PaperReaderModelOption[] = [
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", hint: "US$4 / US$20 por millón de tokens" },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", hint: "US$2 / US$10 por millón de tokens" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", hint: "US$4 / US$20 por millón de tokens" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", hint: "US$2 / US$10 por millón de tokens" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", hint: "US$0,10 / US$0,50 por millón de tokens" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2", hint: "US$8 / US$40 por millón de tokens" },
]

/**
 * Modelos de Command Code con imágenes (según su `--list-models` del
 * 2026-12-10). Es la lista de partida: con la llave guardada la pantalla trae
 * el catálogo vivo de `/provider/v1/models`.
 */
export const COMMANDCODE_READER_MODELS: readonly PaperReaderModelOption[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon" },
  { id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
  { id: "moonshotai/kimi-k2.6", label: "Kimi K2.6" },
  { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B" },
  { id: "nvidia/nemotron-3.5-super-vl", label: "Nemotron 3.5 Super VL" },
  { id: "xiaomi/mimo-v2.6-flash", label: "MiMo V2.6 Flash" },
]

/**
 * El razonamiento que rige si nadie elige otro. Con la API de Anthropic, alto:
 * medido el 2026-12-16 sobre las 56 páginas reales, Claude Opus 5.5 alto sacó
 * las fallas exactas en las dos pasadas por un 5 % más que medio (el de omisión
 * del modelo), y muy alto y máximo tardaron y costaron más sin leer mejor. Con
 * Command Code, el del modelo: no todos sus modelos aceptan el parámetro.
 */
export const DEFAULT_READER_EFFORT: Record<Exclude<PaperReaderProvider, "local">, PaperReaderEffort> = {
  anthropic: "high",
  commandcode: "",
}

/**
 * Los niveles que ofrece la pantalla: con Anthropic siempre uno explícito, sin
 * «El del modelo», y sólo los que acepta el modelo elegido (si se saben).
 */
export function readerEffortsFor(provider: PaperReaderProvider, supported?: readonly PaperReaderEffort[]): readonly PaperReaderEffort[] {
  if (provider !== "anthropic") return PAPER_READER_EFFORTS
  return PAPER_READER_EFFORTS.filter((effort) => effort !== "" && (!supported || supported.includes(effort)))
}

export const DEFAULT_READER_MODEL: Record<Exclude<PaperReaderProvider, "local">, string> = {
  anthropic: "claude-opus-5-5",
  commandcode: "claude-opus-5-5",
}

export const isPaperReaderProvider = (value: string): value is PaperReaderProvider =>
  (PAPER_READER_PROVIDERS as readonly string[]).includes(value)
export const isPaperReaderEffort = (value: string): value is PaperReaderEffort =>
  (PAPER_READER_EFFORTS as readonly string[]).includes(value)
