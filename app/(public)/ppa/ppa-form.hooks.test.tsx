// @vitest-environment jsdom
/**
 * PPA-4 (D19) y OFF-6 (D52) a nivel de `usePpaForm`: el modo manual sólo existe con un enlace acreditado (abierto o
 * recordado en el teléfono), el servidor que lo rechaza lo borra, y el avance vive 8 h en la pestaña hasta que el envío
 * queda hecho o encolado, sin que un guardado tardío lo reviva.
 */
import type * as React from "react"
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { localFormDraftKey } from "@/lib/pwa/local-form-draft"

const push = vi.hoisted(() => vi.fn())
const submit = vi.hoisted(() => vi.fn())
const enqueue = vi.hoisted(() => vi.fn())
const queue = vi.hoisted(() => ({ online: true }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("./actions", () => ({ submitPpaAction: submit, findWorkerByRutAction: vi.fn() }))
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))
vi.mock("@/lib/pwa/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwa/hooks")>()),
  usePpaOfflineQueue: () => ({ online: queue.online, enqueue }),
}))

import { usePpaForm } from "./ppa-form.hooks"
import type { PpaFormProps } from "./ppa-form.types"

const ACCREDITED_KEY = "chome:pwa-accredited:ppa"
const DRAFT_KEY = localFormDraftKey("ppa")

const baseProps: PpaFormProps = {
  worksites: [{ id: "ws-1", name: "Faena Uno" }],
  workPermits: [],
  initialWorksiteId: "",
  hasFaenaParam: false,
  accessToken: "",
  tipoTrabajoOptions: [],
  controlOptions: [],
  complementarias: [],
}

const OK = { ok: true, data: { token: "res-tok" } }

