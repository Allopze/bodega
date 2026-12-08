// @vitest-environment jsdom
/**
 * M17 (revisión UI/UX 2026-12-08): el chip «Sólo trabajos detenidos» contaba
 * `resultado='detenido'` (15) pero filtraba `estado='detenido'` (6) y, al
 * escribir `estado`, pisaba la pestaña del flujo. Ahora cuenta y filtra el
 * resultado, con el contador que manda el servidor bajo los mismos filtros, y
 * se combina con la pestaña.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const replace = vi.hoisted(() => vi.fn())
const listPpaAction = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({ listPpaAction }))

import type { PpaRow, PpaStats } from "@/lib/services/ppa"
import { PpaList } from "./ppa-list"
import type { PpaListFilterState } from "./list-filters"

const EMPTY: PpaListFilterState = { estado: "", resultado: "", worksiteId: "", search: "", dateFrom: "", dateTo: "" }

const stats: PpaStats = {
  total: 20, detenidos: 15, aprobadosAuto: 8, autorizados: 2, rechazados: 1, pendientes: 6,
  porcentajeDesviaciones: 75, avgResponseMinutes: null, topReasons: [], topTareas: [], topFaenas: [],
}

const row = {
  id: "ppa-1",
  worksiteId: "ws-1",
  worksiteName: "Faena Norte",
  workerName: "Ana Pérez",
  manualIdentificacion: false,
  tipoTrabajo: "otro",
  resultado: "detenido",
  estado: "autorizado",
  createdAt: "2026-11-30T12:00:00.000Z",
} as unknown as PpaRow

function renderList(filters: Partial<PpaListFilterState> = {}, detenidos = 15) {
  return render(
    <PpaList
      initialRows={[row]}
      total={1}
      detenidos={detenidos}
      pageSize={20}
      initialFilterState={{ ...EMPTY, ...filters }}
      initialPage={1}
      worksiteOptions={[{ id: "ws-1", name: "Faena Norte" }]}
      canReview
      stats={stats}
    />,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  replace.mockReset()
  listPpaAction.mockReset()
  listPpaAction.mockResolvedValue({ ok: true, data: { rows: [row], total: 1, detenidos: 4 } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function flushDebounce() {
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
}

describe("PpaList · «Sólo trabajos detenidos» (M17)", () => {
  it("el contador es el que manda el servidor con los filtros de la lista, no el total histórico", () => {
    renderList({ estado: "autorizado" }, 4)
    const chip = screen.getByRole("button", { name: /sólo trabajos detenidos/i })
    expect(chip.textContent).toContain("4")
    expect(chip.textContent).not.toContain("15")
  })

  it("filtra por resultado y conserva la pestaña del flujo activa", async () => {
    renderList({ estado: "autorizado" }, 4)
    fireEvent.click(screen.getByRole("button", { name: /sólo trabajos detenidos/i }))
    await flushDebounce()

    expect(listPpaAction).toHaveBeenCalledWith(
      expect.objectContaining({ estado: "autorizado", resultado: "detenido" }),
      20,
      0,
    )
    expect(replace).toHaveBeenCalledWith("/prevencion/ppa?estado=autorizado&resultado=detenido")
    expect(screen.getByRole("button", { name: /autorizados/i }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: /sólo trabajos detenidos/i }).getAttribute("aria-pressed")).toBe("true")
  })

  it("cambiar de pestaña no apaga el chip", async () => {
    renderList({ resultado: "detenido" }, 15)
    fireEvent.click(screen.getByRole("button", { name: /rechazados/i }))
    await flushDebounce()

    expect(listPpaAction).toHaveBeenCalledWith(
      expect.objectContaining({ estado: "rechazado", resultado: "detenido" }),
      20,
      0,
    )
    expect(screen.getByRole("button", { name: /sólo trabajos detenidos/i }).getAttribute("aria-pressed")).toBe("true")
  })
})

describe("PpaList · la fila no promete lo que no hace", () => {
  it("sólo el nombre es enlace: la fila no lleva cursor de clic ni hover de acción", () => {
    renderList()
    const table = screen.getByRole("table")
    const link = within(table).getByRole("link", { name: "Ana Pérez" })
    const tr = link.closest("tr")!
    expect(tr.className).not.toContain("cursor-pointer")
    expect(tr.className).not.toContain("hover:bg-[var(--color-primary-tint)]")
  })
})
