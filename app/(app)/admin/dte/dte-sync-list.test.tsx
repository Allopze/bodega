// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// `DataTable` lee la ruta y los parámetros de búsqueda (orden y columnas en la URL).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/dte",
  useSearchParams: () => new URLSearchParams(),
}))
import { DteSyncList, type DteSyncRunRow } from "./dte-sync-list"

const run: DteSyncRunRow = {
  id: "run-1",
  periodo: "2026-08",
  trigger: "cron",
  status: "partial",
  error: "El portal declara 578 documentos y se pudieron leer 575: faltan 3.",
  reconciliationStatus: "success",
  reconciliationError: null,
  rowsSeen: 575,
  rowsInserted: 575,
  rowsUpdated: 0,
  startedAt: "2026-08-19T12:00:00.000Z",
  finishedAt: "2026-08-19T12:05:00.000Z",
}

describe("DteSyncList", () => {
  it("muestra el motivo de una corrida parcial: la alerta manda a diagnosticarlo acá", () => {
    render(<DteSyncList runs={[run]} />)

    // La tabla y la tarjeta de teléfono se pintan las dos; el CSS muestra una.
    expect(screen.getAllByText(/faltan 3/).length).toBeGreaterThan(0)
  })

  it("no inventa texto cuando la corrida no dejó motivo", () => {
    render(<DteSyncList runs={[{ ...run, status: "success", error: null }]} />)

    expect(screen.queryByText(/faltan 3/)).not.toBeInTheDocument()
  })
})

describe("DteSyncList · formato y teléfono", () => {
  it("el período se lee como el selector de mes («Agosto de 2026»), no «2026-08»", () => {
    render(<DteSyncList runs={[run]} />)
    expect(screen.getAllByText("Agosto de 2026").length).toBeGreaterThan(0)
    expect(screen.queryByText("2026-08")).not.toBeInTheDocument()
  })

  it("sin corridas dice qué esperar", () => {
    render(<DteSyncList runs={[]} />)
    expect(screen.getByText("Sin corridas registradas")).toBeInTheDocument()
  })
})