beforeEach(() => {
  toastMock.error.mockClear()
  toastMock.dismiss.mockClear()
  queue.online = true
  push.mockReset()
  submit.mockReset()
  enqueue.mockReset()
  enqueue.mockResolvedValue(undefined)
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe("usePpaForm: acreditación recordada (PPA-4, D19)", () => {
  it("sin enlace abierto ni recordado no hay modo manual", () => {
    const { result } = renderHook(() => usePpaForm(baseProps))
    expect(result.current.manualAllowed).toBe(false)
    act(() => result.current.toggleManual())
    expect(result.current.manual).toBe(false)
  })

  it("con la faena y el enlace recordados, sin enlace abierto, el modo manual existe y el envío lleva el enlace", async () => {
    localStorage.setItem(ACCREDITED_KEY, "ws-1|tok-recordado")
    submit.mockResolvedValue(OK)
    const { result } = renderHook(() => usePpaForm(baseProps))
    expect(result.current.manualAllowed).toBe(true)
    expect(result.current.lockWorksite).toBe(true)

    act(() => result.current.toggleManual())
    expect(result.current.manual).toBe(true)
    expect(result.current.worksiteId).toBe("ws-1")
    act(() => result.current.setWorkerName("Ana Pérez"))

    await act(async () => { result.current.doSubmit() })
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit.mock.calls[0]![0]).toMatchObject({ worksiteId: "ws-1", accessToken: "tok-recordado", workerName: "Ana Pérez" })
    expect(push).toHaveBeenCalledWith("/ppa/result/res-tok")
  })

  it("una faena recordada que ya no está entre las del catálogo no habilita el modo manual", () => {
    localStorage.setItem(ACCREDITED_KEY, "ws-borrada|tok")
    const { result } = renderHook(() => usePpaForm(baseProps))
    expect(result.current.manualAllowed).toBe(false)
  })

  it("abrir el enlace recuerda la faena y el enlace en el teléfono", () => {
    renderHook(() => usePpaForm({ ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "tok-enlace" }))
    expect(localStorage.getItem(ACCREDITED_KEY)).toBe("ws-1|tok-enlace")
  })

  it("un «no acredita la faena» del servidor borra lo recordado y quita el modo manual", async () => {
    localStorage.setItem(ACCREDITED_KEY, "ws-1|tok-vencido")
    submit.mockResolvedValue({ ok: false, message: "El enlace no acredita la faena" })
    const { result } = renderHook(() => usePpaForm(baseProps))
    act(() => result.current.toggleManual())
    act(() => result.current.setWorkerName("Ana Pérez"))

    await act(async () => { result.current.doSubmit() })
    expect(localStorage.getItem(ACCREDITED_KEY)).toBeFalsy()
    expect(result.current.manualAllowed).toBe(false)
    expect(result.current.manual).toBe(false)
  })
})

describe("usePpaForm: el avance sobrevive a la recarga (OFF-6, D52)", () => {
  it("guarda lo tecleado en la pestaña, sin el enlace, y lo repone al volver a montar", () => {
    const first = renderHook(() => usePpaForm({ ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "tok-enlace" }))
    act(() => first.result.current.setTipoTrabajo("conductor_batea"))
    act(() => first.result.current.setCambioPlanificado("no"))

    const raw = sessionStorage.getItem(DRAFT_KEY)
    expect(raw).toBeTruthy()
    expect(raw).not.toContain("tok-enlace")
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    first.unmount()

    const second = renderHook(() => usePpaForm({ ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "tok-enlace" }))
    expect(second.result.current.tipoTrabajo).toBe("conductor_batea")
    expect(second.result.current.cambioPlanificado).toBe("no")
    expect(second.result.current.draftStatus).toBe("saved")
  })

  it("un borrador de más de 8 h no se repone", () => {
    const nineHoursAgo = new Date(Date.now() - 9 * 3_600_000).toISOString()
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, userId: null, savedAt: nineHoursAgo, values: { tipoTrabajo: "conductor_batea" } }))
    const { result } = renderHook(() => usePpaForm(baseProps))
    expect(result.current.tipoTrabajo).toBe("")
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("un envío hecho borra el borrador y un guardado tardío no lo revive", async () => {
    submit.mockResolvedValue(OK)
    const { result } = renderHook(() => usePpaForm({ ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "tok-enlace" }))
    act(() => result.current.setTipoTrabajo("conductor_batea"))
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeTruthy()

    await act(async () => { result.current.doSubmit() })
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()

    act(() => result.current.setTipoTrabajo("operador"))
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("un envío encolado sin señal también borra el borrador y no reaparece", async () => {
    queue.online = false
    const { result } = renderHook(() => usePpaForm({ ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "tok-enlace" }))
    act(() => result.current.setTipoTrabajo("conductor_batea"))
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeTruthy()

    await act(async () => { result.current.doSubmit() })
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(result.current.savedOffline).toBe(true)
    // F24: la pantalla de «guardado» lee la cola por la clave del envío que se encoló, no por otra.
    const queued = enqueue.mock.calls[0]![0] as { clientSubmissionId: string }
    expect(queued.clientSubmissionId).toBeTruthy()
    expect(result.current.savedSubmissionId).toBe(queued.clientSubmissionId)
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()

    act(() => result.current.setTipoTrabajo("operador"))
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  })
})

describe("usePpaForm: «Faltan respuestas obligatorias.» se retira al contestar (F89)", () => {
  const link = { ...baseProps, initialWorksiteId: "ws-1", hasFaenaParam: true, accessToken: "a".repeat(64) }
  const submitEv = { preventDefault: () => {} } as React.FormEvent

  it("el aviso sale con id fijo, y al completar lo que faltaba se retira junto con el error del campo", () => {
    const { result } = renderHook(() => usePpaForm(link))
    act(() => result.current.toggleManual())
    act(() => result.current.setWorkerName("Ana Pérez"))
    act(() => result.current.setTipoTrabajo("conductor_batea"))
    act(() => result.current.setCambioPlanificado("no"))
    act(() => result.current.setPeligroNoControlado("no"))

    act(() => result.current.onSubmit(submitEv))
    expect(toastMock.error).toHaveBeenCalledWith("Faltan respuestas obligatorias.", { id: "ppa-form" })
    expect(result.current.err("seguroComenzar")).toBeTruthy()
    toastMock.dismiss.mockClear()

    act(() => result.current.setSeguroComenzar("si"))
    expect(toastMock.dismiss).toHaveBeenCalledWith("ppa-form")
    expect(result.current.err("seguroComenzar")).toBeUndefined()
  })

  it("mientras siga faltando algo, el aviso no se retira", () => {
    const { result } = renderHook(() => usePpaForm(link))
    act(() => result.current.toggleManual())
    act(() => result.current.setWorkerName("Ana Pérez"))
    act(() => result.current.setTipoTrabajo("conductor_batea"))

    act(() => result.current.onSubmit(submitEv))
    toastMock.dismiss.mockClear()
    act(() => result.current.setCambioPlanificado("no"))
    expect(toastMock.dismiss).not.toHaveBeenCalled()
    expect(result.current.err("cambioPlanificado")).toBeUndefined()
    expect(result.current.err("seguroComenzar")).toBeTruthy()
  })

  it("sin un envío rechazado antes, contestar no toca el aviso", () => {
    const { result } = renderHook(() => usePpaForm(link))
    toastMock.dismiss.mockClear()
    act(() => result.current.setSeguroComenzar("si"))
    expect(toastMock.dismiss).not.toHaveBeenCalled()
  })
})
