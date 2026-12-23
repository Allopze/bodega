// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/link-reconciliation", () => ({
  previewPdtpLinkReconciliationAction: (...args: unknown[]) => mocks.preview(...args),
  applyPdtpLinkReconciliationAction: (...args: unknown[]) => mocks.apply(...args),
}))

import type { PdtpLinkReconciliationResult } from "@/lib/services/pdtp/link-reconciliation"
import { PdtpReconciliationSheet } from "./reconciliation-sheet"
import { reconciliationCounts, reconciliationPreview } from "./test-fixtures"

const RESULT: PdtpLinkReconciliationResult = {
  linkId: "link-1",
  applied: { ledger: 2, native: 1 },
  alreadyCounted: 1,
  skipped: [{ kind: "ledger", key: "ev-9", reason: "Su mes ya tiene informe cerrado." }],
  before: { executions: 4 },
  after: { executions: 7 },
}

function renderSheet(over: Partial<React.ComponentProps<typeof PdtpReconciliationSheet>> = {}) {
  const onApplied = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <PdtpReconciliationSheet
      open
      onOpenChange={onOpenChange}
      linkId="link-1"
      targetLabel="Inducción de seguridad en N°1 Capacitar a conductores"
      onApplied={onApplied}
      {...over}
    />,
  )
  return { onApplied, onOpenChange }
}

beforeEach(() => {
  mocks.preview.mockReset()
  mocks.apply.mockReset()
})
afterEach(cleanup)

