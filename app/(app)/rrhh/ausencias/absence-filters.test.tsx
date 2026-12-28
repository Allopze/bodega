// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider, useSafeShellHeader } from "@/components/layout/header-context"

const setFilter = vi.hoisted(() => vi.fn())
vi.mock("@/lib/hooks/use-url-filters", () => ({
  useUrlFilters: () => ({ searchParams: new URLSearchParams(window.location.search), setFilter, setFilters: vi.fn() }),
}))

import { AbsenceFilters } from "./absence-filters"

function SearchBox() {
  const { searchQuery, setSearchQuery } = useSafeShellHeader()
  return <input aria-label="Buscar" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
}
const box = () => screen.getByLabelText("Buscar")

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, "", "/rrhh/ausencias?q=rojas")
})

describe("búsqueda de ausencias", () => {
  it("al volver atrás la caja muestra la búsqueda de esa página y no la aplica de nuevo", async () => {
    render(<ShellHeaderProvider><SearchBox /><AbsenceFilters worksites={[]} full={false} types={[]} /></ShellHeaderProvider>)
    expect(box()).toHaveValue("rojas")

    fireEvent.change(box(), { target: { value: "soto" } })
    await waitFor(() => expect(setFilter).toHaveBeenCalledWith("q", "soto"))
    setFilter.mockClear()

    act(() => { window.dispatchEvent(new PopStateEvent("popstate")) })
    expect(box()).toHaveValue("rojas")
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(setFilter).not.toHaveBeenCalled()
  })
})
