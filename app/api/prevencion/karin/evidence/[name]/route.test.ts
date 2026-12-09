import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockIsEvidence = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/services/prevention-reserved-cases", () => ({
  canManageKarinNotices: (permissions: readonly string[]) =>
    permissions.includes("prevention:reserved_case:investigate") || permissions.includes("prevention:privacy:manage_requests"),
  isKarinNoticeEvidence: mockIsEvidence,
}))

async function call(name = "abc123.pdf") {
  const { GET } = await import("./route")
  return GET(new Request("http://localhost/api/prevencion/karin/evidence/x") as never, { params: Promise.resolve({ name }) })
}

describe("GET /api/prevencion/karin/evidence/[name]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue(null)
    mockIsEvidence.mockResolvedValue(true)
  })

  it("exige sesión", async () => {
    expect((await call()).status).toBe(401)
  })

  it("no la sirve a quien sólo puede denunciar o ver casos", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", permissions: ["prevention:reserved_case:report", "prevention:reserved_case:view"] } })
    expect((await call()).status).toBe(403)
    expect(mockIsEvidence).not.toHaveBeenCalled()
  })

  it("rechaza nombres con recorrido de directorios", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", permissions: ["prevention:reserved_case:investigate"] } })
    expect((await call("../secreto.pdf")).status).toBe(400)
  })

  it("un archivo que no respalda ninguna difusión es 404, aunque tenga permiso", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", permissions: ["prevention:privacy:manage_requests"] } })
    mockIsEvidence.mockResolvedValue(false)
    expect((await call()).status).toBe(404)
  })
})
