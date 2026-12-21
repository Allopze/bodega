// @vitest-environment jsdom
/**
 * Foco y descripciones de los paneles de vincular, que se abren desde otros paneles (el editor de
 * la actividad, la ficha de un curso): el foco tiene que volver al disparador visible, y ninguno
 * puede quedar sin descripción (Radix lo avisa en consola).
 */
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ search: vi.fn(), activities: vi.fn(), explain: vi.fn(), reconcile: vi.fn() }))

vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  searchPdtpInstrumentsAction: (...args: unknown[]) => mocks.search(...args),
  searchPdtpActivitiesForInstrumentAction: (...args: unknown[]) => mocks.activities(...args),
  linkPdtpInstrumentAction: vi.fn(),
  unlinkPdtpInstrumentAction: vi.fn(),
  replacePdtpInstrumentLinkAction: vi.fn(),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/calculation", () => ({
  explainPdtpActivityCalculationAction: (...args: unknown[]) => mocks.explain(...args),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/link-reconciliation", () => ({
  previewPdtpLinkReconciliationAction: (...args: unknown[]) => mocks.reconcile(...args),
  applyPdtpLinkReconciliationAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { PdtpCalculationSheet } from "./calculation-sheet"
import { PdtpInstrumentPicker } from "./instrument-picker"
import { PdtpLinkActivitySheet, PdtpLinkInstrumentSheet, PdtpReplaceDialog, PdtpUnlinkConfirm } from "./link-dialogs"
import { PdtpReconciliationSheet } from "./reconciliation-sheet"
import { COURSE_KIND, candidate, instrument, reconciliationPreview } from "./test-fixtures"

beforeEach(() => {
  mocks.search.mockResolvedValue({ ok: true, data: { items: [instrument()], page: 1, hasMore: false } })
  mocks.activities.mockResolvedValue({ ok: true, data: { items: [candidate()], page: 1, hasMore: false } })
  mocks.explain.mockReturnValue(new Promise(() => {}))
  mocks.reconcile.mockResolvedValue({ ok: true, data: reconciliationPreview() })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** Un panel padre (como «Configurar» o la ficha del curso) con el disparador DENTRO de él. */
function Host() {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Configurar actividad</DialogTitle>
        <DialogDescription>Panel padre</DialogDescription>
        <button type="button" onClick={() => setOpen(true)}>Vincular curso</button>
        <PdtpLinkInstrumentSheet
          open={open}
          onOpenChange={setOpen}
          activityId="act-1"
          activityLabel="N°1 Capacitar a conductores"
          connectorKey="training"
          kinds={[COURSE_KIND]}
          programWorksites={[]}
        />
      </DialogContent>
    </Dialog>
  )
}

describe("foco al cerrar un panel abierto desde otro panel", () => {
  it("Escape en el panel interior devuelve el foco al «Vincular curso» que lo abrió, no a un botón detrás del padre", async () => {
    render(
      <>
        <button type="button">Botón detrás del panel</button>
        <Host />
      </>,
    )
    const trigger = screen.getByRole("button", { name: "Vincular curso" })
    trigger.focus()
    fireEvent.click(trigger)
    await screen.findByRole("dialog", { name: "Vincular curso" })

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Vincular curso" })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    // El panel padre sigue abierto.
    expect(screen.getByRole("dialog", { name: "Configurar actividad" })).toBeInTheDocument()
  })

  it("al cerrar con «Cancelar» también vuelve al disparador", async () => {
    render(<Host />)
    const trigger = screen.getByRole("button", { name: "Vincular curso" })
    trigger.focus()
    fireEvent.click(trigger)
    const sheet = await screen.findByRole("dialog", { name: "Vincular curso" })
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})

import { within } from "@testing-library/react"

describe("ningún panel emite el aviso de Radix «Missing Description»", () => {
  function warnings(spy: { mock: { calls: unknown[][] } }) {
    return spy.mock.calls.map((call: unknown[]) => String(call[0])).filter((text: string) => /Description|aria-describedby/i.test(text))
  }

  const cases: Array<[string, () => React.ReactElement, string]> = [
    ["Vincular {instrumento}", () => (
      <PdtpLinkInstrumentSheet open onOpenChange={() => {}} activityId="a" activityLabel="N°1 Actividad" connectorKey="training" kinds={[COURSE_KIND]} programWorksites={[]} />
    ), "Vincular curso"],
    ["Vincular actividad", () => (
      <PdtpLinkActivitySheet open onOpenChange={() => {}} instrument={instrument().ref} instrumentLabel="Inducción" kindLabel="Curso" />
    ), "Vincular actividad"],
    ["Cambiar instrumento", () => (
      <PdtpReplaceDialog open onOpenChange={() => {}} linkId="l" current={instrument()} targetLabel="N°1 Actividad" connectorKey="training" kinds={[COURSE_KIND]} />
    ), "Cambiar instrumento"],
    ["Desvincular", () => (
      <PdtpUnlinkConfirm open onOpenChange={() => {}} linkId="l" targetLabel="«Inducción» de la actividad N°1" />
    ), "Desvincular"],
    ["Registros anteriores", () => (
      <PdtpReconciliationSheet open onOpenChange={() => {}} linkId="l" targetLabel="Inducción en N°1" />
    ), "Registros anteriores"],
    ["Cálculo", () => (
      <PdtpCalculationSheet open onOpenChange={() => {}} activityId="a" year={2026} />
    ), "Cálculo de la actividad"],
  ]

  it.each(cases)("%s", async (_name, view, title) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    render(view())
    const dialog = await screen.findByRole("dialog", { name: title })
    expect(dialog).toHaveAttribute("aria-describedby")
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(warnings(warn)).toEqual([])
    expect(warnings(error)).toEqual([])
  })

  it("el selector de instrumentos en panel aparte (variante no embebida) tampoco", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    render(<PdtpInstrumentPicker connectorKey="training" kinds={[COURSE_KIND]} value={null} onChange={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    await screen.findByRole("dialog", { name: "Elegir curso" })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(warnings(warn)).toEqual([])
  })
})
