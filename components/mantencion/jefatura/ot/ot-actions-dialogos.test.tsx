// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { OtTransition } from "@/lib/mantencion/work-order-states"
import { props, chooseFromMenu, HOURS_READINGS, type Props, openMenu, menuState, slowMenuExit } from "./__tests__/ot-actions-support"

// jsdom no implementa `scrollIntoView`, que Radix Select llama al abrir la lista.
Element.prototype.scrollIntoView = function scrollIntoView() {}

const refresh = vi.fn()

const actions = {
  assignWorkOrderAction: vi.fn(),
  unassignWorkOrderAction: vi.fn(),
  startWorkOrderAction: vi.fn(),
  updateWorkOrderEntryAction: vi.fn(),
  changeWorkOrderEstimateAction: vi.fn(),
  markWorkOrderItemsAction: vi.fn(),
  finishWorkOrderAction: vi.fn(),
  receiveWorkOrderAction: vi.fn(),
  conformWorkOrderAction: vi.fn(),
  rejectWorkOrderAction: vi.fn(),
  voidWorkOrderAction: vi.fn(),
  reopenWorkOrderAction: vi.fn(),
  reclassifyWorkOrderAction: vi.fn(),
  editWorkOrderAction: vi.fn(),
  registerWorkOrderRecordAction: vi.fn(),
}

const toastSuccess = vi.fn()

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))

vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => actions)

vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn() } }))

const { OtActions } = await import("./ot-actions")

const { otDetail } = await import("./__tests__/ot-fixtures")

