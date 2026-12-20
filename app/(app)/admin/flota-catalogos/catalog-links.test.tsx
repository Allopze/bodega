// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { CatalogLinks } from "./catalog-links"

afterEach(cleanup)

describe("CatalogLinks", () => {
  it("only shows links the session actually has permission to open", () => {
    render(<CatalogLinks permissions={["admin:fleet_vehicles", "combustibles:manage_suppliers"]} />)

    expect(screen.getByText("Vehículos")).toBeInTheDocument()
    expect(screen.getByText("Proveedores de combustible")).toBeInTheDocument()
    expect(screen.queryByText("Viajes y consumo")).not.toBeInTheDocument()
    expect(screen.queryByText("Mantenciones")).not.toBeInTheDocument()
  })

  it("uses canonical administrative destinations", () => {
    render(<CatalogLinks permissions={["admin:fleet_vehicles", "combustibles:manage_suppliers"]} />)

    expect(screen.getByRole("link", { name: /Vehículos/ })).toHaveAttribute("href", "/admin/flota-catalogos/vehiculos")
    expect(screen.getByRole("link", { name: /Proveedores de combustible/ })).toHaveAttribute("href", "/admin/flota-catalogos/proveedores-combustible")
  })

  /**
   * El padrón dejó de colgar de `combustibles:manage_vehicles` (2026-08-23): ese
   * permiso quedó para la decisión operativa —sacar un equipo de servicio,
   * vincular patentes de un lote—, y mantener el dato maestro es
   * `admin:fleet_vehicles`. Se prueba el sentido negativo porque es el que
   * detecta una regresión silenciosa si alguien reunifica los dos.
   */
  it("el permiso operativo de flota ya no abre el padrón de vehículos", () => {
    render(<CatalogLinks permissions={["combustibles:manage_vehicles"]} />)

    expect(screen.queryByText("Vehículos")).not.toBeInTheDocument()
  })

  it("exposes the configurable equipment taxonomy to fleet administrators", () => {
    render(<CatalogLinks permissions={["admin:fleet_catalog"]} />)

    expect(screen.getByRole("link", { name: /Tipos de equipo/ })).toHaveAttribute("href", "/admin/flota-catalogos/tipos-equipo")
    expect(screen.getByRole("link", { name: /Productos de combustible/ })).toHaveAttribute("href", "/admin/flota-catalogos/productos-combustible")
  })

  /**
   * Los propietarios se gobiernan con el catálogo de flota, no con el padrón de vehículos: quien
   * sólo tiene `admin:fleet_vehicles` (secretaría, admin de contrato) los sigue creando en línea
   * desde la ficha, pero no ve ni entra a esta pantalla.
   */
  it("muestra Propietarios con admin:fleet_catalog y no con admin:fleet_vehicles", () => {
    const { unmount } = render(<CatalogLinks permissions={["admin:fleet_catalog"]} />)
    expect(screen.getByRole("link", { name: /Propietarios/ })).toHaveAttribute("href", "/admin/flota-catalogos/propietarios")
    unmount()

    render(<CatalogLinks permissions={["admin:fleet_vehicles"]} />)
    expect(screen.queryByRole("link", { name: /Propietarios/ })).not.toBeInTheDocument()
  })

  // «Viajes y consumo» es un informe de Control operacional, no un catálogo: no va en el hub de catálogos de flota.
  it("no ofrece el informe «Viajes y consumo» entre los catálogos", () => {
    render(<CatalogLinks permissions={["admin:fleet_catalog", "admin:fleet_vehicles", "combustibles:manage_suppliers", "combustibles:view"]} />)

    expect(screen.queryByText("Viajes y consumo")).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Catálogos" })).toBeInTheDocument()
  })

  it("shows nothing when the session has none of the linked permissions", () => {
    render(<CatalogLinks permissions={[]} />)

    expect(screen.queryByText("Vehículos")).not.toBeInTheDocument()
    expect(screen.queryByText("Mantenciones")).not.toBeInTheDocument()
  })
})
