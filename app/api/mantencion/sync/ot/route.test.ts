import { describe, expect, it, vi } from "vitest"
import { POST } from "./route"

vi.mock("@/lib/services/mantencion/sync-auth", () => ({
  authenticateSyncRequest: vi.fn(async () => ({ ok: true, context: {} })),
  syncErrorResponse: vi.fn(),
  syncFailureResponse: vi.fn(),
}))

vi.mock("@/lib/services/mantencion/work-orders/sync-ops", () => ({
  applyWorkOrderOp: vi.fn(async () => ({ status: 200, body: { ok: true } })),
}))

/**
 * APP-5 (informe 28-11): el cuerpo de las rutas de sync tiene tope. La OT admite 1 MB; el resto, 256 KB.
 * El cuerpo de prueba no es una operación válida (el esquema lo rechaza), así que lo que importa es que
 * el tope se aplique ANTES del esquema: 413 si supera el tope, y 422 del esquema si no.
 */
const post = (bytes: number) => POST(new Request("http://localhost/api/mantencion/sync/ot", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ notes: "x".repeat(bytes) }),
}))

describe("POST /api/mantencion/sync/ot: tope del cuerpo (APP-5)", () => {
  it("un cuerpo de 300 KB pasa el tope de la OT (lo rechaza el esquema, no el tamaño)", async () => {
    const response = await post(300 * 1024)
    expect(response.status).not.toBe(413)
  })

  it("un cuerpo por encima de 1 MB se contesta 413", async () => {
    const response = await post(1024 * 1024 + 4096)
    expect(response.status).toBe(413)
  })
})
