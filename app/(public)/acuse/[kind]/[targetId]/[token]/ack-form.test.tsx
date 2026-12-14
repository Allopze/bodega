// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const submit = vi.hoisted(() => vi.fn())
vi.mock("../../../actions", () => ({ submitPublicAcknowledgement: submit }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { ACK_DONE_TEXT, ACK_RETRY_INTERVAL_MS, PublicAcknowledgementForm } from "./ack-form"

const base = { kind: "permiso" as const, targetId: "c1", token: "tok-secreto", alreadyAcknowledgedAt: null, eligible: true, ineligibleReason: null }
const MARK_KEY = "chome:draft:acuse-pendiente:c1"
const sinSenal = () => new TypeError("Failed to fetch")
const BUTTON = "Confirmo que lo leí"

beforeEach(() => { localStorage.clear(); submit.mockReset() })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

/** Avanza el reloj falso y deja correr las promesas pendientes. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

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
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
  })
})

describe("PublicAcknowledgementForm · OFF-7: un acuse tocado sin señal queda pendiente y se reintenta solo", () => {
  it("sin señal guarda la marca {targetId, queuedAt} SIN el token y lo dice con honestidad", async () => {
    submit.mockRejectedValue(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()

    await waitFor(() => expect(screen.getByText("Sin señal: tu acuse quedó pendiente.")).toBeTruthy())
    const raw = localStorage.getItem(MARK_KEY)
    expect(raw).not.toBeNull()
    expect(raw).not.toContain("tok-secreto")
    const stored = JSON.parse(raw!) as { values: { targetId: string; queuedAt: string } }
    expect(stored.values.targetId).toBe("c1")
    expect(Number.isNaN(Date.parse(stored.values.queuedAt))).toBe(false)
    // Mientras no llegue al servidor no está registrado, y no se promete la hora del toque.
    expect(screen.getByRole("status").textContent).toMatch(/recién entonces queda registrado, con la hora en que llegue/)
    expect(screen.queryByText(ACK_DONE_TEXT)).toBeNull()
  })

  it("reintenta al volver la red y, con el servidor, queda registrado y se borra la marca", async () => {
    submit.mockRejectedValueOnce(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await waitFor(() => expect(localStorage.getItem(MARK_KEY)).not.toBeNull())

    submit.mockResolvedValue({ ok: true, message: "Acuse registrado. Gracias." })
    await act(async () => { window.dispatchEvent(new Event("online")) })

    await waitFor(() => expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy())
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
    // El reintento lleva el token de la página, no uno guardado.
    const retryData = submit.mock.calls.at(-1)![1] as FormData
    expect(retryData.get("token")).toBe("tok-secreto")
    expect(retryData.get("targetId")).toBe("c1")
  })

  it("reintenta al volver a la pestaña", async () => {
    submit.mockRejectedValueOnce(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await waitFor(() => expect(localStorage.getItem(MARK_KEY)).not.toBeNull())

    submit.mockResolvedValue({ ok: true, message: "Acuse registrado. Gracias." })
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })

    await waitFor(() => expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy())
  })

  it("reintenta cada 30 s y, sin señal todavía, deja la marca", async () => {
    // Los temporizadores falsos van ANTES de montar: el intervalo se crea al quedar pendiente el acuse.
    vi.useFakeTimers()
    submit.mockRejectedValueOnce(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await advance(0)
    expect(localStorage.getItem(MARK_KEY)).not.toBeNull()
    expect(submit).toHaveBeenCalledTimes(1)

    submit.mockRejectedValue(sinSenal())
    await advance(ACK_RETRY_INTERVAL_MS)
    expect(submit).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(MARK_KEY)).not.toBeNull()
    expect(screen.getByText("Sin señal: tu acuse quedó pendiente.")).toBeTruthy()

    submit.mockResolvedValue({ ok: true, message: "Acuse registrado. Gracias." })
    await advance(ACK_RETRY_INTERVAL_MS)
    expect(submit).toHaveBeenCalledTimes(3)
    expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy()
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
  })

  it("con un envío en curso, otro disparador no manda una segunda petición", async () => {
    submit.mockRejectedValueOnce(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await waitFor(() => expect(localStorage.getItem(MARK_KEY)).not.toBeNull())

    let finish: (value: { ok: boolean; message: string }) => void = () => {}
    submit.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    await act(async () => { window.dispatchEvent(new Event("online")) })
    await act(async () => { window.dispatchEvent(new Event("online")) })
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })
    expect(submit).toHaveBeenCalledTimes(2) // el toque inicial y UN reintento

    await act(async () => { finish({ ok: true, message: "Acuse registrado. Gracias." }) })
    await waitFor(() => expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy())
  })

  it("una marca de un toque anterior se reintenta al abrir el enlace y muestra cuándo se tocó", async () => {
    localStorage.setItem(MARK_KEY, JSON.stringify({
      v: 1, userId: null, savedAt: new Date().toISOString(),
      values: { targetId: "c1", queuedAt: "2026-12-14T15:30:00.000Z" },
    }))
    let finish: (value: { ok: boolean; message: string }) => void = () => {}
    submit.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    render(<PublicAcknowledgementForm {...base} />)

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    expect(screen.getByRole("status").textContent).toMatch(/Lo tocaste el 14.12.2026 12:30/)
    await act(async () => { finish({ ok: true, message: "Acuse registrado. Gracias." }) })
    await waitFor(() => expect(screen.getByText(ACK_DONE_TEXT)).toBeTruthy())
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
  })

  it("si el servidor responde que no (permiso cerrado), borra la marca, no insiste y muestra el motivo con el botón", async () => {
    vi.useFakeTimers()
    submit.mockRejectedValueOnce(sinSenal())
    render(<PublicAcknowledgementForm {...base} />)
    await tocar()
    await advance(0)
    expect(localStorage.getItem(MARK_KEY)).not.toBeNull()

    submit.mockResolvedValue({ ok: false, message: "El permiso está cancelado: ya no admite acuse del AST." })
    await advance(ACK_RETRY_INTERVAL_MS)
    expect(screen.getByRole("alert").textContent).toMatch(/ya no admite acuse/)
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
    expect(screen.getByRole("button", { name: BUTTON })).toBeTruthy()

    await advance(ACK_RETRY_INTERVAL_MS * 4)
    expect(submit).toHaveBeenCalledTimes(2) // el toque y el único reintento: no hay más
  })

  it("una marca de un acuse que el servidor ya tiene, o de un permiso cerrado, se descarta sin enviar nada", () => {
    localStorage.setItem(MARK_KEY, JSON.stringify({ v: 1, userId: null, savedAt: new Date().toISOString(), values: { targetId: "c1", queuedAt: new Date().toISOString() } }))
    render(<PublicAcknowledgementForm {...base} alreadyAcknowledgedAt="2026-12-14T15:30:00.000Z" />)
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
    expect(submit).not.toHaveBeenCalled()
    cleanup()
    localStorage.setItem(MARK_KEY, JSON.stringify({ v: 1, userId: null, savedAt: new Date().toISOString(), values: { targetId: "c1", queuedAt: new Date().toISOString() } }))
    render(<PublicAcknowledgementForm {...base} eligible={false} ineligibleReason="El permiso cerró." />)
    expect(localStorage.getItem(MARK_KEY)).toBeNull()
    expect(submit).not.toHaveBeenCalled()
  })
})
