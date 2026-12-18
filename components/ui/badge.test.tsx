// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Badge } from "./badge"
import { MetaBadge } from "@/components/states/state-badge"
import { StateBadge } from "@/components/states/state-badge"

const RING = "border-[1.5px]"

describe("Badge · aro de lo pendiente (UI-TRV-9)", () => {
  afterEach(cleanup)

  it("la variante signal lleva el aro de 1,5 px, en cualquier tamaño", () => {
    render(<Badge variant="signal" size="sm">Urgente</Badge>)
    expect(screen.getByText("Urgente").className).toContain(RING)
    cleanup()
    render(<Badge variant="signal">Observado</Badge>)
    expect(screen.getByText("Observado").className).toContain(RING)
  })

  it("las demás variantes no llevan aro", () => {
    for (const variant of ["default", "warning", "info", "danger", "success", "outline"] as const) {
      cleanup()
      render(<Badge variant={variant}>{variant}</Badge>)
      expect(screen.getByText(variant).className).not.toContain(RING)
    }
  })

  it("StateBadge y MetaBadge, que ya no añaden el aro, siguen con él porque lo pone Badge", () => {
    render(<StateBadge state="submitted" entity="request" />)
    const state = screen.getByText("Enviada")
    expect(state.className).toContain(RING)
    cleanup()

    render(<MetaBadge meta={{ label: "Urgente", variant: "signal" }} />)
    expect(screen.getByText("Urgente").className).toContain(RING)
  })
})

describe("Badge · cambio de estado", () => {
  afterEach(cleanup)

  it("anima fondo, borde y texto en --duration-fast: un cambio de estado se nota", () => {
    for (const variant of ["default", "primary", "success", "warning", "signal", "info", "danger", "outline"] as const) {
      cleanup()
      render(<Badge variant={variant}>{variant}</Badge>)
      const className = screen.getByText(variant).className
      expect(className).toContain("transition-colors")
      expect(className).toContain("duration-[var(--duration-fast)]")
      expect(className).toContain("ease-[var(--ease-out)]")
    }
  })

  it("un className de fuera puede cambiar la duración sin perder la transición", () => {
    render(<Badge className="duration-[var(--duration-slow)]">Lento</Badge>)
    const className = screen.getByText("Lento").className
    expect(className).toContain("transition-colors")
    expect(className).toContain("duration-[var(--duration-slow)]")
    expect(className).not.toContain("duration-[var(--duration-fast)]")
  })
})
