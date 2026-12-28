/**
 * Quién lee la letra del encabezado de los Reportes de turno, administrable
 * desde Mantención › Reportes de turno › «Lector de letra» (2026-12-10).
 *
 * Tres proveedores:
 * - `local`: el `llama-server` del servicio `lector-manuscrito` (Qwen3-VL-2B),
 *   en `PAPER_READER_URL`. Nada sale del servidor. Es el de siempre y el que
 *   rige mientras nadie guarde otra cosa.
 * - `anthropic`: la API de Anthropic (Messages, con el SDK oficial).
 * - `commandcode`: la Provider API de Command Code, que expone `/messages`
 *   (formato Anthropic) y `/chat/completions` (formato OpenAI).
 *
 * Con un proveedor externo sólo sale el MOSAICO del encabezado (los cinco
 * renglones recortados: fecha, equipo, turno y horómetros), nunca la página.
 *
 * Lo guardado desde la pantalla vive en `system_settings` (va en el dump), con
 * las llaves cifradas con el llavero de la aplicación. El `.env` del servidor
 * es el respaldo, como en las demás integraciones: rige mientras nadie guarde
 * ese campo en la plataforma (`PAPER_READER_PROVIDER`, `PAPER_READER_AI_MODEL`,
 * `PAPER_READER_EFFORT`, `PAPER_READER_ANTHROPIC_API_KEY`,
 * `PAPER_READER_COMMANDCODE_API_KEY`). El interruptor sale de
 * `PAPER_READER_URL=off` como antes. `PAPER_READER_MODEL` NO es el modelo
 * externo: es el archivo GGUF del servicio local.
 *
 * Registro automático (2026-12-16): con Claude, las páginas limpias se
 * registran solas salvo que se apague aquí o con `PAPER_READER_AUTO_REGISTER=off`.
 *
 * Cambiar de proveedor o de modelo obliga a volver a medir contra las 56
 * páginas transcritas: las reglas de `header-read.ts` se calibraron con
 * Qwen3-VL-2B.
 */
import {
  clearSettingsGroup,
  defineSettingsGroup,
  readSettingsAdminStatus,
  readSettingsGroup,
  saveSettingsGroup,
  type SettingsActor,
  type SettingsAdminStatus,
  type SettingsChangeResult,
  type SettingsEnvValues,
} from "@/lib/services/encrypted-settings"

import {
  DEFAULT_READER_EFFORT,
  DEFAULT_READER_MODEL,
  isPaperReaderEffort,
  isPaperReaderProvider,
  type PaperReaderEffort,
  type PaperReaderProvider,
} from "./paper-reader-options"

export * from "./paper-reader-options"

type EnvSource = Readonly<Record<string, string | undefined>>

export type PaperReaderSettingField = "provider" | "enabled" | "model" | "effort" | "autoRegister" | "anthropicApiKey" | "commandcodeApiKey"

/** Las llaves están registradas en `settings-secret-keys.ts`. */
export const PAPER_READER_SETTINGS = defineSettingsGroup<PaperReaderSettingField>({
  name: "paper-reader",
  entityType: "paper_reader_settings",
  entityId: "paper-reader",
  fields: {
    provider: { key: "mantencion.paper_reader.provider", secret: false },
    enabled: { key: "mantencion.paper_reader.enabled", secret: false },
    model: { key: "mantencion.paper_reader.model", secret: false },
    effort: { key: "mantencion.paper_reader.effort", secret: false },
    autoRegister: { key: "mantencion.paper_reader.auto_register", secret: false },
    anthropicApiKey: { key: "mantencion.paper_reader.anthropic_api_key", secret: true },
    commandcodeApiKey: { key: "mantencion.paper_reader.commandcode_api_key", secret: true },
  },
})

export type PaperReaderAdminStatus = SettingsAdminStatus<PaperReaderSettingField>

