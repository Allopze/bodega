// @vitest-environment jsdom

/**
 * Fase 3, tarea 3.4: el formulario de desvíos por celda.
 *
 * Lo que se fija acá son las tres decisiones que el formulario toma y que no
 * se pueden mover sin romper el servicio:
 *
 *  1. El destino (mes/semana) aparece **sólo** al reprogramar. El schema
 *     (`pdtpDeviationSchema`) rechaza un destino en cualquier otro tipo, así
 *     que mostrarlo siempre produciría un formulario que falla al enviarse.
 *  2. Lo que viaja es la celda completa (actividad, faena, año, mes, semana)
 *     más `kind` y `reason`: son exactamente los campos que
 *     `recordPdtpDeviation` valida.
 *  3. Cada tipo se ofrece sólo a quien tiene su permiso — "no aplica" y
 *     "reprogramar" cambian lo planificado, "no realizada" no.
 */

import type * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const recordPdtpDeviationAction = vi.fn(async (_formData: FormData) => ({ ok: true }))
const withdrawPdtpDeviationAction = vi.fn(async (_formData: FormData) => ({ ok: true }))

const recordOutcomeAction = vi.fn(async (_input: unknown): Promise<{ ok: boolean; message?: string }> => ({ ok: true }))
const withdrawOutcomeAction = vi.fn(async (_formData: FormData) => ({ ok: true }))
const listDatesAction = vi.fn()

vi.mock("./actions", () => ({
  recordPdtpScheduledInstanceOutcomeAction: (input: unknown) => recordOutcomeAction(input),
  withdrawPdtpScheduledInstanceOutcomeAction: (fd: FormData) => withdrawOutcomeAction(fd),
  listPdtpScheduledOutcomeDatesAction: (...args: unknown[]) => listDatesAction(...args),
  recordPdtpDeviationAction: (fd: FormData) => recordPdtpDeviationAction(fd),
  withdrawPdtpDeviationAction: (fd: FormData) => withdrawPdtpDeviationAction(fd),
}))

const toastSuccess = vi.fn()
vi.mock("@/lib/toast", () => ({
  toast: { success: (message: string) => toastSuccess(message), error: vi.fn() },
}))

import { PdtpDeviationForm, PdtpDeviationList } from "./pdtp-deviation-form"

afterEach(cleanup)
beforeEach(() => {
  recordPdtpDeviationAction.mockClear()
  withdrawPdtpDeviationAction.mockClear()
  recordOutcomeAction.mockClear()
  withdrawOutcomeAction.mockClear()
  toastSuccess.mockClear()
  listDatesAction.mockReset()
  listDatesAction.mockResolvedValue({ ok: true, dates: [
    { instanceId: "inst-feb", scheduledFor: "2026-02-10", isFuture: false },
    { instanceId: "inst-mar", scheduledFor: "2026-03-10", isFuture: false },
    { instanceId: "inst-abr", scheduledFor: "2026-04-10", isFuture: true },
  ] })
})

function renderForm(overrides: Partial<React.ComponentProps<typeof PdtpDeviationForm>> = {}) {
  return render(
    <PdtpDeviationForm
      activityId="act-1"
      activityN={7}
      activityName="Charla de seguridad"
      worksiteId="ws-1"
      year={2026}
      defaultMonth={3}
      defaultWeek={2}
      canDeclareNotPerformed
      canManagePlanning
      {...overrides}
    />,
  )
}

/** Abre el diálogo (el formulario vive dentro de un `Dialog`). */
function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: /Declarar desvío en la actividad N°7/ }))
}

