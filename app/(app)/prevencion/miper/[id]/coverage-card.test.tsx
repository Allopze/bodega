// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { computeMiperCoverage, type MiperCoverage } from "@/lib/prevention/miper/coverage"

vi.mock("next/navigation", () => ({ usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams("tab=resumen") }))

import { CoverageCard, ReviewTriggersCard } from "./coverage-card"

const FACTORS = [
  { id: "f-ergonomico", code: "ergonomico", isActive: true }, { id: "f-psicosocial", code: "psicosocial", isActive: true },
  { id: "f-violencia", code: "violencia_acoso", isActive: true }, { id: "f-calor", code: "fisico_calor", isActive: true }, { id: "f-uv", code: "fisico_uv", isActive: true },
]
const FULL = [
  { activity: "Conducción y transporte con camión ampliroll y tolva", task: "Ruta", position: "Chofer" },
  { activity: "Izaje de cargas con grúa", task: "Izaje", position: "Operador" },
  { activity: "Movimiento de carga con grúa horquilla", task: "Horquilla", position: "Operador" },
  { activity: "Trabajo en altura con plataforma elevadora", task: "Alzahombre", position: "Operador" },
  { activity: "Mantención y reparación en taller", task: "Taller", position: "Mecánico" },
  { activity: "Transporte de sustancias peligrosas", task: "Combustible", position: "Chofer" },
  { activity: "Transporte de lodos sanitarios", task: "Lodos", position: "Chofer" },
  { activity: "Trabajo en planta de mandante", task: "Planta", position: "Personal" },
]
const covered: MiperCoverage = computeMiperCoverage({
  roster: [], coveredPositionIds: new Set(), catalog: FACTORS, factorIdsWithRows: new Set(FACTORS.map((factor) => factor.id)), entries: FULL, incidents: [], period: 2026,
})
const missing: MiperCoverage = computeMiperCoverage({
  roster: [{ workerPositionId: "p1", name: "Operador de grúa", headcount: 2 }], coveredPositionIds: new Set(),
  catalog: FACTORS, factorIdsWithRows: new Set(["f-ergonomico"]), entries: FULL.filter((entry) => !entry.activity.includes("lodos")),
  incidents: [{ id: "i1", code: "EV-2026-0001", eventType: "work_accident", occurredAt: "2026-03-02T12:00:00.000Z" }], period: 2026, eventLabel: () => "Accidente del trabajo",
})

afterEach(() => vi.clearAllMocks())

