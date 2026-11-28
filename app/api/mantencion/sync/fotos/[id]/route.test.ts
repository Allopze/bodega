import { beforeEach, describe, expect, it, vi } from "vitest"
import { loadSyncPhotoFile } from "@/lib/services/mantencion/photos"
import { GET } from "./route"

vi.mock("@/lib/services/mantencion/sync-auth", () => ({
  authenticateSyncRequest: vi.fn(async () => ({ ok: true, context: {} })),
  syncErrorResponse: vi.fn(),
  syncFailureResponse: vi.fn(),
}))

vi.mock("@/lib/services/mantencion/photos", () => ({
  loadSyncPhotoFile: vi.fn(),
  savePhoto: vi.fn(),
}))

/**
 * APP-9 (informe 28-11): la miniatura de cada foto se regeneraba (sharp, en CPU) en cada GET.
 * La caché ahorra esa generación, pero la validez (registro vigente) se mira en cada petición:
 * una foto anulada o borrada contesta 404 aunque su miniatura siga en memoria.
 */

let valid = true
let thumbBytes = Buffer.from("miniatura")

beforeEach(() => {
  valid = true
  thumbBytes = Buffer.from("miniatura")
  vi.mocked(loadSyncPhotoFile).mockReset()
  vi.mocked(loadSyncPhotoFile).mockImplementation(async (_id, variant = "full") => {
    if (!valid) return null
    const buffer = variant === "thumb" ? thumbBytes : Buffer.from("original completo")
    return { buffer, mimeType: "image/jpeg", fileName: `FOL-1-filtros${variant === "thumb" ? "-thumb" : ""}.jpg` }
  })
})

const getPhoto = (id: string, variant: "thumb" | "full" = "thumb") => GET(
  new Request(`http://localhost/api/mantencion/sync/fotos/${id}?v=${variant}`, { headers: { authorization: "Bearer token" } }),
  { params: Promise.resolve({ id }) },
)

const calls = (variant: "thumb" | "full") => vi.mocked(loadSyncPhotoFile).mock.calls.filter(([, v]) => (v ?? "full") === variant).length

describe("GET /api/mantencion/sync/fotos/{id}?v=thumb: caché de miniaturas (APP-9)", () => {
  it("la segunda miniatura sale de la caché: no se vuelve a generar, pero sí se mira que la foto siga vigente", async () => {
    const id = "00000000-0000-4000-8000-0000000000a1"
    const first = await getPhoto(id)
    expect(first.status).toBe(200)
    expect(await first.text()).toBe("miniatura")
    expect(calls("thumb")).toBe(1)

    const second = await getPhoto(id)
    expect(second.status).toBe(200)
    expect(await second.text()).toBe("miniatura")
    expect(calls("thumb")).toBe(1)
    expect(calls("full")).toBe(1)
  })

  it("una foto que dejó de estar vigente contesta 404 aunque su miniatura siga en memoria", async () => {
    const id = "00000000-0000-4000-8000-0000000000a2"
    expect((await getPhoto(id)).status).toBe(200)
    valid = false
    const anulada = await getPhoto(id)
    expect(anulada.status).toBe(404)
    valid = true
    expect((await getPhoto(id)).status).toBe(200)
    // Tras el 404 la entrada se olvidó: la siguiente vez se genera de nuevo.
    expect(calls("thumb")).toBe(2)
  })

  it("una miniatura por encima de 256 KB no se guarda en la caché (tope de memoria)", async () => {
    const id = "00000000-0000-4000-8000-0000000000a3"
    thumbBytes = Buffer.alloc(300 * 1024, 1)
    await getPhoto(id)
    await getPhoto(id)
    expect(calls("thumb")).toBe(2)
  })

  it("la variante completa no pasa por la caché: siempre entrega el original", async () => {
    const id = "00000000-0000-4000-8000-0000000000a4"
    const full = await getPhoto(id, "full")
    expect(await full.text()).toBe("original completo")
    expect(calls("full")).toBe(1)
    expect(calls("thumb")).toBe(0)
  })
})
