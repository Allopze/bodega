// @vitest-environment jsdom
/**
 * UIUX-240: en una brecha de EPP lo que importa es que nunca se entregó. La
 * celda imprimía la fecha ISO cruda y escondía la ausencia en un guion,
 * mientras el Excel decía «Nunca». Además la tabla no tenía versión móvil.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { EppGapList } from "./epp-gap-list"
import type { EppCoverageGap } from "@/lib/prevention/epp"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/prevencion/epp-preventivo",
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("./actions", () => ({ escalateBlockingEppGapsAction: vi.fn() }))

afterEach(cleanup)

const gap = (over: Partial<EppCoverageGap> = {}): EppCoverageGap => ({
  workerId: "w-1",
  workerName: "Ana Pérez",
  worksiteId: "ws-1",
  worksiteName: "Faena A",
  position: "Operadora",
  eppTypeId: "t-1",
  eppTypeLabel: "Casco",
  requirementId: "r-1",
  enforcement: "blocking",
  reason: "El requisito exige el EPP y no hay entrega registrada.",
  gapType: "missing",
  lastDeliveredAt: null,
  ...over,
})

describe("EppGapList — última entrega (UIUX-240)", () => {
  it("dice «Nunca entregado» en vez de un guion cuando no hay entrega", () => {
    render(<EppGapList gaps={[gap()]} canEscalate={false} />)
    expect(screen.getAllByText("Nunca entregado").length).toBeGreaterThan(0)
    expect(screen.queryByText("—")).toBeNull()
  })

  it("formatea la fecha de la última entrega en es-CL, no el ISO crudo", () => {
    render(<EppGapList gaps={[gap({ lastDeliveredAt: "2026-03-02" })]} canEscalate={false} />)
    expect(screen.getAllByText("02-03-2026").length).toBeGreaterThan(0)
    expect(screen.queryByText("2026-03-02")).toBeNull()
  })

  it("cada brecha tiene también su tarjeta para móvil", () => {
    render(<EppGapList gaps={[gap({ lastDeliveredAt: null })]} canEscalate={false} />)
    const card = screen.getByRole("listitem")
    expect(within(card).getByText("Ana Pérez")).toBeDefined()
    expect(within(card).getAllByText("Nunca entregado").length).toBeGreaterThan(0)
  })
})

describe("EppGapList — agrupación y paginación (PER-20)", () => {
  const many = Array.from({ length: 60 }, (_, index) => gap({
    workerId: `w-${index}`,
    requirementId: `r-${index}`,
    workerName: `Persona ${String(index).padStart(2, "0")}`,
    worksiteName: index < 40 ? "Faena A" : "Faena B",
  }))

  it("agrupa por faena y pagina: no pinta las 60 filas de una vez", () => {
    render(<EppGapList gaps={many} canEscalate={false} />)
    // 25 filas por página, en escritorio y en móvil (dos vistas del mismo dato).
    expect(screen.getAllByRole("link", { name: /Persona/ }).length).toBeLessThanOrEqual(50)
    expect(screen.queryByText("Persona 59")).toBeNull()
    expect(screen.getAllByText("Faena A").length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: "Página siguiente" })).toBeDefined()
  })

  it("el rótulo de exigibilidad ya no promete bloquear", () => {
    render(<EppGapList gaps={[gap()]} canEscalate />)
    expect(screen.getAllByText("Exige regularizar").length).toBeGreaterThan(0)
    expect(screen.queryByText("Bloqueante")).toBeNull()
  })

  it("«Escalar» explica qué hace y sugiere el plazo como sugerencia", () => {
    render(<EppGapList gaps={[gap()]} canEscalate />)
    fireEvent.click(screen.getByRole("button", { name: "Escalar brechas a CAPA" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(/Escalar no entrega el EPP ni cierra la brecha/)).toBeDefined()
    expect(within(dialog).getByText(/Sugerencia de la plataforma: 15 días desde hoy/)).toBeDefined()
  })
})
