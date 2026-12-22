import { describe, expect, it, vi } from "vitest"

const { mockRedirect } = vi.hoisted(() => ({ mockRedirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`) }) }))

vi.mock("next/navigation", () => ({ redirect: mockRedirect, notFound: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({ requireAuth: async () => ({ user: { id: "u", permissions: [] } }), can: () => false }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("./builder-tabs", () => ({ PdtpBuilderTabs: () => null }))

import Page from "./page"

describe("Editor del programa sin permiso", () => {
  it("manda a una ruta de vuelta que existe", async () => {
    await expect(Page({ params: Promise.resolve({ programId: "p" }), searchParams: Promise.resolve({}) }))
      .rejects.toThrow(`REDIRECT:/forbidden?desde=${encodeURIComponent("/prevencion/pdtp")}`)
    expect(mockRedirect).not.toHaveBeenCalledWith(expect.stringContaining("programId"))
  })
})
