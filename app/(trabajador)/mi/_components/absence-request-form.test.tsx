// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const TODAY = "2026-12-14"
vi.mock("@/lib/utils", async (original) => ({ ...await original<typeof import("@/lib/utils")>(), todayInChile: () => TODAY }))
const actions = vi.hoisted(() => ({ previewAbsenceAction: vi.fn(), requestAbsenceAction: vi.fn() }))
vi.mock("../actions", () => actions)

import { AbsenceRequestForm } from "./absence-request-form"

beforeEach(() => {
  vi.clearAllMocks()
  actions.previewAbsenceAction.mockResolvedValue({
    ok: true,
    preview: {
      businessDays: 5, calendarDays: 7, returnsOn: "2026-12-28", balanceBefore: 20, balanceAfter: 15,
      approver: { level: "jefatura", name: "Luis Soto" }, errors: [], notices: [],
    },
  })
})

const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }))
async function pickDay(field: string, day: RegExp) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${field}`) }))
  fireEvent.click(await screen.findByRole("button", { name: day }))
  await waitFor(() => expect(screen.queryByRole("grid")).toBeNull())
}
const send = () => screen.getByRole("button", { name: "Enviar solicitud" })

describe("pedir desde el teléfono", () => {
  it("en vacaciones el último día se elige, y arriba del botón dice qué falta", async () => {
    render(<AbsenceRequestForm today={TODAY} balance={null} />)
    expect(screen.getByRole("status")).toHaveTextContent("Elige qué vas a pedir")
    choose("Vacaciones")
    await pickDay("Primer día", /^lunes, 21 de diciembre/)
    // Con el último día puesto en el primero, quien no lo mira pide un día creyendo pedir la semana.
    expect(screen.getByRole("button", { name: /^Último día/ })).toHaveTextContent("Elegir")
    expect(screen.getByRole("status")).toHaveTextContent("Elige el último día")
    expect(send()).toBeDisabled()

    await pickDay("Último día", /^viernes, 25 de diciembre/)
    await waitFor(() => expect(send()).toBeEnabled())
    expect(actions.previewAbsenceAction).toHaveBeenCalledWith({
      type: "vacaciones", bucket: "normal", startsOn: "2026-12-21", endsOn: "2026-12-25", unit: "dias",
    })
    expect(screen.getByText("5 días hábiles")).toBeInTheDocument()
  })

  it("una hora médica parte como un solo día y ofrece pedir unas horas", async () => {
    render(<AbsenceRequestForm today={TODAY} balance={null} />)
    choose("Permiso")
    choose(/^Motivo de salud/)
    choose(/^Con goce/)
    await pickDay("Primer día", /^lunes, 21 de diciembre/)
    expect(screen.getByRole("button", { name: /^Último día/ })).toHaveTextContent("21-12-2026")
    expect(screen.getByRole("radio", { name: "Unas horas" })).toBeInTheDocument()
  })
})
