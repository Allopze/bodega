// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() }))
const setCostCenterActiveAction = vi.hoisted(() => vi.fn())

vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/centros-costo",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({
  createCostCenterAction: vi.fn(),
  updateCostCenterAction: vi.fn(),
  setCostCenterActiveAction,
}))

import { CostCenterList, type CostCenterRow } from "./cost-center-list"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const ROW: CostCenterRow = {
  id: "cc-1", code: "CC-OPER-001", name: "Operación Norte", worksiteId: "ws-1", worksiteName: "Faena Norte",
  description: "", isActive: true, updatedAt: "2026-12-01T00:00:00.000Z",
}

function renderList() {
  return render(
    <ShellHeaderProvider>
      <CostCenterList costCenters={[ROW]} worksites={[{ id: "ws-1", name: "Faena Norte", code: "FN-01" }]} canCreate />
    </ShellHeaderProvider>,
  )
}

async function openMenu(trigger: HTMLElement) {
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return screen.findByRole("menu")
}

describe("CostCenterList — acciones de la fila", () => {
  it("editar y activar/desactivar van en un solo menú con texto, en la tabla y en la tarjeta móvil", () => {
    renderList()

    // Tabla y tarjeta conviven en el DOM: un «⋯» en cada una, y ningún ícono suelto ni interruptor.
    expect(screen.getAllByRole("button", { name: "Acciones de centro de costo Operación Norte" })).toHaveLength(2)
    expect(screen.queryByRole("button", { name: /^Editar centro de costo/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Desactivar centro de costo/ })).toBeNull()
  })

  it("desactivar desde el menú llama a la acción y avisa el resultado", async () => {
    setCostCenterActiveAction.mockResolvedValue({ ok: true, message: "Centro de costo desactivado" })
    renderList()

    const table = screen.getByRole("table")
    const menu = await openMenu(within(table).getByRole("button", { name: "Acciones de centro de costo Operación Norte" }))
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Desactivar"])
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Desactivar" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Centro de costo desactivado"))
    const formData = setCostCenterActiveAction.mock.calls[0]![1] as FormData
    expect(formData.get("id")).toBe("cc-1")
    expect(formData.get("activate")).toBe("false")
  })
})
