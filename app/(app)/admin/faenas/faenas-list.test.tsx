// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * La lista de faenas (revisión de Administración 2026-12-19): «Cerradas» se llama igual en la pestaña, en la
 * insignia y en la acción; las acciones de cada fila van en un solo menú con texto, y el motivo del cierre se pide
 * en su diálogo.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/faenas",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("./actions", () => ({
  createWorksite: vi.fn(), updateWorksite: vi.fn(), toggleWorksiteActive: vi.fn(),
  setWorksiteKindAction: vi.fn(), addWorksiteAliasAction: vi.fn(), removeWorksiteAliasAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { FaenasList } from "./faenas-list"

type Worksites = React.ComponentProps<typeof FaenasList>["worksites"]
const base = { address: null, commune: null, adminContratoLabel: null, contractCount: 0, kind: "operacion" as const, aliases: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" }
const WORKSITES: Worksites = [
  { ...base, id: "w1", name: "Biodiversa", code: "BIODIVERSA", region: "Biobío", isActive: true, contractCount: 2 },
  { ...base, id: "w2", name: "Pacífico", code: "PACIFICO", region: null, isActive: false },
  { ...base, id: "w3", name: "Cholguán", code: "CHOLGUAN", region: "VIII Región", commune: "Yungay", isActive: true },
]

function renderList() {
  return render(<FaenasList worksites={WORKSITES} canCreateWorksites canReturnStock communes={["Cabrero", "Los Ángeles"]} />)
}

async function openRowMenu(name: string) {
  const trigger = screen.getAllByRole("button", { name: `Acciones de faena ${name}` })[0]!
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
  return await screen.findByRole("menu")
}

afterEach(cleanup)

describe("lista de faenas", () => {
  it("las faenas cerradas se llaman así en la pestaña y en la insignia, no «Inactivas»", () => {
    renderList()

    expect(screen.getByRole("button", { name: /Cerradas\s*1/ })).toBeInTheDocument()
    expect(screen.queryByText(/Inactiva/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /^Cerradas/ }))
    expect(within(screen.getByRole("table", { name: "Faenas cerradas" })).getByText("Cerrada")).toBeInTheDocument()
  })

  it("las acciones de la fila van en un solo menú con texto, con «Cerrar faena» al final", async () => {
    renderList()

    expect(screen.queryByRole("button", { name: "Editar faena Biodiversa" })).toBeNull()
    const menu = await openRowMenu("Biodiversa")
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Editar", "Tipo y alias", "Cerrar faena"])
  })

  it("«Cerrar faena» abre el diálogo que pide el motivo, con «Cancelar» a la izquierda del primario", async () => {
    renderList()

    const menu = await openRowMenu("Biodiversa")
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Cerrar faena" }))
    const dialog = await screen.findByRole("dialog", { name: "Cerrar la faena Biodiversa" })
    expect(within(dialog).getByLabelText(/Motivo del cierre/)).toBeInTheDocument()
    expect(within(dialog).getByText("Mínimo 10 caracteres.")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Cerrar faena" })).toBeDisabled()
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeInTheDocument()
  })

  it("una faena cerrada se reabre desde su menú", async () => {
    renderList()
    fireEvent.click(screen.getByRole("button", { name: /^Cerradas/ }))

    const menu = await openRowMenu("Pacífico")
    expect(within(menu).getByRole("menuitem", { name: "Reabrir faena" })).toBeInTheDocument()
    expect(within(menu).queryByRole("menuitem", { name: "Cerrar faena" })).toBeNull()
  })

  it("el nombre enlaza a la ficha de la faena y dice cuántos contratos tiene", () => {
    renderList()

    const row = within(screen.getByRole("table", { name: "Faenas activas" })).getByRole("row", { name: /Biodiversa/ })
    expect(within(row).getByRole("link", { name: "Biodiversa" })).toHaveAttribute("href", "/admin/faenas/w1")
    expect(row).toHaveTextContent("2 contratos")
  })

  it("al editar, la región es una lista de Chile y la comuna se sugiere", async () => {
    renderList()

    const menu = await openRowMenu("Biodiversa")
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Editar" }))
    const dialog = await screen.findByRole("dialog", { name: "Editar faena" })
    expect(within(dialog).getByRole("combobox", { name: "Región" })).toHaveTextContent("Biobío")
    expect(within(dialog).getByRole("combobox", { name: "Comuna" })).toBeInTheDocument()
  })

  it("una faena con una región que no está en la lista la conserva al editar, marcada como valor actual", async () => {
    renderList()

    const menu = await openRowMenu("Cholguán")
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Editar" }))
    const dialog = await screen.findByRole("dialog", { name: "Editar faena" })
    expect(within(dialog).getByRole("combobox", { name: "Región" })).toHaveTextContent("VIII Región (valor actual)")
    expect(within(dialog).getByRole("combobox", { name: "Comuna" })).toHaveValue("Yungay")
  })
})
