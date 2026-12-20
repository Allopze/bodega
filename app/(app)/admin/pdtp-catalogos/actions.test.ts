import { beforeEach, describe, expect, it, vi } from "vitest"

const upsertPdtpSheet = vi.fn()
const upsertPdtpResponsible = vi.fn()
const createCatalogActivity = vi.fn()
const createCatalogActivityRevision = vi.fn()
const retireCatalogActivity = vi.fn()

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "u1", email: "admin@example.com" } })),
}))
vi.mock("@/lib/services/pdtp/admin-catalogs", () => ({
  parseDefaultScopeRoles: vi.fn(() => []),
  listRoleSlugs: vi.fn(async () => []),
  upsertPdtpSheet: (...args: unknown[]) => upsertPdtpSheet(...args),
  upsertPdtpResponsible: (...args: unknown[]) => upsertPdtpResponsible(...args),
  setPdtpResponsibleActive: vi.fn(),
  setPdtpSheetActive: vi.fn(),
}))
vi.mock("@/lib/services/pdtp/catalog-activities", () => ({
  createCatalogActivity: (...args: unknown[]) => createCatalogActivity(...args),
  createCatalogActivityRevision: (...args: unknown[]) => createCatalogActivityRevision(...args),
  publishCatalogActivity: vi.fn(),
  retireCatalogActivity: (...args: unknown[]) => retireCatalogActivity(...args),
}))

import {
  retirePdtpCatalogActivityAction,
  savePdtpCatalogActivityAction,
  savePdtpResponsibleAction,
  savePdtpSheetAction,
} from "./actions"

function form(entries: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

beforeEach(() => vi.clearAllMocks())

describe("Catálogos PDTP: todos los errores a la vez", () => {
  it("la hoja sin etiqueta, código ni área marca los tres campos", async () => {
    const result = await savePdtpSheetAction({ ok: false }, form({ code: "", label: "", area: "" }))
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["area", "code", "label"])
    expect(upsertPdtpSheet).not.toHaveBeenCalled()
  })

  it("el responsable sin nombre marca el campo, no un aviso general", async () => {
    const result = await savePdtpResponsibleAction({ ok: false }, form({ displayName: "", kind: "rol_rbac" }))
    expect(result.fieldErrors?.displayName?.[0]).toMatch(/nombre/i)
    expect(result.message).toBeUndefined()
    expect(upsertPdtpResponsible).not.toHaveBeenCalled()
  })

  it("una actividad vacía marca código, título, descripción y guía juntos", async () => {
    const result = await savePdtpCatalogActivityAction({ ok: false }, form({ code: "", title: "", description: "", executionGuidance: "" }))
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["code", "description", "executionGuidance", "title"])
    expect(createCatalogActivity).not.toHaveBeenCalled()
  })

  it("el código «PDT-» solo, que viene prellenado, no pasa", async () => {
    const result = await savePdtpCatalogActivityAction({ ok: false }, form({ code: "PDT-", title: "Inducción", description: "Describe", executionGuidance: "Cómo" }))
    expect(Object.keys(result.fieldErrors ?? {})).toEqual(["code"])
  })

  it("una revisión exige el motivo del cambio en su campo", async () => {
    const result = await savePdtpCatalogActivityAction({ ok: false }, form({ id: "a1", title: "Inducción", description: "Describe", executionGuidance: "Cómo", changeNote: "corto" }))
    expect(result.fieldErrors?.changeNote?.[0]).toMatch(/al menos 10 caracteres/)
    expect(createCatalogActivityRevision).not.toHaveBeenCalled()
  })

  it("retirar sin motivo marca el campo Motivo del retiro", async () => {
    const result = await retirePdtpCatalogActivityAction({ ok: false }, form({ id: "a1", reason: "" }))
    expect(result.fieldErrors?.reason?.[0]).toMatch(/motivo/i)
    expect(retireCatalogActivity).not.toHaveBeenCalled()
  })
})
