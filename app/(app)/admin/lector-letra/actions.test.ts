/**
 * Administración › Lector de letra (2026-12-18): las acciones se movieron desde Reportes de turno.
 * Lo que se fija acá es que siguen exigiendo `admin:config` y que, al guardar, refrescan tanto esta
 * página como la cola de Reportes de turno, que es donde se ve lo que el lector propone.
 */
import type { Session } from "next-auth"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guardPermission: vi.fn(),
  revalidatePath: vi.fn(),
  savePaperReaderSettings: vi.fn(),
  clearPaperReaderSettings: vi.fn(),
  loadPaperReaderSettings: vi.fn(),
  testPaperReader: vi.fn(),
  kickPaperHeaderReads: vi.fn(),
  forgetPaperReaderAvailability: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath, revalidateTag: vi.fn() }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: mocks.guardPermission }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/services/inspection-forms/paper-reader-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/paper-reader-settings")>()),
  savePaperReaderSettings: mocks.savePaperReaderSettings,
  clearPaperReaderSettings: mocks.clearPaperReaderSettings,
  loadPaperReaderSettings: mocks.loadPaperReaderSettings,
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/paper-reader-client")>()),
  testPaperReader: mocks.testPaperReader,
}))
vi.mock("@/lib/services/prevention-inspections/paper-header-reads", () => ({
  kickPaperHeaderReads: mocks.kickPaperHeaderReads,
  forgetPaperReaderAvailability: mocks.forgetPaperReaderAvailability,
}))

import { clearPaperReaderSettingsAction, savePaperReaderSettingsAction, testPaperReaderAction } from "./actions"

function session(): Session {
  return {
    user: {
      id: "admin-1", name: "Admin", email: "admin@test.cl", roles: [], permissions: ["admin:config"],
      worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true,
    },
    expires: "2030-01-01T00:00:00.000Z",
  } satisfies Session
}

const DENIED = { session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } }

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const STORED = { provider: "anthropic", enabled: true, config: { provider: "anthropic" } }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.guardPermission.mockResolvedValue({ session: session(), error: null })
  mocks.savePaperReaderSettings.mockResolvedValue({ changed: true, updated: ["effort"], cleared: [] })
  mocks.clearPaperReaderSettings.mockResolvedValue({ changed: true })
  mocks.loadPaperReaderSettings.mockResolvedValue(STORED)
  mocks.testPaperReader.mockResolvedValue("Responde Claude Opus 5.5.")
})

describe("acciones del lector de letra en Administración", () => {
  it("sin `admin:config` no guardan, no restauran ni prueban", async () => {
    mocks.guardPermission.mockResolvedValue(DENIED)
    const saved = await savePaperReaderSettingsAction({ ok: false }, form({ provider: "anthropic", effort: "high" }))
    const cleared = await clearPaperReaderSettingsAction()
    const tested = await testPaperReaderAction()
    for (const result of [saved, cleared, tested]) {
      expect(result).toEqual({ ok: false, message: "Sólo la administración configura el lector de letra." })
    }
    expect(mocks.guardPermission).toHaveBeenCalledWith("admin:config")
    expect(mocks.savePaperReaderSettings).not.toHaveBeenCalled()
    expect(mocks.clearPaperReaderSettings).not.toHaveBeenCalled()
    expect(mocks.testPaperReader).not.toHaveBeenCalled()
  })

  it("guarda a nombre de quien configura y refresca esta página y la cola de Reportes de turno", async () => {
    const result = await savePaperReaderSettingsAction({ ok: false }, form({
      provider: "anthropic", syncEnabled: "on", model: "claude-opus-5-5", effort: "high", autoRegister: "on",
    }))
    expect(result).toEqual({ ok: true, message: "Lector de letra guardado." })
    expect(mocks.savePaperReaderSettings).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "anthropic", enabled: true, effort: "high", autoRegister: true }),
      { userId: "admin-1", userEmail: "admin@test.cl" },
    )
    const paths = mocks.revalidatePath.mock.calls.map(([path]) => path)
    expect(paths).toContain("/admin/lector-letra")
    expect(paths).toContain("/mantencion/reportes-turno")
    // Lo que esperaba lector se lee con lo guardado.
    expect(mocks.kickPaperHeaderReads).toHaveBeenCalled()
  })

  it("rechaza un razonamiento que no existe", async () => {
    const result = await savePaperReaderSettingsAction({ ok: false }, form({ provider: "anthropic", effort: "turbo" }))
    expect(result).toEqual({ ok: false, message: "Razonamiento inválido." })
    expect(mocks.savePaperReaderSettings).not.toHaveBeenCalled()
  })

  it("restaurar y probar siguen funcionando desde Administración", async () => {
    expect(await clearPaperReaderSettingsAction()).toEqual({ ok: true, message: "Vuelve el lector local del servidor." })
    expect(mocks.revalidatePath.mock.calls.map(([path]) => path)).toContain("/admin/lector-letra")
    expect(await testPaperReaderAction()).toEqual({ ok: true, message: "Responde Claude Opus 5.5." })
  })
})
