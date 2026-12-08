// @vitest-environment jsdom
import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { RowActions } from "@/components/ui/row-actions"

afterEach(cleanup)

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
}

/** El menú de Radix no abre con un `click` sintético en jsdom: abre con teclado. */
function openWithKeyboard() {
  const trigger = screen.getByRole("button", { name: "Acciones de faena Norte" })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return trigger
}

describe("RowActions", () => {
  it("el botón se anuncia con la identidad de la fila y no con la palabra «Acciones»", () => {
    render(
      <RowActions
        label="faena Norte"
        actions={[
          { label: "Editar", onSelect: vi.fn() },
          { label: "Duplicar", onSelect: vi.fn() },
          { label: "Eliminar", tone: "danger", onSelect: vi.fn() },
        ]}
      />,
    )

    const trigger = screen.getByRole("button", { name: "Acciones de faena Norte" })
    expect(trigger).toHaveAttribute("aria-haspopup", "menu")
    expect(screen.queryByRole("button", { name: "Acciones" })).toBeNull()
  })
  /*
   * M1 (revisión 2026-12-08): el «⋯» usaba `icon-mobile`, que mide 44 px también
   * en escritorio; toda fila con acciones crecía y el modo compacto de
   * `DataTable` dejaba de serlo. Táctil en móvil, compacto desde `sm:`.
   */
  it("el «⋯» mide 44 px en móvil y se achica en escritorio para no engordar la fila", () => {
    render(
      <RowActions
        label="faena Norte"
        actions={[
          { label: "Editar", onSelect: vi.fn() },
          { label: "Eliminar", tone: "danger", onSelect: vi.fn() },
        ]}
      />,
    )

    const trigger = screen.getByRole("button", { name: "Acciones de faena Norte" })
    expect(trigger.className).toContain("h-11")
    expect(trigger.className).toContain("w-11")
    expect(trigger.className).toContain("sm:h-[30px]")
    expect(trigger.className).toContain("sm:w-[30px]")
  })
  it("con 3 acciones hay un solo botón por fila: no repite botones sueltos", () => {
    render(
      <RowActions
        label="faena Norte"
        actions={[
          { label: "Editar", onSelect: vi.fn() },
          { label: "Duplicar", onSelect: vi.fn() },
          { label: "Eliminar", tone: "danger", onSelect: vi.fn() },
        ]}
      />,
    )

    expect(screen.getAllByRole("button")).toHaveLength(1)
  })
  it("abre con teclado, ejecuta la acción elegida y cierra devolviendo el foco", async () => {
    const onEdit = vi.fn()
    render(
      <RowActions
        label="faena Norte"
        actions={[
          { label: "Editar", onSelect: onEdit },
          { label: "Duplicar", onSelect: vi.fn() },
          { label: "Eliminar", tone: "danger", onSelect: vi.fn() },
        ]}
      />,
    )

    const trigger = openWithKeyboard()
    const items = await screen.findAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Editar", "Duplicar", "Eliminar"])

    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }))
    expect(onEdit).toHaveBeenCalledTimes(1)

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    await settle()
    expect(document.activeElement).toBe(trigger)
  })
  it("la acción destructiva va última aunque se declare antes", async () => {
    render(
      <RowActions
        label="faena Norte"
        actions={[
          { label: "Eliminar", tone: "danger", onSelect: vi.fn() },
          { label: "Editar", onSelect: vi.fn() },
        ]}
      />,
    )

    openWithKeyboard()
    const items = await screen.findAllByRole("menuitem")
    expect(items.map((item) => item.textContent)).toEqual(["Editar", "Eliminar"])
    expect(items[1]!.className).toContain("text-[var(--color-danger-ink)]")
  })
  it("omite las acciones ocultas y no abre un menú vacío", () => {
    const { container } = render(
      <RowActions
        label="faena Norte"
        actions={[{ label: "Eliminar", tone: "danger", onSelect: vi.fn(), hidden: true }]}
      />,
    )

    expect(container).toBeEmptyDOMElement()
  })
  it("con una sola acción e `inlineLimit={1}` no arma un menú de un ítem", () => {
    const onEdit = vi.fn()
    render(
      <RowActions
        label="faena Norte"
        inlineLimit={1}
        actions={[
          { label: "Editar", onSelect: onEdit },
          { label: "Eliminar", onSelect: vi.fn(), hidden: true },
        ]}
      />,
    )

    const direct = screen.getByRole("button", { name: "Editar faena Norte" })
    fireEvent.click(direct)
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("button", { name: /Acciones de/ })).toBeNull()
  })
})
