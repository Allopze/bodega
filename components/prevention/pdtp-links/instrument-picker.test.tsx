// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const { searchMock } = vi.hoisted(() => ({ searchMock: vi.fn() }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  searchPdtpInstrumentsAction: (...args: unknown[]) => searchMock(...args),
}))

import { PdtpInstrumentPicker } from "./instrument-picker"
import { COURSE_KIND, TEMPLATE_KINDS, instrument } from "./test-fixtures"

const course = instrument()
const draftCourse = instrument({
  ref: { sourceType: "capacitacion_ocurrencia", sourceId: "course-2", eventType: "close" },
  code: "CUR-002", name: "Manejo defensivo", status: "draft", statusLabel: "Borrador", enablementHint: "Falta publicar una versión del curso",
})

function page(items = [course, draftCourse], hasMore = false, pageNumber = 1) {
  return { ok: true as const, data: { items, page: pageNumber, hasMore } }
}

function renderPicker(over: Partial<React.ComponentProps<typeof PdtpInstrumentPicker>> = {}) {
  const onChange = vi.fn()
  render(
    <PdtpInstrumentPicker connectorKey="training" kinds={[COURSE_KIND]} value={null} onChange={onChange} {...over} />,
  )
  return { onChange }
}

beforeEach(() => { searchMock.mockReset() })
afterEach(cleanup)

describe("PdtpInstrumentPicker", () => {
  it("sin elección es un solo botón que abre la lista y busca en el servidor", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))

    expect(await screen.findByText("Inducción de seguridad")).toBeInTheDocument()
    expect(screen.getByText("Manejo defensivo")).toBeInTheDocument()
    // Código, versión y estado a la vista; el que aún no acredita dice por qué.
    expect(screen.getByText("CUR-001")).toBeInTheDocument()
    expect(screen.getByText("Borrador")).toBeInTheDocument()
    expect(screen.getByText("Falta publicar una versión del curso")).toBeInTheDocument()
    expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({
      connectorKey: "training", sourceType: "capacitacion_ocurrencia", eventType: "close", page: 1, pageSize: 20, worksiteId: null,
    }))
  })

  it("escribir busca en el servidor con el texto y vuelve a la página 1", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))
    await screen.findByText("Inducción de seguridad")

    searchMock.mockResolvedValue(page([draftCourse]))
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar curso" }), { target: { value: "manejo" } })
    await waitFor(() => expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: "manejo", page: 1 })))
    await waitFor(() => expect(screen.queryByText("Inducción de seguridad")).toBeNull())
  })

  it("elegir llama a onChange con el resumen y cierra la lista", async () => {
    searchMock.mockResolvedValue(page())
    const { onChange } = renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))

    expect(onChange).toHaveBeenCalledWith(course)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("«Cargar más» pide la página siguiente y la suma a la lista", async () => {
    searchMock.mockResolvedValueOnce(page([course], true, 1))
    renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))
    await screen.findByText("Inducción de seguridad")

    searchMock.mockResolvedValueOnce(page([draftCourse], false, 2))
    fireEvent.click(screen.getByRole("button", { name: "Cargar más" }))
    expect(await screen.findByText("Manejo defensivo")).toBeInTheDocument()
    expect(screen.getByText("Inducción de seguridad")).toBeInTheDocument()
    expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    expect(screen.queryByRole("button", { name: "Cargar más" })).toBeNull()
  })

  it("sin instrumentos dice qué hacer y ofrece crear uno", async () => {
    searchMock.mockResolvedValue(page([]))
    renderPicker({ createHref: "/prevencion/capacitacion?vista=cursos&nuevo=1", createLabel: "Crear curso" })
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))

    expect(await screen.findByText("Todavía no hay instrumentos de esta clase")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Crear curso/ })).toHaveAttribute("href", "/prevencion/capacitacion?vista=cursos&nuevo=1")
  })

  it("una caída de red se dice y se puede reintentar", async () => {
    searchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    searchMock.mockResolvedValue(page())
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Inducción de seguridad")).toBeInTheDocument()
  })

  it("un rechazo del servidor muestra su mensaje", async () => {
    searchMock.mockResolvedValue({ ok: false, message: "No tienes permiso para ver estos instrumentos." })
    renderPicker()
    fireEvent.click(screen.getByRole("button", { name: /Elegir curso/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes permiso para ver estos instrumentos.")
  })

  it("con elección muestra la tarjeta con «Cambiar» y «Quitar»", () => {
    const { onChange } = renderPicker({ value: course })
    expect(screen.getByText("Inducción de seguridad")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Quitar Inducción de seguridad" }))
    expect(onChange).toHaveBeenCalledWith(null)
    expect(screen.getByRole("button", { name: "Cambiar curso" })).toBeInTheDocument()
  })

  it("con más de una clase ofrece elegir la clase y busca sólo en ella", async () => {
    searchMock.mockResolvedValue(page([]))
    renderPicker({ connectorKey: "inspections", kinds: TEMPLATE_KINDS })
    fireEvent.click(screen.getByRole("button", { name: /Elegir instrumento/ }))
    await waitFor(() => expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({ sourceType: "inspeccion", eventType: "execute" })))

    const group = screen.getByRole("group", { name: "Clase de instrumento" })
    fireEvent.click(within(group).getByRole("button", { name: "Plantilla de inspección (revisión)" }))
    await waitFor(() => expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ sourceType: "inspeccion", eventType: "review" })))
  })

  it("marca el instrumento ya elegido dentro de la lista", async () => {
    searchMock.mockResolvedValue(page())
    renderPicker({ value: course })
    fireEvent.click(screen.getByRole("button", { name: "Cambiar curso" }))
    const chosen = await screen.findByRole("button", { name: /Inducción de seguridad.*Elegido|Elegido.*Inducción de seguridad/ })
    expect(chosen).toHaveAttribute("aria-current", "true")
  })

  it("deshabilitado no abre la lista", () => {
    renderPicker({ disabled: true })
    expect(screen.getByRole("button", { name: /Elegir curso/ })).toBeDisabled()
  })
})
