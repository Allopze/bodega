// @vitest-environment jsdom

/**
 * Revisión visual 2026-12-19: «No hay claves registradas» salía dos veces,
 * «clave» suena a contraseña y «Purgar» estaba activo sin nada que purgar.
 */
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/seguridad",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({
  clearRateLimitKeyAction: vi.fn(async () => ({ ok: true })),
  pruneRateLimitLocksAction: vi.fn(async () => ({ ok: true })),
}))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { RateLimitList, type RateLimitRow } from "./rate-limit-list"

const NOW = Date.now()
const activeLock: RateLimitRow = { key: "login:ana@chome.cl", count: 5, successCount: 0, lockUntil: NOW + 600_000, updatedAt: "2026-12-19T12:00:00.000Z" }
const expiredLock: RateLimitRow = { key: "login:beto@chome.cl", count: 5, successCount: 1, lockUntil: NOW - 600_000, updatedAt: "2026-12-18T12:00:00.000Z" }

describe("RateLimitList", () => {
  it("sin registros hay un solo vacío y ninguna «clave»", () => {
    const { container } = render(<RateLimitList rows={[]} total={0} />)
    // El vacío lo pinta la tabla; el contador de arriba ya no repite «No hay … registrados».
    expect(screen.getAllByText(/Sin bloqueos registrados/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/No hay claves registradas/)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Purgar/ })).not.toBeInTheDocument()
    expect(container.textContent).not.toMatch(/clave/i)
  })

  it("purgar queda deshabilitado, con motivo, si no hay nada vencido", () => {
    render(<RateLimitList rows={[activeLock]} total={1} />)
    const purge = screen.getByRole("button", { name: /Purgar bloqueos vencidos/ })
    expect(purge).toBeDisabled()
    expect(purge).toHaveAttribute("title", "No hay bloqueos vencidos que purgar")
  })

  it("con un bloqueo vencido a la vista, purgar se habilita", () => {
    render(<RateLimitList rows={[activeLock, expiredLock]} total={2} />)
    expect(screen.getByRole("button", { name: /Purgar bloqueos vencidos/ })).toBeEnabled()
  })

  it("si la lista está recortada no se puede asegurar que no haya vencidos: queda habilitado", () => {
    render(<RateLimitList rows={[activeLock]} total={900} />)
    expect(screen.getByRole("button", { name: /Purgar bloqueos vencidos/ })).toBeEnabled()
  })

  it("la columna es «Intentos correctos», no «OK», y el contador respeta el plural", () => {
    render(<RateLimitList rows={[activeLock]} total={1} />)
    expect(screen.getAllByText("Intentos correctos").length).toBeGreaterThan(0)
    expect(screen.getByText("1 registro")).toBeInTheDocument()
  })
})
