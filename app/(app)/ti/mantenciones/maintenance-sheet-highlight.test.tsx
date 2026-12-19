// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * «Aquí quedó» en las hojas de TI: la hoja que se cierra sobre la lista de mantenciones deja la fila
 * creada o editada resaltada (`?resaltar=<id>`); la misma hoja abierta desde la ficha del activo no
 * navega (no hay lista que resaltar).
 */

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
const actions = vi.hoisted(() => ({ createMaintenanceAction: vi.fn(), updateMaintenanceAction: vi.fn() }))
vi.mock("./actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { MaintenanceSheet } from "./maintenance-sheet"

const EDIT = {
  id: "mt-4",
  assetId: "asset-1",
  type: "correctiva",
  date: "2026-12-01",
  reportedIssue: "Pantalla apagada",
  diagnosis: null,
  workDone: "Cambio de pantalla",
  partsUsed: null,
  supplierId: null,
  technicianName: null,
  technicianUserId: null,
  cost: 0,
  observations: null,
}

function open(props: { highlightSaved?: boolean }) {
  render(
    <MaintenanceSheet
      trigger={<button type="button">Editar</button>}
      suppliers={[]}
      editMaintenance={EDIT}
      {...props}
    />,
  )
  fireEvent.click(screen.getByRole("button", { name: "Editar" }))
}

beforeEach(() => {
  window.history.replaceState(null, "", "/ti/mantenciones?estado=vigente")
  actions.updateMaintenanceAction.mockResolvedValue({ ok: true, message: "Mantención actualizada" })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.history.replaceState(null, "", "/")
})

describe("MaintenanceSheet · highlightSaved", () => {
  it("al editar desde la lista resalta la fila de esa mantención", async () => {
    open({ highlightSaved: true })
    fireEvent.click(await screen.findByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1))
    expect(router.replace).toHaveBeenCalledWith("/ti/mantenciones?estado=vigente&resaltar=mt-4", { scroll: false })
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it("abierta desde la ficha del activo no navega", async () => {
    open({})
    fireEvent.click(await screen.findByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.updateMaintenanceAction).toHaveBeenCalled())
    expect(router.replace).not.toHaveBeenCalled()
  })
})
