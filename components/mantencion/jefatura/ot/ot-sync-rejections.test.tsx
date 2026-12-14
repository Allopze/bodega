// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SyncRejectionRow } from "@/lib/mantencion/sync-rejections"
import { OtSyncRejectionsSection, SyncRejectionsCallout } from "./ot-sync-rejections"

const mocks = vi.hoisted(() => ({
  review: vi.fn(async (_input: unknown) => ({ ok: true, message: "Marcado como revisado." })),
  refresh: vi.fn(),
  success: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), replace: vi.fn() }) }))
vi.mock("@/app/(app)/mantencion/ot/rechazos-actions", () => ({ reviewSyncRejectionAction: (input: unknown) => mocks.review(input) }))
vi.mock("@/lib/toast", () => ({ toast: { success: (message: string) => mocks.success(message), error: vi.fn() } }))

const row = (overrides: Partial<SyncRejectionRow> = {}): SyncRejectionRow => ({
  id: "rej-1", kind: "work_order", action: "finish", title: "Cambio en una orden de trabajo · Salida de taller",
  message: "La salida no puede ser anterior al ingreso a taller.", field: "exitAt", attempts: 1,
  userId: "u-mec", userName: "Javier Roa", worksiteName: "Biodiversa", vehicleId: "v1", equipment: "KA-135 · Camión",
  workOrderId: "ot-1", workOrderFolio: "OT-BIO-0001",
  createdAt: "2026-12-14T13:32:00.000Z", lastRejectedAt: "2026-12-14T13:32:00.000Z", reviewed: false, reviewedAt: null, reviewedByName: null, canReview: true,
  ...overrides,
})

beforeEach(() => { mocks.review.mockClear(); mocks.refresh.mockClear(); mocks.success.mockClear() })
afterEach(cleanup)

describe("en la ficha de la OT", () => {
  it("dice qué no pudo enviar el teléfono, con el motivo, quién y cuántas veces llegó", () => {
    render(<OtSyncRejectionsSection rows={[row({ attempts: 3 })]} />)
    expect(screen.getByRole("heading", { name: "El teléfono no pudo enviar esto" })).toBeTruthy()
    expect(screen.getByText("Cambio en una orden de trabajo · Salida de taller")).toBeTruthy()
    expect(screen.getByText("«La salida no puede ser anterior al ingreso a taller.»")).toBeTruthy()
    expect(screen.getByText(/Javier Roa/)).toBeTruthy()
    expect(screen.getByText(/llegó 3 veces/)).toBeTruthy()
    // En la ficha el equipo y la OT ya están en el título: la fila no los repite.
    expect(screen.queryByText(/KA-135/)).toBeNull()
  })

  it("sin envíos rechazados no se dibuja nada", () => {
    const { container } = render(<OtSyncRejectionsSection rows={[]} />)
    expect(container.textContent).toBe("")
  })

  it("«Marcar revisado» llama a la acción con el id, avisa y refresca; quien no puede revisar esa fila no ve el botón", async () => {
    const { rerender } = render(<OtSyncRejectionsSection rows={[row()]} />)
    fireEvent.click(screen.getByRole("button", { name: "Marcar revisado" }))
    await waitFor(() => expect(mocks.review).toHaveBeenCalledWith({ id: "rej-1" }))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.success).toHaveBeenCalledWith("Marcado como revisado.")

    // Una fila de otra faena (se ve con `view_all`, no se revisa): el servidor dice `canReview: false`.
    rerender(<OtSyncRejectionsSection rows={[row({ canReview: false })]} />)
    expect(screen.queryByRole("button", { name: "Marcar revisado" })).toBeNull()
  })

  it("un envío ya revisado dice por quién y no ofrece revisarlo de nuevo", () => {
    render(<OtSyncRejectionsSection rows={[row({ reviewed: true, reviewedAt: "2026-12-14T15:00:00.000Z", reviewedByName: "Alexis Morales" })]} />)
    expect(screen.getByText("Revisado por Alexis Morales")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Marcar revisado" })).toBeNull()
    // Todo revisado: el título deja de decir que algo está pendiente.
    expect(screen.getByRole("heading", { name: "Envíos del teléfono que no se aceptaron" })).toBeTruthy()
  })
})

describe("en la lista de órdenes", () => {
  it("cuenta los pendientes, enlaza cada uno a su OT y nombra el equipo", () => {
    render(<SyncRejectionsCallout openCount={2} rows={[row(), row({ id: "rej-2", workOrderId: null, workOrderFolio: null, kind: "record", action: null, title: "Registro de mantención" })]} />)
    expect(screen.getByText("2 envíos del teléfono no se aceptaron")).toBeTruthy()
    const link = screen.getByRole("link", { name: "KA-135 · Camión · OT-BIO-0001" })
    expect(link.getAttribute("href")).toBe("/mantencion/ot/ot-1")
    // Un envío sin OT no es enlace: sólo nombra el equipo.
    const list = screen.getByRole("list")
    expect(within(list).getAllByRole("listitem")).toHaveLength(2)
    expect(within(list).getAllByRole("button", { name: "Marcar revisado" })).toHaveLength(2)
  })

  it("con más pendientes que filas, dice cuántos faltan; sin pendientes no se dibuja", () => {
    const { container, rerender } = render(<SyncRejectionsCallout openCount={9} rows={[row()]} />)
    expect(screen.getByText("9 envíos del teléfono no se aceptaron")).toBeTruthy()
    expect(screen.getByText(/Y 8 más/)).toBeTruthy()
    rerender(<SyncRejectionsCallout openCount={0} rows={[]} />)
    expect(container.textContent).toBe("")
  })

  it("uno solo se dice en singular", () => {
    render(<SyncRejectionsCallout openCount={1} rows={[row()]} />)
    expect(screen.getByText("1 envío del teléfono no se aceptó")).toBeTruthy()
  })
})
