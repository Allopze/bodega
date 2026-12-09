import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGuard = vi.hoisted(() => vi.fn())
const mockStore = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth/can", () => ({ guardAnyPermission: mockGuard }))
vi.mock("@/lib/services/prevention-evidence-upload", () => ({
  PREVENTION_EVIDENCE_MAX_FILE_SIZE: 25 * 1024 * 1024,
  PreventionEvidenceError: class PreventionEvidenceError extends Error {},
  storePreventionEvidence: mockStore,
}))

function upload() {
  const form = new FormData()
  form.set("file", new File([new Uint8Array([37, 80, 68, 70])], "difusion.pdf", { type: "application/pdf" }))
  return new Request("http://localhost/api/prevencion/karin/evidence", { method: "POST", body: form })
}

describe("POST /api/prevencion/karin/evidence", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStore.mockResolvedValue({ path: "storage/karin-evidence/x.pdf", checksumSha256: "a".repeat(64) })
  })

  it("pide investigar casos o gestionar solicitudes de privacidad, no sólo denunciar", async () => {
    mockGuard.mockResolvedValue({ session: null, error: { ok: false, message: "Sin permisos" } })
    const { POST } = await import("./route")
    expect((await POST(upload())).status).toBe(403)
    expect(mockGuard).toHaveBeenCalledWith(["prevention:reserved_case:investigate", "prevention:privacy:manage_requests"])
    expect(mockStore).not.toHaveBeenCalled()
  })

  it("guarda el archivo en el dominio karin a nombre de quien lo sube", async () => {
    mockGuard.mockResolvedValue({ session: { user: { id: "u1" } }, error: null })
    const { POST } = await import("./route")
    const response = await POST(upload())
    expect(response.status).toBe(201)
    expect(mockStore).toHaveBeenCalledWith(expect.objectContaining({ domain: "karin", uploadedByUserId: "u1" }))
  })
})
