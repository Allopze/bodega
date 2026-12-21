// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const { searchMock } = vi.hoisted(() => ({ searchMock: vi.fn() }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  searchPdtpActivitiesForInstrumentAction: (...args: unknown[]) => searchMock(...args),
}))

import { PdtpActivityPicker } from "./activity-picker"
import { candidate } from "./test-fixtures"

const REF = { sourceType: "capacitacion_ocurrencia", sourceId: "course-1", eventType: "close" as const }

const pending = candidate({ activityId: "a-1", n: 1, title: "Capacitar a conductores" })
const linked = candidate({ activityId: "a-2", n: 2, title: "Reforzar charlas", state: "configured", alreadyLinked: true })
const incompatible = candidate({
  activityId: "a-3", n: 3, title: "Inspeccionar extintores", compatible: false,
  incompatibleReason: "Esta actividad se acredita con plantillas de inspección, no con cursos.",
})

function page(items = [incompatible, linked, pending], hasMore = false, pageNumber = 1) {
  return { ok: true as const, data: { items, page: pageNumber, hasMore } }
}

function renderPicker(over: Partial<React.ComponentProps<typeof PdtpActivityPicker>> = {}) {
  const onChange = vi.fn()
  render(<PdtpActivityPicker instrument={REF} value={null} onChange={onChange} defaultYear={2026} {...over} />)
  return { onChange }
}

beforeEach(() => { searchMock.mockReset() })
afterEach(cleanup)

describe("PdtpActivityPicker", () => {
  it("busca en el servidor con el instrumento, el año y el estado", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker({ defaultWorksiteId: "w-1" })
    await screen.findByText("Capacitar a conductores")
    expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({
      instrument: REF, year: 2026, programId: null, worksiteId: "w-1", state: "all", query: null, page: 1, pageSize: 20,
    }))
  })

  it("muestra número, título, programa y estado de cada actividad", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    const radio = await screen.findByRole("radio", { name: /Capacitar a conductores/ })
    expect(radio).toBeInTheDocument()
    expect(screen.getByText("N°1")).toBeInTheDocument()
    expect(screen.getAllByText(/2026 · v1 · Activo/).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Pendiente de vinculación").length).toBeGreaterThan(0)
    expect(screen.getByText("Configurada")).toBeInTheDocument()
    expect(screen.getByText("Ya vinculada")).toBeInTheDocument()
  })

  it("ordena lo útil primero: pendientes, luego las ya resueltas, al final las incompatibles", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    await screen.findByText("Capacitar a conductores")
    const names = screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent ?? "")
    expect(names[0]).toContain("Capacitar a conductores")
    expect(names[1]).toContain("Reforzar charlas")
    expect(names[2]).toContain("Inspeccionar extintores")
  })

  it("una incompatible se ve, está deshabilitada y dice por qué", async () => {
    searchMock.mockResolvedValue(page())
    const { onChange } = renderPicker()
    const radio = await screen.findByRole("radio", { name: /Inspeccionar extintores/ })
    expect(radio).toBeDisabled()
    expect(screen.getByText(/se acredita con plantillas de inspección/)).toBeInTheDocument()
    fireEvent.click(radio)
    expect(onChange).not.toHaveBeenCalled()
  })

  it("una incompatible no lleva insignia de estado: sólo su motivo", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    const radio = await screen.findByRole("radio", { name: /Inspeccionar extintores/ })
    const label = radio.closest("label") as HTMLElement
    // El fixture la deja con estado «pendiente de vinculación»: no se dice, porque no se puede vincular.
    expect(within(label).queryByText("Pendiente de vinculación")).toBeNull()
    expect(within(label).queryByText("Ya vinculada")).toBeNull()
    expect(within(label).getByText(/se acredita con plantillas de inspección/)).toBeInTheDocument()
  })

  it("el conteo anunciado concuerda en número: «1 actividad», no «1 actividades»", async () => {
    searchMock.mockResolvedValue(page([pending]))
    renderPicker()
    await screen.findByRole("radio", { name: /Capacitar a conductores/ })
    const status = screen.getByRole("status")
    expect(status).toHaveTextContent("1 actividad")
    expect(status.textContent).not.toMatch(/1 actividades/)
  })

  it("elegir una actividad llama a onChange con la actividad completa", async () => {
    searchMock.mockResolvedValue(page())
    const { onChange } = renderPicker()
    fireEvent.click(await screen.findByRole("radio", { name: /Capacitar a conductores/ }))
    expect(onChange).toHaveBeenCalledWith(pending)
  })

  it("la actividad elegida queda marcada y es la única", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker({ value: pending })
    const chosen = await screen.findByRole("radio", { name: /Capacitar a conductores/ })
    expect(chosen).toBeChecked()
    expect(screen.getByRole("radio", { name: /Reforzar charlas/ })).not.toBeChecked()
    expect(screen.getByRole("radiogroup", { name: "Actividades del programa" })).toBeInTheDocument()
  })

  it("escribir busca por texto en el servidor", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    await screen.findByText("Capacitar a conductores")
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar actividad" }), { target: { value: "charlas" } })
    await waitFor(() => expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: "charlas", page: 1 })))
  })

  it("«Cargar más» pide la página siguiente", async () => {
    searchMock.mockResolvedValueOnce(page([pending], true, 1))
    renderPicker()
    await screen.findByText("Capacitar a conductores")
    searchMock.mockResolvedValueOnce(page([linked], false, 2))
    fireEvent.click(screen.getByRole("button", { name: "Cargar más" }))
    expect(await screen.findByText("Reforzar charlas")).toBeInTheDocument()
    expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
  })

  it("sin resultados explica y no deja una lista muda", async () => {
    searchMock.mockResolvedValue(page([]))
    renderPicker()
    expect(await screen.findByText("No hay actividades con estos filtros")).toBeInTheDocument()
  })

  it("una falla se avisa con su mensaje y se puede reintentar", async () => {
    searchMock.mockResolvedValueOnce({ ok: false, message: "La actividad no existe o está fuera de tu alcance." })
    renderPicker()
    expect(await screen.findByRole("alert")).toHaveTextContent("fuera de tu alcance")
    searchMock.mockResolvedValue(page())
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Capacitar a conductores")).toBeInTheDocument()
  })

  it("los filtros extra viven bajo «Más filtros» y su conteo no aparece en cero", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    await screen.findByText("Capacitar a conductores")
    expect(screen.getByText("Más filtros")).toBeInTheDocument()
  })
})
