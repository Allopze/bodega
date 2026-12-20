import { beforeEach, describe, expect, it, vi } from "vitest"

const upsertDocumentCategory = vi.fn()
const upsertDocumentType = vi.fn()
const listDocumentCategories = vi.fn()

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/db", () => ({ db: { transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})) } }))
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "u1", email: "admin@example.com" } })),
}))
vi.mock("@/lib/services/pdtp/accreditation-bindings", () => ({ replacePdtpAccreditationBindings: vi.fn() }))
vi.mock("@/lib/services/prevention-documents/taxonomy", () => ({
  listDocumentCategories: (...args: unknown[]) => listDocumentCategories(...args),
  upsertDocumentCategory: (...args: unknown[]) => upsertDocumentCategory(...args),
  upsertDocumentType: (...args: unknown[]) => upsertDocumentType(...args),
  seedDefaultCategories: vi.fn(),
  setDocumentCategoryActive: vi.fn(),
  setDocumentTypeActive: vi.fn(),
}))

import { saveDocumentCategoryAction, saveDocumentTypeAction } from "./actions"

function form(entries: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  listDocumentCategories.mockResolvedValue([])
})

describe("saveDocumentCategoryAction", () => {
  it("devuelve todos los errores a la vez, cada uno en su campo", async () => {
    const result = await saveDocumentCategoryAction({ ok: false }, form({ isNew: "true", slug: "Mala Clave", name: "", sortOrder: "1.5" }))
    expect(result.ok).toBe(false)
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["name", "slug", "sortOrder"])
    // Sin jerga: el formato del código se explica, no se nombra («snake_case»).
    expect(result.fieldErrors?.slug?.[0]).not.toMatch(/snake_case/i)
    expect(upsertDocumentCategory).not.toHaveBeenCalled()
  })

  it("no reescribe una categoría existente al crear con su mismo código", async () => {
    listDocumentCategories.mockResolvedValue([{ slug: "epp", name: "EPP" }])
    const result = await saveDocumentCategoryAction({ ok: false }, form({ isNew: "true", slug: "epp", name: "Equipos de protección" }))
    expect(result.fieldErrors?.slug?.[0]).toMatch(/Ya existe/)
    expect(upsertDocumentCategory).not.toHaveBeenCalled()
  })

  it("al editar no consulta duplicados y guarda con el código de siempre", async () => {
    upsertDocumentCategory.mockResolvedValue({ slug: "epp", name: "EPP renombrada", isActive: true, sortOrder: 0 })
    const result = await saveDocumentCategoryAction({ ok: false }, form({ slug: "epp", name: "EPP renombrada", sortOrder: "0" }))
    expect(result.ok).toBe(true)
    expect(listDocumentCategories).not.toHaveBeenCalled()
  })
})

describe("saveDocumentTypeAction", () => {
  it("devuelve categoría, nombre y código faltantes a la vez, no de a uno", async () => {
    const result = await saveDocumentTypeAction({ ok: false }, form({ categorySlug: "", name: "", code: "" }))
    expect(result.ok).toBe(false)
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["categorySlug", "code", "name"])
    expect(upsertDocumentType).not.toHaveBeenCalled()
  })

  it("marca el plazo y la vigencia fuera de rango junto con lo demás", async () => {
    const result = await saveDocumentTypeAction({ ok: false }, form({
      categorySlug: "epp", name: "Acta", code: "ACT", defaultValidityMonths: "0", distributionDueDays: "400",
    }))
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["defaultValidityMonths", "distributionDueDays"])
  })
})