describe("OtActions: diálogos y envío con expectedVersion", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("asignar: elige mecánico de cualquier faena (muestra sus faenas) y envía workOrderId + expectedVersion", async () => {
    actions.assignWorkOrderAction.mockResolvedValue({ ok: true, message: "Mecánico asignado", data: { version: 5, status: "asignada" } })
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign"] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }))
    const dialog = within(await screen.findByRole("dialog"))
    // Radios con la persona y sus faenas (crítica 2026-12-01, P1): ya no es un desplegable.
    expect(dialog.getByRole("group", { name: "Mecánico" })).toBeTruthy()
    fireEvent.click(dialog.getByRole("radio", { name: /Marta Lillo.*Santa Fe, Mininco/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar" }))
    await waitFor(() => expect(actions.assignWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 4, assignedToUserId: "u-2" }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("Mecánico asignado")
  })

  it("el conflicto de versión queda dentro del diálogo, que sigue abierto, y la página se refresca", async () => {
    actions.rejectWorkOrderAction.mockResolvedValue({ ok: false, message: "La OT cambió en otra sesión. Recarga e inténtalo de nuevo." })
    render(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"] })} />)
    chooseFromMenu("Rechazar")
    const dialog = within(await screen.findByRole("dialog"))
    const submit = dialog.getByRole("button", { name: "Rechazar" })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /¿Qué hay que corregir\?/ }), { target: { value: "Sigue la fuga de aceite" } })
    fireEvent.click(submit)
    // UI-OT-2: el aviso dice que hay que cerrar y volver a abrir, no que se recargue sola la página.
    expect((await dialog.findByRole("alert")).textContent).toContain("La orden cambió mientras la tenías abierta")
    expect(actions.rejectWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 4, reason: "Sigue la fuga de aceite" })
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(refresh).toHaveBeenCalled()
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it("rechazar exige un motivo de al menos 10 caracteres", async () => {
    render(<OtActions {...props({ status: "recepcionada", allowedTransitions: ["conform", "reject_conformity"] })} />)
    chooseFromMenu("Rechazar")
    const dialog = within(await screen.findByRole("dialog"))
    const submit = dialog.getByRole("button", { name: "Rechazar" }) as HTMLButtonElement
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "corto" } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "No coincide con lo pedido" } })
    expect(submit.disabled).toBe(false)
  })

  it("dar conformidad pide fecha, hora y «Recibió» (por defecto, quien actúa) y envía la hora como instante UTC", async () => {
    actions.conformWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 8, status: "cerrada" } })
    render(<OtActions {...props({ status: "recepcionada", allowedTransitions: ["conform"] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Dar conformidad" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect((dialog.getByRole("textbox", { name: /Recibió/ }) as HTMLInputElement).value).toBe("Ana Pérez")
    fireEvent.click(dialog.getByRole("button", { name: "Dar conformidad" }))
    await waitFor(() => expect(actions.conformWorkOrderAction).toHaveBeenCalled())
    const input = actions.conformWorkOrderAction.mock.calls[0]![0]
    expect(input).toMatchObject({ workOrderId: "ot-1", expectedVersion: 4, faenaReceiverName: "Ana Pérez" })
    expect(input.faenaReceivedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it("dar conformidad con faltantes (F36): los lista con quién los resuelve, no deja confirmar y no llama a la acción", async () => {
    render(<OtActions {...props({
      status: "recepcionada", allowedTransitions: ["conform"],
      closureBlockers: [
        { text: "Falta el diagnóstico de la falla.", owner: "el mecánico Javier Roa" },
        { text: "Tiene 1 línea de nota de pedido sin recibir: NP-2026-0003 «Filtro», sin resolver.", owner: "la jefatura de mantención" },
      ],
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Dar conformidad" }))
    const dialog = within(await screen.findByRole("dialog"))
    const alert = dialog.getByRole("alert")
    expect(alert.textContent).toContain("Todavía no se puede cerrar esta orden")
    expect(alert.textContent).toContain("Falta el diagnóstico de la falla. Lo resuelve el mecánico Javier Roa.")
    expect(alert.textContent).toContain("NP-2026-0003 «Filtro», sin resolver. Lo resuelve la jefatura de mantención.")
    const submit = dialog.getByRole("button", { name: "Dar conformidad" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.click(submit)
    fireEvent.submit(submit.closest("form")!)
    expect(actions.conformWorkOrderAction).not.toHaveBeenCalled()
    // Lo que falta lo trajo el servidor al cargar la ficha: «Actualizar» la vuelve a leer, sin cerrar el cuadro.
    fireEvent.click(dialog.getByRole("button", { name: "Actualizar" }))
    expect(refresh).toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("el aviso de faltantes es sólo de la conformidad: «Recibir equipo» no lo lleva", async () => {
    render(<OtActions {...props({
      status: "trabajo_terminado", allowedTransitions: ["receive"],
      closureBlockers: [{ text: "Falta el trabajo realizado.", owner: "el mecánico Javier Roa" }],
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Recibir equipo" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.queryByText(/Todavía no se puede cerrar/)).toBeNull()
  })

  it("registrar ingreso: sólo pide la lectura de la unidad del equipo, la última conocida y la fecha estimada", async () => {
    actions.startWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
    render(<OtActions {...props({ status: "asignada", entry: null, allowedTransitions: ["start"], entryReadings: HOURS_READINGS, unit: "h" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar ingreso" }))
    const dialog = within(await screen.findByRole("dialog"))
    // Un equipo en horas: sólo el horómetro (antes pedía también el kilómetro y lo descartaba en silencio).
    expect(dialog.getByRole("textbox", { name: /Horómetro al ingresar/ })).toBeTruthy()
    expect(dialog.queryByRole("textbox", { name: /Odómetro|Kilómetro/ })).toBeNull()
    expect(dialog.getByText("Última lectura registrada: 7.501 h · 10-11-2026")).toBeTruthy()
    const submit = dialog.getByRole("button", { name: "Registrar ingreso" }) as HTMLButtonElement
    // Falta la fecha estimada (el único dato que sigue desactivando el botón).
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /Horómetro al ingresar/ }), { target: { value: "7600" } })
    expect(submit.disabled).toBe(true)
    cleanup()

    render(<OtActions {...props({ status: "asignada", entry: null, allowedTransitions: ["start"], unit: "km" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar ingreso" }))
    const km = within(await screen.findByRole("dialog"))
    expect(km.getByRole("textbox", { name: /Odómetro al ingresar/ })).toBeTruthy()
    expect(km.queryByRole("textbox", { name: /Horómetro/ })).toBeNull()
    // Sin lecturas cargadas no inventa una «última lectura».
    expect(km.queryByText(/Última lectura/)).toBeNull()
  })

  it("UI-APP-1: teclear «4», «0», «3», «1», «2» en el horómetro da «40.312», sin «Lectura inválida»", async () => {
    render(<OtActions {...props({ status: "asignada", entry: null, allowedTransitions: ["start"], entryReadings: HOURS_READINGS, unit: "h" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar ingreso" }))
    const dialog = within(await screen.findByRole("dialog"))
    const field = dialog.getByRole("textbox", { name: /Horómetro al ingresar/ }) as HTMLInputElement
    // El navegador entrega lo que el campo ya mostraba más la tecla.
    for (const digit of ["4", "0", "3", "1", "2"]) fireEvent.change(field, { target: { value: field.value + digit } })
    expect(field.value).toBe("40.312")
    expect(dialog.queryByText(/Lectura inválida/)).toBeNull()
  })

  describe("corregir el ingreso: la lectura se lee y se valida como en la app", () => {
    const ENTRY_H = { ...otDetail().entry!, odometer: null, hourmeter: 7_600, entryAt: "2026-11-12T13:00:00.000Z", estimatedDeliveryDate: "2026-11-20" }

    async function openCorrection(overrides: Partial<Props> = {}) {
      actions.updateWorkOrderEntryAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
      render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true, unit: "h", entry: ENTRY_H, entryReadings: HOURS_READINGS, ...overrides })} />)
      openMenu()
      fireEvent.click(screen.getByRole("menuitem", { name: "Corregir ingreso" }))
      const dialog = within(await screen.findByRole("dialog"))
      return { dialog, field: dialog.getByRole("textbox", { name: /Horómetro al ingresar/ }) as HTMLInputElement, save: dialog.getByRole("button", { name: "Guardar corrección" }) as HTMLButtonElement }
    }

    it("precarga lo guardado con el separador de miles", async () => {
      const { field } = await openCorrection()
      expect(field.value).toBe("7.600")
    })

    it("«8.100» son 8100 horas (no 8,1): el salto sobre la última lectura se confirma antes de enviar", async () => {
      const { dialog, field, save } = await openCorrection()
      fireEvent.change(field, { target: { value: "8.100" } })
      expect(field.value).toBe("8.100")
      fireEvent.click(save)
      // Son 599 h más que la última (7.501 h): se pregunta, no se envía.
      expect((await dialog.findByRole("alert")).textContent).toContain("Son 599 h más que la última vez. ¿Está bien?")
      expect(actions.updateWorkOrderEntryAction).not.toHaveBeenCalled()
      fireEvent.click(dialog.getByRole("button", { name: "Sí, está bien" }))
      await waitFor(() => expect(actions.updateWorkOrderEntryAction).toHaveBeenCalled())
      expect(actions.updateWorkOrderEntryAction.mock.calls[0]![0].entry).toMatchObject({ hourmeter: 8100, odometer: null })
    })

    it("«Corregir la lectura» devuelve el foco al campo sin enviar nada", async () => {
      const { dialog, field, save } = await openCorrection()
      fireEvent.change(field, { target: { value: "8.100" } })
      fireEvent.click(save)
      fireEvent.click(await dialog.findByRole("button", { name: "Corregir la lectura" }))
      expect(document.activeElement).toBe(field)
      expect(actions.updateWorkOrderEntryAction).not.toHaveBeenCalled()
    })

    it("una lectura menor que la última dice cuál es y de qué fecha, y no se envía; el botón sigue activo", async () => {
      const { dialog, field, save } = await openCorrection()
      fireEvent.change(field, { target: { value: "7.000" } })
      expect(save.disabled).toBe(false)
      fireEvent.click(save)
      expect((await dialog.findByRole("alert")).textContent).toBe("Es menor que la lectura de 7.501 h del 10-11-2026 (MC-STF-0003). Revisa el número o la fecha.")
      expect(actions.updateWorkOrderEntryAction).not.toHaveBeenCalled()
      expect(screen.getByRole("dialog")).toBeTruthy()
      // Corregida, se envía sin avisos.
      fireEvent.change(field, { target: { value: "7.520" } })
      expect(dialog.queryByRole("alert")).toBeNull()
      fireEvent.click(save)
      await waitFor(() => expect(actions.updateWorkOrderEntryAction).toHaveBeenCalled())
      expect(actions.updateWorkOrderEntryAction.mock.calls[0]![0].entry).toMatchObject({ hourmeter: 7520 })
    })

    it("sin número (texto que no se entiende) dice qué falta junto al campo, en vez de dejar el botón apagado", async () => {
      const { dialog, field, save } = await openCorrection()
      fireEvent.change(field, { target: { value: "abc" } })
      expect(field.value).toBe("")
      expect(save.disabled).toBe(false)
      fireEvent.click(save)
      expect((await dialog.findByRole("alert")).textContent).toBe("Ingresa la lectura del horómetro.")
      expect(field.getAttribute("aria-invalid")).toBe("true")
      expect(actions.updateWorkOrderEntryAction).not.toHaveBeenCalled()
    })

    it("un valor sobre el tope de la columna lo dice; «1.234.567» ya no deja el botón apagado sin mensaje", async () => {
      const { dialog, field, save } = await openCorrection()
      fireEvent.change(field, { target: { value: "123.456.789" } })
      fireEvent.click(save)
      expect((await dialog.findByRole("alert")).textContent).toBe("La lectura no puede pasar de 99.999.999.")
      fireEvent.change(field, { target: { value: "1.234.567" } })
      expect(field.value).toBe("1.234.567")
      expect(save.disabled).toBe(false)
      fireEvent.click(save)
      expect((await dialog.findByRole("alert")).textContent).toContain("más que la última vez")
    })

    it("no avisa mientras se tipea (los pasos hacia «8100» están bajo la última lectura): sí al salir del campo", async () => {
      const { dialog, field } = await openCorrection()
      fireEvent.change(field, { target: { value: "8" } })
      expect(dialog.queryByRole("alert")).toBeNull()
      fireEvent.blur(field)
      expect((await dialog.findByRole("alert")).textContent).toContain("Es menor que la lectura de 7.501 h")
    })

    it("la lectura se compara con la fecha de ingreso: una posterior a lo registrado después también se rechaza", async () => {
      const readings = { readings: [{ value: 7501, date: "2026-11-10", source: "MC-STF-0003" }, { value: 7650, date: "2026-11-14", source: "MC-STF-0004" }], initial: null }
      const { dialog, field, save } = await openCorrection({ entryReadings: readings })
      fireEvent.change(field, { target: { value: "7.700" } })
      fireEvent.click(save)
      expect((await dialog.findByRole("alert")).textContent).toBe("Es mayor que la lectura de 7.650 h registrada después, el 14-11-2026 (MC-STF-0004). Revisa el número o la fecha.")
    })

    it("sin las lecturas del equipo igual lee bien el número y lo envía, sin compararlo", async () => {
      const { dialog, field, save } = await openCorrection({ entryReadings: null })
      expect(dialog.queryByText(/Última lectura/)).toBeNull()
      fireEvent.change(field, { target: { value: "8.100" } })
      fireEvent.click(save)
      await waitFor(() => expect(actions.updateWorkOrderEntryAction).toHaveBeenCalled())
      expect(actions.updateWorkOrderEntryAction.mock.calls[0]![0].entry).toMatchObject({ hourmeter: 8100 })
      expect(dialog.queryByRole("alert")).toBeNull()
    })

    it("un equipo en kilómetros envía el odómetro y deja el horómetro en null", async () => {
      actions.updateWorkOrderEntryAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
      render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true, unit: "km" })} />)
      openMenu()
      fireEvent.click(screen.getByRole("menuitem", { name: "Corregir ingreso" }))
      const dialog = within(await screen.findByRole("dialog"))
      const field = dialog.getByRole("textbox", { name: /Odómetro al ingresar/ }) as HTMLInputElement
      expect(field.value).toBe("120.500")
      fireEvent.change(field, { target: { value: "120.600" } })
      fireEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }))
      await waitFor(() => expect(actions.updateWorkOrderEntryAction).toHaveBeenCalled())
      expect(actions.updateWorkOrderEntryAction.mock.calls[0]![0].entry).toMatchObject({ odometer: 120600, hourmeter: null })
    })
  })

  it("anular usa ConfirmDialog con motivo y envía el motivo escrito", async () => {
    actions.voidWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "anulada" } })
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"] })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Anular" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Se pidió para el equipo equivocado" } })
    fireEvent.click(dialog.getByRole("button", { name: "Anular orden" }))
    await waitFor(() => expect(actions.voidWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 4, reason: "Se pidió para el equipo equivocado" }))
  })

  it("desasignar es rutina: sin confirmación", async () => {
    actions.unassignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "solicitada" } })
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign"] as OtTransition[] })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Desasignar" }))
    await waitFor(() => expect(actions.unassignWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 4 }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("«Más acciones» se vuelve a abrir mientras el menú termina su salida tras desasignar", async () => {
    const spy = slowMenuExit()
    try {
      actions.unassignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "solicitada" } })
      render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign"] as OtTransition[] })} />)
      openMenu()
      // Radix empieza a escuchar los clics fuera del menú en el siguiente turno, como en el uso real.
      await new Promise((resolve) => setTimeout(resolve, 0))
      fireEvent.click(screen.getByRole("menuitem", { name: "Desasignar" }))
      await waitFor(() => expect(actions.unassignWorkOrderAction).toHaveBeenCalled())
      // Mientras la acción está en curso el disparador queda deshabilitado (`loading`); al terminar vuelve a estar disponible.
      await waitFor(() => expect(screen.getByRole("button", { name: /^Más acciones/ }).hasAttribute("disabled")).toBe(false))
      expect(menuState()).toBe("closed")

      const trigger = screen.getByRole("button", { name: /^Más acciones/ })
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      expect(menuState()).toBe("open")
    } finally {
      spy.mockRestore()
    }
  })

  it("marcar ítems: sólo envía lo que cambió y agrega ítems de taller", async () => {
    actions.markWorkOrderItemsAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
    render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true })} />)
    chooseFromMenu("Revisar trabajos realizados")
    const dialog = within(await screen.findByRole("dialog"))
    const submit = dialog.getByRole("button", { name: "Guardar marcas" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    // «Rectificar discos» (i2) estaba pendiente: se marca Sí.
    const group = dialog.getByRole("group", { name: /Rectificar discos/ })
    fireEvent.click(within(group).getByRole("button", { name: "Sí" }))
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)
    await waitFor(() => expect(actions.markWorkOrderItemsAction).toHaveBeenCalledWith({
      workOrderId: "ot-1", expectedVersion: 4, marks: [{ itemId: "i2", done: "si", note: null }], added: [],
    }))
  })
})