describe("PdtpDeviationForm", () => {
  it("elegir Reprogramar muestra mes y semana de destino; No realizada no", async () => {
    renderForm()
    openDialog()

    expect(await screen.findByLabelText("No realizada")).toBeInTheDocument()
    expect(screen.queryByLabelText("Mes de destino")).not.toBeInTheDocument()
    expect(screen.queryByLabelText("Semana de destino")).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText("Reprogramada"))
    expect(await screen.findByLabelText("Mes de destino")).toBeInTheDocument()
    expect(screen.getByLabelText("Semana de destino")).toBeInTheDocument()

    // Volver a "No realizada" retira el destino: dejarlo puesto mandaría al
    // servicio un destino que el schema rechaza para ese tipo.
    fireEvent.click(screen.getByLabelText("No realizada"))
    await waitFor(() => expect(screen.queryByLabelText("Mes de destino")).not.toBeInTheDocument())
  })

  it("envía el tipo, el motivo y la celda completa", async () => {
    renderForm()
    openDialog()

    fireEvent.click(await screen.findByLabelText("No realizada"))
    fireEvent.change(screen.getByLabelText("Motivo"), {
      target: { value: "Faena suspendida por alerta meteorológica de la autoridad." },
    })
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))

    await waitFor(() => expect(recordPdtpDeviationAction).toHaveBeenCalledTimes(1))
    const sent = recordPdtpDeviationAction.mock.calls[0]![0]
    expect(sent.get("kind")).toBe("not_performed")
    expect(sent.get("reason")).toBe("Faena suspendida por alerta meteorológica de la autoridad.")
    expect(sent.get("activityId")).toBe("act-1")
    expect(sent.get("worksiteId")).toBe("ws-1")
    expect(sent.get("year")).toBe("2026")
    expect(sent.get("month")).toBe("3")
    expect(sent.get("week")).toBe("2")
    // Sin reprogramación no viaja destino, ni siquiera vacío.
    expect(sent.get("targetMonth")).toBeNull()
    expect(sent.get("targetWeek")).toBeNull()
  })

  it("declarar 'No aplica' avisa que queda en revisión y no cambia el cumplimiento todavía", async () => {
    toastSuccess.mockClear()
    renderForm()
    openDialog()
    fireEvent.click(await screen.findByLabelText("No aplica"))
    expect(screen.getByText(/otra persona/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Motivo"), {
      target: { value: "La faena estuvo detenida toda la semana por mantención." },
    })
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringMatching(/revisión/)))
  })

  it("si el servidor rechaza, el tipo y el motivo siguen puestos y el reintento declara lo mismo", async () => {
    recordPdtpDeviationAction.mockResolvedValueOnce({ ok: false, message: "El mes está cerrado para esta faena." } as never)
    renderForm()
    openDialog()
    fireEvent.click(await screen.findByLabelText("No aplica"))
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "La faena estuvo detenida por mantención." } })
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/está cerrado/)
    expect(screen.getByLabelText("No aplica")).toBeChecked()
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))
    await waitFor(() => expect(recordPdtpDeviationAction).toHaveBeenCalledTimes(2))
    const retry = recordPdtpDeviationAction.mock.calls[1]![0]
    expect([retry.get("kind"), retry.get("reason")]).toEqual(["not_applicable", "La faena estuvo detenida por mantención."])
  })

  it("al reprogramar también viaja la celda de destino", async () => {
    renderForm()
    openDialog()

    fireEvent.click(await screen.findByLabelText("Reprogramada"))
    fireEvent.change(screen.getByLabelText("Motivo"), {
      target: { value: "La actividad se traslada por cambio de turno de la faena." },
    })
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))

    await waitFor(() => expect(recordPdtpDeviationAction).toHaveBeenCalledTimes(1))
    const sent = recordPdtpDeviationAction.mock.calls[0]![0]
    expect(sent.get("kind")).toBe("reprogrammed")
    // Por omisión, la semana siguiente de la misma celda: un destino igual al
    // origen lo rechazan tanto el schema como el CHECK de la tabla.
    expect(sent.get("targetMonth")).toBe("3")
    expect(sent.get("targetWeek")).toBe("3")
  })

  it("quien sólo ejecuta no puede sacar la celda del cálculo", async () => {
    renderForm({ canManagePlanning: false })
    openDialog()

    expect(await screen.findByLabelText("No realizada")).toBeInTheDocument()
    expect(screen.queryByLabelText("No aplica")).not.toBeInTheDocument()
    expect(screen.queryByLabelText("Reprogramada")).not.toBeInTheDocument()
  })

  it("sin ningún permiso no se ofrece el botón", () => {
    renderForm({ canDeclareNotPerformed: false, canManagePlanning: false })
    expect(screen.queryByRole("button", { name: /Declarar desvío/ })).not.toBeInTheDocument()
  })
})

