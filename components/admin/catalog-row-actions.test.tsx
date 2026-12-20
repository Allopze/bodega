// @vitest-environment jsdom

import type { ComponentProps } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CatalogRowActions } from "./catalog-row-actions"

afterEach(cleanup)

type Props = Partial<ComponentProps<typeof CatalogRowActions>>

function renderActions(props: Props = {}) {
  const onEdit = vi.fn()
  const toggleAction = vi.fn()
  render(
    <CatalogRowActions
      id="row-1"
      isActive
      label="trabajador Ana Prueba"
      onEdit={onEdit}
      toggleAction={toggleAction}
      {...props}
    />,
  )
  return { onEdit, toggleAction }
}

/** El menú de Radix se abre con el `pointerdown` del botón, no con el clic. */
function openMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Acciones de trabajador Ana Prueba" }), { button: 0, ctrlKey: false })
}

describe("CatalogRowActions", () => {
  it("es un solo «⋯» con las acciones en texto, no un lápiz y un interruptor sueltos", () => {
    renderActions()
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull()

    openMenu()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Desactivar"])
  })

  it("ofrece «Activar» en una fila inactiva", () => {
    renderActions({ isActive: false })
    openMenu()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Activar"])
  })

  it("«Editar» abre la edición de la fila", () => {
    const { onEdit } = renderActions()
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it("no deja elegir «Editar» mientras esa fila carga su formulario", () => {
    renderActions({ editDisabled: true })
    openMenu()
    expect(screen.getByRole("menuitem", { name: "Editar" })).toHaveAttribute("aria-disabled", "true")
  })

  it("sin confirmación, «Desactivar» envía el id y la dirección a la acción del catálogo", () => {
    const { toggleAction } = renderActions()
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Desactivar" }))

    expect(toggleAction).toHaveBeenCalledTimes(1)
    const sent = toggleAction.mock.calls[0]![0] as FormData
    expect(sent.get("id")).toBe("row-1")
    expect(sent.get("activate")).toBe("false")
  })

  it("«Activar» envía activate=true", () => {
    const { toggleAction } = renderActions({ isActive: false })
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Activar" }))

    const sent = toggleAction.mock.calls[0]![0] as FormData
    expect(sent.get("activate")).toBe("true")
  })

  it("con `onDeactivateRequest`, desactivar pide confirmación y no envía nada todavía", () => {
    const onDeactivateRequest = vi.fn()
    const { toggleAction } = renderActions({ onDeactivateRequest })
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Desactivar" }))

    expect(onDeactivateRequest).toHaveBeenCalledTimes(1)
    expect(toggleAction).not.toHaveBeenCalled()
  })

  it("con `onDeactivateRequest`, activar sigue siendo directo", () => {
    const onDeactivateRequest = vi.fn()
    const { toggleAction } = renderActions({ isActive: false, onDeactivateRequest })
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Activar" }))

    expect(onDeactivateRequest).not.toHaveBeenCalled()
    expect(toggleAction).toHaveBeenCalledTimes(1)
  })

  it("con `onToggleRequest`, las dos direcciones pasan por la confirmación", () => {
    const onToggleRequest = vi.fn()
    const { toggleAction } = renderActions({ onToggleRequest })
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Desactivar" }))
    expect(onToggleRequest).toHaveBeenLastCalledWith("row-1", false)

    cleanup()
    const second = vi.fn()
    renderActions({ isActive: false, onToggleRequest: second })
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Activar" }))
    expect(second).toHaveBeenCalledWith("row-1", true)
    expect(toggleAction).not.toHaveBeenCalled()
  })

  it("`togglePending` deshabilita el interruptor", () => {
    renderActions({ togglePending: true })
    openMenu()
    expect(screen.getByRole("menuitem", { name: "Desactivar" })).toHaveAttribute("aria-disabled", "true")
  })
})
