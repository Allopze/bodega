// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type Props, props, openMenu, chooseFromMenu } from "./__tests__/ot-actions-support"

// jsdom no implementa `scrollIntoView`, que Radix llama al abrir el menú.
Element.prototype.scrollIntoView = function scrollIntoView() {}

const refresh = vi.fn()
const actions = {
  assignWorkOrderAction: vi.fn(),
  unassignWorkOrderAction: vi.fn(),
}
const toastSuccess = vi.fn()
const toastError = vi.fn()

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: (...args: unknown[]) => toastError(...args), warning: vi.fn() } }))

const { OtActions } = await import("./ot-actions")

/** «Desasignar» deja la OT en «Por asignar» y el aviso ofrece «Deshacer», que vuelve a asignar a la misma persona. */
describe("OtActions: «Desasignar» con «Deshacer» (crítica 2026-12-01, P13)", () => {
  const base: Partial<Props> = {
    status: "asignada", version: 4, assignedToUserId: "u-mec", allowedTransitions: ["assign", "unassign"],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    actions.unassignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "solicitada" } })
    actions.assignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 6, status: "asignada" } })
  })
  afterEach(cleanup)

  it("tras desasignar, el aviso trae «Deshacer» y éste asigna a la misma persona con la versión nueva", async () => {
    render(<OtActions {...props(base)} />)
    chooseFromMenu("Desasignar")
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledTimes(1))

    const [, options] = toastSuccess.mock.calls[0] as [string, { action?: { label: string; onClick: () => void } }]
    expect(options.action?.label).toBe("Deshacer")

    await act(async () => { options.action?.onClick() })
    await waitFor(() => expect(actions.assignWorkOrderAction).toHaveBeenCalledTimes(1))
    expect(actions.assignWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ assignedToUserId: "u-mec", expectedVersion: 5 }))
    expect(actions.unassignWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 4 }))
  })

  it("si la desasignación falla, no ofrece deshacer y muestra el error", async () => {
    actions.unassignWorkOrderAction.mockResolvedValue({ ok: false, message: "La OT cambió en otra sesión." })
    render(<OtActions {...props(base)} />)
    chooseFromMenu("Desasignar")
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("La OT cambió en otra sesión."))
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it("el menú nombra la solicitud de compra, no «Solicitar compra»", () => {
    render(<OtActions {...props({ ...base, partsRequestHref: "/solicitudes/nueva?tipo=repuestos&ot=ot-1" })} />)
    expect(openMenu()).toContain("Solicitud de compra")
    expect(openMenu()).not.toContain("Solicitar compra")
  })
})
