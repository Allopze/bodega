// @vitest-environment jsdom
/**
 * «No se consigue» avisa que quedó (A7). La acción revalida /compras y el ítem sale de la cola en la MISMA transición en que llega el
 * resultado: la fila, y con ella el diálogo, se desmontan. El aviso vivía en un efecto del diálogo y no corría; ahora sale de la
 * propia acción de cliente (mismo arreglo que NP-11/F72 en Aprobaciones).
 */
import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  mark: vi.fn(),
  /** Lo que hace `revalidatePath` en el cliente: la cola que pinta el servidor ya no trae el ítem. */
  dropItem: { current: () => {} },
}))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))
vi.mock("./actions/unavailable-item", () => ({
  markItemUnavailableAction: (...args: unknown[]) => mocks.mark(...args),
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/compras",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  unstable_rethrow: () => undefined,
}))

import { UnavailableItemDialog } from "./unavailable-item-dialog"

afterEach(() => { cleanup(); vi.clearAllMocks() })

/** La cola del servidor: pinta el ítem con su diálogo y, al revalidar, ya no lo pinta. */
function Queue() {
  const [present, setPresent] = React.useState(true)
  React.useEffect(() => {
    mocks.dropItem.current = () => React.startTransition(() => setPresent(false))
  }, [])
  return present
    ? <UnavailableItemDialog itemId="ri-1" itemName="Filtro de aceite" requestCode="REP-2026-0001" fromNote />
    : <p>Nada pendiente de compra</p>
}

function openAndSend(reason: string) {
  fireEvent.click(screen.getByRole("button", { name: /^No se consigue Filtro de aceite/ }))
  fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: reason } })
  fireEvent.click(screen.getByRole("button", { name: "No se consigue" }))
}

describe("«No se consigue» da una confirmación que no se lleva la fila (A7)", () => {
  it("avisa aunque el ítem desaparezca de la cola al revalidar", async () => {
    mocks.mark.mockImplementation(async () => {
      mocks.dropItem.current()
      return { ok: true, message: "«Filtro de aceite» de REP-2026-0001 quedó como «No se consigue»." }
    })
    render(<Queue />)

    openAndSend("El proveedor descontinuó el repuesto y no hay alternativa")

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("«Filtro de aceite» de REP-2026-0001 quedó como «No se consigue»."))
    expect(mocks.toast.success).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByText("Nada pendiente de compra")).toBeTruthy())
  })

  it("si el servidor lo rechaza no hay aviso de éxito y el motivo queda en el diálogo con su error", async () => {
    mocks.mark.mockResolvedValue({ ok: false, message: "Este ítem ya está en una orden de compra: anula esa orden o su línea antes." })
    render(<Queue />)

    openAndSend("El proveedor descontinuó el repuesto y no hay alternativa")

    await waitFor(() => expect(screen.getByText(/ya está en una orden de compra/)).toBeTruthy())
    expect(mocks.toast.success).not.toHaveBeenCalled()
    expect((screen.getByLabelText(/Motivo/) as HTMLTextAreaElement).value).toContain("descontinuó")
  })
})
