// @vitest-environment jsdom
/** Listado de acciones por hallazgo: columnas, formatos y estado vacío. */
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AccionesTable } from "./acciones-table"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/prevencion/pdtp/acciones",
}))
vi.mock("@/components/layout/header-context", async (original) => ({
  ...await original<Record<string, unknown>>(),
  useWorksiteFilterPresence: () => {},
}))

afterEach(() => cleanup())

const item = {
  id: "a-1", n: 1, executionId: "ex-1", activityId: "act-1", worksiteId: "ws-1", hallazgo: "Baranda suelta",
  accion: "Reapretar", responsable: "Ana", plazo: "2026-12-02", prioridad: "alta", estado: "pendiente",
  vencida: false, createdAt: "2026-11-30T12:00:00.000Z",
}

function renderTable(items: unknown[], filters: Partial<{ estado: string; soloVencidas: boolean }> = {}) {
  return render(
    <AccionesTable
      items={items as never} activityLabelById={{ "act-1": "N°4 Charla" }} worksiteNameById={{ "ws-1": "Faena Alfa" }}
      worksites={[]} filters={{ soloVencidas: false, ...filters }} canManage canVerify programId="prog-1"
    />,
  )
}

describe("AccionesTable", () => {
  it("no muestra el número interno: la actividad lleva su N° del programa", () => {
    renderTable([item])
    const table = screen.getByRole("table")
    expect(within(table).queryByRole("columnheader", { name: "N°" })).toBeNull()
    expect(within(table).getByRole("columnheader", { name: "Actividad" })).toBeDefined()
    expect(within(table).getByText("N°4 Charla")).toBeDefined()
  })

  it("el plazo se lee como fecha chilena en la tabla y en la tarjeta", () => {
    renderTable([item])
    expect(screen.getAllByText("02-12-2026").length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText("2026-12-02")).toBeNull()
  })

  it("sin filtros puestos no habla de filtros", () => {
    renderTable([])
    expect(screen.getAllByText("Todavía no hay acciones por hallazgo en este programa. Se agregan desde la verificación de una actividad.").length).toBeGreaterThan(0)
    expect(screen.queryByText(/coincidan con los filtros/)).toBeNull()
  })

  it("con filtros puestos lo dice", () => {
    renderTable([], { estado: "pendiente" })
    expect(screen.getAllByText("No hay acciones correctivas que coincidan con los filtros.").length).toBeGreaterThan(0)
  })
})