describe("PdtpDeviationForm en una actividad retirada (F125)", () => {
  it("parte de la última semana vigente y la envía", async () => {
    renderForm({ retiredFrom: "2026-02-15" })
    openDialog()
    fireEvent.click(await screen.findByLabelText("No realizada"))
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "La faena estuvo detenida esas semanas." } })
    fireEvent.click(screen.getByRole("button", { name: /Registrar desvío/ }))
    await waitFor(() => expect(recordPdtpDeviationAction).toHaveBeenCalledTimes(1))
    const sent = recordPdtpDeviationAction.mock.calls[0]![0]
    expect([sent.get("month"), sent.get("week")]).toEqual(["2", "2"])
  })
})

describe("PdtpDeviationForm sobre fechas propias (F131)", () => {
  const onDates = { canDeclareNotPerformed: false, canManagePlanning: true, occurrence: { canDeclareNotApplicable: true, canCancel: true } }
  const writeReason = (value: string) => fireEvent.change(screen.getByLabelText("Motivo"), { target: { value } })
  const options = () => screen.getAllByRole("radio").map((radio) => radio.getAttribute("aria-label"))

  it("ofrece «No aplica» y «Cancelar la fecha», nunca reprogramar, y pide las fechas sólo al abrir", async () => {
    renderForm({ ...onDates, canDeclareNotPerformed: true })
    expect(listDatesAction).not.toHaveBeenCalled()
    openDialog()
    expect(options()).toEqual(["No realizada", "No aplica", "Cancelar la fecha"])
    await waitFor(() => expect(listDatesAction).toHaveBeenCalledWith("act-1", "ws-1"))
  })

  it("«No aplica» parte en la fecha de la semana que se mira y viaja con su ocurrencia y el motivo", async () => {
    renderForm(onDates)
    openDialog()
    expect(await screen.findByRole("combobox", { name: "Fecha" })).toHaveTextContent("10-03-2026")
    expect(screen.queryByLabelText("Mes")).toBeNull()
    writeReason("La faena estuvo detenida por mantención mayor.")
    fireEvent.click(screen.getByRole("button", { name: "Enviar a revisión" }))
    await waitFor(() => expect(recordOutcomeAction).toHaveBeenCalledWith({
      instanceId: "inst-mar", action: "not_applicable", reason: "La faena estuvo detenida por mantención mayor.",
    }))
    expect(recordPdtpDeviationAction).not.toHaveBeenCalled()
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringMatching(/revisión.*no cambia/)))
  })

  it("cancelar admite una fecha futura; «No aplica» no la ofrece", async () => {
    listDatesAction.mockResolvedValue({ ok: true, dates: [{ instanceId: "inst-abr", scheduledFor: "2026-04-10", isFuture: true }] })
    renderForm(onDates)
    openDialog()
    expect(await screen.findByText(/elige «Cancelar la fecha»/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled()

    fireEvent.click(screen.getByLabelText("Cancelar la fecha"))
    expect(await screen.findByRole("combobox", { name: "Fecha" })).toHaveTextContent("10-04-2026")
    writeReason("Quedó duplicada con la revisión de la mutual.")
    fireEvent.click(screen.getByRole("button", { name: "Enviar a revisión" }))
    await waitFor(() => expect(recordOutcomeAction).toHaveBeenCalledWith(expect.objectContaining({ instanceId: "inst-abr", action: "cancel" })))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringMatching(/^Cancelación enviada a revisión/)))
  })

  it("con varias fechas y ninguna de esta semana, no elige por la persona", async () => {
    renderForm({ ...onDates, defaultMonth: 1 })
    openDialog()
    expect(await screen.findByRole("combobox", { name: "Fecha" })).toHaveTextContent("Elige la fecha")
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled()
  })

  it("si el servidor la rechaza, conserva lo escrito y lo elegido", async () => {
    recordOutcomeAction.mockResolvedValueOnce({ ok: false, message: "El mes de marzo de 2026 está cerrado para esta faena." })
    renderForm({ ...onDates, canDeclareNotPerformed: true })
    openDialog()
    fireEvent.click(screen.getByLabelText("Cancelar la fecha"))
    await screen.findByRole("combobox", { name: "Fecha" })
    writeReason("Quedó duplicada con la revisión de la mutual.")
    fireEvent.click(screen.getByRole("button", { name: "Enviar a revisión" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/está cerrado/)
    expect(screen.getByLabelText("Motivo")).toHaveValue("Quedó duplicada con la revisión de la mutual.")
    expect(screen.getByLabelText("Cancelar la fecha")).toBeChecked()
  })

  it("si las fechas no cargan, lo dice y no deja enviar", async () => {
    listDatesAction.mockRejectedValue(new TypeError("Failed to fetch"))
    renderForm(onDates)
    openDialog()
    expect(await screen.findByRole("alert")).toHaveTextContent(/Revisa la señal/)
    expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled()
  })

  it("sin permiso sobre las fechas queda sólo «No realizada», y no las consulta", async () => {
    renderForm({ canManagePlanning: true, occurrence: { canDeclareNotApplicable: false, canCancel: false } })
    openDialog()
    expect(options()).toEqual(["No realizada"])
    expect(screen.getByLabelText("Mes")).toBeInTheDocument()
    expect(listDatesAction).not.toHaveBeenCalled()
  })
})