describe("CoverageCard — Cobertura de la MIPER", () => {
  it("todo cubierto: una línea con ícono de éxito, sin filas", () => {
    render(<CoverageCard coverage={covered} editable />)
    expect(screen.getByRole("heading", { level: 2, name: "Cobertura de la MIPER" })).toBeTruthy()
    expect(screen.getByText(/La MIPER cubre los puestos de la nómina/)).toBeTruthy()
    expect(screen.queryByText(/Faltan/)).toBeNull()
  })

  it("cuatro filas, cada una con «Faltan N»", () => {
    render(<CoverageCard coverage={missing} editable />)
    const rows = screen.getAllByRole("listitem").filter((item) => item.closest("ul")?.parentElement?.tagName === "SECTION")
    expect(rows).toHaveLength(4)
    expect(within(rows[0]!).getByText("Puestos de la nómina sin riesgos")).toBeTruthy()
    expect(within(rows[0]!).getByText("Falta 1")).toBeTruthy()
    expect(within(rows[1]!).getByText("Faltan 4")).toBeTruthy()
    expect(within(rows[2]!).getByText("Falta 1")).toBeTruthy()
    expect(within(rows[3]!).getByText("Falta 1")).toBeTruthy()
  })

  it("«Crear la tarea» abre la plantilla que corresponde al faltante", () => {
    const onCreateTask = vi.fn()
    render(<CoverageCard coverage={missing} editable onCreateTask={onCreateTask} />)
    fireEvent.click(screen.getByRole("button", { name: "Crear la tarea: Operador de grúa" }))
    expect(onCreateTask).toHaveBeenLastCalledWith({ templateCode: "CHB-GRUA", position: "Operador de grúa" })
    fireEvent.click(screen.getByRole("button", { name: "Crear la tarea: Calor" }))
    expect(onCreateTask).toHaveBeenLastCalledWith({ templateCode: "CHB-CALOR", position: undefined })
    fireEvent.click(screen.getByRole("button", { name: "Crear la tarea: Conductor de transporte de lodos sanitarios" }))
    expect(onCreateTask).toHaveBeenLastCalledWith({ templateCode: "CHB-LODOS", position: undefined })
  })

  it("el faltante de actividades de Chome se rotula como referencia: si la faena no lo realiza, no aplica", () => {
    render(<CoverageCard coverage={missing} editable />)
    expect(screen.getByText(/Referencia: si la faena no lo realiza, no aplica/)).toBeTruthy()
  })

  it("el incidente sin reflejar enlaza a su ficha", () => {
    render(<CoverageCard coverage={missing} editable />)
    expect(screen.getByRole("link", { name: "Abrir el incidente EV-2026-0001" })).toHaveAttribute("href", "/prevencion/incidentes/i1")
    expect(screen.getByText("Accidente del trabajo")).toBeTruthy()
  })

  it("en solo lectura no ofrece crear tareas y dice que se resuelve en la próxima versión; el incidente sigue enlazado", () => {
    render(<CoverageCard coverage={missing} editable={false} onCreateTask={vi.fn()} />)
    expect(screen.queryByRole("button", { name: /Crear la tarea/ })).toBeNull()
    expect(screen.getByText(/se resuelve en la próxima versión/)).toBeTruthy()
    expect(screen.getByRole("link", { name: /Abrir el incidente/ })).toBeTruthy()
  })

  it("sin permiso sobre incidentes se conserva la cifra y se explica que falta el detalle", () => {
    const hidden: MiperCoverage = { ...missing, rows: missing.rows.map((row) => (row.key === "incidents" ? { ...row, items: [] } : row)) }
    render(<CoverageCard coverage={hidden} editable incidentDetailHidden />)
    expect(screen.getByText(/Tu perfil no incluye el detalle de los incidentes/)).toBeTruthy()
  })
})

describe("ReviewTriggersCard — revisiones abiertas", () => {
  const triggers = [
    { id: "t1", type: "work_accident", description: "Accidente en el taller", dueAt: "2020-01-10", status: "pending" },
    { id: "t2", type: "annual", description: "Revisión anual de la MIPER del período 2026.", dueAt: "2999-12-31", status: "pending" },
  ]
  it("no dibuja nada sin disparadores abiertos", () => {
    const { container } = render(<ReviewTriggersCard triggers={[]} editable />)
    expect(container).toBeEmptyDOMElement()
  })
  it("lista cada disparador con su rótulo, marca el vencido en rojo y ofrece «Iniciar nueva versión» a quien edita", () => {
    render(<ReviewTriggersCard triggers={triggers} editable />)
    expect(screen.getByText("Accidente del trabajo")).toBeTruthy()
    expect(screen.getByText("Revisión anual")).toBeTruthy()
    expect(screen.getByText(/Vencida hace/)).toBeTruthy()
    const link = screen.getByRole("link", { name: "Iniciar nueva versión: Accidente del trabajo" })
    expect(link.getAttribute("href")).toBe("/prevencion/miper/m1")
    expect(screen.getAllByRole("link", { name: /Iniciar nueva versión/ })).toHaveLength(2)
  })
  it("sin permiso de edición muestra los disparadores y no el botón", () => {
    render(<ReviewTriggersCard triggers={triggers} editable={false} />)
    expect(screen.getByText("Revisión anual")).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Iniciar nueva versión/ })).toBeNull()
  })
})
