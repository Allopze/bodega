// @vitest-environment jsdom
/**
 * F24: la pantalla de «guardado sin señal» le dice al trabajador cómo va SU PPA, leído de la cola por id: en camino,
 * llegó (con el enlace al resultado) o rechazado (con el motivo y cómo rehacerlo). Tolera un ítem ya purgado y no se
 * confunde cuando hay varios en la cola.
 */
import "fake-indexeddb/auto"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { deletePpa, enqueuePpa, getAllPpas, updatePpaStatus } from "@/lib/pwa/offline-queue"

const push = vi.hoisted(() => vi.fn())
const queue = vi.hoisted(() => ({ online: false, pendingCount: 1 }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock("@/lib/pwa/notifications", () => ({
  requestNotificationPermission: vi.fn(),
  getNotificationPermission: () => "granted",
  isIosSafari: () => false,
}))
// Sólo la cola del envío automático se sustituye: la lectura por id (`usePpaQueueItem`) es la real, sobre IndexedDB.
vi.mock("@/lib/pwa/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwa/hooks")>()),
  usePpaOfflineQueue: () => ({
    online: queue.online,
    pendingCount: queue.pendingCount,
    syncing: false,
    triggerSync: vi.fn(async () => []),
    refreshCount: vi.fn(async () => {}),
  }),
}))

import { OfflineSavedMessage } from "./offline-saved"

const WAIT = { timeout: 5_000 }

beforeEach(async () => {
  queue.online = false
  queue.pendingCount = 1
  push.mockReset()
  for (const item of await getAllPpas()) await deletePpa(item.id)
})

afterEach(async () => {
  for (const item of await getAllPpas()) await deletePpa(item.id)
})

describe("OfflineSavedMessage: cómo va mi PPA (F24)", () => {
  it("en camino: el aviso de siempre, sin enlace al resultado", async () => {
    const item = await enqueuePpa({ a: 1 })
    render(<OfflineSavedMessage submissionId={item.id} />)
    expect(await screen.findByText("PPA guardado offline")).toBeTruthy()
    expect(screen.getByText(/se ha almacenado en este dispositivo/)).toBeTruthy()
    expect(screen.getByText(/¿Qué pasa con mi PPA\?/)).toBeTruthy()
    expect(screen.queryByText("Tu PPA llegó")).toBeNull()
    expect(screen.queryByRole("link", { name: /Ver el resultado/ })).toBeNull()
  })

  it("en camino con un motivo de espera (cuota agotada): lo muestra, con su salida", async () => {
    const item = await enqueuePpa({ a: 1 })
    await updatePpaStatus(item.id, { status: "pending", lastError: "Intenta de nuevo en 5 minutos; si no puedes esperar, avisa a tu supervisor." })
    render(<OfflineSavedMessage submissionId={item.id} />)
    expect(await screen.findByText(/avisa a tu supervisor/)).toBeTruthy()
    expect(screen.getByText("PPA guardado offline")).toBeTruthy()
  })

  it("llegó: lo dice y lleva al resultado por su token", async () => {
    const item = await enqueuePpa({ a: 1 })
    await updatePpaStatus(item.id, { status: "synced", token: "tok-resultado" })
    queue.pendingCount = 0
    render(<OfflineSavedMessage submissionId={item.id} />)
    expect(await screen.findByText("Tu PPA llegó")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver el resultado" }).getAttribute("href")).toBe("/ppa/result/tok-resultado")
    expect(screen.queryByText("PPA guardado offline")).toBeNull()
    expect(screen.queryByText(/¿Qué pasa con mi PPA\?/)).toBeNull()
  })

  it("rechazado: dice por qué, que no quedó registrado, y «Volver a identificarme» empieza de nuevo", async () => {
    const item = await enqueuePpa({ a: 1 })
    await updatePpaStatus(item.id, {
      status: "failed", failureKind: "rejected", attempts: 3,
      lastError: "Este enlace no acredita la faena. Escanea el QR o abre el enlace de tu faena.",
    })
    queue.pendingCount = 0
    const onRequestNew = vi.fn()
    render(<OfflineSavedMessage submissionId={item.id} onRequestNew={onRequestNew} />)

    expect(await screen.findByText("Tu PPA no llegó")).toBeTruthy()
    expect(screen.getByText(/no acredita la faena/)).toBeTruthy()
    expect(screen.getByText(/No quedó registrado/)).toBeTruthy()
    expect(screen.getByText(/avisa a tu supervisor/)).toBeTruthy()
    expect(screen.queryByText("PPA guardado offline")).toBeNull()
    expect(screen.queryByRole("button", { name: "Hacer otro PPA" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Volver a identificarme" }))
    expect(onRequestNew).toHaveBeenCalledTimes(1)
  })

  it("un ítem ya purgado se tolera: no afirma que llegó ni que falló", async () => {
    queue.pendingCount = 0
    render(<OfflineSavedMessage submissionId="ppa-ya-no-existe" />)
    expect(await screen.findByText("Ya no está en este teléfono")).toBeTruthy()
    expect(screen.getByText(/No podemos confirmar si tu PPA llegó/)).toBeTruthy()
    expect(screen.queryByText("Tu PPA llegó")).toBeNull()
    expect(screen.queryByText("Tu PPA no llegó")).toBeNull()
    expect(screen.getByRole("button", { name: "Hacer otro PPA" })).toBeTruthy()
  })

  it("con varios en la cola el estado es el del PPA de esta persona, y la cuenta sigue contando todos", async () => {
    const first = await enqueuePpa({ a: 1 })
    const second = await enqueuePpa({ a: 2 })
    await updatePpaStatus(first.id, { status: "synced", token: "tok-primero" })
    queue.pendingCount = 1 // el segundo sigue en camino
    const { unmount } = render(<OfflineSavedMessage submissionId={first.id} />)
    expect(await screen.findByText("Tu PPA llegó")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver el resultado" }).getAttribute("href")).toBe("/ppa/result/tok-primero")
    expect(screen.getByText(/1 PPA pendiente de envío/)).toBeTruthy()
    unmount()

    render(<OfflineSavedMessage submissionId={second.id} />)
    expect(await screen.findByText("PPA guardado offline")).toBeTruthy()
    expect(screen.queryByText("Tu PPA llegó")).toBeNull()
  })

  it("cambia solo cuando otra instancia de la cola lo envía: pasa de «en camino» a «llegó»", async () => {
    const item = await enqueuePpa({ a: 1 })
    render(<OfflineSavedMessage submissionId={item.id} />)
    expect(await screen.findByText("PPA guardado offline")).toBeTruthy()

    await act(async () => { await updatePpaStatus(item.id, { status: "synced", token: "tok-tarde" }) })
    expect(await screen.findByText("Tu PPA llegó", undefined, WAIT)).toBeTruthy()
    await waitFor(() => expect(screen.getByRole("link", { name: "Ver el resultado" }).getAttribute("href")).toBe("/ppa/result/tok-tarde"))
  })

  it("sin id (se abrió por ?saved=offline) queda el aviso general y no navega solo", async () => {
    render(<OfflineSavedMessage />)
    expect(screen.getByText("PPA guardado offline")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Hacer otro PPA" }))
    expect(push).toHaveBeenCalledWith("/ppa")
  })
})
