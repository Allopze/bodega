// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { props, openMenu, chooseFromMenu } from "./__tests__/ot-actions-support"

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

describe("OtActions: «Editar orden» y «Corregir tipo de acción» (una sola puerta)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("«Editar orden» sólo con canEditRequest; «Corregir tipo de acción» sólo con canReclassify y nunca las dos", () => {
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["assign", "unassign", "start", "void"], canEditRequest: true })} />)
    expect(openMenu()).toEqual(["Reasignar", "Desasignar", "Editar orden", "Anular"])
    cleanup()
    render(<OtActions {...props({ allowedTransitions: ["finish"], canReclassify: true })} />)
    // Único ítem: botón secundario, sin menú (SIM-OT-13).
    expect(screen.queryByRole("button", { name: /^Más acciones/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Corregir tipo de acción" })).toBeTruthy()
    cleanup()
    // Aunque ambas banderas llegaran en true, el menú ofrece una sola puerta.
    render(<OtActions {...props({ status: "solicitada", allowedTransitions: [], canEditRequest: true, canReclassify: true })} />)
    expect(screen.getByRole("button", { name: "Editar orden" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Corregir tipo de acción" })).toBeNull()
    cleanup()
    // Sin permiso (ninguna bandera): ninguna de las dos. Sólo queda «Reabrir», que no es de esta puerta.
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: ["reopen"] })} />)
    expect(screen.getByRole("button", { name: "Reabrir" })).toBeTruthy()
  })

  it("«Editar orden» abre el formulario precargado con lo guardado y envía expectedVersion", async () => {
    actions.editWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "asignada" } })
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["assign"], canEditRequest: true })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar orden" }))
    const sheet = within(await screen.findByRole("dialog"))
    expect(sheet.getByText("Editar la orden OT-BIO-0001")).toBeTruthy()
    expect(sheet.getByText(/a ella se carga el costo de la orden\./)).toBeTruthy()
    expect(sheet.queryByText(/costos/)).toBeNull()
    expect((sheet.getByRole("textbox", { name: /Solicitante/ }) as HTMLInputElement).value).toBe("Ana Pérez")
    expect((sheet.getByRole("textbox", { name: /^Reparación/ }) as HTMLTextAreaElement).value).toBe("Pierde aceite por el cárter")
    expect((sheet.getByRole("textbox", { name: "Observaciones" }) as HTMLTextAreaElement).value).toBe("Equipo crítico")
    expect(sheet.getByRole("button", { name: "Reparación" }).getAttribute("aria-pressed")).toBe("true")
    expect((sheet.getByRole("checkbox", { name: "Mecánica" }) as HTMLInputElement).checked).toBe(true)
    expect((sheet.getByRole("textbox", { name: "Trabajos anexos (reparación), línea 1" }) as HTMLInputElement).value).toBe("Cambiar pastillas de freno")
    expect(sheet.getByRole("button", { name: /Fecha de la orden/ }).textContent).toContain("30-10-2026")
    fireEvent.change(sheet.getByRole("textbox", { name: "Observaciones" }), { target: { value: "Urgente" } })
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.editWorkOrderAction).toHaveBeenCalled())
    expect(actions.editWorkOrderAction.mock.calls[0]![0]).toEqual({
      workOrderId: "ot-1", expectedVersion: 4, repair: true, maintenance: false, requestDate: "2026-10-30", requesterName: "Ana Pérez",
      repairDescription: "Pierde aceite por el cárter", observations: "Urgente", annexItems: ["Cambiar pastillas de freno"], maintenanceItems: [],
      actionType: "correctiva", specialties: ["mecanica"], executionWorksiteId: null,
      affectedSystems: [], canKeepWorking: null,
    })
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("Orden actualizada")
  })

  it("editar: el conflicto «cambió en otra sesión» y los errores se ven en el formulario, que sigue abierto", async () => {
    actions.editWorkOrderAction.mockResolvedValue({ ok: false, message: "La OT cambió en otra sesión. Recarga antes de continuar." })
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["assign"], canEditRequest: true })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar orden" }))
    const sheet = within(await screen.findByRole("dialog"))
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    expect((await sheet.findByRole("alert")).textContent).toContain("La OT cambió en otra sesión")
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(refresh).toHaveBeenCalled()
  })

  it("editar: un error de un campo oculto (ítems de un tipo desmarcado) se muestra como mensaje general y los ítems ocultos no viajan", async () => {
    actions.editWorkOrderAction.mockResolvedValue({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { maintenanceItems: ["Cada ítem necesita al menos 3 caracteres."] } })
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["assign"], canEditRequest: true })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar orden" }))
    const sheet = within(await screen.findByRole("dialog"))
    // Pide las dos, escribe un ítem de mantención y vuelve a sólo reparación: la lista queda oculta.
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[1]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }), { target: { value: "Cambio de aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Reparación" }))
    expect(sheet.queryByText("Mantenciones solicitadas o asignadas en taller")).toBeNull()
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.editWorkOrderAction).toHaveBeenCalled())
    expect(actions.editWorkOrderAction.mock.calls[0]![0]).toMatchObject({ maintenance: false, maintenanceItems: [] })
    const alert = await sheet.findByRole("alert")
    expect(alert.textContent).toContain("Cada ítem necesita al menos 3 caracteres.")
  })

  // OT4-6: «Editar orden» de una OT asignada, sin tipo, con Reparación, su descripción y un trabajo anexo (OT-CHO-0015).
  async function openEdit() {
    actions.editWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "asignada" } })
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["assign"], canEditRequest: true, request: { ...props().request, actionType: null } })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar orden" }))
    return within(await screen.findByRole("dialog"))
  }

  it("editar: elegir el tipo de acción NO cambia lo que se pide, y guardar conserva la descripción y los ítems", async () => {
    const sheet = await openEdit()
    fireEvent.click(sheet.getByRole("combobox", { name: /Tipo de acción/ }))
    fireEvent.click(await screen.findByRole("option", { name: "Preventiva" }))
    expect(sheet.getByRole("combobox", { name: /Tipo de acción/ }).textContent).toContain("Preventiva")
    expect(sheet.getByRole("button", { name: "Reparación" }).getAttribute("aria-pressed")).toBe("true")
    expect(sheet.getByRole("button", { name: "Mantención" }).getAttribute("aria-pressed")).toBe("false")
    expect((sheet.getByRole("textbox", { name: /^Reparación/ }) as HTMLTextAreaElement).value).toBe("Pierde aceite por el cárter")
    // Nada que perder: ningún aviso.
    expect(sheet.queryByText(/Al guardar se borra/)).toBeNull()
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.editWorkOrderAction).toHaveBeenCalled())
    expect(actions.editWorkOrderAction.mock.calls[0]![0]).toMatchObject({
      repair: true, maintenance: false, actionType: "preventiva",
      repairDescription: "Pierde aceite por el cárter", annexItems: ["Cambiar pastillas de freno"], maintenanceItems: [],
    })
  })

  it("editar: una OT sin tipo guardado no lo recibe en silencio; la ayuda dice cuál sería por lo que se pide", async () => {
    const sheet = await openEdit()
    expect(sheet.getByText("Por lo que se pide sería correctiva.")).toBeTruthy()
    expect(sheet.queryByText(/Al elegirla se marca Reparación/)).toBeNull()
    fireEvent.change(sheet.getByRole("textbox", { name: "Observaciones" }), { target: { value: "Urgente" } })
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.editWorkOrderAction).toHaveBeenCalled())
    expect(actions.editWorkOrderAction.mock.calls[0]![0]).toMatchObject({ actionType: null })
  })

  it("editar: cambiar lo que se pide en una OT sin tipo lo deduce (mantención = preventiva)", async () => {
    const sheet = await openEdit()
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }), { target: { value: "Cambio de aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.editWorkOrderAction).toHaveBeenCalled())
    expect(actions.editWorkOrderAction.mock.calls[0]![0]).toMatchObject({ repair: false, maintenance: true, actionType: "preventiva", maintenanceItems: ["Cambio de aceite"] })
  })

  it("editar: dejar de pedir algo con contenido avisa qué se borra al guardar, sin diálogo, y recuperarlo quita el aviso", async () => {
    const sheet = await openEdit()
    expect(sheet.getByRole("status").textContent).toBe("")
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(sheet.getByRole("status").textContent).toBe("Al guardar se borran la descripción y 1 trabajo anexo.")
    // Un solo diálogo en pantalla: el aviso no abre otro.
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    fireEvent.click(sheet.getByRole("button", { name: "Reparación" }))
    expect(sheet.getByRole("status").textContent).toBe("")
    expect((sheet.getByRole("textbox", { name: /^Reparación/ }) as HTMLTextAreaElement).value).toBe("Pierde aceite por el cárter")
    // Sin descripción, el aviso habla sólo de los trabajos; en plural concuerda.
    fireEvent.change(sheet.getByRole("textbox", { name: /^Reparación/ }), { target: { value: "  " } })
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[0]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Trabajos anexos (reparación), línea 2" }), { target: { value: "Rectificar discos" } })
    fireEvent.click(sheet.getByRole("button", { name: "Mantención" }))
    expect(sheet.getByRole("status").textContent).toBe("Al guardar se borran 2 trabajos anexos.")
  })

  it("editar: dejar de pedir Mantención con líneas dice cuántas se borran", async () => {
    const sheet = await openEdit()
    fireEvent.click(sheet.getByRole("button", { name: "Las dos" }))
    fireEvent.click(sheet.getAllByRole("button", { name: "Agregar línea" })[1]!)
    fireEvent.change(sheet.getByRole("textbox", { name: "Mantenciones solicitadas o asignadas en taller, línea 1" }), { target: { value: "Cambio de aceite" } })
    fireEvent.click(sheet.getByRole("button", { name: "Reparación" }))
    expect(sheet.getByRole("status").textContent).toBe("Al guardar se borra 1 mantención solicitada.")
  })

  it("«Corregir tipo de acción» muestra lo guardado, exige motivo y sólo habilita cuando algo cambió", async () => {
    actions.reclassifyWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
    render(<OtActions {...props({ allowedTransitions: ["finish"], canReclassify: true })} />)
    chooseFromMenu("Corregir tipo de acción")
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByRole("combobox", { name: /Tipo de acción/ }).textContent).toContain("Correctiva")
    expect((dialog.getByRole("checkbox", { name: "Mecánica" }) as HTMLInputElement).checked).toBe(true)
    // La OT todavía no sale de taller: no hay horas hombre que corregir.
    expect(dialog.queryByRole("textbox", { name: /Horas hombre/ })).toBeNull()
    const submit = dialog.getByRole("button", { name: "Guardar corrección" }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.click(dialog.getByRole("checkbox", { name: "Soldadura" }))
    // Cambió algo pero falta el motivo.
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo de la corrección/ }), { target: { value: "corto" } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo de la corrección/ }), { target: { value: "Faltaba la soldadura del soporte" } })
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)
    await waitFor(() => expect(actions.reclassifyWorkOrderAction).toHaveBeenCalledWith({
      workOrderId: "ot-1", expectedVersion: 4, actionType: "correctiva", specialties: ["mecanica", "soldadura"], executionWorksiteId: null,
      diagnosis: null, workPerformed: null, reason: "Faltaba la soldadura del soporte",
    }))
    expect(toastSuccess).toHaveBeenCalledWith("Tipo de acción corregido")
  })

  it("«Corregir tipo de acción» ofrece las horas hombre sólo tras la salida, precargadas, y las envía", async () => {
    actions.reclassifyWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "cerrada" } })
    render(<OtActions {...props({
      status: "cerrada", allowedTransitions: ["reopen"], canReclassify: true,
      request: { ...props().request, hasExit: true, laborHours: 8 },
    })} />)
    chooseFromMenu("Corregir tipo de acción")
    const dialog = within(await screen.findByRole("dialog"))
    const hours = dialog.getByRole("textbox", { name: /Horas hombre/ }) as HTMLInputElement
    expect(hours.value).toBe("8")
    fireEvent.change(hours, { target: { value: "2.5" } })
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo de la corrección/ }), { target: { value: "Se digitó 8 en vez de 2,5" } })
    fireEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }))
    await waitFor(() => expect(actions.reclassifyWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({ laborHours: 2.5, reason: "Se digitó 8 en vez de 2,5" })))
  })

  it("«Corregir tipo de acción»: la parte que falla y la respuesta de «¿Puede seguir trabajando?» viajan en la acción", async () => {
    actions.reclassifyWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 5, status: "en_ejecucion" } })
    render(<OtActions {...props({ allowedTransitions: ["finish"], canReclassify: true })} />)
    chooseFromMenu("Corregir tipo de acción")
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("¿Qué parte falla?")).toBeTruthy()
    expect(dialog.getByText("Pueden ser varias. Si no lo sabes, déjalo en blanco.")).toBeTruthy()
    const motor = dialog.getByRole("button", { name: /^Motor/ })
    fireEvent.click(motor)
    expect(motor.getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(dialog.getByRole("radio", { name: "No, queda detenido" }))
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo de la corrección/ }), { target: { value: "Faltaba la parte y la detención" } })
    fireEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }))
    await waitFor(() => expect(actions.reclassifyWorkOrderAction).toHaveBeenCalledWith(expect.objectContaining({
      workOrderId: "ot-1", expectedVersion: 4, affectedSystems: ["motor"], canKeepWorking: false, reason: "Faltaba la parte y la detención",
    })))
  })

  it("«Corregir tipo de acción» en una OT de sólo mantención no pregunta si puede seguir trabajando", async () => {
    render(<OtActions {...props({
      allowedTransitions: ["finish"], canReclassify: true,
      request: { ...props().request, repair: false, maintenance: true, canKeepWorking: null },
    })} />)
    chooseFromMenu("Corregir tipo de acción")
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText("¿En qué parte se trabaja?")).toBeTruthy()
    expect(dialog.queryByText(/¿Puede seguir trabajando\?/)).toBeNull()
  })

  it("«Corregir tipo de acción»: un conflicto de versión queda en el diálogo y se reenvía con la versión original", async () => {
    actions.reclassifyWorkOrderAction.mockResolvedValue({ ok: false, message: "La OT cambió en otra sesión. Recarga antes de continuar." })
    render(<OtActions {...props({ allowedTransitions: ["finish"], canReclassify: true })} />)
    chooseFromMenu("Corregir tipo de acción")
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("checkbox", { name: "Eléctrica" }))
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo de la corrección/ }), { target: { value: "Faltaba la parte eléctrica" } })
    fireEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }))
    expect((await dialog.findByRole("alert")).textContent).toContain("La orden cambió mientras la tenías abierta")
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(refresh).toHaveBeenCalled()
  })
})
