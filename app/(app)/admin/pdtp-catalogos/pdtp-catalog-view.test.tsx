// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { PdtpCatalogView } from "./pdtp-catalog-view"

const { replace, query } = vi.hoisted(() => ({ replace: vi.fn(), query: { value: "" } }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query.value),
  usePathname: () => "/admin/pdtp-catalogos",
}))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null }))
vi.mock("./pdtp-actions", () => ({ PdtpActions: () => null }))
vi.mock("./catalog-tabs", () => ({
  CatalogTabs: ({ tab, onTabChange }: { tab: string; onTabChange: (tab: string) => void }) => (
    <>
      <output>{tab}</output>
      <button type="button" onClick={() => onTabChange("programs")}>a programas</button>
      <button type="button" onClick={() => onTabChange("activities")}>a actividades</button>
    </>
  ),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  query.value = ""
})

function renderView() {
  render(<PdtpCatalogView actionProps={{} as never} tabsProps={{} as never} />)
}

describe("PdtpCatalogView: la pestaña vive en la URL", () => {
  it("abre la pestaña que dice «?tab=», así volver desde un programa cae donde estaba", () => {
    query.value = "tab=programs"
    renderView()
    expect(screen.getByRole("status")).toHaveTextContent("programs")
  })

  it("cambiar de pestaña la escribe en la URL sin mover la página", () => {
    renderView()
    fireEvent.click(screen.getByRole("button", { name: "a programas" }))
    expect(screen.getByRole("status")).toHaveTextContent("programs")
    expect(replace).toHaveBeenLastCalledWith("/admin/pdtp-catalogos?tab=programs", { scroll: false })
    fireEvent.click(screen.getByRole("button", { name: "a actividades" }))
    expect(replace).toHaveBeenLastCalledWith("/admin/pdtp-catalogos", { scroll: false })
  })

  it("un valor desconocido cae en Actividades", () => {
    query.value = "tab=otra"
    renderView()
    expect(screen.getByRole("status")).toHaveTextContent("activities")
  })
})
