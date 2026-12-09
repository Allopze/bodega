import { beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => vi.fn())
const canAccessWorksite = vi.hoisted(() => vi.fn())
const selects = vi.hoisted(() => ({ rows: [] as unknown[][] }))

vi.mock("@/lib/auth/auth", () => ({ auth }))
vi.mock("@/lib/auth/can", () => ({ can, canAccessWorksite }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/storage/config", () => ({
  resolveSubstancesEvidenceFile: (path: string) => (/^storage\/substances-evidence\/[A-Za-z0-9_-]+\.pdf$/.test(path) ? `/tmp/${path}` : null),
}))
vi.mock("@/lib/services/prevention-evidence-upload", () => ({ inferEvidenceContentType: () => "application/pdf" }))
vi.mock("node:fs", () => ({ promises: { readFile: vi.fn(async () => Buffer.from("%PDF")) } }))
vi.mock("@/db", () => {
  const chain = () => {
    const builder: Record<string, unknown> = {}
    for (const method of ["from", "where"]) builder[method] = () => builder
    builder.limit = async () => selects.rows.shift() ?? []
    return builder
  }
  return { db: { select: () => chain() } }
})

const { GET } = await import("./route")
const params = (name: string) => ({ params: Promise.resolve({ name }) })
const request = () => new Request("http://localhost/x") as never

describe("GET /api/prevencion/sustancias/evidence/[name]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    selects.rows = []
    auth.mockResolvedValue({ user: { id: "u1" } })
    can.mockReturnValue(true)
    canAccessWorksite.mockReturnValue(true)
  })

  it("la autorización de un generador de otra faena fuera del alcance no se sirve", async () => {
    selects.rows = [[], [{ id: "g1", worksiteId: "ws-b" }]]
    canAccessWorksite.mockReturnValue(false)
    expect((await GET(request(), params("a.pdf"))).status).toBe(404)
    expect(canAccessWorksite).toHaveBeenCalledWith(expect.anything(), "ws-b")
  })

  it("la de un generador dentro del alcance, o corporativo, sí", async () => {
    selects.rows = [[], [{ id: "g1", worksiteId: "ws-a" }]]
    expect((await GET(request(), params("a.pdf"))).status).toBe(200)
    selects.rows = [[], [{ id: "g2", worksiteId: null }]]
    canAccessWorksite.mockReturnValue(false)
    expect((await GET(request(), params("a.pdf"))).status).toBe(200)
  })

  it("la HDS de una sustancia (corporativa) se sirve", async () => {
    selects.rows = [[{ id: "s1" }]]
    expect((await GET(request(), params("a.pdf"))).status).toBe(200)
  })
})
