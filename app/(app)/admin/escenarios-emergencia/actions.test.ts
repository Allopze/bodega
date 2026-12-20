import { beforeEach, describe, expect, it, vi } from "vitest"

const createEmergencyScenarioType = vi.fn()
const updateEmergencyScenarioType = vi.fn()

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "u1", email: "admin@example.com" } })),
}))
vi.mock("@/lib/services/prevention-emergency-catalog", () => ({
  createEmergencyScenarioType: (...args: unknown[]) => createEmergencyScenarioType(...args),
  updateEmergencyScenarioType: (...args: unknown[]) => updateEmergencyScenarioType(...args),
  setEmergencyScenarioTypeActive: vi.fn(),
}))

import { createEmergencyScenarioTypeAction, updateEmergencyScenarioTypeAction } from "./actions"

function form(entries: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

beforeEach(() => vi.clearAllMocks())

describe("tipos de escenario: el error va en el campo Nombre", () => {
  it("un nombre vacío marca el campo y no deja un aviso genérico suelto", async () => {
    const result = await createEmergencyScenarioTypeAction({ ok: false }, form({ label: "   " }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.label?.[0]).toBe("Ingresa el nombre del tipo de escenario")
    expect(result.message).toBeUndefined()
    expect(createEmergencyScenarioType).not.toHaveBeenCalled()
  })

  it("al editar, un nombre de una letra también marca el campo", async () => {
    const result = await updateEmergencyScenarioTypeAction({ ok: false }, form({ id: "custom-1", label: "A" }))
    expect(result.fieldErrors?.label?.[0]).toMatch(/al menos 2 caracteres/)
    expect(result.message).toBeUndefined()
    expect(updateEmergencyScenarioType).not.toHaveBeenCalled()
  })

  it("un nombre repetido vuelve como error del campo, no como mensaje general", async () => {
    createEmergencyScenarioType.mockRejectedValue(new Error('duplicate key value violates unique constraint'))
    const result = await createEmergencyScenarioTypeAction({ ok: false }, form({ label: "Corte de camino" }))
    expect(result.fieldErrors?.label?.[0]).toMatch(/Ya existe/)
    expect(result.message).toBeUndefined()
  })

  it("un nombre válido crea el tipo", async () => {
    createEmergencyScenarioType.mockResolvedValue({ code: "custom-9", label: "Corte de camino" })
    const result = await createEmergencyScenarioTypeAction({ ok: false }, form({ label: "Corte de camino" }))
    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ id: "custom-9" })
  })
})
