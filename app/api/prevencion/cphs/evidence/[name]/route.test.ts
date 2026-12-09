import { beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => vi.fn())
const resolveWorksiteScope = vi.hoisted(() => vi.fn())
const selects = vi.hoisted(() => ({ rows: [] as unknown[][] }))

vi.mock("@/lib/auth/auth", () => ({ auth }))
vi.mock("@/lib/auth/can", () => ({ can }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/storage/config", () => ({
  resolveCphsEvidenceFile: (path: string) => (/^storage\/cphs-evidence\/[A-Za-z0-9_-]+\.pdf$/.test(path) ? `/tmp/${path}` : null),
}))
vi.mock("@/lib/services/prevention-evidence-upload", () => ({ inferEvidenceContentType: () => "application/pdf" }))
vi.mock("node:fs", () => ({ promises: { readFile: vi.fn(async () => Buffer.from("%PDF")) } }))
vi.mock("@/db", () => {
  const chain = () => {
    const builder: Record<string, unknown> = {}
    for (const method of ["from", "innerJoin", "where"]) builder[method] = () => builder
    builder.limit = async () => selects.rows.shift() ?? []
    return builder
  }
  return { db: { select: () => chain() } }
})

const { GET } = await import("./route")
const params = (name: string) => ({ params: Promise.resolve({ name }) })
const request = () => new Request("http://localhost/x") as never

describe("GET /api/prevencion/cphs/evidence/[name]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    selects.rows = []
    auth.mockResolvedValue({ user: { id: "u1" } })
    can.mockReturnValue(true)
    resolveWorksiteScope.mockReturnValue({ mode: "all" })
  })

  it("exige sesión y el permiso de ver el CPHS", async () => {
    auth.mockResolvedValue(null)
    expect((await GET(request(), params("a.pdf"))).status).toBe(401)
    auth.mockResolvedValue({ user: { id: "u1" } })
    can.mockReturnValue(false)
    expect((await GET(request(), params("a.pdf"))).status).toBe(403)
  })

  it("rechaza un nombre fuera del patrón de la subida", async () => {
    expect((await GET(request(), params("..%2Fsecreto"))).status).toBe(400)
  })

  it("no sirve un archivo que ningún registro de su alcance referencia", async () => {
    selects.rows = [[], [], []]
    expect((await GET(request(), params("a.pdf"))).status).toBe(404)
  })

  it("sirve el archivo de una elección, un integrante o un Delegado dentro del alcance", async () => {
    for (const hit of [[[{ id: "e" }], [], []], [[], [{ id: "m" }], []], [[], [], [{ id: "d" }]]]) {
      selects.rows = hit
      const response = await GET(request(), params("a.pdf"))
      expect(response.status).toBe(200)
      expect(response.headers.get("Content-Type")).toBe("application/pdf")
    }
  })

  it("sin faenas en el alcance no hay nada que servir", async () => {
    resolveWorksiteScope.mockReturnValue({ mode: "none" })
    expect((await GET(request(), params("a.pdf"))).status).toBe(404)
  })
})
