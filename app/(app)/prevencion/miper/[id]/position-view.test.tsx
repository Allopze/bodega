// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"
import type { MiperPositionsView } from "@/lib/services/miper/positions"

vi.mock("next/navigation", () => ({ usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams("vista=puesto"), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
const mapRiskPositionAction = vi.hoisted(() => vi.fn())
vi.mock("./position-actions", () => ({ mapRiskPositionAction }))

import { PositionView } from "./position-view"

const entry = (id: string, rowNumber: number, position: string | null, overrides: Partial<MiperEntrySnapshot> = {}): MiperEntrySnapshot => ({
  id, rowNumber, activity: "Taller", task: "Soldadura", position, location: null, exposedFemale: 0, exposedMale: 1, exposedOther: 0,
  riskFactorId: null, riskFactor: null, isRoutine: true, hazard: `Peligro ${id}`, risk: "R", probableDamage: "D",
  probability: 2, consequence: 4, magnitude: 8, classification: "important", controlledStatus: "no", controls: [], ...overrides,
})
const ROWS = [entry("a", 1, "Soldador"), entry("b", 2, "soldador "), entry("c", 3, "Conductor"), entry("d", 4, null)]
const POSITIONS: MiperPositionsView = {
  positions: [
    { riskPositionId: "rp-sold", name: "Soldador", riskCount: 2, workerPositionId: "wp-sold", workerPositionName: "Soldador", mappedBy: "nombre", headcount: 3 },
    { riskPositionId: "rp-cond", name: "Conductor", riskCount: 1, workerPositionId: null, workerPositionName: null, mappedBy: null, headcount: 0 },
  ],
  roster: [
    { workerPositionId: "wp-sold", name: "Soldador", headcount: 3, covered: true },
    { workerPositionId: "wp-adm", name: "Administrativo", headcount: 1, covered: false },
  ],
  options: [{ id: "wp-sold", name: "Soldador" }, { id: "wp-grua", name: "Operador de grúa" }, { id: "wp-adm", name: "Administrativo" }],
  coveredPositionIds: ["wp-sold"],
}

afterEach(() => vi.clearAllMocks())

describe("PositionView — Por puesto (RIE-02)", () => {
  it("agrupa los riesgos por puesto (sin distinguir mayúsculas ni espacios) y deja «Sin puesto» al final", () => {
    render(<PositionView matrixId="m1" rows={ROWS} positions={POSITIONS} editable />)
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Conductor", "Soldador", "Sin puesto", "Cargos de la nómina sin evaluar"])
    const soldador = screen.getByRole("region", { name: "Soldador" })
    expect(soldador).toHaveTextContent("2 riesgos")
    expect(within(soldador).getByRole("link", { name: /Riesgo #1: Peligro a/ })).toHaveAttribute("href", "/prevencion/miper/m1?vista=puesto&fila=a")
  })

  it("muestra el cargo de la nómina y cuántas personas activas tiene", () => {
    render(<PositionView matrixId="m1" rows={ROWS} positions={POSITIONS} editable={false} />)
    expect(screen.getByRole("region", { name: "Soldador" })).toHaveTextContent("Soldador: 3 personas activas")
    expect(screen.getByText("Cargo de la nómina: Soldador (por nombre)")).toBeTruthy()
    expect(screen.getByText("Sin cargo de la nómina asociado")).toBeTruthy()
    // Sin edición no hay selector.
    expect(screen.queryByRole("combobox")).toBeNull()
  })

  it("quien edita asocia el puesto a un cargo con el Combobox", async () => {
    mapRiskPositionAction.mockResolvedValue({ ok: true })
    render(<PositionView matrixId="m1" rows={ROWS} positions={POSITIONS} editable />)
    const conductor = screen.getByRole("region", { name: "Conductor" })
    const combo = within(conductor).getByRole("combobox", { name: "Cargo de la nómina" })
    fireEvent.focus(combo)
    fireEvent.mouseDown(within(document.body).getByRole("option", { name: "Operador de grúa" }))
    await waitFor(() => expect(mapRiskPositionAction).toHaveBeenCalledWith({ matrixId: "m1", riskPositionId: "rp-cond", workerPositionId: "wp-grua" }))
  })

  it("las filas sin puesto no ofrecen asociación", () => {
    render(<PositionView matrixId="m1" rows={ROWS} positions={POSITIONS} editable />)
    expect(within(screen.getByRole("region", { name: "Sin puesto" })).queryByRole("combobox")).toBeNull()
  })

  it("lista los cargos de la nómina que ningún puesto cubre como «Sin evaluar»", () => {
    render(<PositionView matrixId="m1" rows={ROWS} positions={POSITIONS} editable />)
    const region = screen.getByRole("region", { name: "Cargos de la nómina sin evaluar" })
    expect(region).toHaveTextContent("Administrativo")
    expect(within(region).getByText("Sin evaluar")).toBeTruthy()
    expect(region).not.toHaveTextContent("Soldador")
  })

  it("sin cargos pendientes lo dice", () => {
    render(<PositionView matrixId="m1" rows={ROWS} positions={{ ...POSITIONS, roster: POSITIONS.roster.map((item) => ({ ...item, covered: true })) }} editable />)
    expect(screen.getByText("Todos los cargos con personas activas tienen riesgos en esta MIPER.")).toBeTruthy()
  })

  it("una MIPER sin riesgos muestra el vacío", () => {
    render(<PositionView matrixId="m1" rows={[]} positions={POSITIONS} editable />)
    expect(screen.getByText("Esta MIPER todavía no tiene riesgos")).toBeTruthy()
  })
})