const OFF_VALUES = new Set(["off", "false", "0", "no", "apagado"])

/** URL del lector local; `null` sin valor u `off`. */
export function localReaderUrl(env: EnvSource = process.env): string | null {
  const url = env.PAPER_READER_URL?.trim()
  if (!url || OFF_VALUES.has(url.toLowerCase())) return null
  return url.replace(/\/+$/, "")
}

/** Lo que necesita el cliente para leer. `null` = lector apagado o sin credencial. */
export type PaperReaderConfig =
  | { provider: "local"; url: string }
  | { provider: "anthropic"; apiKey: string; model: string; effort: PaperReaderEffort }
  | { provider: "commandcode"; apiKey: string; model: string; effort: PaperReaderEffort }

export interface PaperReaderSettings {
  provider: PaperReaderProvider
  enabled: boolean
  model: string
  effort: PaperReaderEffort
  /**
   * Registrar solas las páginas limpias (2026-12-16). Encendido salvo que se apague: sólo rige con
   * Claude, el único lector medido contra los papeles (`autoRegisterActive`).
   */
  autoRegister: boolean
  /** Listo para leer: encendido y con lo que el proveedor exige. */
  config: PaperReaderConfig | null
}

/** ¿Se registran solas las páginas limpias? Con el lector encendido, con Claude y con el interruptor. */
export function autoRegisterActive(settings: Pick<PaperReaderSettings, "autoRegister" | "config">): boolean {
  return settings.autoRegister && settings.config?.provider === "anthropic"
}

/** `PAPER_READER_AUTO_REGISTER=off` (o false, 0, no) apaga el registro automático; sin valor rige el de omisión. */
function autoRegisterEnvValue(raw: string | undefined): string | undefined {
  const value = raw?.trim().toLowerCase()
  if (!value) return undefined
  return OFF_VALUES.has(value) ? "false" : "true"
}

/** Exportada para las pruebas. */
export function paperReaderEnvValues(env: EnvSource): SettingsEnvValues<PaperReaderSettingField> {
  const raw = env.PAPER_READER_URL?.trim()
  return {
    // El interruptor de siempre: `PAPER_READER_URL=off` apaga. Sin valor fuera de
    // Docker también, pero ahí el proveedor externo no depende de la URL.
    enabled: raw && OFF_VALUES.has(raw.toLowerCase()) ? "false" : "true",
    provider: env.PAPER_READER_PROVIDER?.trim().toLowerCase(),
    model: env.PAPER_READER_AI_MODEL?.trim(),
    effort: env.PAPER_READER_EFFORT?.trim().toLowerCase(),
    autoRegister: autoRegisterEnvValue(env.PAPER_READER_AUTO_REGISTER),
    anthropicApiKey: env.PAPER_READER_ANTHROPIC_API_KEY?.trim(),
    commandcodeApiKey: env.PAPER_READER_COMMANDCODE_API_KEY?.trim(),
  }
}

export function settingsFromValues(values: Record<PaperReaderSettingField, string>, env: EnvSource = process.env): PaperReaderSettings {
  const providerValue = values.provider.trim()
  const provider: PaperReaderProvider = isPaperReaderProvider(providerValue) ? providerValue : "local"
  const enabled = values.enabled.trim() !== "false"
  const autoRegister = values.autoRegister.trim() !== "false"
  const effortValue = values.effort.trim()
  const chosen: PaperReaderEffort = isPaperReaderEffort(effortValue) ? effortValue : ""
  // Sin razonamiento elegido, el recomendado del proveedor (con Anthropic, alto).
  const effort: PaperReaderEffort = provider === "local" ? chosen : chosen || DEFAULT_READER_EFFORT[provider]
  const model = provider === "local" ? "" : values.model.trim() || DEFAULT_READER_MODEL[provider]

  let config: PaperReaderConfig | null = null
  if (enabled) {
    if (provider === "local") {
      const url = localReaderUrl(env)
      config = url ? { provider, url } : null
    } else {
      const apiKey = (provider === "anthropic" ? values.anthropicApiKey : values.commandcodeApiKey).trim()
      config = apiKey ? { provider, apiKey, model, effort } : null
    }
  }
  return { provider, enabled, model, effort, autoRegister, config }
}

