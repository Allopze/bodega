// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const submit = vi.hoisted(() => vi.fn())
vi.mock("../../../actions", () => ({ submitPublicAcknowledgement: submit }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { ACK_DONE_TEXT, PublicAcknowledgementForm } from "./ack-form"

const base = { kind: "permiso" as const, targetId: "c1", token: "tok-secreto", alreadyAcknowledgedAt: null, eligible: true, ineligibleReason: null }
const BUTTON = "Confirmo que lo leí"

beforeEach(() => { localStorage.clear(); submit.mockReset() })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

/** Toca «Confirmo» y espera a que la acción termine. */
async function tocar() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: BUTTON })) })
}

describe("PublicAcknowledgementForm", () => {
  it("el botón dice que leyó", () => {
    render(<PublicAcknowledgementForm {...base} />)
    expect(screen.getByRole("button", { name: BUTTON })).toBeTruthy()
  })
  it("sin ventana abierta no ofrece el botón", () => {
    render(<PublicAcknowledgementForm {...base} eligible={false} ineligibleReason="El permiso cerró." />)
    expect(screen.queryByRole("button")).toBeNull()
  })
  it("tras acusar dice qué pasa después (F87): no empezar hasta que esté vigente", async () => {
    submit.mockResolvedValue({ ok: true, message: "Acuse registrado. Gracias." })
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await waitFor(() => expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy())
    expect(ACK_DONE_TEXT).toMatch(/no empieces el trabajo hasta que tu supervisor te diga que está vigente/)
  })
})