describe("PdtpDeviationList", () => {
  const deviations = [
    {
      id: "dev-1",
      month: 3,
      week: 2,
      kind: "not_performed",
      reason: "Faena suspendida por alerta meteorológica.",
      targetMonth: null,
      targetWeek: null,
    },
  ]

  it("muestra el tipo en castellano y el motivo, no el enum", () => {
    render(<PdtpDeviationList deviations={deviations} />)
    expect(screen.getByText("No realizada")).toBeInTheDocument()
    expect(screen.getByText("Faena suspendida por alerta meteorológica.")).toBeInTheDocument()
    expect(screen.queryByText("not_performed")).not.toBeInTheDocument()
  })

  it("ofrece 'Retirar' sólo a quien puede operar la celda", () => {
    const { unmount } = render(<PdtpDeviationList deviations={deviations} />)
    expect(screen.queryByRole("button", { name: "Retirar" })).not.toBeInTheDocument()
    unmount()
    render(<PdtpDeviationList deviations={deviations} canWithdraw />)
    expect(screen.getByRole("button", { name: "Retirar" })).toBeInTheDocument()
  })

  it("de varios desvíos, ofrece retirar sólo los que declaró esta persona", () => {
    render(<PdtpDeviationList canWithdraw withdrawableIds={new Set(["dev-2"])} deviations={[...deviations, { ...deviations[0]!, id: "dev-2", reason: "Sin personal esa semana." }]} />)
    const button = screen.getByRole("button", { name: "Retirar" })
    expect(button.closest("li")).toHaveTextContent("Sin personal esa semana.")
  })

  it("el retiro exige su propio motivo y viaja con el id del desvío", async () => {
    render(<PdtpDeviationList deviations={deviations} canWithdraw />)
    fireEvent.click(screen.getByRole("button", { name: "Retirar" }))

    fireEvent.change(await screen.findByLabelText("Motivo del retiro"), {
      target: { value: "La faena confirmó que la actividad sí se ejecutó esa semana." },
    })
    fireEvent.click(screen.getByRole("button", { name: /Retirar desvío/ }))

    await waitFor(() => expect(withdrawPdtpDeviationAction).toHaveBeenCalledTimes(1))
    const sent = withdrawPdtpDeviationAction.mock.calls[0]![0]
    expect(sent.get("deviationId")).toBe("dev-1")
    expect(sent.get("reason")).toBe("La faena confirmó que la actividad sí se ejecutó esa semana.")
  })

  it("si el servidor rechaza el retiro, el motivo sigue escrito (F133)", async () => {
    withdrawPdtpDeviationAction.mockResolvedValueOnce({ ok: false, message: "El mes está cerrado para esta faena." } as never)
    render(<PdtpDeviationList deviations={deviations} canWithdraw />)
    fireEvent.click(screen.getByRole("button", { name: "Retirar" }))
    const reason = "La faena confirmó que la actividad sí se ejecutó esa semana."
    fireEvent.change(await screen.findByLabelText("Motivo del retiro"), { target: { value: reason } })
    fireEvent.click(screen.getByRole("button", { name: /Retirar desvío/ }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/está cerrado/)
    expect(screen.getByLabelText("Motivo del retiro")).toHaveValue(reason)
  })

  // PREV-C07: un "No aplica" en revisión todavía no cambia el cálculo; la
  // lista tiene que decirlo para que no se lea como ya aplicado.
  it("marca el 'No aplica' pendiente como 'En revisión' y lo deja retirar", () => {
    render(<PdtpDeviationList deviations={[{ ...deviations[0]!, id: "dev-na", kind: "not_applicable", status: "pending_review" }]} canWithdraw />)
    expect(screen.getByText("En revisión")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retirar" })).toBeInTheDocument()
  })

  it("muestra lo pedido sobre una fecha, y sólo quien lo pidió puede retirarlo", async () => {
    const own = { requestId: "req-1", scheduledFor: "2026-04-10", outcome: "cancelled" as const, status: "pending_review" as const, reason: "Quedó duplicada.", isOwn: true }
    render(<PdtpDeviationList deviations={[]} canWithdraw occurrences={[
      own,
      { ...own, requestId: "req-2", scheduledFor: "2026-05-11", isOwn: false },
      { ...own, requestId: "req-3", scheduledFor: "2026-06-10", outcome: "not_applicable", status: "approved" },
    ]} />)
    expect(screen.getAllByText("Cancelación")).toHaveLength(2)
    expect(screen.getAllByText("En revisión")).toHaveLength(2)
    expect(screen.getByText("10-06-2026")).toBeInTheDocument()
    expect(screen.getAllByRole("button")).toHaveLength(1)

    fireEvent.click(screen.getByRole("button", { name: "Retirar la solicitud del 10-04-2026" }))
    fireEvent.click(await screen.findByRole("button", { name: "Retirar solicitud" }))
    await waitFor(() => expect(withdrawOutcomeAction).toHaveBeenCalledTimes(1))
    expect(withdrawOutcomeAction.mock.calls[0]![0].get("requestId")).toBe("req-1")
  })

  it("sin desvíos no dibuja nada", () => {
    const { container } = render(<PdtpDeviationList deviations={[]} canWithdraw />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("PdtpDeviationForm — destino y errores", () => {
  const openReprogram = (overrides: Partial<React.ComponentProps<typeof PdtpDeviationForm>>) => {
    renderForm(overrides)
    openDialog()
    fireEvent.click(screen.getByLabelText("Reprogramada"))
  }
  const target = () => [screen.getByRole("combobox", { name: "Mes de destino" }).textContent, screen.getByRole("combobox", { name: "Semana de destino" }).textContent]

  it("desde la semana 4 propone la semana 1 del mes siguiente", () => {
    openReprogram({ defaultMonth: 3, defaultWeek: 4 })
    expect(target()).toEqual(["Abr", "1"])
  })

  it("desde la última semana del año propone la anterior", () => {
    openReprogram({ defaultMonth: 12, defaultWeek: 4 })
    expect(target()).toEqual(["Dic", "3"])
  })

  it("muestra bajo cada campo el error del servidor", async () => {
    recordPdtpDeviationAction.mockResolvedValueOnce({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { targetMonth: ["El destino no puede ser el origen"], reason: ["Motivo muy corto"] } } as never)
    openReprogram({})
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo" }), { target: { value: "Motivo de prueba suficiente" } })
    fireEvent.click(screen.getByRole("button", { name: "Registrar desvío" }))
    expect(await screen.findByText("El destino no puede ser el origen")).toBeInTheDocument()
    expect(screen.getByText("Motivo muy corto")).toBeInTheDocument()
  })

  it("«Cancelar» cierra sin declarar", () => {
    openReprogram({})
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(recordPdtpDeviationAction).not.toHaveBeenCalled()
  })
})
