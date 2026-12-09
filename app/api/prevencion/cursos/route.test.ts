import { beforeEach, describe, expect, it, vi } from "vitest"

const guardPermission = vi.hoisted(() => vi.fn())
const storePreventionEvidence = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardPermission }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/services/prevention-evidence-upload", () => ({
  PREVENTION_EVIDENCE_MAX_FILE_SIZE: 25 * 1024 * 1024,
  PreventionEvidenceError: class extends Error {},
  storePreventionEvidence,
}))

const { POST } = await import("./route")

function request(files: File[]) {
  const form = new FormData()
  for (const file of files) form.append("file", file)
  return new Request("http://localhost/api/prevencion/cursos", { method: "POST", body: form })
}

describe("POST /api/prevencion/cursos", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guardPermission.mockResolvedValue({ session: { user: { id: "u1" } }, error: null })
    storePreventionEvidence.mockResolvedValue({ path: "storage/course-evidence/x.pdf", checksumSha256: "abc" })
  })

  it("exige prevention:training:record y no toca el disco sin él", async () => {
    guardPermission.mockResolvedValue({ session: null, error: { ok: false, message: "Sin permiso" } })
    const response = await POST(request([new File(["a"], "a.pdf", { type: "application/pdf" })]))
    expect(response.status).toBe(403)
    expect(storePreventionEvidence).not.toHaveBeenCalled()
  })

  it("guarda en el dominio course con quien sube", async () => {
    const response = await POST(request([new File(["contenido"], "nomina.pdf", { type: "application/pdf" })]))
    expect(response.status).toBe(201)
    expect(guardPermission).toHaveBeenCalledWith("prevention:training:record")
    expect(storePreventionEvidence).toHaveBeenCalledWith(expect.objectContaining({ domain: "course", uploadedByUserId: "u1", fileName: "nomina.pdf" }))
    expect(await response.json()).toEqual({ path: "storage/course-evidence/x.pdf", checksumSha256: "abc" })
  })

  it("rechaza cero o varios archivos", async () => {
    expect((await POST(request([]))).status).toBe(400)
    expect((await POST(request([new File(["a"], "a.pdf"), new File(["b"], "b.pdf")]))).status).toBe(400)
  })
})
