// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type Props, props, visibleButtons, openMenu, pdfLink } from "./__tests__/ot-actions-support"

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
    ["solicitada con jefatura: asignar a la vista, anular en el menú", { status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"] }, ["Asignar"], ["Anular"]],
    ["asignada: ingreso a la vista; reasignar, desasignar y anular en el menú", { status: "asignada", allowedTransitions: ["assign", "unassign", "start", "void"] }, ["Registrar ingreso"], ["Reasignar", "Desasignar", "Anular"]],
    ["en taller con jefatura: salida a la vista; ítems, reasignar y anular en el menú", { allowedTransitions: ["assign", "finish", "void"], canEditExecution: true }, ["Registrar salida"], ["Reasignar", "Revisar trabajos realizados", "Cambiar entrega estimada", "Corregir ingreso", "Anular"]],
    ["en taller sin permiso de edición: no marca ítems ni cambia la fecha", { allowedTransitions: ["finish"], canEditExecution: false }, ["Registrar salida"], []],
    ["por recibir: recibir el equipo y rechazar a la vista, sin menú (SIM-OT-3)", { status: "trabajo_terminado", allowedTransitions: ["receive", "reject_receipt"] }, ["Recibir equipo", "Rechazar"], []],
    ["por conformidad: conformidad y rechazar a la vista, sin menú (SIM-OT-3)", { status: "recepcionada", allowedTransitions: ["conform", "reject_conformity"] }, ["Dar conformidad", "Rechazar"], []],
    ["cerrada: reabrir en el menú", { status: "cerrada", allowedTransitions: ["reopen"] }, [], ["Reabrir"]],
  ]

  it.each(cases)("%s", (_name, overrides, buttons, menu) => {
    render(<OtActions {...props(overrides)} />)
    expect(visibleButtons()).toEqual(buttons)
    // Nunca más de tres acciones sueltas además de «Descargar PDF» y «Más acciones».
    expect(buttons.length).toBeLessThanOrEqual(3)
    expect(openMenu()).toEqual(menu)
    // El menú sólo se dibuja si tiene algo; el PDF no depende de él.
    expect(!!screen.queryByRole("button", { name: /^Más acciones/ })).toBe(menu.length > 0)
    expect(pdfLink()).toBeTruthy()
    expect(screen.queryByRole("menuitem", { name: /Descargar PDF/ })).toBeNull()
  })

  it("«Descargar PDF» es un botón secundario a la vista, con su ícono; no es un enlace de descarga", () => {
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: ["reopen"] })} />)
    const button = pdfLink()!
    expect(button.tagName).toBe("BUTTON")
    expect(button.querySelector("svg")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Descargar PDF" })).toBeNull()
  })

  it("en el menú, «Reasignar» dice «Asignar» si todavía no hay mecánico", () => {
    render(<OtActions {...props({ status: "en_ejecucion", allowedTransitions: ["assign"] })} />)
    expect(openMenu()).toContain("Reasignar")
    cleanup()
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign"] })} />)
    expect(screen.getByRole("button", { name: "Asignar" })).toBeTruthy()
  })

  // El PDF y la impresión exigen `mant:ot:view_worksite|view_all`; el mecánico que
  // sólo ejecuta ve la OT, pero no un botón que le respondería 403.
  it("«Descargar PDF» sólo aparece con permiso para ver la OT", () => {
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"], canDownloadPdf: false })} />)
    expect(openMenu()).toEqual(["Anular"])
    expect(pdfLink()).toBeNull()
    cleanup()
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"], canDownloadPdf: true })} />)
    expect(openMenu()).toEqual(["Anular"])
    expect(pdfLink()).toBeTruthy()
    cleanup()
    // Sin permiso para ver la OT y sin nada más que hacer, no queda ningún control.
    render(<OtActions {...props({ status: "cerrada", allowedTransitions: [], canDownloadPdf: false })} />)
    expect(screen.queryByRole("button")).toBeNull()
    expect(pdfLink()).toBeNull()
  })

  it("«Anular» solo en el menú no lleva separador delante; con otras acciones, sí", () => {
    render(<OtActions {...props({ status: "solicitada", assignedToUserId: null, allowedTransitions: ["assign", "void"] })} />)
    openMenu()
    expect(screen.queryByRole("separator")).toBeNull()
    cleanup()
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["unassign", "void"] })} />)
    openMenu()
    expect(screen.getAllByRole("separator")).toHaveLength(1)
  })
})

describe("OtActions: «Solicitud de compra»", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  const HREF = "/solicitudes/nueva?tipo=repuestos&ot=ot-1"

  it("«Solicitud de compra» sólo aparece en el menú con partsRequestHref", () => {
    render(<OtActions {...props({ allowedTransitions: ["finish"] })} />)
    expect(openMenu()).not.toContain("Solicitud de compra")
    cleanup()
    render(<OtActions {...props({ allowedTransitions: ["finish"], partsRequestHref: HREF })} />)
    // Va en «Más acciones», y no como botón suelto en la cabecera.
    expect(openMenu()).toEqual(["Solicitud de compra"])
    expect(screen.getByRole("menuitem", { name: "Solicitud de compra" }).getAttribute("href")).toBe(HREF)
    expect(screen.queryByRole("button", { name: "Solicitud de compra" })).toBeNull()
  })
})

describe("OtActions: aviso de la CAPA al anular una OT que nació de un hallazgo (OT-1)", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it("«Anular» dice que la acción correctiva se cancela y el hallazgo queda abierto, sólo si la OT nació de un hallazgo con CAPA", async () => {
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["void"], hasInspectionCapa: true })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Anular" }))
    expect(within(await screen.findByRole("dialog")).getByText(/su acción correctiva \(CAPA\) sigue en curso, se cancela con este motivo y el hallazgo queda abierto para que Prevención lo derive de nuevo/)).toBeTruthy()
    cleanup()
    render(<OtActions {...props({ status: "asignada", allowedTransitions: ["void"] })} />)
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Anular" }))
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
    openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "Anular" }))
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
