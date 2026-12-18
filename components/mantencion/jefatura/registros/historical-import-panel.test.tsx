// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { HistoricalPreview, HistoricalSummary } from "@/lib/services/mantencion/historical-import"

const { previewHistoricalAction, commitHistoricalAction } = vi.hoisted(() => ({
  previewHistoricalAction: vi.fn(),
  commitHistoricalAction: vi.fn(),
}))

vi.mock("@/app/(app)/mantencion/registros/historicos/actions", () => ({ previewHistoricalAction, commitHistoricalAction }))

import { HistoricalImportPanel } from "./historical-import-panel"

const summary = (overrides: Partial<HistoricalSummary> = {}): HistoricalSummary => ({
  total: 3, created: 2, unchanged: 0, relinked: 0, linked: 2, unmatched: 0, conflicts: 0, unresolvedWorksites: 0,
  differing: 0, possibleDuplicates: 0, afterCutover: 0, completed: 0, skipped: 0, readWarnings: 0, ...overrides,
})

/** La planilla trae 2 filas omitidas, pero la vista previa sólo lista la primera (el tope es de 50 en el servicio). */
const preview: HistoricalPreview = {
  summary: summary({ skipped: 2, readWarnings: 1 }),
  pending: [],
  duplicates: [],
  skipped: [{ sheet: "MANTENCIONES", rowNumber: 5, reason: "Sin correo de envío" }],
  readWarnings: [{ sheet: "MANTENCIONES", rowNumber: 7, message: "Horas: «5.4005» no se entiende" }],
}

function chooseFile() {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error("No hay campo de archivo")
  fireEvent.change(input, { target: { files: [new File(["x"], "consolidado.xlsx")] } })
}

beforeEach(() => {
  previewHistoricalAction.mockResolvedValue({ ok: true, message: "", data: preview })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

/** El texto de la fila del caso en la tabla: caso, cantidad y qué pasa. */
function caseRow(table: HTMLElement, label: string): HTMLElement {
  const cell = within(table).getByText(label, { selector: "td" })
  return cell.closest("tr") as HTMLElement
}

describe("importación del historial: una tabla caso, cantidad y qué pasa (SIM-HIS-6)", () => {
  it("la vista previa dice cada caso una vez, con su cifra, su efecto y la lista de filas plegada (omitidas con su motivo, horas no entendidas)", async () => {
    render(<HistoricalImportPanel />)
    chooseFile()
    const table = await screen.findByRole("region", { name: "Qué pasará con cada caso" })
    expect(screen.queryAllByRole("table")).toHaveLength(1)
    const skipped = caseRow(table, "Filas que no se importarán")
    expect(within(skipped).getByText("2")).toBeDefined()
    expect(skipped.textContent).toContain("No se guardan.")
    expect(skipped.textContent).toContain("Fila 5 de «MANTENCIONES»: Sin correo de envío")
    expect(skipped.textContent).toContain("Se muestran 1 de 2.")
    // La lista de cada caso va en un desplegable: cerrada por omisión.
    const details = skipped.querySelector("details") as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(within(details).getByText("Ver las filas")).toBeDefined()
    const warned = caseRow(table, "Datos que no se entendieron")
    expect(within(warned).getByText("1")).toBeDefined()
    expect(warned.textContent).toContain("Fila 7 de «MANTENCIONES»: Horas: «5.4005» no se entiende")
    // Ya no hay seis avisos con los mismos textos.
    expect(screen.queryByText("Posteriores al corte de formularios")).toBeNull()
  })

  it("los casos sin filas no se dibujan; los duplicados, el corte y el equipo sin identificar sí, con su efecto", async () => {
    previewHistoricalAction.mockResolvedValue({
      ok: true, message: "", data: {
        summary: summary({ created: 5, possibleDuplicates: 1, afterCutover: 2, unmatched: 1, conflicts: 1, unresolvedWorksites: 3 }),
        pending: [{ sheet: "MANTENCIONES", rowNumber: 9, equipment: "KX-999", worksite: "", issue: "Equipo sin coincidencia" }],
        duplicates: [{ sheet: "MANTENCIONES", rowNumber: 3, message: "Se parece a la fila 2" }],
        skipped: [], readWarnings: [],
      },
    })
    render(<HistoricalImportPanel />)
    chooseFile()
    const table = await screen.findByRole("region", { name: "Qué pasará con cada caso" })
    expect(within(table).queryByText("Filas que no se importarán")).toBeNull()
    expect(within(table).queryByText("Datos que no se entendieron")).toBeNull()
    expect(caseRow(table, "Posibles duplicados").textContent).toContain("Fila 3 de «MANTENCIONES»: Se parece a la fila 2")
    expect(caseRow(table, "Del 01-12-2026 o posteriores").textContent).toContain("no cuentan en el Panel")
    const equipment = caseRow(table, "Equipo sin identificar o dudoso")
    expect(within(equipment).getByText("2")).toBeDefined()
    expect(equipment.textContent).toContain("Fila 9 de «MANTENCIONES» (KX-999 · sin faena): Equipo sin coincidencia")
    // La lista de pendientes sale una sola vez, bajo el primer caso.
    expect(caseRow(table, "Faena sin identificar").querySelector("details")).toBeNull()
  })

  it("el resultado de la importación es la misma tabla: guardadas, completadas, omitidas y datos no entendidos", async () => {
    commitHistoricalAction.mockResolvedValue({
      ok: true, message: "", data: summary({ created: 1, completed: 4, skipped: 2, readWarnings: 1 }),
    })
    render(<HistoricalImportPanel />)
    chooseFile()
    await waitFor(() => expect(screen.getByRole("button", { name: "Importar respuestas de formularios" })).toBeDefined())
    fireEvent.click(screen.getByRole("button", { name: "Importar respuestas de formularios" }))
    const table = await screen.findByRole("region", { name: "Resultado de la importación" })
    expect(document.body.textContent).toContain("Importación terminada")
    expect(within(caseRow(table, "Trabajos guardados")).getByText("1")).toBeDefined()
    const completed = caseRow(table, "Ya cargadas, completadas")
    expect(within(completed).getByText("4")).toBeDefined()
    expect(completed.textContent).toContain("Recibieron horas, tipo de acción o prueba donde estaban vacíos.")
    expect(caseRow(table, "Filas omitidas").textContent).toContain("2")
    expect(caseRow(table, "Datos que no se entendieron").textContent).toContain("1")
    expect(within(table).queryByText("Posibles duplicados")).toBeNull()
  })

  it("si la importación falla, el motivo queda visible bajo el botón y la vista previa sigue, sin perderse en un aviso que desaparece (UI-HIS-5)", async () => {
    commitHistoricalAction.mockResolvedValue({ ok: false, message: "No se pudo importar. No se guardaron cambios.", data: undefined })
    render(<HistoricalImportPanel />)
    chooseFile()
    await waitFor(() => expect(screen.getByRole("button", { name: "Importar respuestas de formularios" })).toBeDefined())
    fireEvent.click(screen.getByRole("button", { name: "Importar respuestas de formularios" }))
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("No se pudo importar. No se guardaron cambios."))
    // Sigue en la vista previa: la persona lee el motivo antes de reintentar.
    expect(screen.getByRole("button", { name: "Importar respuestas de formularios" })).toBeDefined()
    expect(document.body.textContent).not.toContain("Importación terminada")
  })
})
