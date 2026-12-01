// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/notas-pedido",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const { PartsNotesClosedFilter } = await import("./parts-notes-closed-filter")

const COUNTS = { total: 9, cerrada: 5, rechazada: 3, anulada: 1 }
const PATH = "/mantencion/notas-pedido"

afterEach(cleanup)

describe("filtro por resultado de «Cerradas»", () => {
  it("ofrece Todas · Cerradas · Rechazadas · Anuladas, cada una con su cifra", () => {
    render(<PartsNotesClosedFilter counts={COUNTS} active={undefined} path={PATH} raw={{ estado: "cerradas" }} />)
    const group = screen.getByRole("group", { name: "Filtrar las notas cerradas por resultado" })
    expect(within(group).getAllByRole("link").map((link) => link.textContent)).toEqual(["Todas 9", "Cerradas 5", "Rechazadas 3", "Anuladas 1"])
  })

  it("sin resultado elegido marca «Todas»; con uno, marca ese y sólo ese", () => {
    const { unmount } = render(<PartsNotesClosedFilter counts={COUNTS} active={undefined} path={PATH} raw={{ estado: "cerradas" }} />)
    expect(screen.getByRole("link", { name: "Todas 9" }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: "Rechazadas 3" }).getAttribute("aria-current")).toBeNull()
    unmount()
    render(<PartsNotesClosedFilter counts={COUNTS} active="rechazada" path={PATH} raw={{ estado: "cerradas" }} />)
    expect(screen.getByRole("link", { name: "Rechazadas 3" }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: "Todas 9" }).getAttribute("aria-current")).toBeNull()
  })

  it("cada chip escribe `situacion` en la URL, conserva la pestaña y quita la página; «Todas» la quita", () => {
    render(<PartsNotesClosedFilter counts={COUNTS} active="cerrada" path={PATH} raw={{ estado: "cerradas", faena: "ws-2", pagina: "3", situacion: "cerrada" }} />)
    expect(screen.getByRole("link", { name: "Anuladas 1" }).getAttribute("href")).toBe(`${PATH}?estado=cerradas&faena=ws-2&situacion=anulada`)
    expect(screen.getByRole("link", { name: "Todas 9" }).getAttribute("href")).toBe(`${PATH}?estado=cerradas&faena=ws-2`)
  })
})