describe("PdtpReconciliationSheet — vista previa", () => {
  it("explica qué hace y para qué vínculo, antes de mostrar nada", async () => {
    mocks.preview.mockReturnValue(new Promise(() => {}))
    renderSheet()
    const dialog = screen.getByRole("dialog", { name: "Registros anteriores" })
    expect(within(dialog).getByText("Inducción de seguridad en N°1 Capacitar a conductores")).toBeInTheDocument()
    expect(within(dialog).getByText(/Busca hechos ya registrados de este instrumento dentro de la vigencia del vínculo/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Nunca toca meses cerrados ni crea registros que no existan/)).toBeInTheDocument()
    expect(within(dialog).getByText("Revisando los registros anteriores…")).toBeInTheDocument()
    expect(mocks.preview).toHaveBeenCalledWith("link-1")
  })

  it("muestra los conteos por estado con sus rótulos, sumando el libro y los registros propios", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderSheet()
    const counts = await screen.findByLabelText("Registros por resultado")
    const item = (label: string) => within(counts).getByText(label).closest("div") as HTMLElement
    expect(within(item("Se puede contar")).getByText("3")).toBeInTheDocument()
    expect(within(item("Ya cuenta")).getByText("2")).toBeInTheDocument()
    expect(within(item("Período cerrado")).getByText("1")).toBeInTheDocument()
    expect(within(item("Fuera de tu alcance")).getByText("4")).toBeInTheDocument()
    // Los estados en cero (salvo «Se puede contar») no ocupan lugar.
    expect(within(counts).queryByText("Otra versión del programa")).toBeNull()
  })

  it("lo fuera de alcance es sólo un conteo: nunca se nombra", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderSheet()
    await screen.findByLabelText("Registros por resultado")
    expect(screen.getByText(/sólo se cuenta, sin mostrar más/)).toBeInTheDocument()
    // La muestra sólo trae lo visible: ninguna fila es «fuera de alcance».
    const sample = screen.getByRole("heading", { name: "Muestra" }).closest("section") as HTMLElement
    expect(within(sample).queryByText("Fuera de tu alcance")).toBeNull()
  })

  it("muestra «Otra versión del programa» cuando hay hechos de otra ventana", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({
        ledger: { counts: reconciliationCounts({ other_version: 5 }), eligibleEventIds: [], sample: [] },
        native: { available: true, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] },
        eligibleTotal: 0,
      }),
    })
    renderSheet()
    const counts = await screen.findByLabelText("Registros por resultado")
    expect(within(counts).getByText("Otra versión del programa")).toBeInTheDocument()
    expect(within(counts).getByText(/lo cuenta el vínculo de esa versión/)).toBeInTheDocument()
  })

  it("la muestra es legible (fecha, faena y origen) y ordenada por fecha", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderSheet()
    const sample = (await screen.findByRole("heading", { name: "Muestra" })).closest("section") as HTMLElement
    const rows = within(sample).getAllByRole("listitem").map((row) => row.textContent ?? "")
    expect(rows[0]).toContain("10-02-2026 · Sesión de capacitación")
    expect(rows[0]).toContain("Período cerrado")
    expect(rows[rows.length - 1]).toContain("25-03-2026 · Inspección INS-0042")
    expect(within(sample).getAllByText("Faena Norte").length).toBeGreaterThan(0)
    expect(within(sample).getByText("Muestra de 4 de 10 registros.")).toBeInTheDocument()
  })

  it("dice el rango revisado: el fin exclusivo del servidor se dice como último día", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview({ range: { from: "2026-03-01", to: "2026-04-01" }, worksiteName: "Faena Norte" }) })
    renderSheet()
    expect(await screen.findByText(/Del 01-03-2026 al 31-03-2026 · Faena Norte/)).toBeInTheDocument()
  })

  it("sin fin se dice «Desde …» y «todas las faenas»", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderSheet()
    expect(await screen.findByText(/Desde 01-03-2026 · todas las faenas/)).toBeInTheDocument()
  })

  it("avisa cuando había más registros que el tope", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview({ truncated: true }) })
    renderSheet()
    expect(await screen.findByText(/Había más registros de los que se revisan por vez/)).toBeInTheDocument()
  })

  it("avisa cuando los registros propios del instrumento no se pueden listar", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({ native: { available: false, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] } }),
    })
    renderSheet()
    expect(await screen.findByText(/sólo se revisa el libro de cumplimiento/)).toBeInTheDocument()
  })

  it("sin nada que revisar dice por qué y no ofrece contar", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({
        ledger: { counts: reconciliationCounts(), eligibleEventIds: [], sample: [] },
        native: { available: true, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] },
        eligibleTotal: 0,
      }),
    })
    renderSheet()
    // Los conteos van igual, en cero, y la conclusión distingue «no hay» de «ya cuentan».
    const counts = await screen.findByLabelText("Registros por resultado")
    expect(within(counts).getByText("Se puede contar").closest("div")).toHaveTextContent("0")
    expect(within(counts).getByText("Ya cuenta").closest("div")).toHaveTextContent("0")
    expect(screen.getByText("No hay registros de este instrumento en el período revisado.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Contar/ })).toBeNull()
  })

  it("cuando todo el período ya cuenta lo dice con la cifra, no como un vacío", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({
        ledger: { counts: reconciliationCounts({ already_counted: 1 }), eligibleEventIds: [], sample: [] },
        native: { available: true, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] },
        eligibleTotal: 0,
      }),
    })
    renderSheet()
    const counts = await screen.findByLabelText("Registros por resultado")
    expect(within(counts).getByText("Ya cuenta").closest("div")).toHaveTextContent("1")
    expect(screen.getByText("Todos los registros del período ya cuentan (1).")).toBeInTheDocument()
    expect(screen.queryByText("No hay registros de este instrumento en el período revisado.")).toBeNull()
    expect(screen.queryByRole("button", { name: /Contar/ })).toBeNull()
  })

  it("con registros que no se pueden contar por otras causas, dice que ninguno se puede contar", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({
        ledger: { counts: reconciliationCounts({ closed_period: 2, already_counted: 1 }), eligibleEventIds: [], sample: [] },
        native: { available: true, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] },
        eligibleTotal: 0,
      }),
    })
    renderSheet()
    expect(await screen.findByText("Ningún registro se puede contar ahora: cada resultado dice por qué.")).toBeInTheDocument()
  })

  it("una falla al cargar se dice y se puede reintentar", async () => {
    mocks.preview.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    renderSheet()
    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByLabelText("Registros por resultado")).toBeInTheDocument()
  })

  it("un rechazo del servidor muestra su mensaje", async () => {
    mocks.preview.mockResolvedValue({ ok: false, message: "El vínculo no existe o está fuera de tu alcance." })
    renderSheet()
    expect(await screen.findByRole("alert")).toHaveTextContent("fuera de tu alcance")
  })
})

describe("PdtpReconciliationSheet — sin permiso", () => {
  it("muestra el motivo de la negativa y no ofrece contar, pero deja ver la vista previa", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({ canApply: false, denial: "Contar estos registros exige administrar el programa y el submódulo de Capacitación." }),
    })
    renderSheet()
    expect(await screen.findByText(/exige administrar el programa y el submódulo de Capacitación/)).toBeInTheDocument()
    expect(screen.getByLabelText("Registros por resultado")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Contar/ })).toBeNull()
    expect(screen.queryByLabelText(/Motivo/)).toBeNull()
  })
})

