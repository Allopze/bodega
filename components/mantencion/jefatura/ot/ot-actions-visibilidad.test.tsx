// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type Props, props, visibleButtons, openMenu, pdfLink, chooseFromMenu } from "./__tests__/ot-actions-support"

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

describe("OtActions: sólo se dibuja lo que allowedTransitions permite", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  // [caso, props, botones a la vista, ítems de «Más acciones»]. «Descargar PDF» está siempre a la vista, fuera de este menú.
  const cases: Array<[string, Partial<Props>, string[], string[]]> = [
    ["sin transiciones: sólo el PDF, y sin menú vacío", { allowedTransitions: [] }, [], []],
    ["solicitada con jefatura: asignar y, como único ítem del menú, «Anular» como botón (SIM-OT-13)", { status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"] }, ["Asignar", "Anular"], []],
    ["asignada: ingreso a la vista; reasignar, desasignar y anular en el menú", { status: "asignada", allowedTransitions: ["assign", "unassign", "start", "void"] }, ["Registrar ingreso"], ["Reasignar", "Desasignar", "Anular"]],
    ["en taller con jefatura: salida y «Revisar trabajos realizados» a la vista; reasignar, fecha, ingreso, PDF y anular en el menú", { allowedTransitions: ["assign", "finish", "void"], canEditExecution: true }, ["Registrar salida", "Revisar trabajos realizados"], ["Reasignar", "Cambiar entrega estimada", "Corregir ingreso", "Descargar PDF", "Anular"]],
    ["en taller sin permiso de edición: no marca ítems ni cambia la fecha", { allowedTransitions: ["finish"], canEditExecution: false }, ["Registrar salida"], []],
    ["por recibir: recibir el equipo y rechazar a la vista, sin menú (SIM-OT-3)", { status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"] }, ["Recibir equipo", "Rechazar"], []],
    ["por conformidad: conformidad y rechazar a la vista, sin menú (SIM-OT-3)", { status: "recepcionada", allowedTransitions: ["conform", "reject_conformity"] }, ["Dar conformidad", "Rechazar"], []],
    ["cerrada: «Reabrir» es el único ítem y sale como botón, sin menú (SIM-OT-13)", { status: "cerrada", allowedTransitions: ["reopen"] }, ["Reabrir"], []],
  ]

  it.each(cases)("%s", (_name, overrides, buttons, menu) => {
    render(<OtActions {...props(overrides)} />)
    expect(visibleButtons()).toEqual(buttons)
    // Nunca más de tres acciones sueltas además de «Descargar PDF» y «Más acciones».
    expect(buttons.length).toBeLessThanOrEqual(3)
    expect(openMenu()).toEqual(menu)
    // El menú sólo se dibuja si tiene algo. El PDF va a la vista, salvo en taller con edición: ahí va al menú porque la
    // cabecera ya lleva la etapa, la salida y «Revisar trabajos realizados» y cortaba el título a 1440 px.
    expect(!!screen.queryByRole("button", { name: /^Más acciones/ })).toBe(menu.length > 0)
    expect(!!pdfLink()).toBe(!menu.includes("Descargar PDF"))
  })

  it("«Descargar PDF» es un botón secundario a la vista, con su ícono; no es un enlace de descarga", () => {
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: ["reopen"] })} />)
    const button = pdfLink()!
    expect(button.tagName).toBe("BUTTON")
    expect(button.querySelector("svg")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Descargar PDF" })).toBeNull()
  })

  it("en el menú, «Reasignar» dice «Asignar» si todavía no hay mecánico", () => {
    render(<OtActions {...props({ status: "en_ejecucion", allowedTransitions: ["assign", "void"] })} />)
    expect(openMenu()).toContain("Reasignar")
    cleanup()
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign"] })} />)
    expect(screen.getByRole("button", { name: "Asignar" })).toBeTruthy()
  })

  // El PDF y la impresión exigen `mant:ot:view_worksite|view_all`; el mecánico que
  // sólo ejecuta ve la OT, pero no un botón que le respondería 403.
  it("«Descargar PDF» sólo aparece con permiso para ver la OT", () => {
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"], canDownloadPdf: false })} />)
    expect(visibleButtons()).toEqual(["Asignar", "Anular"])
    expect(pdfLink()).toBeNull()
    cleanup()
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"], canDownloadPdf: true })} />)
    expect(visibleButtons()).toEqual(["Asignar", "Anular"])
    expect(pdfLink()).toBeTruthy()
    cleanup()
    // Sin permiso para ver la OT y sin nada más que hacer, no queda ningún control.
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: [], canDownloadPdf: false })} />)
    expect(screen.queryByRole("button")).toBeNull()
    expect(pdfLink()).toBeNull()
  })

  it("«Anular» solo no abre un menú: es un botón secundario; con otras acciones va en el menú, tras un separador", () => {
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"] })} />)
    expect(screen.queryByRole("button", { name: /^Más acciones/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Anular" })).toBeTruthy()
    openMenu()
    expect(screen.queryByRole("separator")).toBeNull()
    cleanup()
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign", "void"] })} />)
    openMenu()
    expect(screen.getAllByRole("separator")).toHaveLength(1)
  })
})

describe("OtActions: «Solicitud de compra» ya no está en el menú (SIM-OT-4)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("vive sólo en la tarjeta «Repuestos»: ni menú ni botón de la cabecera, aunque la OT admita compras", () => {
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign", "void"] })} />)
    expect(openMenu()).toEqual(["Desasignar", "Anular"])
    expect(screen.queryByRole("menuitem", { name: /compra/i })).toBeNull()
    expect(screen.queryByRole("link", { name: /compra/i })).toBeNull()
    expect(screen.queryByRole("button", { name: /compra/i })).toBeNull()
  })
})

