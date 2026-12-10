// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/reportes-turno",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => <div><span>{title}</span>{actions}</div>,
}))

import { summaryOf } from "../_lib/test-fixtures"
import { QueueScreen } from "./queue-screen"

const COUNTS = { pending: 2, registered: 1, discarded: 0 }
const WORKSITES = [{ id: "ws-1", name: "Santa Fe" }]

describe("QueueScreen", () => {
  it("lista las páginas pendientes con sus avisos y la acción «Subir reportes»", () => {
    render(<QueueScreen status="pending" counts={COUNTS} worksites={WORKSITES} pages={[
      summaryOf({ id: "p1", fallaRows: 1, undecidedRows: 3 }),
      summaryOf({ id: "p2", pageNumber: 2, tableFound: false, folio: null }),
    ]} />)
    expect(screen.getByRole("button", { name: "Subir reportes" })).toBeDefined()
    expect(screen.getByText("1 fila en falla")).toBeDefined()
    expect(screen.getByText("3 filas por revisar")).toBeDefined()
    expect(screen.getByText("Tabla no reconocida")).toBeDefined()
    expect(screen.getByRole("link", { name: /reportes-14-11-2026.pdf · pág\. 1/ }).getAttribute("href")).toBe("/mantencion/reportes-turno/p1")
    expect(screen.getByRole("link", { name: /Pendientes/ })).toBeDefined()
  })

  it("en Registrados muestra el código de la inspección y el equipo", () => {
    render(<QueueScreen status="registered" counts={COUNTS} worksites={WORKSITES} pages={[
      summaryOf({ id: "p1", status: "registered", run: { id: "r1", code: "INSP-0123", subjectLabel: "H-14", scheduledFor: "2026-11-14" } }),
    ]} />)
    expect(screen.getByText("INSP-0123")).toBeDefined()
    expect(screen.getByText("H-14")).toBeDefined()
  })

  it("sin pendientes dice qué hacer y ofrece subir", () => {
    render(<QueueScreen status="pending" counts={{ pending: 0, registered: 0, discarded: 0 }} worksites={WORKSITES} pages={[]} />)
    expect(screen.getByText("No hay reportes por revisar")).toBeDefined()
    expect(screen.getAllByRole("button", { name: "Subir reportes" })).toHaveLength(2)
  })
})
