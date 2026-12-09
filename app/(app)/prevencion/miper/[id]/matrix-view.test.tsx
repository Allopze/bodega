// @vitest-environment jsdom
import { useState } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildMatrixTree, taskKeyOf } from "@/lib/prevention/miper/matrix-tree"
import type { MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams("") }))
vi.mock("../actions", () => ({ bulkAddMiperControlAction: vi.fn(), bulkPatchMiperEntriesAction: vi.fn(), bulkUpdateMiperControlsAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import type { BulkContext } from "./bulk-shared"
import { MatrixView } from "./matrix-view"
import type { MatrixPresentation } from "@/lib/prevention/miper/workspace-url"

const e = (id: string, rowNumber: number, activity: string, task: string) => ({ id, rowNumber, activity, task, position: "P", location: null, exposedFemale: 0, exposedMale: 1, exposedOther: 0, riskFactorId: null, riskFactor: null, isRoutine: true, hazard: `Peligro ${id}`, risk: "R", probableDamage: "D", probability: 1, consequence: 1, magnitude: 1, classification: "tolerable", controlledStatus: "yes", controls: [] }) as MiperEntrySnapshot
const rows = [e("a", 1, "Transporte", "Carga"), e("b", 2, "Transporte", "Descarga"), e("c", 3, "Oficina", "Archivo")]
const ctx = { incomplete: new Set(["a"]), observed: new Set<string>(), modified: new Set<string>() }
const base = { matrixId: "m1", editable: true, incomplete: ctx.incomplete, observed: ctx.observed, changes: new Map(), issuesByEntry: new Map(), onNewTask: vi.fn(), onClearFilters: vi.fn() }

afterEach(() => {
  sessionStorage.clear()
  document.querySelectorAll("[data-shell-scroll]").forEach((node) => node.remove())
})

describe("MatrixView", () => {
  it("muestra cada actividad con sus tareas como enlaces y el avance por tarea", () => {
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} />)
    expect(screen.getByRole("heading", { level: 3, name: /Transporte/ })).toBeTruthy()
    const carga = screen.getByRole("link", { name: /Carga/ })
    expect(carga.getAttribute("href")).toBe(`/prevencion/miper/m1?tarea=${taskKeyOf({ activity: "Transporte", task: "Carga" })}`)
    expect(screen.getByText("1 de 1 con datos pendientes")).toBeTruthy()
  })
  it("con filtro muestra los riesgos que coinciden bajo su tarea", () => {
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: new Set(["b"]) })} filtered />)
    expect(screen.getByRole("link", { name: "Riesgo #2: Peligro b" })).toBeTruthy()
    expect(screen.queryByRole("heading", { level: 3, name: /Oficina/ })).toBeNull()
  })
  it("plegar una actividad oculta sus tareas", () => {
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} />)
    const toggle = screen.getByRole("button", { name: /Transporte/ })
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByRole("link", { name: /Carga/ })).toBeNull()
  })
  it("sin riesgos ofrece crear la primera tarea", () => {
    render(<MatrixView {...base} tree={[]} filtered={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Nueva tarea" }))
    expect(base.onNewTask).toHaveBeenCalled()
  })
  it("con filtros y sin coincidencias explica qué pasa y ofrece «Ver todos los riesgos» (A4), no un segundo «Limpiar filtros»", () => {
    render(<MatrixView {...base} tree={[]} filtered />)
    expect(screen.getByText("Ningún riesgo coincide con los filtros")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Nueva tarea" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Ver todos los riesgos" }))
    expect(base.onClearFilters).toHaveBeenCalledTimes(1)
  })
  it("las actividades plegadas se recuerdan al volver a la matriz (abrir una tarea la desmonta)", () => {
    const tree = buildMatrixTree(rows, { ...ctx, matching: null })
    const first = render(<MatrixView {...base} tree={tree} filtered={false} />)
    fireEvent.click(screen.getByRole("button", { name: /Transporte/ }))
    first.unmount()
    render(<MatrixView {...base} tree={tree} filtered={false} />)
    expect(screen.getByRole("button", { name: /Transporte/ }).getAttribute("aria-expanded")).toBe("false")
    expect(screen.getByRole("button", { name: /Oficina/ }).getAttribute("aria-expanded")).toBe("true")
    expect(screen.queryByRole("link", { name: /Carga/ })).toBeNull()
  })
  it("las plegadas de otra matriz no se aplican", () => {
    const tree = buildMatrixTree(rows, { ...ctx, matching: null })
    const first = render(<MatrixView {...base} tree={tree} filtered={false} />)
    fireEvent.click(screen.getByRole("button", { name: /Transporte/ }))
    first.unmount()
    render(<MatrixView {...base} matrixId="m2" tree={tree} filtered={false} />)
    expect(screen.getByRole("button", { name: /Transporte/ }).getAttribute("aria-expanded")).toBe("true")
  })
  it("al montarse retoma el scroll que tenía su URL al salir", async () => {
    window.history.replaceState(null, "", "/prevencion/miper/m1?buscar=cami")
    sessionStorage.setItem("miper:scroll:/prevencion/miper/m1?buscar=cami", "640")
    const well = document.createElement("div")
    well.setAttribute("data-shell-scroll", "")
    const scrollTo = vi.fn()
    well.scrollTo = scrollTo
    document.body.appendChild(well)
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} />)
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 640 }))
  })
  it("el nombre accesible del encabezado de actividad es sólo su etiqueta", () => {
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} />)
    expect(screen.getByRole("heading", { level: 3, name: "Transporte" })).toBeTruthy()
    expect(screen.getByRole("region", { name: "Transporte" })).toBeTruthy()
  })
  it("Contraer todo plega y Expandir todo reabre las actividades", () => {
    render(<MatrixView {...base} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Contraer todo" }))
    expect(screen.queryByRole("link", { name: /Carga/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Expandir todo" }))
    expect(screen.getByRole("link", { name: /Carga/ })).toBeTruthy()
  })
  it("el título de una actividad con espacios y tildes nombra su región", () => {
    const accented = [e("z", 1, "Lavado de camión", "Enjuague")]
    render(<MatrixView {...base} tree={buildMatrixTree(accented, { ...ctx, matching: null })} filtered={false} />)
    expect(screen.getByRole("region", { name: /Lavado de camión/ })).toBeTruthy()
  })

  it("con filtros ofrece «Seleccionar» y «Seleccionar los N resultados»; quitar los filtros termina la selección (Fase D)", () => {
    const bulk: BulkContext = {
      matrixId: "m1", sync: { versionOf: () => 1, whenIdle: async () => {}, acknowledge: vi.fn() }, setRows: vi.fn(), riskFactors: [], responsibleOptions: [],
      measureSuggestions: [], dictionaries: { activities: [], tasks: [], positions: [], locations: [] }, controlVersions: {},
    }
    const structure = buildMatrixTree(rows, { ...ctx, matching: null })
    const filteredTree = buildMatrixTree(rows, { ...ctx, matching: new Set(["a", "b"]) })
    const { rerender } = render(<MatrixView {...base} bulk={bulk} tree={structure} filtered={false} />)
    // Sin filtros la matriz lista tareas, no riesgos: no hay qué seleccionar.
    expect(screen.queryByRole("button", { name: "Seleccionar riesgos" })).toBeNull()
    rerender(<MatrixView {...base} bulk={bulk} tree={filteredTree} filtered />)
    expect(screen.queryByRole("checkbox")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Seleccionar riesgos" }))
    expect(screen.getByRole("checkbox", { name: "Seleccionar el riesgo #2: Peligro b" }).closest("a")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Seleccionar los 2 resultados" }))
    expect(screen.getByRole("region", { name: "Acciones sobre la selección" })).toHaveTextContent("2 riesgos seleccionados")
    rerender(<MatrixView {...base} bulk={bulk} tree={structure} filtered={false} />)
    expect(screen.queryByRole("region", { name: "Acciones sobre la selección" })).toBeNull()
    rerender(<MatrixView {...base} bulk={bulk} tree={filteredTree} filtered />)
    expect(screen.queryByRole("checkbox")).toBeNull()
  })
})


it("Seleccionar riesgos abre resultados completos sin filtros y volver a estructura termina la selección", () => {
  const bulk: BulkContext = {
    matrixId: "m1", sync: { versionOf: () => 1, whenIdle: async () => {}, acknowledge: vi.fn() }, setRows: vi.fn(), riskFactors: [], responsibleOptions: [],
    measureSuggestions: [], dictionaries: { activities: [], tasks: [], positions: [], locations: [] }, controlVersions: {},
  }
  function Example() {
    const [presentation, setPresentation] = useState<MatrixPresentation>("estructura")
    return <MatrixView {...base} bulk={bulk} tree={buildMatrixTree(rows, { ...ctx, matching: null })} filtered={false} presentation={presentation} onPresentationChange={setPresentation} />
  }
  render(<Example />)
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(screen.getByRole("button", { name: "Por actividad" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.getByRole("button", { name: "Contraer todo" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar riesgos" }))
  expect(screen.getByRole("heading", { name: "Lista de riesgos" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Lista de riesgos" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.queryByRole("button", { name: "Contraer todo" })).toBeNull()
  expect(screen.getByText("3 riesgos en toda la matriz")).toBeTruthy()
  expect(screen.getAllByRole("checkbox")).toHaveLength(3)
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar los 3 resultados" }))
  expect(screen.getByRole("region", { name: "Acciones sobre la selección" })).toHaveTextContent("3 riesgos seleccionados")
  fireEvent.click(screen.getByRole("button", { name: "Por actividad" }))
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(screen.queryByRole("region", { name: "Acciones sobre la selección" })).toBeNull()
})

describe("MatrixView — tercera presentación «Por puesto» (RIE-02)", () => {
  const tree = () => buildMatrixTree(rows, { ...ctx, matching: null })
  it("sin la vista de puestos el conmutador sigue con dos presentaciones", () => {
    render(<MatrixView {...base} tree={tree()} filtered={false} presentation="estructura" onPresentationChange={vi.fn()} />)
    expect(screen.getByRole("group", { name: "Presentación de la matriz" }).querySelectorAll("button")).toHaveLength(2)
    expect(screen.queryByRole("button", { name: "Por puesto" })).toBeNull()
  })
  it("con ella suma «Por puesto» y lo pide al conmutador", () => {
    const onChange = vi.fn()
    render(<MatrixView {...base} tree={tree()} filtered={false} presentation="estructura" onPresentationChange={onChange} positionView={<p>vista de puestos</p>} />)
    expect(screen.getAllByRole("button", { name: /^(Por actividad|Lista de riesgos|Por puesto)$/ }).map((button) => button.textContent)).toEqual(["Por actividad", "Lista de riesgos", "Por puesto"])
    fireEvent.click(screen.getByRole("button", { name: "Por puesto" }))
    expect(onChange).toHaveBeenCalledWith("puesto")
  })
  it("en «Por puesto» muestra sólo esa vista: sin árbol, sin «Contraer todo», sin «Seleccionar riesgos» y sin la barra de filtros", () => {
    render(<MatrixView {...base} tree={tree()} filtered={false} presentation="puesto" onPresentationChange={vi.fn()} positionView={<p>vista de puestos</p>} toolbar={() => <p>barra de filtros</p>} />)
    expect(screen.getByRole("heading", { name: "Por puesto" })).toBeTruthy()
    expect(screen.getByText("vista de puestos")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Por puesto" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "Por actividad" }).getAttribute("aria-pressed")).toBe("false")
    expect(screen.queryByRole("heading", { level: 3, name: /Transporte/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Contraer todo" })).toBeNull()
    expect(screen.queryByText("barra de filtros")).toBeNull()
  })
  it("«Por puesto» sin la vista disponible cae en la presentación por actividad", () => {
    render(<MatrixView {...base} tree={tree()} filtered={false} presentation="puesto" />)
    expect(screen.getByRole("heading", { level: 3, name: /Transporte/ })).toBeTruthy()
  })
})
