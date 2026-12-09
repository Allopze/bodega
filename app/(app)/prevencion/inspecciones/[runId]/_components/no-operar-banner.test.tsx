// @vitest-environment jsdom
/**
 * «NO OPERAR ESTE EQUIPO» (CTL-02): el banner aparece con una falla vital o con un paro abierto,
 * no se puede descartar, avisa que el equipo sigue detenido aunque esta inspección salga conforme
 * y ofrece liberar con firma sólo a quien puede.
 */
import * as React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../../actions", () => ({ releaseEquipmentHoldAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const { NoOperarBanner } = await import("./no-operar-banner")

afterEach(() => cleanup())

const HOLD = {
  id: "hold-1", reason: "Falla vital en la inspección INSP-2026-0001: Frenos.", heldAt: "2026-12-09T14:00:00.000Z",
  runId: "run-origen", runCode: "INSP-2026-0001", openWorkOrders: [],
}
const BASE = { runId: "run-actual", vehicleLabel: "PRE-A · PREA01", canRelease: true, canReview: true, signerName: "Prevencionista" }

describe("NoOperarBanner", () => {
  it("sin falla vital ni paro no pinta nada", () => {
    const { container } = render(<NoOperarBanner {...BASE} hold={null} vitalFailures={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("con una falla vital marcada avisa en el acto, sin esperar a declarar ejecutada", () => {
    render(<NoOperarBanner {...BASE} hold={null} vitalFailures={[{ sectionId: "s", itemId: "frenos", label: "Frenos de servicio y de estacionamiento." }]} />)
    const banner = screen.getByRole("alert", { name: "NO OPERAR ESTE EQUIPO" })
    expect(banner).toHaveTextContent("NO OPERAR ESTE EQUIPO")
    expect(banner).toHaveTextContent("Falla vital: Frenos de servicio y de estacionamiento.")
    expect(banner).toHaveTextContent("jefatura de la faena, a Mantención y a Prevención")
    // Sin paro aún no hay nada que liberar.
    expect(screen.queryByRole("button", { name: "Liberar equipo" })).toBeNull()
  })

  it("no se puede descartar: no ofrece ningún botón de cierre", () => {
    render(<NoOperarBanner {...BASE} canRelease={false} hold={HOLD} vitalFailures={[]} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("con el paro abierto y una inspección conforme dice que sigue en No operar y cómo liberarlo", () => {
    render(<NoOperarBanner {...BASE} hold={HOLD} vitalFailures={[]} />)
    const banner = screen.getByRole("alert", { name: "NO OPERAR ESTE EQUIPO" })
    expect(banner).toHaveTextContent("El equipo sigue en No operar: libéralo con firma.")
    expect(banner).toHaveTextContent(HOLD.reason)
    expect(screen.getByRole("link", { name: "INSP-2026-0001" })).toHaveAttribute("href", "/prevencion/inspecciones/run-origen")
    expect(screen.getByRole("button", { name: "Liberar equipo" })).toBeInTheDocument()
  })

  it("en la inspección que originó el paro no se enlaza a sí misma", () => {
    render(<NoOperarBanner {...BASE} runId="run-origen" hold={HOLD} vitalFailures={[]} />)
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("quien no puede liberar ve el paro pero no el botón", () => {
    render(<NoOperarBanner {...BASE} canRelease={false} hold={HOLD} vitalFailures={[]} />)
    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Liberar equipo" })).toBeNull()
  })
})
