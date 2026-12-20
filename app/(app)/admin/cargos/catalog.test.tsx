// @vitest-environment jsdom
/**
 * TB4 (revisión UI/UX 2026-12-08, Baja): cada cargo repetía cinco íconos por
 * fila. A la vista queda sólo la acción contextual —marcar revisado un cargo
 * pendiente (TB3)— y lo demás va en un único «⋯».
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const toggleWorkerPositionActiveAction = vi.hoisted(() => vi.fn())
const toggleWorkerCapabilityActiveAction = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))

vi.mock("./actions", () => ({
  reviewWorkerPositionAction: vi.fn(),
  toggleWorkerPositionActiveAction,
  toggleWorkerCapabilityActiveAction,
  createWorkerPositionAction: vi.fn(),
  updateWorkerPositionAction: vi.fn(),
  createWorkerCapabilityAction: vi.fn(),
  updateWorkerCapabilityAction: vi.fn(),
  addWorkerPositionAliasAction: vi.fn(),
  removeWorkerPositionAliasAction: vi.fn(),
  mergeWorkerPositionsAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/cargos",
  useSearchParams: () => new URLSearchParams(),
}))

import { WorkerPositionCatalog } from "./catalog"
import type { WorkerCapabilityCatalogRow, WorkerPositionCatalogRow } from "./types"

const OPERADOR: WorkerPositionCatalogRow = {
  id: "pos-operador", code: "OPERADOR", name: "Operador", isActive: true, needsReview: true, isSystem: false,
  requiredLicenseClasses: [], workerCount: 4, aliases: [], capabilities: [],
}
const SISTEMA: WorkerPositionCatalogRow = {
  ...OPERADOR, id: "pos-sistema", code: "SIN_CARGO", name: "Sin cargo", needsReview: false, isSystem: true,
}
const CONDUCE: WorkerCapabilityCatalogRow = {
  id: "cap-drive", code: "drives_vehicle", name: "Conduce vehículos", description: null, isActive: true, positionCount: 1, overrideCount: 0,
}

function renderCatalog() {
  return render(
    <ShellHeaderProvider>
      <WorkerPositionCatalog positions={[OPERADOR, SISTEMA]} capabilities={[CONDUCE]} />
    </ShellHeaderProvider>,
  )
}

async function openMenu(name: string) {
  const table = screen.getByRole("table")
  const trigger = within(table).getByRole("button", { name })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return screen.findByRole("menu")
}

describe("Catálogo de cargos — acciones de la fila (TB4)", () => {
  beforeEach(() => vi.clearAllMocks())

  it("a la vista sólo queda «marcar revisado»; el resto va en el menú", async () => {
    renderCatalog()
    const table = screen.getByRole("table")

    expect(within(table).getByRole("button", { name: "Marcar Operador como revisado" })).toBeInTheDocument()
    expect(within(table).queryByRole("button", { name: "Editar cargo Operador" })).toBeNull()
    expect(within(table).queryByRole("button", { name: "Desactivar cargo Operador" })).toBeNull()

    const menu = await openMenu("Acciones de cargo Operador")
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent))
      .toEqual(["Editar", "Gestionar alias", "Fusionar en otro cargo", "Desactivar"])
  })

  it("un cargo de sistema sólo ofrece gestionar sus alias", async () => {
    renderCatalog()
    const menu = await openMenu("Acciones de cargo Sin cargo")
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Gestionar alias"])
  })

  it("desactivar desde el menú envía el cargo completo y avisa el resultado", async () => {
    toggleWorkerPositionActiveAction.mockResolvedValue({ ok: true, message: "Cargo Operador desactivado." })
    renderCatalog()

    const menu = await openMenu("Acciones de cargo Operador")
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Desactivar" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Cargo Operador desactivado."))
    const formData = toggleWorkerPositionActiveAction.mock.calls[0]![1] as FormData
    expect(Object.fromEntries(formData)).toEqual({
      id: "pos-operador", code: "OPERADOR", name: "Operador", needsReview: "true", activate: "false",
    })
  })

  it("el botón de crear del encabezado sigue a la pestaña: «Nuevo cargo» y luego «Nueva capacidad»", async () => {
    renderCatalog()

    expect(screen.getAllByRole("button", { name: "Nuevo cargo" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Nueva capacidad" })).toBeNull()
    // Ya no hay un «Nuevo registro» que obligue a elegir en un menú.
    expect(screen.queryByRole("button", { name: /nuevo registro/i })).toBeNull()

    const tab = screen.getByRole("tab", { name: /Capacidades/ })
    fireEvent.mouseDown(tab, { button: 0 })
    fireEvent.click(tab)

    await waitFor(() => expect(screen.getAllByRole("button", { name: "Nueva capacidad" }).length).toBeGreaterThan(0))
    expect(screen.queryByRole("button", { name: "Nuevo cargo" })).toBeNull()
  })
})
