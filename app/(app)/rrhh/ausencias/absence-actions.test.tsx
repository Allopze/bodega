// @vitest-environment jsdom
import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { AbsenceView } from "@/lib/hr/types"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))
const router = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock("next/navigation", async (original) => ({ ...await original<typeof import("next/navigation")>(), useRouter: () => router }))
const actions = vi.hoisted(() => ({
  askForCertificateAction: vi.fn(), cancelAbsenceAction: vi.fn(), changeAbsenceDatesAction: vi.fn(),
  decideAbsenceAction: vi.fn(), previewAbsenceDatesAction: vi.fn(),
}))
vi.mock("./actions", () => actions)

import { ChangeDatesForm, DetailActions } from "./absence-actions"

beforeEach(() => vi.clearAllMocks())

const absence = {
  id: "a-1", version: 3, workerId: "w-1", workerName: "Ana Rojas", type: "vacaciones", legalKind: null, unit: "dias",
  startsOn: "2027-01-04", endsOn: "2027-01-08", status: "aprobada",
  can: { approve: false, reject: false, cancel: true, changeDates: true, attachCertificate: false },
} as unknown as AbsenceView

/** Al guardar, la ficha nueva ya no trae las acciones: el diálogo se va en el mismo cambio. */
function Screen({ respond }: { respond: () => { ok: boolean; message: string } }) {
  const [offered, setOffered] = React.useState(true)
  actions.cancelAbsenceAction.mockImplementation(async () => {
    React.startTransition(() => setOffered(false))
    return respond()
  })
  return offered ? <DetailActions absence={absence} reasonToCancel /> : <p>Anulada</p>
}

async function cancel() {
  fireEvent.click(screen.getByRole("button", { name: "Anular" }))
  fireEvent.change(await screen.findByLabelText(/Motivo/), { target: { value: "Cambio de turno en la faena" } })
  fireEvent.click(screen.getByRole("button", { name: "Anular" }))
}

describe("anular desde el escritorio", () => {
  it("avisa aunque el diálogo ya no esté", async () => {
    render(<Screen respond={() => ({ ok: true, message: "Ausencia anulada." })} />)
    await cancel()
    expect(await screen.findByText("Anulada")).toBeInTheDocument()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ausencia anulada."))
    expect(actions.cancelAbsenceAction).toHaveBeenCalledWith({ absenceId: "a-1", expectedVersion: 3, reason: "Cambio de turno en la faena" })
  })

  it("si otra persona la resolvió antes, dice por qué no se pudo", async () => {
    render(<Screen respond={() => ({ ok: false, message: "Alguien la cambió recién." })} />)
    await cancel()
    expect(await screen.findByText("Anulada")).toBeInTheDocument()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Alguien la cambió recién."))
  })
})

describe("cambiar fechas", () => {
  const preview = { businessDays: 2, calendarDays: 2, returnsOn: "2027-01-13", balanceBefore: 20, balanceAfter: 18, approver: { level: "rrhh", name: "" }, errors: [], notices: [] }
  async function pickDay(field: RegExp, day: RegExp) {
    fireEvent.click(screen.getByRole("button", { name: field }))
    fireEvent.click(await screen.findByRole("button", { name: day }))
    await waitFor(() => expect(screen.queryByRole("grid")).toBeNull())
  }
  const submit = () => screen.getByRole("button", { name: "Cambiar fechas" })

  it("muestra los días y el saldo, y al guardar sigue en la ausencia que la reemplaza", async () => {
    actions.previewAbsenceDatesAction.mockResolvedValue({ ok: true, preview })
    actions.changeAbsenceDatesAction.mockResolvedValue({ ok: true, message: "Fechas cambiadas.", data: { id: "a-2" } })
    render(<ChangeDatesForm absence={absence} />)
    // Con las mismas fechas no hay nada que calcular.
    expect(actions.previewAbsenceDatesAction).not.toHaveBeenCalled()

    // Partir después del último día lo deja por elegir, en vez de un rango al revés.
    await pickDay(/^Primer día/, /^lunes, 11 de enero/)
    expect(screen.getByRole("button", { name: "Último día" })).toBeInTheDocument()
    await pickDay(/^Último día/, /^martes, 12 de enero/)
    expect(await screen.findByText(/Saldo: tiene 20 días y le quedan 18 días/)).toBeInTheDocument()
    expect(actions.previewAbsenceDatesAction).toHaveBeenLastCalledWith({ absenceId: "a-1", startsOn: "2027-01-11", endsOn: "2027-01-12" })

    fireEvent.change(screen.getByLabelText(/Motivo del cambio/), { target: { value: "Se corrió la faena" } })
    fireEvent.click(submit())
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/rrhh/ausencias/a-2"))
    expect(toast.success).toHaveBeenCalledWith("Fechas cambiadas.")
  })

  it("no deja guardar fechas que chocan con otra ausencia", async () => {
    actions.previewAbsenceDatesAction.mockResolvedValue({ ok: true, preview: { ...preview, errors: ["Ya tiene una ausencia en esas fechas."] } })
    render(<ChangeDatesForm absence={absence} />)
    await pickDay(/^Último día/, /^miércoles, 6 de enero/)
    expect(await screen.findByText("Ya tiene una ausencia en esas fechas.")).toBeInTheDocument()
    expect(submit()).toBeDisabled()
  })

  it("si no se pudo guardar lo dice ahí mismo y conserva lo elegido; si otra persona la cambió antes, además avisa", async () => {
    actions.previewAbsenceDatesAction.mockResolvedValue({ ok: true, preview })
    render(<ChangeDatesForm absence={absence} />)
    await pickDay(/^Último día/, /^miércoles, 6 de enero/)
    fireEvent.change(screen.getByLabelText(/Motivo del cambio/), { target: { value: "Se corrió la faena" } })
    actions.changeAbsenceDatesAction.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    fireEvent.click(submit())
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión")
    expect(toast.error).not.toHaveBeenCalled()

    actions.changeAbsenceDatesAction.mockResolvedValueOnce({ ok: false, message: "Alguien la cambió recién.", data: { refreshed: true } })
    fireEvent.click(submit())
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Alguien la cambió recién."))
    const [, sent] = actions.changeAbsenceDatesAction.mock.lastCall as [unknown, FormData]
    expect(Object.fromEntries(sent)).toMatchObject({ startsOn: "2027-01-04", endsOn: "2027-01-06", reason: "Se corrió la faena" })
    expect(router.replace).not.toHaveBeenCalled()
  })
})
