// @vitest-environment jsdom

/**
 * UIUX-131: un `fetch` que rechaza (sin red) dejaba el `try … finally { setPending(false) }`
 * sin `catch`: la promesa rechazada quedaba sin manejar y el diálogo no decía nada.
 * Aquí el diálogo tiene que decirlo, y la fecha-hora tiene que ser `DateTimePicker`, no
 * un `<input type="datetime-local">` nativo.
 */
import type * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  recordAlcoholTestDispatchAction: vi.fn(),
  recordAlcoholTestAction: vi.fn(),
  recordAlcotestSlotStatusAction: vi.fn(),
  openAlcoholInvestigationAction: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/prevencion/alcotest",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({
  recordAlcoholTestAction: mocks.recordAlcoholTestAction,
  recordAlcoholTestDispatchAction: mocks.recordAlcoholTestDispatchAction,
  recordAlcotestSlotStatusAction: mocks.recordAlcotestSlotStatusAction,
  openAlcoholInvestigationAction: mocks.openAlcoholInvestigationAction,
}))
vi.mock("@/components/prevention/signature-capture", () => ({ SignatureCapture: () => null }))

import { ShellHeaderProvider } from "@/components/layout/header-context"
import { AlcotestWorkbench } from "./alcotest-workbench"
import type { AlcotestRowView } from "./alcotest-rows"

type WorkbenchOverrides = Partial<React.ComponentProps<typeof AlcotestWorkbench>>

function renderWorkbench(overrides: WorkbenchOverrides = {}) {
  return render(
    <ShellHeaderProvider>
      <AlcotestWorkbench
        worksites={[{ id: "ws-1", name: "Faena Norte", code: "FN" }]}
        selectedWorksiteId="ws-1"
        slotRows={[]}
        slotYear={2026}
        selectedMonth={null}
        activationPeriod={null}
        initialTests={[]}
        initialDispatches={[]}
        workers={[]}
        equipment={[]}
        canRegister
        canDispatch
        riohsByWorksite={{ "ws-1": 3 }}
        {...overrides}
      />
    </ShellHeaderProvider>,
  )
}

beforeEach(() => {
  mocks.recordAlcoholTestDispatchAction.mockReset()
  mocks.recordAlcoholTestAction.mockReset()
})

afterEach(cleanup)

describe("AlcotestWorkbench — un fallo de red en el diálogo se dice", () => {
  it("sin red, «Enviar registros» explica que no se pudo enviar en vez de callarse", async () => {
    mocks.recordAlcoholTestDispatchAction.mockRejectedValue(new TypeError("Failed to fetch"))
    renderWorkbench()

    fireEvent.click(screen.getByRole("button", { name: "Enviar registros del mes" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Destinatario" }), { target: { value: "Mutual de Seguridad" } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar envío" }))

    const alerta = await screen.findByRole("alert")
    expect(alerta.textContent).toMatch(/^Sin conexión: no se pudo enviar/)
  })

  it("un fallo que no es de red no se anuncia como «Sin conexión»", async () => {
    mocks.recordAlcoholTestDispatchAction.mockRejectedValue(new Error("boom"))
    renderWorkbench()

    fireEvent.click(screen.getByRole("button", { name: "Enviar registros del mes" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Destinatario" }), { target: { value: "Mutual de Seguridad" } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar envío" }))

    const alerta = await screen.findByRole("alert")
    expect(alerta.textContent).not.toMatch(/Sin conexión/)
  })
})

describe("AlcotestWorkbench — fecha y hora con DateTimePicker", () => {
  it("el diálogo de registro no usa el `datetime-local` nativo y ofrece fecha + hora", async () => {
    renderWorkbench()

    fireEvent.click(screen.getByRole("button", { name: "Registrar control" }))
    const dialog = await screen.findByRole("dialog")

    expect(dialog.querySelector('input[type="datetime-local"]')).toBeNull()
    expect(screen.getByRole("button", { name: /^Fecha: / })).toBeTruthy()
    const hora = screen.getByLabelText("Hora") as HTMLInputElement
    expect(hora.value).toMatch(/^\d{2}:\d{2}$/)
    await waitFor(() => expect(screen.getByRole("button", { name: /^Fecha: / })).toBeTruthy())
  })
})

const baseTest: AlcotestRowView = {
  id: "t-1", worksiteId: "ws-1", performedAt: "2026-12-01T15:00:00.000Z", shift: "dia", result: "negativo",
  procedureCode: "DO-48", equipmentId: null, subjectLabel: "J. P. · AB12", isThirdParty: false,
  subjectFullName: null, selectionMethod: "sorteo", consent: "otorgado", numericResult: null, resultUnit: null,
  riohsVersion: 3, legacy: false,
}

