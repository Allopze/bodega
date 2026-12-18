/**
 * Administración › Lector de letra (2026-12-18). Las dos pruebas de la configuración vivían en la
 * página de Reportes de turno, donde estaba el botón; se movieron con la configuración.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { requirePermission, reader } = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  reader: { status: vi.fn(), settings: vi.fn(), commandCodeKey: vi.fn(), catalog: vi.fn() },
}))

vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRIGE ${url}`) } }))
vi.mock("@/lib/auth/can", () => ({ requirePermission }))
vi.mock("@/lib/services/inspection-forms/paper-reader-settings", () => ({
  readPaperReaderAdminStatus: reader.status,
  loadPaperReaderSettings: reader.settings,
  loadCommandCodeApiKey: reader.commandCodeKey,
  localReaderUrl: () => "http://lector-manuscrito:8080",
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-client", () => ({ listCommandCodeModels: reader.catalog }))
vi.mock("./reader-settings-dialog", () => ({ ReaderSettingsDialog: () => null }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("@/components/ui/page-container", () => ({ PageContainer: () => null }))

import LectorLetraPage from "./page"

type Node = { props: Record<string, unknown> }
const children = (node: Node) => [node.props.children].flat() as Node[]

/** Todo el texto y los valores que llegan a la vista, recorriendo sólo `props` (un elemento de React es circular). */
function strings(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === "string" || typeof value === "number") return [String(value)]
  if (!value || typeof value !== "object" || seen.has(value)) return []
  seen.add(value)
  if (Array.isArray(value)) return value.flatMap((item) => strings(item, seen))
  const source = "props" in value ? (value as Node).props : value
  return Object.values(source as Record<string, unknown>).flatMap((item) => strings(item, seen))
}

/** El diálogo va en las acciones del encabezado; la configuración vigente, en la tarjeta. */
function parts(element: Node) {
  const [header, card] = children(element)
  return { settings: (header!.props.actions as Node).props.settings as Record<string, unknown>, text: strings(card).join(" ") }
}

beforeEach(() => {
  requirePermission.mockReset().mockResolvedValue({ user: { id: "u-1", permissions: ["admin:config"] } })
  for (const mock of Object.values(reader)) mock.mockReset()
  reader.status.mockResolvedValue({ fields: { provider: { source: "system_settings" } }, hasStoredSettings: true, canStoreSecrets: true })
  reader.commandCodeKey.mockResolvedValue(null)
})

describe("/admin/lector-letra", () => {
  it("sin admin:config manda a /forbidden y no lee la configuración", async () => {
    requirePermission.mockRejectedValue(new Error("Forbidden"))
    await expect(LectorLetraPage()).rejects.toThrow("REDIRIGE /forbidden")
    expect(requirePermission).toHaveBeenCalledWith("admin:config")
    expect(reader.status).not.toHaveBeenCalled()
    expect(reader.commandCodeKey).not.toHaveBeenCalled()
  })

  it("entrega la configuración y el catálogo de Command Code, sin ninguna llave", async () => {
    const status = { fields: { provider: { source: "system_settings" } }, hasStoredSettings: true, canStoreSecrets: true }
    reader.status.mockResolvedValue(status)
    reader.settings.mockResolvedValue({
      provider: "commandcode", enabled: true, model: "claude-sonnet-5-5", effort: "low", autoRegister: false,
      config: { provider: "commandcode", apiKey: "cc-secreta", model: "claude-sonnet-5-5", effort: "low" },
    })
    reader.commandCodeKey.mockResolvedValue("cc-secreta")
    reader.catalog.mockResolvedValue([
      { id: "a/vision", label: "Vision", endpoints: [], vision: true },
      { id: "b/texto", label: "Texto", endpoints: [], vision: false },
    ])

    const element = await LectorLetraPage() as unknown as Node
    const { settings, text } = parts(element)

    expect(reader.catalog).toHaveBeenCalledWith("cc-secreta")
    expect(settings).toEqual({
      status, provider: "commandcode", enabled: true, model: "claude-sonnet-5-5", effort: "low", autoRegister: false,
      localUrl: "http://lector-manuscrito:8080",
      commandCodeModels: [{ id: "a/vision", label: "Vision" }],
    })
    expect(strings(element).join(" ")).not.toContain("cc-secreta")
    expect(text).toContain("Command Code")
    expect(text).toContain("Bajo")
  })

  it("con Anthropic muestra el razonamiento guardado y avisa si falta la llave", async () => {
    reader.settings.mockResolvedValue({
      provider: "anthropic", enabled: true, model: "claude-opus-5-5", effort: "high", autoRegister: true, config: null,
    })
    const { text } = parts(await LectorLetraPage() as unknown as Node)
    expect(text).toContain("Claude Opus 5.5")
    expect(text).toContain("Alto")
    expect(text).toContain("Falta la llave")
  })

  it("dice de dónde sale lo que se ve: plataforma, servidor o los dos", async () => {
    reader.settings.mockResolvedValue({ provider: "local", enabled: true, model: "", effort: "", autoRegister: true, config: null })
    reader.status.mockResolvedValue({
      fields: { provider: { source: "environment" }, effort: { source: "system_settings" } }, hasStoredSettings: true, canStoreSecrets: true,
    })
    expect(parts(await LectorLetraPage() as unknown as Node).text).toContain("Parte guardada en la plataforma y parte del servidor (.env)")
    reader.status.mockResolvedValue({ fields: { provider: { source: "environment" } }, hasStoredSettings: false, canStoreSecrets: true })
    expect(parts(await LectorLetraPage() as unknown as Node).text).toContain("Del servidor (.env)")
  })
})
