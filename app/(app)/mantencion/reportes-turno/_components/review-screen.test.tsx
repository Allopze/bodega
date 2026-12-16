// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const { replace, register, discard } = vi.hoisted(() => ({ replace: vi.fn(), register: vi.fn(), discard: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/reportes-turno/inspg-1",
}))
vi.mock("../actions", () => ({ registerIntakePageAction: register, discardIntakePageAction: discard }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/services/inspection-forms/read-reporte-equipos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/read-reporte-equipos")>()),
  proposedResult: (cell: { mark: string } | undefined) =>
    cell?.mark === "normal" ? "conforming" : cell?.mark === "falla" ? "non_conforming" : null,
}))

import { readOf, reviewOf, summaryOf } from "../_lib/test-fixtures"
import { ReviewScreen } from "./review-screen"

const click = (element: Element) => act(async () => { fireEvent.click(element) })

beforeEach(() => {
  cleanup()
  replace.mockReset()
  register.mockReset()
  discard.mockReset()
})

describe("ReviewScreen", () => {
  it("pone primero los equipos con reporte programado y pide al menos el equipo y el operador antes de enviar", async () => {
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    const planned = screen.getByRole("group", { name: "Equipos con reporte programado" })
    expect(within(planned).getByRole("button", { name: /H-14/ })).toBeDefined()
    expect(within(planned).queryByRole("button", { name: /KPL-133/ })).toBeNull()

    await click(screen.getByRole("button", { name: "Registrar y siguiente" }))
    expect(register).not.toHaveBeenCalled()
    expect(await screen.findByText("Elige el equipo del reporte.")).toBeDefined()
    expect(screen.getByText(/Falta el operador entrante/)).toBeDefined()
  })

  it("resalta «Revisar» las filas sin propuesta y «Marcar como Normal» las completa", async () => {
    const review = reviewOf({ extraction: readOf({ camion: { 0: "normal", 1: "falla" } }) })
    const { container } = render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    // Sin equipo van las 19 comunes (los bloques exclusivos no traen marcas en el papel): 17 sin propuesta.
    expect(container.querySelectorAll("[data-review='true']")).toHaveLength(17)
    expect(screen.queryByRole("group", { name: "Estado de rotor Camión" })).toBeNull()
    expect(screen.getByRole("group", { name: "Luces Camión" }).querySelector("[aria-pressed='true']")?.textContent).toBe("Normal")
    expect(screen.getByRole("group", { name: "Baliza Camión" }).querySelector("[aria-pressed='true']")?.textContent).toBe("Falla")

    await click(screen.getByRole("button", { name: "Marcar como Normal las filas sin responder" }))
    expect(container.querySelectorAll("[data-review='true']")).toHaveLength(0)
    // La falla propuesta se conserva y pide su comentario.
    expect(screen.getByRole("textbox", { name: /Comentario de la falla: Baliza/ })).toBeDefined()
  })

  it("registra con lo tecleado y salta a la siguiente página pendiente", async () => {
    register.mockResolvedValue({ ok: true, data: { runId: "r1", runCode: "INSP-0123", findings: 1, nextPendingPageId: "inspg-2" } })
    const review = reviewOf({ extraction: readOf({ camion: { 1: "falla" } }) })
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)

    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /H-14/ }))
    // Sugerencia de operador del historial del equipo, a un toque.
    await click(within(screen.getByRole("group", { name: "Operadores de este equipo" })).getByRole("button", { name: "Juan Pérez" }))
    await click(screen.getByRole("button", { name: "Marcar como Normal las filas sin responder" }))
    await click(screen.getByRole("button", { name: "Registrar y siguiente" }))

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const input = register.mock.calls[0]?.[0]
    expect(input).toMatchObject({
      pageId: "inspg-1", vehicleId: "v-1", date: "2026-11-14", folio: "03101", operadorEntrante: "Juan Pérez",
      closing: { result: "operativo_con_observaciones" },
    })
    // Camión: 19 + ampliroll 1 = 20 filas con respuesta, más las del acoplado sin papel que no viajan.
    expect(input.marks).toHaveLength(20)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/mantencion/reportes-turno/inspg-2"))
  })

  it("a una grúa horquilla no le muestra el acoplado ni los bloques exclusivos, y no los envía", async () => {
    register.mockResolvedValue({ ok: true, data: { runId: "r1", runCode: "INSP-0124", findings: 0, nextPendingPageId: null } })
    const base = reviewOf({ extraction: readOf({ camion: { 20: "falla", 23: "falla" } }) })
    const review = { ...base, vehicles: [{ ...base.vehicles[0]!, type: "grua_horquilla" }, base.vehicles[1]!] }
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /H-14/ }))
    expect(screen.queryByRole("group", { name: "Luces Acoplado" })).toBeNull()
    expect(screen.queryByRole("group", { name: "Estado de garra Camión" })).toBeNull()
    expect(screen.queryByText(/columna del acoplado/)).toBeNull()
    fireEvent.change(screen.getByLabelText(/Operador entrante/), { target: { value: "Juan Pérez" } })
    await click(screen.getByRole("button", { name: "Marcar como Normal las filas sin responder" }))
    await click(screen.getByRole("button", { name: "Registrar y siguiente" }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const input = register.mock.calls[0]?.[0]
    expect(input.marks).toHaveLength(19)
    expect(input.marks.some((mark: { itemId: string }) => mark.itemId === "estado_garra" || mark.itemId.startsWith("acoplado_"))).toBe(false)
    expect(input.closing.result).toBe("operativo")
  })

  it("a un camión le pliega el acoplado si el papel no lo trae, y lo muestra al pedirlo", async () => {
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /H-14/ }))
    expect(screen.queryByRole("group", { name: "Luces Acoplado" })).toBeNull()
    await click(screen.getByRole("button", { name: "Mostrar la columna del acoplado" }))
    expect(screen.getByRole("group", { name: "Luces Acoplado" })).toBeDefined()
  })

  it("muestra el error del servicio y no navega", async () => {
    register.mockResolvedValue({ ok: false, message: "La versión aprobada exige las tres firmas." })
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /H-14/ }))
    fireEvent.change(screen.getByLabelText(/Operador entrante/), { target: { value: "Juan Pérez" } })
    await click(screen.getByRole("button", { name: "Registrar y siguiente" }))
    expect(await screen.findByText("La versión aprobada exige las tres firmas.")).toBeDefined()
    expect(replace).not.toHaveBeenCalled()
  })

  it("avisa que el papel trae tinta en observaciones y abre el control de mantención si hay anotaciones", () => {
    const review = reviewOf({ extraction: readOf({ ink: { observaciones: true, controlMantencion: true } }) })
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    expect(screen.getByText(/El papel trae algo escrito en observaciones/)).toBeDefined()
    expect(screen.getByRole("button", { name: /Control de mantención/ }).getAttribute("aria-expanded")).toBe("true")
  })

  it("sin plantilla aprobada lo dice y deshabilita registrar", () => {
    render(<ReviewScreen review={reviewOf({ requirements: null })} reviewDate="2026-11-14" />)
    expect(screen.getByText("No hay una versión aprobada del Reporte de Equipos")).toBeDefined()
    expect((screen.getByRole("button", { name: "Registrar y siguiente" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("avisa un posible duplicado por N° impreso y, si la versión exige las tres firmas, lo dice", () => {
    const base = reviewOf()
    render(<ReviewScreen review={reviewOf({ duplicateOf: { pageId: "inspg-9", runCode: "INSP-0100" }, requirements: { ...base.requirements!, allowMissingSignatures: false } })} reviewDate="2026-11-14" />)
    expect(screen.getByText("Posible duplicado")).toBeDefined()
    expect(screen.getByText(/exige las tres firmas/)).toBeDefined()
  })

  it("una página ya registrada se ve en sólo lectura, sin registrar", () => {
    const page = summaryOf({ status: "registered", run: { id: "run-9", code: "INSP-0100", subjectLabel: "H-14", scheduledFor: "2026-11-14" } })
    render(<ReviewScreen review={reviewOf({ page })} reviewDate="2026-11-14" />)
    expect(screen.getByText("Esta página ya está registrada")).toBeDefined()
    expect(screen.queryByRole("button", { name: "Registrar y siguiente" })).toBeNull()
  })

  it("descartar pide el motivo y lleva a la siguiente página pendiente", async () => {
    discard.mockResolvedValue({ ok: true, data: { nextPendingPageId: "inspg-2" } })
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    await click(screen.getByRole("button", { name: "Descartar página" }))
    await click(screen.getByRole("radio", { name: "Ilegible" }))
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: "Descartar página" }))
    await waitFor(() => expect(discard).toHaveBeenCalledWith({ pageId: "inspg-1", reason: "Ilegible" }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/mantencion/reportes-turno/inspg-2"))
  })

  it("descartar por «otro motivo» exige decir cuál", async () => {
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    await click(screen.getByRole("button", { name: "Descartar página" }))
    await click(screen.getByRole("radio", { name: "Otro motivo" }))
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: "Descartar página" }))
    expect(discard).not.toHaveBeenCalled()
    expect(await screen.findByText("Cuenta brevemente cuál es el motivo.")).toBeDefined()
  })

  it("al cambiar la fecha recarga la revisión con ?fecha=", async () => {
    render(<ReviewScreen review={reviewOf()} reviewDate="2026-11-14" />)
    await click(screen.getByRole("button", { name: /Fecha del turno/ }))
    // El selector de fecha es un calendario: se comprueba que abre; el cambio lo cubre `changeDate` vía la prueba de lógica.
    expect(screen.getAllByRole("grid").length).toBeGreaterThan(0)
  })
})