describe("PdtpReconciliationSheet — contar", () => {
  async function ready() {
    mocks.preview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    const handlers = renderSheet()
    await screen.findByLabelText("Registros por resultado")
    return handlers
  }

  it("el botón dice cuántos y no se puede pulsar sin un motivo de 10 caracteres", async () => {
    await ready()
    const button = screen.getByRole("button", { name: "Contar 3 registros" })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "corto" } })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    expect(button).toBeEnabled()
  })

  it("cuenta con los ids elegibles del libro y los registros propios, más el motivo", async () => {
    mocks.apply.mockResolvedValue({ ok: true, data: RESULT })
    const { onApplied } = await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "  Se vinculó después de dictar el curso  " } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))

    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({
      linkId: "link-1",
      eventIds: ["ev-1", "ev-2"],
      nativeFactKeys: ["fact-1"],
      reason: "Se vinculó después de dictar el curso",
    }))
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(RESULT))
  })

  it("informa el resultado: aplicados, ya contados, omitidos con su motivo y antes y después", async () => {
    mocks.apply.mockResolvedValue({ ok: true, data: RESULT })
    await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))

    const report = await screen.findByRole("status", { name: "Resultado" })
    expect(within(report).getByText("Se contaron 3 registros.")).toBeInTheDocument()
    expect(within(report).getByText(/2 del libro de cumplimiento y 1 de los registros del propio instrumento/)).toBeInTheDocument()
    expect(within(report).getByText(/1 ya contaba: no se duplicó nada/)).toBeInTheDocument()
    expect(within(report).getByText("Las ejecuciones de la actividad pasaron de 4 a 7.")).toBeInTheDocument()
    expect(within(report).getByText("1 registro omitido")).toBeInTheDocument()
    expect(within(report).getByText("Su mes ya tiene informe cerrado.")).toBeInTheDocument()
  })

  it("después de contar refresca la vista previa", async () => {
    mocks.apply.mockResolvedValue({ ok: true, data: RESULT })
    await ready()
    expect(mocks.preview).toHaveBeenCalledTimes(1)
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))
    await waitFor(() => expect(mocks.preview.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it("repetir sin nada nuevo se dice así, sin celebrar", async () => {
    mocks.apply.mockResolvedValue({ ok: true, data: { ...RESULT, applied: { ledger: 0, native: 0 }, alreadyCounted: 3, skipped: [], after: { executions: 4 } } })
    await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))
    expect(await screen.findByText("No se contó ningún registro nuevo.")).toBeInTheDocument()
  })

  it("el doble clic no manda dos veces", async () => {
    // Una acción que nunca termina dejaría entrelazada la transición de los tests siguientes (React 19): se resuelve al final.
    let finish: (value: unknown) => void = () => {}
    mocks.apply.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    const button = screen.getByRole("button", { name: "Contar 3 registros" })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    expect(mocks.apply).toHaveBeenCalledTimes(1)
    finish({ ok: true, data: RESULT })
    await screen.findByText("Se contaron 3 registros.")
  })

  it("una caída de red conserva el motivo y se puede reintentar", async () => {
    mocks.apply.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    expect(screen.getByLabelText(/Motivo/)).toHaveValue("Se vinculó después de dictar el curso")

    mocks.apply.mockResolvedValue({ ok: true, data: RESULT })
    // Mientras guarda el botón está bloqueado; al fallar se libera para reintentar.
    await waitFor(() => expect(screen.getByRole("button", { name: "Contar 3 registros" })).toBeEnabled())
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(2))
    expect(await screen.findByText("Se contaron 3 registros.")).toBeInTheDocument()
  })

  it("un rechazo del servidor se queda en la hoja, con el motivo escrito", async () => {
    mocks.apply.mockResolvedValue({ ok: false, message: "Para contar estos registros necesitas administrar el programa." })
    await ready()
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Se vinculó después de dictar el curso" } })
    fireEvent.click(screen.getByRole("button", { name: "Contar 3 registros" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("necesitas administrar el programa")
    expect(screen.getByLabelText(/Motivo/)).toHaveValue("Se vinculó después de dictar el curso")
  })

  it("un solo registro se dice en singular", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: reconciliationPreview({
        ledger: { counts: reconciliationCounts({ eligible: 1 }), eligibleEventIds: ["ev-1"], sample: [] },
        native: { available: true, counts: reconciliationCounts(), eligibleFactKeys: [], sample: [] },
        eligibleTotal: 1,
      }),
    })
    renderSheet()
    expect(await screen.findByRole("button", { name: "Contar 1 registro" })).toBeInTheDocument()
  })

  it("«Cerrar» cierra la hoja", async () => {
    const { onOpenChange } = await ready()
    fireEvent.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
