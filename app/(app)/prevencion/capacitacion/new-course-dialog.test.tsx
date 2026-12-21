// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const createAction = vi.fn()
vi.mock("./actions", () => ({ createTrainingCourseAction: (...args: unknown[]) => createAction(...args) }))

const { NewCourseDialog } = await import("./new-course-dialog")

function renderDialog(over: Partial<React.ComponentProps<typeof NewCourseDialog>> = {}) {
  const onOpenChange = vi.fn()
  const onCreated = vi.fn()
  render(<NewCourseDialog open onOpenChange={onOpenChange} years={[2026]} defaultYear={2026} onCreated={onCreated} {...over} />)
  return { onOpenChange, onCreated }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("«Nuevo curso»", () => {
  it("sólo pide lo que identifica al curso: nombre, a quién va dirigido y si está disponible", async () => {
    renderDialog()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    expect(within(dialog).getByLabelText(/Nombre del curso/)).toBeTruthy()
    expect((within(dialog).getByLabelText("Dirigido a") as HTMLInputElement).value).toBe("Todo el personal")
    expect(within(dialog).getByRole("checkbox", { name: "Disponible para registrar sesiones" })).toHaveProperty("checked", true)
    // Con un solo año publicado no se pregunta.
    expect(within(dialog).queryByLabelText(/Programa del año/)).toBeNull()
  })

  it("con más de un año publicado pregunta el programa y parte del año que se mira", async () => {
    renderDialog({ years: [2026, 2027], defaultYear: 2027 })
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    expect(within(dialog).getByRole("combobox", { name: /Programa del año/ }).textContent).toContain("2027")
  })

  it("sin nombre avisa sin llamar al servidor", async () => {
    renderDialog()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    fireEvent.change(within(dialog).getByLabelText(/Nombre del curso/), { target: { value: "ab" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear curso" }))
    expect(await within(dialog).findByText("Indica el nombre del curso (al menos 3 letras).")).toBeTruthy()
    expect(createAction).not.toHaveBeenCalled()
  })

  it("crea con los datos recortados, deja de aceptar clics y avisa al llamador quién es el curso nuevo", async () => {
    createAction.mockResolvedValue({ ok: true, message: "Curso CUR-004 creado.", data: { id: "ptci-4", code: "CUR-004" } })
    const { onCreated, onOpenChange } = renderDialog()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    fireEvent.change(within(dialog).getByLabelText(/Nombre del curso/), { target: { value: "  Manejo de extintores  " } })
    fireEvent.change(within(dialog).getByLabelText("Dirigido a"), { target: { value: "Operadores" } })
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Disponible para registrar sesiones" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear curso" }))

    await waitFor(() => expect(createAction).toHaveBeenCalledWith({ title: "Manejo de extintores", audience: "Operadores", year: 2026, active: false }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "ptci-4", code: "CUR-004" }))
    // Quien recibe el curso cambia la URL; cerrar aquí además competiría con ese cambio.
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(within(dialog).getByRole("button", { name: "Crear curso" })).toHaveProperty("disabled", true)
  })

  it("un rechazo del servidor (nombre repetido) se queda en el diálogo y lo escrito se conserva", async () => {
    createAction.mockResolvedValue({ ok: false, message: "Ya existe un curso con ese nombre en el catálogo de 2026." })
    const { onCreated } = renderDialog()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    fireEvent.change(within(dialog).getByLabelText(/Nombre del curso/), { target: { value: "Primeros auxilios" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear curso" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Ya existe un curso con ese nombre en el catálogo de 2026.")
    expect((within(dialog).getByLabelText(/Nombre del curso/) as HTMLInputElement).value).toBe("Primeros auxilios")
    expect(onCreated).not.toHaveBeenCalled()
  })

  it("Cancelar cierra sin crear", async () => {
    const { onOpenChange } = renderDialog()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(createAction).not.toHaveBeenCalled()
  })
})
