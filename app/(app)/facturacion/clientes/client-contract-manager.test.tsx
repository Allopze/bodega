// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }))

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

const saveContractAction = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({ saveClientAction: vi.fn(), saveContractAction }))

import { ClientContractManager } from "./client-contract-manager"

/**
 * «Nuevo contrato» de Facturación comparte los campos del contrato con la hoja de la faena
 * (`ContractCoreFields`). Sin `required` nativo, el error del nombre y del mandante sale bajo cada
 * campo, y lo tecleado no se pierde cuando el servidor rechaza el envío.
 */

beforeEach(() => {
  // Radix Select necesita estas APIs de puntero para abrir su lista en jsdom.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  saveContractAction.mockReset()
  toast.success.mockClear()
  toast.error.mockClear()
})

afterEach(cleanup)

function openDialog() {
  render(
    <ClientContractManager
      clients={[{ id: "c-1", name: "Mandante Uno" }]}
      worksites={[]}
      costCenters={[]}
      users={[]}
    />,
  )
  fireEvent.click(screen.getByRole("button", { name: "Nuevo contrato" }))
  return screen.getByRole("dialog", { name: "Nuevo contrato" })
}

async function chooseMandante(dialog: HTMLElement) {
  const trigger = within(dialog).getByRole("combobox", { name: "Mandante" })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
  fireEvent.click(await screen.findByRole("option", { name: "Mandante Uno" }))
}

describe("Nuevo contrato de Facturación", () => {
  it("marca el nombre como obligatorio sin `required` nativo y el formulario no valida por su cuenta", () => {
    const dialog = openDialog()

    const name = within(dialog).getByLabelText(/^Nombre del contrato/)
    expect(name).toHaveAttribute("aria-required", "true")
    expect(name).not.toHaveAttribute("required")
    expect(dialog.querySelector("form")).toHaveAttribute("novalidate")
  })

  it("«Desde» y «Hasta» dicen que son opcionales", () => {
    const dialog = openDialog()

    expect(within(dialog).getAllByText("Opcional")).toHaveLength(2)
  })

  it("sin mandante, lo dice bajo el campo, no envía y conserva lo tecleado", () => {
    const dialog = openDialog()
    fireEvent.change(within(dialog).getByLabelText("OC marco del cliente"), { target: { value: "OC-77" } })

    fireEvent.click(within(dialog).getByRole("button", { name: "Crear contrato" }))

    expect(within(dialog).getByText("Selecciona un mandante")).toBeInTheDocument()
    expect(saveContractAction).not.toHaveBeenCalled()
    expect(within(dialog).getByLabelText("OC marco del cliente")).toHaveValue("OC-77")
  })

  it("si el servidor rechaza el nombre vacío, el error sale bajo el campo y no se pierde nada de lo escrito", async () => {
    saveContractAction.mockResolvedValue({
      ok: false,
      message: "El nombre es obligatorio",
      fieldErrors: { name: ["El nombre es obligatorio"] },
    })
    const dialog = openDialog()
    await chooseMandante(dialog)
    fireEvent.change(within(dialog).getByLabelText("OC marco del cliente"), { target: { value: "OC-77" } })

    fireEvent.click(within(dialog).getByRole("button", { name: "Crear contrato" }))

    await waitFor(() => expect(within(dialog).getByText("El nombre es obligatorio")).toBeInTheDocument())
    expect(saveContractAction).toHaveBeenCalledWith(expect.objectContaining({ name: "", clientId: "c-1" }))
    expect(toast.error).not.toHaveBeenCalled()
    expect(within(dialog).getByLabelText("OC marco del cliente")).toHaveValue("OC-77")
  })

  it("un error de un campo que el formulario no pinta sigue llegando como aviso", async () => {
    saveContractAction.mockResolvedValue({
      ok: false,
      message: "El centro de costo no pertenece a la faena",
      fieldErrors: { costCenterId: ["No pertenece"] },
    })
    const dialog = openDialog()
    await chooseMandante(dialog)
    fireEvent.change(within(dialog).getByLabelText(/^Nombre del contrato/), { target: { value: "Contrato marco" } })

    fireEvent.click(within(dialog).getByRole("button", { name: "Crear contrato" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El centro de costo no pertenece a la faena"))
  })
})
