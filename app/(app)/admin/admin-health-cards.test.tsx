// @vitest-environment jsdom

/**
 * Revisión visual 2026-12-19: «Sin respaldo», «Correo inactivo» y «Sin volumen»
 * se veían neutros (el valor de texto del `KpiCard` ignora el tono) y los tiles
 * no decían que llevaban a su pantalla. Cada tile es un enlace, con la insignia
 * del color de su gravedad.
 */
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { AdminSignal } from "@/lib/services/admin-health"
import { AdminHealthCards } from "./admin-health-cards"

const SIGNALS: AdminSignal[] = [
  { id: "backup", label: "Respaldos", value: "Sin respaldo", detail: "Nunca se ha ejecutado uno.", tone: "critical", href: "/admin/backups", iconName: "HardDrives", linkLabel: "Abrir respaldos" },
  { id: "dte", label: "Sincronización DTE", value: "Pausada", detail: "Desactivada.", tone: "warn", href: "/admin/dte", iconName: "Receipt", linkLabel: "Abrir sincronización" },
  { id: "lockouts", label: "Bloqueos activos", value: "Sin bloqueos", detail: "Nadie.", tone: "ok", href: "/admin/seguridad", iconName: "LockKey", linkLabel: "Ver bloqueos" },
]

describe("AdminHealthCards", () => {
  it("cada tile es un enlace a su pantalla y dice adónde lleva", () => {
    render(<AdminHealthCards signals={SIGNALS} />)
    const link = screen.getByRole("link", { name: /Respaldos/ })
    expect(link).toHaveAttribute("href", "/admin/backups")
    expect(link).toHaveTextContent("Abrir respaldos")
  })

  it("el estado lleva el color de su gravedad", () => {
    render(<AdminHealthCards signals={SIGNALS} />)
    expect(screen.getByText("Sin respaldo").className).toMatch(/danger/)
    expect(screen.getByText("Pausada").className).toMatch(/warning/)
    expect(screen.getByText("Sin bloqueos").className).toMatch(/success/)
  })

  it("sin señales no pinta nada", () => {
    const { container } = render(<AdminHealthCards signals={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
