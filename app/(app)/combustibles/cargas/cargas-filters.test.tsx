// @vitest-environment jsdom
import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

const current = vi.hoisted(() => ({ query: "" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(current.query), usePathname: () => "/combustibles/cargas" }))

import { CargasFilters, type CargasFilterLookups } from "./cargas-filters"

afterEach(() => { cleanup(); current.query = "" })

const LOOKUPS: CargasFilterLookups = {
  worksites: [], suppliers: [], products: [], equipmentTypes: [], loadingPoints: [], anomalyRules: [], anomalyAssignees: [], equipmentLabel: null,
}

describe("CargasFilters: «Requiere tu atención» como primer filtro (TB5)", () => {
  it("ofrece las vistas Todos y Requiere tu atención N con la cifra del servidor, antes del buscador", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal={false} attentionCount={1234} />)
    const atencion = screen.getByRole("button", { name: /^Requiere tu atención ?1\.234$/ })
    expect(atencion).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "true")
    // Es el primer control de la barra: quien revisa no tiene que abrir el select de estado.
    const grupo = screen.getByRole("group", { name: "Filtrar por atención requerida" })
    expect(grupo.compareDocumentPosition(screen.getByRole("searchbox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("con `pendiente=si` el segmentado queda activo, que es la misma condición de la insignia «Pendiente»", () => {
    current.query = "pendiente=si"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal={false} attentionCount={12} />)
    expect(screen.getByRole("button", { name: /^Requiere tu atención ?12$/ })).toHaveAttribute("aria-pressed", "true")
  })

  it("sin la cifra del servidor dice cero, no inventa un número", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal={false} />)
    expect(screen.getByRole("button", { name: /^Requiere tu atención ?0$/ })).toBeInTheDocument()
  })
})

describe("CargasFilters: lo que dice el cuadro de búsqueda", () => {
  it("sin datos personales ofrece buscar equipo, patente o proveedor, y no menciona personas", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal={false} />)
    const search = screen.getByRole("searchbox", { name: "Buscar equipo, patente o proveedor" })
    expect(search).toHaveAttribute("placeholder", "Buscar equipo, patente o proveedor…")
    expect(search.getAttribute("aria-label")).not.toMatch(/persona/i)
    expect(search.getAttribute("placeholder")).not.toMatch(/persona/i)
  })

  it("con datos personales ofrece, además, buscar personas", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    const search = screen.getByRole("searchbox", { name: "Buscar equipo, patente, proveedor o persona" })
    expect(search).toHaveAttribute("placeholder", "Buscar equipo, patente, proveedor o persona…")
  })

  it("ya no dice «patente o equipo» a secas, que callaba lo que la consulta sí busca", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.queryByRole("searchbox", { name: "Buscar patente o equipo" })).toBeNull()
    expect(screen.queryByPlaceholderText("Buscar patente o equipo…")).toBeNull()
  })

  it("hay un solo cuadro de búsqueda", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getAllByRole("searchbox")).toHaveLength(1)
  })
})

describe("CargasFilters: el estado en un solo control", () => {
  it("no hay casilla «Sólo con algo pendiente» aparte: va dentro del select de estado", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.queryByRole("checkbox", { name: /Sólo con algo pendiente/ })).toBeNull()
    expect(screen.getAllByRole("combobox", { name: "Filtrar por estado" })).toHaveLength(1)
  })

  it("las URL antiguas con pendiente=si siguen mostrándose en el select", () => {
    current.query = "pendiente=si"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getByRole("combobox", { name: "Filtrar por estado" })).toHaveTextContent("Con algo pendiente")
  })

  it("«Más filtros» ya no trae las casillas de casos abiertos ni de pedido de revisión", () => {
    current.query = "anomalia=si"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getByRole("combobox", { name: "Filtrar por estado" })).toHaveTextContent("Con un caso abierto")
    expect(screen.queryByRole("button", { name: /Más filtros \(1\)/ })).toBeNull()
  })

  it("la pendiente de una URL antigua se lee en el select y no se repite como chip, pero sigue contando para «Limpiar filtros»", () => {
    current.query = "pendiente=si"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.getByRole("button", { name: /limpiar filtros/i })).toBeInTheDocument()
  })

  it("con un estado puesto, la «pendiente» que el select no muestra conserva su chip", () => {
    current.query = "estado=validada&pendiente=si"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    // El select dice «Validada»; «Con algo pendiente» ya no se lee en ninguna parte de la barra.
    expect(screen.getByRole("button", { name: "Eliminar filtro Estado" }).parentElement).toHaveTextContent("Con algo pendiente")
  })

  it("el filtro de «cómo llegó» dice «todas» cuando no hay ninguna elegida", () => {
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getByRole("button", { name: "Filtrar por cómo llegó la carga" })).toHaveTextContent("Cómo llegó: todas")
  })
})

describe("CargasFilters: los chips no repiten lo que ya se lee en la barra", () => {
  const WITH_WORKSITES: CargasFilterLookups = {
    ...LOOKUPS,
    worksites: [{ value: "ws-1", label: "Biodiversa" }],
    suppliers: [{ value: "sup-1", label: "Copec" }],
  }

  it("faena y estado se leen en su select: no hay chip de ellos; el proveedor, que vive en «Más filtros», sí lo deja", () => {
    current.query = "faena=ws-1&estado=validada&proveedor=sup-1"
    render(<CargasFilters lookups={WITH_WORKSITES} canViewPersonal />)

    expect(screen.getByRole("combobox", { name: "Filtrar por faena" })).toHaveTextContent("Biodiversa")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Estado" })).toBeNull()
    expect(screen.getByText("Filtros activos:")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Eliminar filtro Proveedor" }).parentElement).toHaveTextContent("Proveedor:Copec")
  })

  it("«Cómo llegó» con un solo origen se lee en su botón; con varios el botón sólo dice «(2)» y el chip lista cuáles", () => {
    current.query = "como=qr"
    const { unmount } = render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getByRole("button", { name: "Filtrar por cómo llegó la carga" })).toHaveTextContent("Formulario en terreno (QR)")
    expect(screen.queryByRole("button", { name: "Eliminar filtro Cómo llegó" })).toBeNull()
    unmount()

    current.query = "como=qr,app"
    render(<CargasFilters lookups={LOOKUPS} canViewPersonal />)
    expect(screen.getByRole("button", { name: "Filtrar por cómo llegó la carga" })).toHaveTextContent("Cómo llegó (2)")
    expect(screen.getByRole("button", { name: "Eliminar filtro Cómo llegó" }).parentElement).toHaveTextContent("Formulario en terreno (QR), Registrada en la app")
  })
})
