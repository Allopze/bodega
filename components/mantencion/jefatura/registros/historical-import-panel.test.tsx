// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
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

describe("importación del historial: lo que se omite y lo que no se entendió", () => {
  it("la vista previa dice cuántas filas se omiten, cuáles (con su motivo) y qué horas no se entendieron", async () => {
    render(<HistoricalImportPanel />)
    chooseFile()
    await waitFor(() => expect(document.body.textContent).toContain("Filas que no se importarán"))
    const text = document.body.textContent ?? ""
    expect(text).toContain("2 filas se omitirán")
    expect(text).toContain("Fila 5 de «MANTENCIONES»: Sin correo de envío")
    expect(text).toContain("Se muestran 1 de 2.")
    expect(text).toContain("1 filas tienen un dato que no se entendió")
    expect(text).toContain("Fila 7 de «MANTENCIONES»: Horas: «5.4005» no se entiende")
  })

  it("el resultado de la importación cuenta las completadas, las omitidas y los datos no entendidos", async () => {
    commitHistoricalAction.mockResolvedValue({
      ok: true, message: "", data: summary({ created: 1, completed: 4, skipped: 2, readWarnings: 1 }),
    })
    render(<HistoricalImportPanel />)
    chooseFile()
    await waitFor(() => expect(screen.getByRole("button", { name: "Importar respuestas de formularios" })).toBeDefined())
    fireEvent.click(screen.getByRole("button", { name: "Importar respuestas de formularios" }))
    await waitFor(() => expect(document.body.textContent).toContain("Importación terminada"))
    const text = document.body.textContent ?? ""
    expect(text).toContain("4 ya cargadas recibieron horas, tipo de acción o prueba donde estaban vacíos.")
    expect(text).toContain("2 filas se omitieron")
    expect(text).toContain("1 filas tienen un dato que no se entendió")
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
