// @vitest-environment jsdom
/**
 * UX-02 (auditoría UI/UX 2026-11-07): a 390 px el buscador medía 358 × 16 px.
 * El `<input>` crudo llevaba `h-11 … flex-1` dentro de un `flex-col`: en columna
 * `flex-1` (base 0) anula la altura, y con `text-xs` iOS hacía zoom al enfocar.
 *
 * jsdom no calcula layout, así que aquí se fija el contrato que evita el
 * defecto —el campo es el `Input` compartido y `flex-1` sólo existe desde
 * `sm`—; la caja renderizada la mide `e2e/pendientes-buscador-movil.spec.ts`.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { OperationalQueueResult } from "@/lib/services/operational-work-queue"
import { followLink, gesture, pageArrives, requests, SlowRouter } from "@/lib/testing/slow-router"

vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)
vi.mock("@/app/(app)/prevencion/pdtp/actions/scheduled-instances", () => ({
  startPdtpScheduledInstanceAction: vi.fn(),
}))

const { WorkQueueWorkbench } = await import("./work-queue-workbench")

const EMPTY_RESULT: OperationalQueueResult = {
  items: [],
  total: 0,
  summary: { all: 0, critical: 0, overdue: 0, today: 0, blocked: 0, unassigned: 0, mine: 0, viewMine: 0, otherCount: 0, moduleCounts: {} },
  filterOptions: { modules: [], worksites: [], statuses: [] },
  nextCursor: null,
  sourceErrors: [],
  refreshedAt: "2026-11-07T12:00:00.000Z",
}

const show = (initial = "") => render(<SlowRouter initial={initial}><WorkQueueWorkbench result={EMPTY_RESULT} /></SlowRouter>)
const box = () => screen.getByRole("searchbox", { name: "Buscar en pendientes" })
const type = (value: string) => gesture(() => fireEvent.change(box(), { target: { value } }))
const press = (name: string) => gesture(() => fireEvent.click(screen.getAllByRole("button", { name })[0]!))
const asked = () => requests.map((request) => request.href)

describe("buscador de Mis pendientes en móvil (UX-02)", () => {
  it("es el Input compartido: 44 px de alto y 16 px de letra en móvil, sin `flex-1` fuera de `sm`", () => {
    show()
    const clases = box().className.split(/\s+/)

    expect(clases).toContain("h-11")
    // 16 px exactos: `text-base` mide 15 px en esta escala e iOS igual hacía zoom.
    expect(clases).toContain("text-[1rem]")
    expect(clases).toContain("sm:text-xs")
    // `flex-1` sin prefijo era la causa: en la columna móvil fija la base en 0 y anula `h-11`.
    expect(clases).not.toContain("flex-1")
    expect(clases).toContain("sm:flex-1")
  })

  it("conserva la región de búsqueda rotulada y el botón «Buscar» de envío", () => {
    show()

    expect(screen.getByRole("search")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Buscar" })).toHaveAttribute("type", "submit")
  })

  it("elegir otro filtro no borra lo escrito sin buscar; quitar la búsqueda aplicada sí vacía la caja", async () => {
    show()
    await type("extintor")
    for (const [address, text] of [["vista=equipo", "extintor"], ["vista=equipo&q=extintor", "extintor"], ["vista=equipo", ""]] as const) {
      await followLink(`/lista?${address}`)
      await pageArrives()
      expect(box(), address).toHaveValue(text)
    }
  })

  it("«Limpiar filtros» vacía también lo recién escrito", async () => {
    show("priority=high")
    await type("extintor")
    await gesture(() => fireEvent.blur(box()))
    await press("Limpiar filtros")
    await pageArrives()
    expect(box()).toHaveValue("")
    expect(asked()).toEqual(["/lista?priority=high&q=extintor", "/lista"])
  })

  it("escribir y enviar aplica `q`, y lo que se sigue escribiendo mientras llega no se borra", async () => {
    show("cursor=abc")
    await type("  SOL-0063 ")
    await press("Buscar")
    await type("SOL-0063 guantes")
    await pageArrives()
    expect(box()).toHaveValue("SOL-0063 guantes")
    await press("Buscar")
    expect(asked()).toEqual(["/lista?q=SOL-0063", "/lista?q=SOL-0063+guantes"])
  })
})
