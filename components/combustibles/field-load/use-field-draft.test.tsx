// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FieldDraftIdentity, FieldLoadDraft, FieldLoadPhotos } from "./types"

const queue = vi.hoisted(() => ({
  clearTaeDraft: vi.fn(async (_scopeKey: string) => {}),
  getTaeDraft: vi.fn(async (_scopeKey: string): Promise<Record<string, unknown> | null> => null),
  getTaeDraftPhotos: vi.fn(async (_scopeKey: string) => ({})),
  saveTaeDraft: vi.fn(async (_scopeKey: string, _value: Record<string, unknown>) => {}),
  saveTaeDraftPhotos: vi.fn(async (_scopeKey: string, _value: Record<string, unknown>) => {}),
}))
vi.mock("@/lib/pwa/tae-offline-queue", () => queue)

import { useFieldDraft } from "./use-field-draft"

const SCOPE = "public:punto-1"
const NO_PHOTOS: FieldLoadPhotos = {}
/** Sólo importa que el borrador tenga equipo: es lo que decide si hay algo que restaurar. */
const draftOf = (vehicleId: string) => ({ vehicleId }) as unknown as FieldLoadDraft

function mount(draft: FieldLoadDraft) {
  return renderHook(
    (props: { draft: FieldLoadDraft }) => useFieldDraft({ scopeKey: SCOPE, draft: props.draft, step: "review", photos: NO_PHOTOS, enabled: true, onRestore: () => true }),
    { initialProps: { draft } },
  )
}

/** Deja correr la lectura inicial del borrador guardado (asíncrona) hasta que el hook queda `ready`. */
async function untilReady(result: { current: { ready: boolean } }) {
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(result.current.ready).toBe(true)
}

describe("useFieldDraft: el guardado diferido del borrador", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })
  afterEach(() => vi.useRealTimers())

  it("guarda la carga en curso 400 ms después del último cambio", async () => {
    const { result, rerender } = mount(draftOf(""))
    await untilReady(result)

    rerender({ draft: draftOf("veh-1") })
    act(() => { vi.advanceTimersByTime(399) })
    expect(queue.saveTaeDraft).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(queue.saveTaeDraft).toHaveBeenCalledTimes(1)
    expect(queue.saveTaeDraft).toHaveBeenCalledWith(SCOPE, { draft: draftOf("veh-1"), step: "review" })
  })

  it("después de enviar la carga, el guardado que estaba pendiente no la devuelve como «carga a medias»", async () => {
    // La carga se armó hace poco y su guardado diferido todavía no corrió cuando el envío termina (un servidor rápido):
    // el borrado tiene que cancelarlo, o el borrador de la carga ya enviada reaparece al abrir el formulario otra vez.
    const { result } = mount(draftOf("veh-1"))
    await untilReady(result)
    act(() => { vi.advanceTimersByTime(100) })

    act(() => { result.current.discard() })
    act(() => { vi.advanceTimersByTime(1_000) })

    expect(queue.clearTaeDraft).toHaveBeenCalledWith(SCOPE)
    expect(queue.saveTaeDraft).not.toHaveBeenCalled()
  })

  it("una carga nueva, empezada después de enviar la anterior, sí se guarda", async () => {
    const { result, rerender } = mount(draftOf("veh-1"))
    await untilReady(result)
    act(() => { result.current.discard() })

    rerender({ draft: draftOf("veh-2") })
    act(() => { vi.advanceTimersByTime(400) })

    expect(queue.saveTaeDraft).toHaveBeenCalledTimes(1)
    expect(queue.saveTaeDraft).toHaveBeenCalledWith(SCOPE, { draft: draftOf("veh-2"), step: "review" })
  })
})

describe("useFieldDraft: la verificación por RUT viaja con el borrador (revisión 2026-12-08, M4)", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })
  afterEach(() => vi.useRealTimers())

  const IDENTITY: FieldDraftIdentity = { loadAlias: "alias-1", driverWorkerId: "w-1", supervisorWorkerId: null }

  it("guarda el alias de la carga y quién quedó verificado", async () => {
    const { result, rerender } = renderHook(
      (props: { identity: FieldDraftIdentity }) => useFieldDraft({ scopeKey: SCOPE, draft: draftOf("veh-1"), step: "people", photos: NO_PHOTOS, identity: props.identity, enabled: true, onRestore: () => true }),
      { initialProps: { identity: { ...IDENTITY, driverWorkerId: null } as FieldDraftIdentity } },
    )
    await untilReady(result)
    // Verificar al conductor (otro objeto, otro valor) vuelve a guardar el borrador.
    rerender({ identity: IDENTITY })
    act(() => { vi.advanceTimersByTime(400) })

    expect(queue.saveTaeDraft).toHaveBeenLastCalledWith(SCOPE, { draft: draftOf("veh-1"), step: "people", identity: IDENTITY })
  })

  it("armar el mismo objeto en cada pintado no reinicia la espera del guardado", async () => {
    const draft = draftOf("veh-1")
    const { result, rerender } = renderHook(
      (props: { identity: FieldDraftIdentity }) => useFieldDraft({ scopeKey: SCOPE, draft, step: "people", photos: NO_PHOTOS, identity: props.identity, enabled: true, onRestore: () => true }),
      { initialProps: { identity: { ...IDENTITY } } },
    )
    await untilReady(result)
    act(() => { vi.advanceTimersByTime(300) })
    rerender({ identity: { ...IDENTITY } })
    act(() => { vi.advanceTimersByTime(100) })

    expect(queue.saveTaeDraft).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["la identidad guardada", { draft: draftOf("veh-1"), step: "review", identity: IDENTITY }, IDENTITY],
    ["nada si el borrador es anterior a guardarla", { draft: draftOf("veh-1"), step: "review" }, undefined],
    ["nada si la identidad no tiene alias", { draft: draftOf("veh-1"), step: "review", identity: { driverWorkerId: "w-1" } }, undefined],
    ["los ids raros como «sin verificar»", { draft: draftOf("veh-1"), step: "review", identity: { loadAlias: "alias-1", driverWorkerId: 7, supervisorWorkerId: "" } }, { loadAlias: "alias-1", driverWorkerId: null, supervisorWorkerId: null }],
  ])("al restaurar entrega %s", async (_case, storedDraft, expected) => {
    queue.getTaeDraft.mockResolvedValueOnce(storedDraft)
    const onRestore = vi.fn(() => true)
    const { result } = renderHook(() => useFieldDraft({ scopeKey: SCOPE, draft: draftOf(""), step: "vehicle", photos: NO_PHOTOS, enabled: true, onRestore }))
    await untilReady(result)

    expect(onRestore).toHaveBeenCalledWith({ draft: draftOf("veh-1"), step: "review", photos: {}, identity: expected })
  })
})