/** Configuración vigente: lo guardado en la plataforma, con el `.env` de respaldo; sin ninguno, el lector local de siempre. */
export async function loadPaperReaderSettings(env: EnvSource = process.env): Promise<PaperReaderSettings> {
  const { values } = await readSettingsGroup(PAPER_READER_SETTINGS, paperReaderEnvValues(env))
  return settingsFromValues(values, env)
}

/** Estado para la pantalla: si hay llave y de dónde viene, nunca la llave. */
export async function readPaperReaderAdminStatus(env: EnvSource = process.env): Promise<PaperReaderAdminStatus> {
  return readSettingsAdminStatus(PAPER_READER_SETTINGS, paperReaderEnvValues(env))
}

/** Las llaves de los proveedores externos (para leer sus catálogos en el servidor); nunca van al navegador. */
export async function loadReaderApiKeys(env: EnvSource = process.env): Promise<{ anthropic: string | null; commandcode: string | null }> {
  const { values } = await readSettingsGroup(PAPER_READER_SETTINGS, paperReaderEnvValues(env))
  return { anthropic: values.anthropicApiKey.trim() || null, commandcode: values.commandcodeApiKey.trim() || null }
}

export interface PaperReaderSettingsInput {
  provider: PaperReaderProvider
  enabled: boolean
  model?: string
  effort: PaperReaderEffort
  /** Registrar solas las páginas limpias; ausente conserva lo guardado. */
  autoRegister?: boolean
  /** Vacío o ausente conserva la llave actual. */
  anthropicApiKey?: string
  commandcodeApiKey?: string
  clearAnthropicApiKey?: boolean
  clearCommandcodeApiKey?: boolean
}

/** Guarda sólo lo que cambió; la auditoría dice qué llave cambió, nunca su valor. */
export async function savePaperReaderSettings(
  input: PaperReaderSettingsInput,
  actor: SettingsActor,
  env: EnvSource = process.env,
): Promise<SettingsChangeResult<PaperReaderSettingField>> {
  const current = await loadPaperReaderSettings(env)
  const model = input.provider === "local" ? "" : input.model?.trim() || DEFAULT_READER_MODEL[input.provider]
  return saveSettingsGroup<PaperReaderSettingField>(PAPER_READER_SETTINGS, {
    set: {
      provider: input.provider !== current.provider ? input.provider : undefined,
      enabled: input.enabled !== current.enabled ? String(input.enabled) : undefined,
      autoRegister: input.autoRegister !== undefined && input.autoRegister !== current.autoRegister ? String(input.autoRegister) : undefined,
      model: model && model !== current.model ? model : undefined,
      anthropicApiKey: input.anthropicApiKey?.trim() || undefined,
      commandcodeApiKey: input.commandcodeApiKey?.trim() || undefined,
      // `effort` vacío (el del modelo) se guarda borrando el valor: no hay `.env` que herede.
      effort: input.effort && input.effort !== current.effort ? input.effort : undefined,
    },
    clear: [
      ...(input.clearAnthropicApiKey ? ["anthropicApiKey" as const] : []),
      ...(input.clearCommandcodeApiKey ? ["commandcodeApiKey" as const] : []),
      ...(!input.effort && current.effort ? ["effort" as const] : []),
    ],
  }, actor)
}

/** Borra lo guardado: vuelve a regir el `.env` del servidor (sin él, el lector local de siempre). */
export async function clearPaperReaderSettings(actor: SettingsActor): Promise<{ changed: boolean }> {
  return clearSettingsGroup(PAPER_READER_SETTINGS, actor)
}
