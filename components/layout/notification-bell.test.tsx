// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NotificationBell } from "./notification-bell"

const markRead = vi.fn()
const markAllRead = vi.fn()
const refetch = vi.fn()

const notificaciones = {
  isLoading: false,
  isError: false,
  data: {
    unreadCount: 1,
    items: [{
      id: "notification-1",
      title: "Solicitud pendiente",
      body: "Requiere tu revisión",
      createdAt: "2026-08-02T14:00:00.000Z",
      isRead: false,
      entityHref: null,
    }],
  },
}

/** UIUX-148: la consulta caída se dibujaba como «Sin notificaciones». */
const falla = { isLoading: false, isError: true, data: undefined } as unknown as typeof notificaciones

let estadoActual = notificaciones

vi.mock("@/lib/hooks/use-notifications", () => ({
  useNotifications: () => ({ ...estadoActual, refetch }),
  useMarkRead: () => ({ mutate: markRead, isPending: false }),
  useMarkAllRead: () => ({ mutate: markAllRead, isPending: false }),
}))

beforeEach(() => {
  estadoActual = notificaciones
  refetch.mockReset()
})

describe("NotificationBell", () => {
  it("opens the notification content in a labelled mobile sheet", () => {
    render(<NotificationBell />)

    const triggers = screen.getAllByRole("button", { name: "Notificaciones (1 sin leer)" })
    fireEvent.click(triggers[1]!)

    const sheet = screen.getByRole("dialog", { name: "Notificaciones" })
    expect(within(sheet).getByText("Solicitud pendiente")).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "Marcar todas leídas" })).toBeInTheDocument()
  })

  it("en escritorio, abrir un aviso cierra el panel: quedaba encima de la página de destino", async () => {
    const item = { ...notificaciones.data.items[0]!, entityHref: "/prevencion/pdtp/actividades" }
    estadoActual = { ...notificaciones, data: { ...notificaciones.data, items: [item] } } as unknown as typeof notificaciones
    render(<NotificationBell />)

    fireEvent.click(screen.getAllByRole("button", { name: "Notificaciones (1 sin leer)" })[0]!)
    const link = await screen.findByRole("link", { name: /Solicitud pendiente/ })
    link.addEventListener("click", (event) => event.preventDefault())
    fireEvent.click(link)
    expect(markRead).toHaveBeenCalledWith("notification-1")
    await waitFor(() => expect(screen.queryByRole("link", { name: /Solicitud pendiente/ })).toBeNull())
  })

  it("cuando la consulta falla lo dice y ofrece reintentar, en vez de «Sin notificaciones»", () => {
    estadoActual = falla
    render(<NotificationBell />)

    fireEvent.click(screen.getAllByRole("button", { name: "Notificaciones" })[1]!)

    const sheet = screen.getByRole("dialog", { name: "Notificaciones" })
    expect(within(sheet).getByRole("alert")).toHaveTextContent("No se pudieron cargar las notificaciones.")
    expect(within(sheet).queryByText("Sin notificaciones")).toBeNull()

    fireEvent.click(within(sheet).getByRole("button", { name: "Reintentar" }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})
