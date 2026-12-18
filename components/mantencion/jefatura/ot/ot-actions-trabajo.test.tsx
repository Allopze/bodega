// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { props, visibleButtons, openMenu, pdfLink, chooseFromMenu } from "./__tests__/ot-actions-support"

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

const { otDetail, otRecordForm } = await import("./__tests__/ot-fixtures")

describe("OtActions: terminar con trabajo realizado y horas hombre", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  // La salida exige los ítems marcados (UI-OT-24): estos casos parten con todos marcados, como una OT lista para terminar.
  const markedItems = () => otDetail().items.map((item) => ({ ...item, done: item.done ?? ("si" as const) }))

  async function openFinish() {
    render(<OtActions {...props({ items: markedItems(), allowedTransitions: ["finish"], canEditExecution: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    return within(await screen.findByRole("dialog"))
  }

  it("envía el trabajo realizado y las horas (coma decimal) junto con la salida", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "trabajo_terminado" } })
    const dialog = await openFinish()
    fireEvent.change(dialog.getByRole("textbox", { name: /Resumen para la orden/ }), { target: { value: "  Cambio de manguera  " } })
    fireEvent.change(dialog.getByRole("textbox", { name: /Horas hombre/ }), { target: { value: "6.5" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({
      workOrderId: "ot-1", expectedVersion: 4, workPerformed: "Cambio de manguera", laborHours: 6.5,
    })))
  })

  it("precarga el trabajo realizado y las horas ya guardados (tras un rechazo o una reapertura) en vez de pisarlos en silencio", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 6, status: "trabajo_terminado" } })
    render(<OtActions {...props({
      items: markedItems(), allowedTransitions: ["finish"], canEditExecution: true,
      request: { ...props().request, workPerformed: "Se cambió la manguera", laborHours: 8 },
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect((dialog.getByRole("textbox", { name: /Resumen para la orden/ }) as HTMLTextAreaElement).value).toBe("Se cambió la manguera")
    expect((dialog.getByRole("textbox", { name: /Horas hombre/ }) as HTMLInputElement).value).toBe("8")
    // Sin tocarlos, reenvía lo guardado.
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ workPerformed: "Se cambió la manguera", laborHours: 8 })))
  })

  it("SIM-OT-5: sin salida anterior, precarga el resumen y las horas de los registros vigentes; son editables y viajan como se editan", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "trabajo_terminado" } })
    render(<OtActions {...props({
      items: markedItems(), allowedTransitions: ["finish"], canEditExecution: true,
      exitSuggestion: { workPerformed: "Cambio de manguera\nLimpieza del radiador", laborHours: 5.5 },
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    const dialog = within(await screen.findByRole("dialog"))
    const work = dialog.getByRole("textbox", { name: /Resumen para la orden/ }) as HTMLTextAreaElement
    const hours = dialog.getByRole("textbox", { name: "Horas hombre (suma de los registros)" }) as HTMLInputElement
    expect(work.value).toBe("Cambio de manguera\nLimpieza del radiador")
    expect(hours.value).toBe("5.5")
    // Rótulos nuevos (sin «(opcional)») y la ayuda que dice de dónde viene.
    expect(dialog.queryByText(/Trabajo realizado \(opcional\)/)).toBeNull()
    expect(dialog.queryByText(/Horas hombre \(opcional\)/)).toBeNull()
    expect(dialog.getAllByText("Viene de los registros de la orden; corrige si cambió.")).toHaveLength(2)
    // Aceptado tal cual, viaja lo precargado.
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({
      workPerformed: "Cambio de manguera\nLimpieza del radiador", laborHours: 5.5,
    })))
  })

  it("SIM-OT-5: lo precargado de los registros se puede corregir antes de enviar", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "trabajo_terminado" } })
    render(<OtActions {...props({
      items: markedItems(), allowedTransitions: ["finish"], canEditExecution: true,
      exitSuggestion: { workPerformed: "Cambio de manguera", laborHours: 5.5 },
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.change(dialog.getByRole("textbox", { name: /Resumen para la orden/ }), { target: { value: "Cambio de manguera y abrazaderas" } })
    fireEvent.change(dialog.getByRole("textbox", { name: /Horas hombre/ }), { target: { value: "6" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({
      workPerformed: "Cambio de manguera y abrazaderas", laborHours: 6,
    })))
  })

  it("SIM-OT-5: si ya hay una salida guardada, manda lo guardado y no lo de los registros", async () => {
    render(<OtActions {...props({
      items: markedItems(), allowedTransitions: ["finish"], canEditExecution: true,
      request: { ...props().request, workPerformed: "Se cambió la manguera", laborHours: 8 },
      exitSuggestion: { workPerformed: "Otro texto de los registros", laborHours: 2 },
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect((dialog.getByRole("textbox", { name: /Resumen para la orden/ }) as HTMLTextAreaElement).value).toBe("Se cambió la manguera")
    expect((dialog.getByRole("textbox", { name: /Horas hombre/ }) as HTMLInputElement).value).toBe("8")
    expect(dialog.getByText("Ya había datos de una salida anterior: revísalos y corrige lo que cambió.")).toBeTruthy()
    expect(dialog.queryByText("Viene de los registros de la orden; corrige si cambió.")).toBeNull()
  })

  it("los dos campos son opcionales: vacíos viajan como null", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "trabajo_terminado" } })
    const dialog = await openFinish()
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ workPerformed: null, laborHours: null })))
  })

  it("horas negativas, sobre el tope o con tres decimales no se envían", async () => {
    const dialog = await openFinish()
    const hours = dialog.getByRole("textbox", { name: /Horas hombre/ })
    fireEvent.change(hours, { target: { value: "-2" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    expect(await dialog.findByText(/Indica las horas como número/)).toBeTruthy()
    fireEvent.change(hours, { target: { value: "10.001" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    expect(await dialog.findByText(/horas entre 0 y 10\.000/)).toBeTruthy()
    fireEvent.change(hours, { target: { value: "2,555" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    expect(await dialog.findByText(/como máximo dos decimales/)).toBeTruthy()
    expect(actions.finishWorkOrderAction).not.toHaveBeenCalled()
  })

  it("OT-8: «1.250» son 1250 horas, no 1,25: el punto de miles no se lee como decimal", async () => {
    actions.finishWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "trabajo_terminado" } })
    const dialog = await openFinish()
    fireEvent.change(dialog.getByRole("textbox", { name: /Horas hombre/ }), { target: { value: "1.250" } })
    fireEvent.click(dialog.getByRole("button", { name: "Registrar salida" }))
    await waitFor(() => expect(actions.finishWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ laborHours: 1250 })))
  })
})

describe("OtActions: registrar el trabajo de la OT desde el PC", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  const variantOf = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}$`) }).className

  it("sin el registro que exige la salida, «Registrar trabajo» es la acción de la etapa y la salida queda secundaria", async () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true, needsLinkedRecord: true, recordForm: otRecordForm() })} />)
    // «Revisar trabajos realizados» va a la vista en taller (SIM-OT-13); «Cambiar entrega estimada» y «Corregir ingreso» siguen en el menú.
    expect(visibleButtons()).toEqual(["Registrar trabajo", "Registrar salida", "Revisar trabajos realizados"])
    expect(openMenu()).not.toContain("Revisar trabajos realizados")
    expect(variantOf("Registrar trabajo")).not.toEqual(variantOf("Registrar salida"))
    expect(openMenu()).not.toContain("Registrar otra correctiva")
    // OT sólo de reparación: abre la correctiva directo.
    fireEvent.click(screen.getByRole("button", { name: "Registrar trabajo" }))
    const sheet = within(await screen.findByRole("dialog"))
    expect(sheet.getByText("Registrar correctiva · OT-BIO-0001")).toBeTruthy()
    expect(sheet.getByText("Paso 1 de 4 · Lectura y fecha")).toBeTruthy()
  })

  it("una OT de reparación y mantención pregunta qué registrar; sin pauta, la preventiva queda deshabilitada", async () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], maintenance: true, needsLinkedRecord: true, recordForm: otRecordForm({ schedule: null }) })} />)
    fireEvent.pointerDown(screen.getByRole("button", { name: "Registrar trabajo" }), { button: 0, ctrlKey: false })
    expect(screen.getByRole("menuitem", { name: "Correctiva" }).getAttribute("aria-disabled")).toBeNull()
    expect(screen.getByRole("menuitem", { name: "Preventiva · el equipo no tiene pauta" }).getAttribute("aria-disabled")).toBe("true")
  })

  it("con pauta, elegir «Preventiva» abre el registro de la preventiva", async () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], maintenance: true, needsLinkedRecord: true, recordForm: otRecordForm() })} />)
    fireEvent.pointerDown(screen.getByRole("button", { name: "Registrar trabajo" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitem", { name: "Preventiva" }))
    expect(within(await screen.findByRole("dialog")).getByText("Registrar preventiva · OT-BIO-0001")).toBeTruthy()
  })

  it("con el registro ya hecho, la salida vuelve a ser la acción principal y «Registrar otra…» pasa al menú", () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], maintenance: true, needsLinkedRecord: false, recordForm: otRecordForm() })} />)
    expect(visibleButtons()).toEqual(["Registrar salida"])
    expect(openMenu()).toEqual(["Registrar otra correctiva", "Registrar otra preventiva"])
    expect(pdfLink()).toBeTruthy()
  })

  it("sin el formulario (no puede registrar) o fuera de taller, no se ofrece registrar", () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], needsLinkedRecord: true, recordForm: null })} />)
    expect(visibleButtons()).toEqual(["Registrar salida"])
    cleanup()
    render(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: [], needsLinkedRecord: true, recordForm: otRecordForm() })} />)
    expect(visibleButtons()).toEqual([])
    expect(openMenu()).toEqual([])
    expect(pdfLink()).toBeTruthy()
  })
})

describe("OtActions: cambios de la revisión de UI (2026-11-29)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("UI-OT-2: el diálogo reenvía con la versión con que se abrió, aunque la página ya traiga otra", async () => {
    actions.rejectWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
    const { rerender } = render(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Sigue la fuga de aceite" } })
    // Otra sesión guardó y la página se refrescó: la versión nueva llega como prop, pero el diálogo sigue con la suya.
    rerender(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"], version: 5 })} />)
    fireEvent.click(dialog.getByRole("button", { name: "Rechazar" }))
    await waitFor(() => expect(actions.rejectWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 4, reason: "Sigue la fuga de aceite" }))
  })

  it("UI-OT-24: con ítems sin marcar, la salida dice qué falta antes de enviar y no se puede registrar", async () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar salida" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("Antes de terminar: marca el ítem pendiente (en «Más acciones» › «Revisar trabajos realizados»).")).toBeTruthy()
    expect((dialog.getByRole("button", { name: "Registrar salida" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("UI-TRV-17: Esc en «Rechazar» devuelve el foco al botón «Rechazar» de la cabecera, no al cuerpo de la página", async () => {
    render(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"] })} />)
    const trigger = screen.getByRole("button", { name: "Rechazar" })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole("dialog")
    // El campo de motivo recibe el foco al abrir (sin `autoFocus`, que el retorno de foco no alcanzaba).
    expect(document.activeElement?.tagName).toBe("TEXTAREA")
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})

describe("OtActions: foco al quitar la última línea agregada (UI-OT-23)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("en «Revisar trabajos realizados», quitar la última línea agregada deja el foco en «Agregar ítem de taller»", async () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"], canEditExecution: true })} />)
    chooseFromMenu("Revisar trabajos realizados")
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("button", { name: "Agregar ítem de taller" }))
    fireEvent.click(dialog.getByRole("button", { name: "Quitar" }))
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Agregar ítem de taller" })))
  })
})
