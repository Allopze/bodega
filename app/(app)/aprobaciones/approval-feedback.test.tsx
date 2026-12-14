// @vitest-environment jsdom
/**
 * NP-11 (F72): «Aprobé y no sé si quedó». Aprobar revalida /aprobaciones y la fila (o el grupo entero, con «Aprobar todos») sale de la
 * lista en la MISMA transición en que llega el resultado de la acción. El aviso vivía en un efecto de esa fila: al desmontarse con el
 * ítem, el efecto no corría y la persona sólo veía desaparecer lo que acababa de aprobar. El aviso ahora sale de la propia acción de
 * cliente, que sobrevive a la fila.
 *
 * La reversa NO se prueba porque no existe: una aprobación no se deshace (la fila y el diálogo lo dicen), y fabricarla debilitaría el control.
 */
import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  approve: vi.fn(),
  bulk: vi.fn(),
  /** Lo que hace `revalidatePath` en el cliente: la lista que pinta el servidor ya no trae lo aprobado. */
  dropItems: { current: (_ids: string[]) => {} },
}))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))
vi.mock("./actions", () => ({
  approveItemAction: (...args: unknown[]) => mocks.approve(...args),
  bulkApproveRequestAction: (...args: unknown[]) => mocks.bulk(...args),
  rejectItemAction: vi.fn(),
  updateDeliveryModeAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/aprobaciones",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  // Sólo relanza los errores de control de Next (redirect, notFound); un fallo de red no lo es.
  unstable_rethrow: () => undefined,
}))

import { RequestGroup } from "./request-group"
import type { ApprovalItem, ApprovalRequest } from "./types"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const item = (id: string, name: string): ApprovalItem => ({
  id, productName: name, productSku: null, quantity: 2, unitOfMeasure: "unidad", urgency: "normal",
  requiredDate: null, notes: null, status: "requested", attributes: [], amountClp: null, highAmount: null,
})
const ITEMS = [item("it-1", "Casco"), item("it-2", "Guantes")]
const REQUEST: ApprovalRequest = {
  id: "req-1", code: "SOL-0001", requestType: "epp", worksiteId: "w1", worksiteName: "Faena Norte", requesterName: "Ana",
  requestUrgency: "normal", submittedAt: "2026-10-01T10:00:00.000Z", ageDays: 3, deliveryMode: "via_oficina",
  pendingItems: ITEMS, pendingCount: ITEMS.length, totalClp: null, unpricedCount: 0,
}

/** La página del servidor: pinta los pendientes que le quedan y, al revalidar, ya no pinta los aprobados. */
function Page() {
  const [pending, setPending] = React.useState(ITEMS)
  React.useEffect(() => {
    mocks.dropItems.current = (ids) => React.startTransition(() => setPending((current) => current.filter((candidate) => !ids.includes(candidate.id))))
  }, [])
  return pending.length === 0 ? <p>Sin ítems pendientes</p> : (
    <RequestGroup request={{ ...REQUEST, pendingItems: pending, pendingCount: pending.length }} canApproveEpp canSetDispatch={false} />
  )
}

describe("aprobar da una confirmación que no se lleva la fila (F72)", () => {
  it("«Aprobar» un ítem avisa aunque la fila desaparezca al revalidar", async () => {
    mocks.approve.mockImplementation(async (_prev: unknown, data: FormData) => {
      mocks.dropItems.current([String(data.get("itemId"))])
      return { ok: true, message: "1 ítem aprobado en SOL-0001" }
    })
    render(<Page />)

    fireEvent.click(screen.getAllByRole("button", { name: "Aprobar" })[0]!)
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprobación" }))

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("1 ítem aprobado en SOL-0001"))
    expect(mocks.toast.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByText("Casco")).toBeNull())
    expect(screen.getByText("Guantes")).toBeTruthy()
  })

  it("«Aprobar todos» avisa aunque el grupo entero desaparezca al revalidar", async () => {
    mocks.bulk.mockImplementation(async (_prev: unknown, data: FormData) => {
      mocks.dropItems.current(String(data.get("itemIds")).split(","))
      return { ok: true, message: "2 ítems aprobados en SOL-0001" }
    })
    render(<Page />)

    fireEvent.click(screen.getByRole("button", { name: "Aprobar todos (2)" }))

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("2 ítems aprobados en SOL-0001"))
    expect(mocks.toast.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByText("Sin ítems pendientes")).toBeTruthy())
  })

  it("un rechazo del servidor sale como error, con su texto, y la fila sigue en su lugar", async () => {
    mocks.approve.mockResolvedValue({ ok: false, message: "No tienes acceso a la faena de este ítem" })
    render(<Page />)

    fireEvent.click(screen.getAllByRole("button", { name: "Aprobar" })[0]!)
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprobación" }))

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("No tienes acceso a la faena de este ítem"))
    expect(mocks.toast.error).toHaveBeenCalledTimes(1)
    expect(screen.getByText("Casco")).toBeTruthy()
  })

  it("sin conexión el aviso lo dice y no se pierde en un error del boundary", async () => {
    mocks.approve.mockRejectedValue(new TypeError("Failed to fetch"))
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    render(<Page />)

    fireEvent.click(screen.getAllByRole("button", { name: "Aprobar" })[0]!)
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprobación" }))

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("Sin conexión")))
    errors.mockRestore()
    await act(async () => {})
    expect(screen.getByText("Casco")).toBeTruthy()
  })
})
