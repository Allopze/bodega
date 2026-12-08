// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const ITEM = { id: "load-1", accessToken: "tok", payload: {}, evidence: [], attempts: 0, status: "pending", createdAt: "2026-12-08T15:00:00.000Z", updatedAt: "2026-12-08T15:00:00.000Z", worksiteId: "ws-1" }
const queue = vi.hoisted(() => ({
  countPendingTaeSubmissions: vi.fn(async () => 1),
  countTaeQueue: vi.fn(async () => ({ total: 1, pending: 1, syncing: 0, failed: 0 })),
  clearTaeAccessConfig: vi.fn(async () => {}),
  clearTaeAccessToken: vi.fn(async () => {}),
  deleteTaeSubmission: vi.fn(async () => {}),
  getFailedTaeSubmissions: vi.fn(async () => []),
  getPendingTaeSubmissions: vi.fn(async (): Promise<unknown[]> => []),
  getTaeAccessConfig: vi.fn(async () => null),
  getTaeAccessToken: vi.fn(async () => "tok"),
  purgeSyncedTaeSubmissions: vi.fn(async () => 0),
  recoverStaleTaeSubmissions: vi.fn(async () => 0),
  registerTaeBackgroundSync: vi.fn(async () => false),
  saveTaeAccessConfig: vi.fn(async () => {}),
}))
vi.mock("@/lib/pwa/tae-offline-queue", () => queue)
const submitter = vi.hoisted(() => ({ sendQueued: vi.fn() }))
vi.mock("./tae-submitter", () => ({
  sendQueued: submitter.sendQueued,
  createPublicSubmitter: () => vi.fn(),
  createPublicEnqueuer: () => vi.fn(),
  TaeSubmissionError: class TaeSubmissionError extends Error { retryable = true },
}))
// Aquí sólo importa la cola: el formulario por pasos y la lista de cargas tienen sus propias pruebas.
vi.mock("@/components/combustibles/field-load/field-load-wizard", () => ({ FieldLoadWizard: () => null }))
const outbox = vi.hoisted(() => ({ onRetry: null as null | ((item: unknown) => void) }))
vi.mock("./tae-outbox", () => ({ TaeOutbox: (props: { onRetry: (item: unknown) => void }) => { outbox.onRetry = props.onRetry; return null } }))
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))

const { TaeForm } = await import("./tae-form")

const CONFIG = { worksite: { id: "ws-1", name: "Biodiversa" }, loadingPoint: { id: "lp-1", name: "Surtidor", type: "tae" }, vehicles: [], supplyMedia: [] }

beforeEach(() => {
  vi.clearAllMocks()
  queue.getPendingTaeSubmissions.mockResolvedValue([ITEM])
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, data: CONFIG }), { status: 200 })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function flapSignal() {
  act(() => { window.dispatchEvent(new Event("offline")) })
  act(() => { window.dispatchEvent(new Event("online")) })
}

describe("TaeForm: una sola pasada de la cola a la vez (revisión 2026-12-08)", () => {
  it("si la señal va y vuelve mientras una carga sube, no se empieza otra pasada que la suba de nuevo", async () => {
    let finish!: (token: string) => void
    submitter.sendQueued.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    render(<TaeForm />)
    await waitFor(() => expect(submitter.sendQueued).toHaveBeenCalledTimes(1))

    flapSignal()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(submitter.sendQueued).toHaveBeenCalledTimes(1)

    // Terminada la pasada (la purga de las enviadas es su último paso; la primera purga es la de la apertura), la siguiente sí corre.
    submitter.sendQueued.mockResolvedValue("res-1")
    await act(async () => { finish("res-1"); await Promise.resolve() })
    await waitFor(() => expect(queue.purgeSyncedTaeSubmissions).toHaveBeenCalledTimes(2))
    flapSignal()
    await waitFor(() => expect(submitter.sendQueued).toHaveBeenCalledTimes(2))
  })
})

describe("TaeForm: «Reintentar» respeta la pasada en vuelo", () => {
  it("con la cola subiendo, reintentar una carga no la sube en paralelo", async () => {
    let finish!: (token: string) => void
    submitter.sendQueued.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    render(<TaeForm />)
    await waitFor(() => expect(submitter.sendQueued).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(outbox.onRetry).not.toBeNull())

    await act(async () => { outbox.onRetry!(ITEM); await Promise.resolve() })
    expect(submitter.sendQueued).toHaveBeenCalledTimes(1)
    expect(toastMock.info).toHaveBeenCalledWith("Ya se están enviando las cargas pendientes.")

    await act(async () => { finish("res-1"); await Promise.resolve() })
  })
})

