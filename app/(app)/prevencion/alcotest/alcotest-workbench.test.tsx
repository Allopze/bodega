// @vitest-environment jsdom

/**
 * UIUX-131: un `fetch` que rechaza (sin red) dejaba el `try … finally { setPending(false) }`
 * sin `catch`: la promesa rechazada quedaba sin manejar y el diálogo no decía nada.
 * Aquí el diálogo tiene que decirlo, y la fecha-hora tiene que ser `DateTimePicker`, no
 * un `<input type="datetime-local">` nativo.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  recordAlcoholTestDispatchAction: vi.fn(),
  recordAlcoholTestAction: vi.fn(),
  recordAlcotestSlotStatusAction: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/prevencion/alcotest",
}))
vi.mock("./actions", () => ({
  recordAlcoholTestAction: mocks.recordAlcoholTestAction,
  recordAlcoholTestDispatchAction: mocks.recordAlcoholTestDispatchAction,
  recordAlcotestSlotStatusAction: mocks.recordAlcotestSlotStatusAction,
}))

import { ShellHeaderProvider } from "@/components/layout/header-context"
import { AlcotestWorkbench } from "./alcotest-workbench"

function renderWorkbench() {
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