describe("AlcotestWorkbench — privacidad y reglamento (PRG-09)", () => {
  it("la lista muestra iniciales e ID corto, nunca el nombre, y marca el control anterior", () => {
    renderWorkbench({
      initialTests: [
        { ...baseTest, subjectFullName: null },
        { ...baseTest, id: "t-2", subjectLabel: "M. G. · CD34", selectionMethod: null, consent: null, riohsVersion: null, legacy: true },
      ],
    })
    expect(screen.getByRole("button", { name: /Ver el detalle del control de J\. P\. · AB12/ })).toBeTruthy()
    expect(screen.getByText("No registrado (control anterior)")).toBeTruthy()
    expect(screen.getByText(/Sorteo · consentimiento otorgado/)).toBeTruthy()
  })

  it("el nombre completo y el valor medido sólo aparecen en el detalle y sólo si el servidor los mandó", () => {
    renderWorkbench({
      initialTests: [{ ...baseTest, subjectFullName: "Juana Pérez Soto", numericResult: 0.42, resultUnit: "mg_l" }],
    })
    expect(screen.queryByText("Juana Pérez Soto")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Ver el detalle del control/ }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Juana Pérez Soto")).toBeTruthy()
    expect(within(dialog).getByText("0,42 mg/L")).toBeTruthy()
    expect(within(dialog).getByText("Versión 3")).toBeTruthy()
  })

  it("sin el nombre del servidor, el detalle sólo trae las iniciales ni muestra valor medido", () => {
    renderWorkbench({ initialTests: [baseTest], canRegister: false })
    fireEvent.click(screen.getByRole("button", { name: /Ver el detalle del control/ }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("J. P. · AB12")).toBeTruthy()
    expect(within(dialog).queryByText(/Resultado medido/)).toBeNull()
  })

  it("un positivo muestra los pasos del procedimiento y ofrece abrir la investigación sólo a quien puede", () => {
    const positive = { ...baseTest, result: "positivo" as const }
    const { unmount } = renderWorkbench({ initialTests: [positive], canOpenInvestigation: false })
    fireEvent.click(screen.getByRole("button", { name: /Ver el detalle del control/ }))
    expect(screen.getByText(/Qué hacer con un resultado positivo/)).toBeTruthy()
    expect(screen.getByText(/no es una denuncia de acoso o violencia/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Abrir investigación reservada" })).toBeNull()
    unmount()

    renderWorkbench({ initialTests: [positive], canOpenInvestigation: true })
    fireEvent.click(screen.getByRole("button", { name: /Ver el detalle del control/ }))
    expect(screen.getByRole("button", { name: "Abrir investigación reservada" })).toBeTruthy()
  })

  it("abre la investigación reservada y enlaza al caso", async () => {
    mocks.openAlcoholInvestigationAction.mockResolvedValue({ ok: true, message: "ok", data: { caseId: "prc-9", code: "RES-2026-ABCD1234" } })
    renderWorkbench({ initialTests: [{ ...baseTest, result: "positivo" }], canOpenInvestigation: true })
    fireEvent.click(screen.getByRole("button", { name: /Ver el detalle del control/ }))
    fireEvent.click(screen.getByRole("button", { name: "Abrir investigación reservada" }))
    const link = await screen.findByRole("link", { name: "Ir al caso" })
    expect(link.getAttribute("href")).toBe("/prevencion/casos-reservados/prc-9")
    expect(mocks.openAlcoholInvestigationAction).toHaveBeenCalledWith("t-1")
  })

  it("un control rechazado se muestra como tal y no como negativo", () => {
    renderWorkbench({ initialTests: [{ ...baseTest, consent: "rechazado" }] })
    expect(screen.getByText("Rechazó el control")).toBeTruthy()
    expect(screen.queryByText("Negativo")).toBeNull()
  })

  it("sin RIOHS vigente avisa y no deja registrar; con RIOHS dice la versión", async () => {
    const { unmount } = renderWorkbench({ riohsByWorksite: { "ws-1": null } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar control" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("Para registrar controles de alcohol debe estar publicado el Reglamento Interno (RIOHS) que los regula.")).toBeTruthy()
    expect((within(dialog).getByRole("button", { name: "Registrar" }) as HTMLButtonElement).disabled).toBe(true)
    unmount()

    renderWorkbench({ riohsByWorksite: { "ws-1": 3 } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar control" }))
    expect(await screen.findByText("Regulado en el RIOHS versión 3.")).toBeTruthy()
  })
})