describe("OtActions: un menú con un solo ítem es un botón secundario (SIM-OT-13)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("con un solo ítem no dibuja «Más acciones»: el ítem sale como botón; con dos, vuelve el menú", () => {
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: ["reopen"] })} />)
    expect(screen.queryByRole("button", { name: /^Más acciones/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Reabrir" })).toBeTruthy()
    cleanup()
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign", "void"] })} />)
    expect(screen.getByRole("button", { name: /^Más acciones/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Desasignar" })).toBeNull()
  })

  it("«Revisar trabajos realizados» está a la vista en taller y ya no es ítem del menú", () => {
    render(<OtActions {...props({ allowedTransitions: ["finish", "void"], canEditExecution: true })} />)
    expect(screen.getByRole("button", { name: "Revisar trabajos realizados" })).toBeTruthy()
    expect(openMenu()).not.toContain("Revisar trabajos realizados")
  })
})

describe("OtActions: aviso de la CAPA al anular una OT que nació de un hallazgo (OT-1)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("«Anular» dice que la acción correctiva se cancela y el hallazgo queda abierto, sólo si la OT nació de un hallazgo con CAPA", async () => {
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["void"], hasInspectionCapa: true })} />)
    chooseFromMenu("Anular")
    expect(within(await screen.findByRole("dialog")).getByText(/su acción correctiva \(CAPA\) sigue en curso, se cancela con este motivo y el hallazgo queda abierto para que Prevención lo derive de nuevo/)).toBeTruthy()
    cleanup()
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["void"] })} />)
    chooseFromMenu("Anular")
    expect(within(await screen.findByRole("dialog")).queryByText(/CAPA/)).toBeNull()
  })
})

describe("OtActions: aviso de repuestos reservados sin usar", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  const NOTICE = { count: 2, worksiteNames: ["Santa Fe"] }
  const TEXT = "Quedan 2 repuestos reservados sin usar; pasan a stock libre de Santa Fe."

  it("«Dar conformidad» (que cierra la OT) avisa lo que queda reservado antes de confirmar", async () => {
    render(<OtActions {...props({ status: "recepcionada", allowedTransitions: ["conform"], reservedUnused: NOTICE })} />)
    fireEvent.click(screen.getByRole("button", { name: "Dar conformidad" }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText(TEXT)).toBeTruthy()
  })

  it("«Anular» también lo avisa, con la misma frase", async () => {
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["void"], reservedUnused: NOTICE })} />)
    chooseFromMenu("Anular")
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText(new RegExp(TEXT.replace(/[.;]/g, "\\$&")))).toBeTruthy()
  })

  it("sin repuestos reservados no dice nada, y «Recibir equipo» (que no cierra la OT) tampoco", async () => {
    render(<OtActions {...props({ status: "recepcionada", allowedTransitions: ["conform"] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Dar conformidad" }))
    expect(within(await screen.findByRole("dialog")).queryByText(/reservados sin usar/)).toBeNull()
    cleanup()
    render(<OtActions {...props({ status: "trabajo_terminado", allowedTransitions: ["receive"], reservedUnused: NOTICE })} />)
    fireEvent.click(screen.getByRole("button", { name: "Recibir equipo" }))
    expect(within(await screen.findByRole("dialog")).queryByText(/reservados sin usar/)).toBeNull()
  })

  it("en singular concuerda: «Queda 1 repuesto reservado sin usar; pasa a stock libre…»", async () => {
    render(<OtActions {...props({ status: "recepcionada", allowedTransitions: ["conform"], reservedUnused: { count: 1, worksiteNames: ["Santa Fe", "Biodiversa"] } })} />)
    fireEvent.click(screen.getByRole("button", { name: "Dar conformidad" }))
    expect(within(await screen.findByRole("dialog")).getByText("Queda 1 repuesto reservado sin usar; pasa a stock libre de Santa Fe y Biodiversa.")).toBeTruthy()
  })
})
