// @vitest-environment jsdom

/**
 * Revisión visual 2026-12-19: 170 registros sin filtros, «OT OT-…», «(90d)» y un
 * «Purgar» destructivo sin confirmación.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const cleanupReadNotificationsAction = vi.hoisted(() => vi.fn())
vi.mock("./actions", () => ({ cleanupReadNotificationsAction }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/notificaciones",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { NotificationAdminList, tidyNotificationText, type AdminNotificationView } from "./notification-admin-list"

const ROWS: AdminNotificationView[] = [
  { id: "n1", type: "work_order_assigned", title: "OT OT-0007 asignada", body: "", isRead: false, createdAt: "2026-12-18T12:00:00.000Z", userEmail: "ana@chome.cl", userName: "Ana Pérez", entityHref: null },
  { id: "n2", type: "system_alert", title: "Disco al 90 %", body: "", isRead: true, createdAt: "2026-12-17T12:00:00.000Z", userEmail: "beto@chome.cl", userName: "Beto Rojas", entityHref: null },
]

describe("tidyNotificationText", () => {
  it("quita el «OT» repetido delante de un folio que ya trae «OT-»", () => {
    expect(tidyNotificationText("Repuestos recibidos para OT OT-0007")).toBe("Repuestos recibidos para OT-0007")
    expect(tidyNotificationText("Faltó stock en la OT OT-12")).toBe("Faltó stock en la OT-12")
  })

  it("no toca un texto sin la repetición", () => {
    expect(tidyNotificationText("OT-0007 asignada")).toBe("OT-0007 asignada")
    expect(tidyNotificationText("OT 12 lista")).toBe("OT 12 lista")
  })
})

describe("NotificationAdminList", () => {
  beforeEach(() => vi.clearAllMocks())

  it("ofrece filtros de estado, tipo y usuario, y filtrar reduce la lista", () => {
    render(<NotificationAdminList rows={ROWS} oldestReadDate={null} retentionDays={90} />)
    expect(screen.getByRole("combobox", { name: "Filtrar por estado" })).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Filtrar por tipo" })).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Filtrar por usuario" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por estado" }))
    fireEvent.click(screen.getByRole("option", { name: "Leídas" }))

    expect(screen.getAllByText("Disco al 90 %").length).toBeGreaterThan(0)
    expect(screen.queryByText("OT-0007 asignada")).not.toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("1 notificación")
  })

  it("muestra el folio sin «OT» repetido", () => {
    render(<NotificationAdminList rows={ROWS} oldestReadDate={null} retentionDays={90} />)
    expect(screen.getAllByText("OT-0007 asignada").length).toBeGreaterThan(0)
    expect(screen.queryByText(/OT OT-/)).not.toBeInTheDocument()
  })

  it("eliminar pide confirmación y dice cuántos días y que no se deshace; no llama hasta confirmar", async () => {
    cleanupReadNotificationsAction.mockResolvedValue({ ok: true, message: "Se eliminaron." })
    render(<NotificationAdminList rows={ROWS} oldestReadDate={null} retentionDays={90} />)
    expect(screen.queryByText(/\(90d\)/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /Eliminar leídas antiguas/ }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/más de 90 días/)).toBeInTheDocument()
    expect(within(dialog).getByText(/no se puede deshacer/)).toBeInTheDocument()
    expect(cleanupReadNotificationsAction).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole("button", { name: "Eliminar" }))
    await waitFor(() => expect(cleanupReadNotificationsAction).toHaveBeenCalledOnce())
  })
})
