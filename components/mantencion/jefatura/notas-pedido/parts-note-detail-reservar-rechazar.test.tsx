// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { noteDetail, noteLine } from "./notas-pedido-fixtures"
import { view } from "./parts-note-detail-support"

const { refresh, actions, toastSuccess } = vi.hoisted(() => ({
  refresh: vi.fn(),
  actions: {
    resolveNoteItemFromStockAction: vi.fn(),
    rejectNoteItemAction: vi.fn(),
    voidPartsNoteAction: vi.fn(),
    acceptPartsNoteAction: vi.fn(),
    holdPartsNoteAction: vi.fn(),
    rejectPartsNoteAction: vi.fn(),
    reopenPartsNoteAction: vi.fn(),
  },
  toastSuccess: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("@/app/(app)/mantencion/notas-pedido/actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn() } }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("«Reservar de bodega»", () => {
  it("muestra lo libre en la faena, pide cantidad y llama a resolver desde el stock", async () => {
    actions.resolveNoteItemFromStockAction.mockResolvedValue({ ok: true, message: "Reservaste 2 de «Filtro de aceite» para la OT." })
    view()
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    expect(await screen.findByRole("dialog", { name: "Reservar de bodega" })).toBeTruthy()
    const dialog = within(screen.getByRole("dialog"))
    expect(dialog.getByText("5 unidades libres en Biodiversa")).toBeTruthy()
    // Por omisión, lo pedido (tope: lo libre).
    const quantity = dialog.getByRole("textbox", { name: /Cantidad a reservar/ }) as HTMLInputElement
    expect(quantity.value).toBe("2")
    // Se reserva todo lo pedido: no queda saldo que avisar.
    expect(dialog.queryByText(/queda como una línea pendiente nueva/)).toBeNull()
    fireEvent.change(quantity, { target: { value: "9" } })
    expect(dialog.getByText("Puedes reservar hasta 2 unidades.")).toBeTruthy()
    expect((dialog.getByRole("button", { name: "Reservar de bodega" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(quantity, { target: { value: "2" } })
    fireEvent.click(dialog.getByRole("button", { name: "Reservar de bodega" }))
    await waitFor(() => expect(actions.resolveNoteItemFromStockAction).toHaveBeenCalledWith({ noteId: "n1", itemId: "i1", productId: "p1", quantity: 2 }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("Reservaste 2 de «Filtro de aceite» para la OT.")
  })

  it("con menos stock libre que lo pedido, el tope es lo libre; sin nada libre no se puede confirmar", async () => {
    view({ note: noteDetail({ lines: [noteLine({ quantity: 4, freeInWorksite: 3 })] }) })
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    let dialog = within(await screen.findByRole("dialog"))
    const quantity = dialog.getByRole("textbox", { name: /Cantidad/ }) as HTMLInputElement
    expect(quantity.value).toBe("3")
    // Reservar menos de lo pedido resuelve sólo esa cantidad: el diálogo avisa, antes de confirmar, que el saldo queda como una línea pendiente nueva (NP4-3).
    expect(dialog.getByText("Reservas 3 unidades de 4 unidades: el saldo (1 unidad) queda como una línea pendiente nueva de esta nota, para comprarlo o rechazarlo.")).toBeTruthy()
    fireEvent.change(quantity, { target: { value: "1,5" } })
    expect(dialog.getByText("Reservas 1,5 unidades de 4 unidades: el saldo (2,5 unidades) queda como una línea pendiente nueva de esta nota, para comprarlo o rechazarlo.")).toBeTruthy()
    fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }))
    cleanup()

    view({ note: noteDetail({ lines: [noteLine({ freeInWorksite: 0 })] }) })
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("0 unidades libres en Biodiversa")).toBeTruthy()
    expect((dialog.getByRole("button", { name: "Reservar de bodega" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("con una sola unidad libre concuerda en singular: «1 unidad libre», no «1 unidad libres»", async () => {
    view({ note: noteDetail({ lines: [noteLine({ quantity: 4, freeInWorksite: 1 })] }) })
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("1 unidad libre en Biodiversa")).toBeTruthy()
    expect(dialog.queryByText(/libres en Biodiversa/)).toBeNull()
    expect(dialog.getByText("Pidió 4 unidades; el tope es lo libre (1 unidad).")).toBeTruthy()
  })

  it("el error del servidor queda dentro del diálogo, que sigue abierto", async () => {
    actions.resolveNoteItemFromStockAction.mockResolvedValue({ ok: false, message: "Otra orden ya reservó ese repuesto." })
    view()
    fireEvent.click(screen.getByRole("button", { name: "Reservar de bodega" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("button", { name: "Reservar de bodega" }))
    expect((await dialog.findByRole("alert")).textContent).toContain("Otra orden ya reservó ese repuesto.")
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(toastSuccess).not.toHaveBeenCalled()
  })
})

describe("«Rechazar»", () => {
  it("exige un motivo de al menos 10 caracteres antes de llamar al servidor", async () => {
    actions.rejectNoteItemAction.mockResolvedValue({ ok: true })
    view()
    fireEvent.click(screen.getByRole("button", { name: "Rechazar esta línea" }))
    const dialog = within(await screen.findByRole("dialog"))
    const submit = dialog.getByRole("button", { name: "Rechazar" }) as HTMLButtonElement
    const reason = dialog.getByRole("textbox", { name: /Motivo/ })
    expect(submit.disabled).toBe(true)
    fireEvent.change(reason, { target: { value: "Ya" } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(reason, { target: { value: "    " } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(reason, { target: { value: "Ya hay en la faena" } })
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)
    await waitFor(() => expect(actions.rejectNoteItemAction).toHaveBeenCalledWith({ noteId: "n1", itemId: "i1", reason: "Ya hay en la faena" }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("Línea rechazada")
  })

  it("el rechazo del servidor se ve en el diálogo", async () => {
    actions.rejectNoteItemAction.mockResolvedValue({ ok: false, message: "La línea ya fue resuelta por otra persona." })
    view()
    fireEvent.click(screen.getByRole("button", { name: "Rechazar esta línea" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo/ }), { target: { value: "No corresponde" } })
    fireEvent.click(dialog.getByRole("button", { name: "Rechazar" }))
    expect((await dialog.findByRole("alert")).textContent).toContain("La línea ya fue resuelta por otra persona.")
  })
})
