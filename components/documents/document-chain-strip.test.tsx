// @vitest-environment jsdom
/**
 * UIUX-75 — objetivos táctiles de `DocumentChainStrip`.
 *
 * La tira es la forma de saltar entre solicitud → OC → recepción, la respuesta
 * a «dónde está esto en el proceso». En el teléfono los chips medían 21 px de
 * alto y «Ver expediente» 17, con dos chips contiguos a 4 px: con guantes, el
 * toque caía al lado. El cambio vive en el primitivo (`components/documents`),
 * así que arregla las cuatro rutas que lo montan.
 */
import { render, screen } from "@testing-library/react"
import type { Session } from "next-auth"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { DocumentChain } from "@/lib/services/document-chain"

const authMock = vi.fn<() => Promise<Session | null>>()
vi.mock("@/lib/auth/auth", () => ({ auth: () => authMock() }))

const { DocumentChainStrip } = await import("./document-chain-strip")

const CHAIN: DocumentChain = {
  requests: [{ kind: "request", id: "req-1", code: "SOL-0001", href: "/solicitudes/req-1", status: "approved", at: null, worksiteId: "ws-1" }],
  orders: [{ kind: "order", id: "oc-1", code: "OC-2026-0001", href: "/compras/oc-1", status: "issued", at: null, worksiteId: "ws-1" }],
  receipts: [],
  dispatchGuides: [],
  deliveries: [],
}

function session(permissions: string[]): Session {
  return { user: { id: "u-1", permissions, worksiteIds: [] } } as unknown as Session
}

async function renderStrip() {
  authMock.mockResolvedValue(session(["receiving:view", "warehouse:view_traceability"]))
  render(await DocumentChainStrip({ chain: CHAIN, currentCode: "REC-2026-0001" }))
}

beforeEach(() => vi.clearAllMocks())

describe("UIUX-75 — el expediente se toca sin apuntar", () => {
  it("cada código de la tira mide al menos 44 px en el teléfono", async () => {
    await renderStrip()

    const chips = [screen.getByText("SOL-0001"), screen.getByText("OC-2026-0001")]
    for (const chip of chips) {
      expect(chip.className).toMatch(/\bmin-h-11\b/)
      // Desde `sm` manda el puntero fino: la tira vuelve a ser compacta.
      expect(chip.className).toMatch(/\bsm:min-h-6\b/)
    }
  })

  it("«Ver expediente» también alcanza el objetivo táctil", async () => {
    await renderStrip()

    const link = screen.getByRole("link", { name: "Ver expediente" })
    expect(link.className).toMatch(/\bmin-h-11\b/)
    expect(link.className).toMatch(/inline-flex/)
  })
})
