// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const { replace, refresh, register, discard } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), register: vi.fn(), discard: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh }),
  usePathname: () => "/mantencion/reportes-turno/inspg-1",
}))
vi.mock("../actions", () => ({ registerIntakePageAction: register, discardIntakePageAction: discard }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/services/inspection-forms/read-reporte-equipos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/inspection-forms/read-reporte-equipos")>()),
  proposedResult: (cell: { mark: string } | undefined) =>
    cell?.mark === "normal" ? "conforming" : cell?.mark === "falla" ? "non_conforming" : null,
}))

import { EMPTY_DETAIL_SUGGESTION, EMPTY_DETAIL_VALUES, type DetailSuggestion } from "@/lib/services/inspection-forms/detail-read"
import { REPORTE_EQUIPOS_FILAS } from "@/lib/sst/definitions/reporte-equipos-sections"
import type { IntakeDetailReview, IntakePageReview } from "@/lib/services/prevention-inspections/paper-intake-types"
import { readOf, reviewOf, summaryOf } from "../_lib/test-fixtures"
import { ReviewScreen } from "./review-screen"

const click = (element: Element) => act(async () => { fireEvent.click(element) })

/** El texto de la ayuda que un campo tiene enlazada (`aria-describedby`). */
const helperOf = (control: HTMLElement) => document.getElementById(control.getAttribute("aria-describedby") ?? "")?.textContent ?? null

const rowIndex = (itemId: string) => REPORTE_EQUIPOS_FILAS.findIndex((item) => item.id === itemId)

const SUGGESTION: DetailSuggestion = {
  operador: "Juan Pérez",
  area: "Patio madera",
  controlMantencion: { faltante_ac_motor: "250" },
  observaciones: "Alarma de retroceso mala",
  solucionado: "Se cambió la ampolleta",
}
const detailOf = (view: IntakeDetailReview["view"], suggestion: DetailSuggestion = EMPTY_DETAIL_SUGGESTION): IntakeDetailReview => ({ view, suggestion, read: null })

/** Una página con las lecturas en el estado dado (el resumen y la revisión van juntos, como en el servidor). */
function readingOf(views: { header?: IntakeDetailReview["view"]; detail: IntakeDetailReview["view"] }, over: Partial<IntakePageReview> = {}): IntakePageReview {
  const base = reviewOf()
  return reviewOf({
    page: summaryOf({ headerRead: views.header ?? "off", detailRead: views.detail }),
    header: { ...base.header, view: views.header ?? "off" },
    detail: detailOf(views.detail, views.detail === "done" ? SUGGESTION : EMPTY_DETAIL_SUGGESTION),
    ...over,
  })
}

beforeEach(() => {
  cleanup()
  vi.useRealTimers()
  replace.mockReset()
  refresh.mockReset()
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

describe("ReviewScreen: el resto de la letra y las fallas", () => {
  it("con el detalle ya leído llega propuesto: operador, área, observaciones, solucionado y control abierto", () => {
    const review = readingOf({ detail: "done" }, { extraction: readOf({ camion: { [rowIndex("alarma_retroceso")]: "normal" } }) })
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)

    const operador = screen.getByLabelText(/Operador entrante/) as HTMLInputElement
    expect(operador.value).toBe("Juan Pérez")
    expect(helperOf(operador)).toBe("Leído del papel: confírmalo con la foto.")
    const area = screen.getByLabelText(/Área de trabajo/) as HTMLInputElement
    expect(area.value).toBe("Patio madera")
    expect(helperOf(area)).toBe("Leído del papel: confírmalo con la foto.")
    const observaciones = screen.getByLabelText("Observaciones", { selector: "textarea" }) as HTMLTextAreaElement
    expect(observaciones.value).toBe("Alarma de retroceso mala")
    expect(helperOf(observaciones)).toBe("Leído del papel: confírmalo con la foto.")
    expect((screen.getByLabelText("Solucionado durante el turno") as HTMLTextAreaElement).value).toBe("Se cambió la ampolleta")

    expect(screen.getByRole("button", { name: /Control de mantención/ }).getAttribute("aria-expanded")).toBe("true")
    expect((screen.getByLabelText(/HR\/KM faltantes: AC motor/) as HTMLInputElement).value).toBe("250")
    expect(screen.getByText("Valores leídos del papel: confírmalos con la foto.")).toBeDefined()
    // Ya no hay nada «leyendo»: el papel se tradujo.
    expect(screen.queryByText("Leyendo la letra del papel")).toBeNull()
  })

  it("sin propuesta de control ni tinta, «Control de mantención» parte plegado", () => {
    render(<ReviewScreen review={readingOf({ detail: "done" }, { detail: detailOf("done", { ...SUGGESTION, controlMantencion: {} }) })} reviewDate="2026-11-14" />)
    expect(screen.getByRole("button", { name: /Control de mantención/ }).getAttribute("aria-expanded")).toBe("false")
  })

  it("una falla propuesta por las observaciones se ve en Falla con su aviso, resaltada hasta que la persona la toca", async () => {
    const review = readingOf({ detail: "done" })
    const { container } = render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    const alarma = screen.getByRole("group", { name: "Alarma de retroceso Camión" })
    const row = alarma.closest("li")!
    expect(alarma.querySelector("[aria-pressed='true']")?.textContent).toBe("Falla")
    expect(row.getAttribute("data-review")).toBe("true")
    expect(within(row).getByText("Propuesto por las observaciones: «Alarma de retroceso mala». Confírmalo con la foto.")).toBeDefined()
    expect((within(row).getByRole("textbox", { name: /Comentario de la falla: Alarma de retroceso/ }) as HTMLInputElement).value).toBe("Alarma de retroceso mala")
    // 18 filas sin propuesta del papel + la que pide confirmar.
    expect(container.querySelectorAll("[data-review='true']")).toHaveLength(19)

    // La persona la deja en Normal con la foto delante: deja de resaltarse y el aviso se va.
    await click(within(alarma).getByRole("button", { name: "Normal" }))
    expect(row.getAttribute("data-review")).toBeNull()
    expect(within(row).queryByText(/Propuesto por las observaciones/)).toBeNull()
    expect(container.querySelectorAll("[data-review='true']")).toHaveLength(18)
  })

  it("una fila en Normal que las observaciones dan por mala se resalta con el aviso y queda en Normal", async () => {
    const review = readingOf({ detail: "done" }, { extraction: readOf({ camion: { [rowIndex("alarma_retroceso")]: "normal" } }) })
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    const alarma = screen.getByRole("group", { name: "Alarma de retroceso Camión" })
    const row = alarma.closest("li")!
    expect(alarma.querySelector("[aria-pressed='true']")?.textContent).toBe("Normal")
    expect(row.getAttribute("data-review")).toBe("true")
    expect(within(row).getByText("Las observaciones dicen «Alarma de retroceso mala»: revisa la foto.")).toBeDefined()

    await click(within(alarma).getByRole("button", { name: "Falla" }))
    expect(row.getAttribute("data-review")).toBeNull()
    expect(within(row).queryByText(/Las observaciones dicen/)).toBeNull()
  })

  it("si el detalle termina con la pantalla abierta, completa lo vacío una sola vez y no pisa lo tecleado", async () => {
    const pending = readingOf({ detail: "pending" })
    const { rerender } = render(<ReviewScreen review={pending} reviewDate="2026-11-14" />)
    expect(screen.getByText("Leyendo la letra del papel")).toBeDefined()
    expect(screen.getByText(/Equipo, fecha, turno, horómetros, operador, área, control de mantención y observaciones llegan propuestos/)).toBeDefined()
    expect(screen.getByRole("button", { name: /Control de mantención/ }).getAttribute("aria-expanded")).toBe("false")

    // La persona empieza por el operador y marca una fila antes de que llegue la lectura.
    fireEvent.change(screen.getByLabelText(/Operador entrante/), { target: { value: "Pedro Tecleado" } })
    await click(within(screen.getByRole("group", { name: "Luces Camión" })).getByRole("button", { name: "Normal" }))

    rerender(<ReviewScreen review={readingOf({ detail: "done" })} reviewDate="2026-11-14" />)
    await waitFor(() => expect((screen.getByLabelText(/Área de trabajo/) as HTMLInputElement).value).toBe("Patio madera"))
    expect((screen.getByLabelText(/Operador entrante/) as HTMLInputElement).value).toBe("Pedro Tecleado")
    expect(helperOf(screen.getByLabelText(/Operador entrante/))).toBeNull()
    expect((screen.getByLabelText("Observaciones", { selector: "textarea" }) as HTMLTextAreaElement).value).toBe("Alarma de retroceso mala")
    expect(screen.getByRole("button", { name: /Control de mantención/ }).getAttribute("aria-expanded")).toBe("true")
    expect(screen.queryByText("Leyendo la letra del papel")).toBeNull()
    expect(screen.getByRole("group", { name: "Luces Camión" }).querySelector("[aria-pressed='true']")?.textContent).toBe("Normal")
    expect(screen.getByRole("group", { name: "Alarma de retroceso Camión" }).querySelector("[aria-pressed='true']")?.textContent).toBe("Falla")

    // Una sola vez: lo que la persona borre después no vuelve con el siguiente refresco.
    fireEvent.change(screen.getByLabelText(/Área de trabajo/), { target: { value: "" } })
    rerender(<ReviewScreen review={readingOf({ detail: "done" })} reviewDate="2026-11-14" />)
    expect((screen.getByLabelText(/Área de trabajo/) as HTMLInputElement).value).toBe("")
  })

  it("el aviso de tinta en observaciones y en «solucionado» sólo se muestra mientras el campo sigue vacío", () => {
    const ink = { ink: { observaciones: true, solucionado: true } }
    const { unmount } = render(<ReviewScreen review={readingOf({ detail: "pending" }, { extraction: readOf(ink) })} reviewDate="2026-11-14" />)
    expect(screen.getByText(/El papel trae algo escrito en observaciones/)).toBeDefined()
    expect(screen.getByText(/El papel trae algo escrito en «solucionado durante el turno»/)).toBeDefined()
    unmount()

    render(<ReviewScreen review={readingOf({ detail: "done" }, { extraction: readOf(ink) })} reviewDate="2026-11-14" />)
    expect(screen.queryByText(/El papel trae algo escrito en observaciones/)).toBeNull()
    expect(screen.queryByText(/El papel trae algo escrito en «solucionado durante el turno»/)).toBeNull()
    fireEvent.change(screen.getByLabelText("Observaciones", { selector: "textarea" }), { target: { value: "" } })
    expect(screen.getByText(/El papel trae algo escrito en observaciones/)).toBeDefined()
  })

  it("sin propuesta pero con algo transcrito, dice qué se leyó bajo el campo", () => {
    const detail: IntakeDetailReview = {
      view: "done",
      suggestion: EMPTY_DETAIL_SUGGESTION,
      read: { ...EMPTY_DETAIL_VALUES, operador: "j. p." },
    }
    render(<ReviewScreen review={reviewOf({ detail })} reviewDate="2026-11-14" />)
    expect(helperOf(screen.getByLabelText(/Operador entrante/))).toBe("Se leyó «j. p.»: revísalo en la foto.")
  })

  it("espera la lectura mientras el encabezado o el detalle estén pendientes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
    const { unmount } = render(<ReviewScreen review={readingOf({ header: "done", detail: "pending" })} reviewDate="2026-11-14" />)
    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(refresh).toHaveBeenCalledTimes(1)
    unmount()

    refresh.mockReset()
    render(<ReviewScreen review={readingOf({ header: "pending", detail: "done" })} reviewDate="2026-11-14" />)
    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(refresh).toHaveBeenCalledTimes(1)
    cleanup()

    refresh.mockReset()
    render(<ReviewScreen review={readingOf({ header: "done", detail: "done" })} reviewDate="2026-11-14" />)
    await act(async () => { vi.advanceTimersByTime(30_000) })
    expect(refresh).not.toHaveBeenCalled()
  })

  it("si la lectura tarda más de la cuenta, deja de prometer que llega en segundos", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
    render(<ReviewScreen review={readingOf({ header: "done", detail: "pending" })} reviewDate="2026-11-14" />)
    expect(screen.getByText("Leyendo la letra del papel")).toBeDefined()
    await act(async () => { vi.advanceTimersByTime(5 * 60_000 + 10_000) })
    expect(screen.getByText("La lectura de la letra está tardando: completa lo que falte mirando la foto.")).toBeDefined()
    expect(screen.queryByText("Leyendo la letra del papel")).toBeNull()
  })

  it("si falló la lectura del encabezado o del detalle, lo dice una vez", () => {
    const failedText = "No se pudo leer parte de la letra de esta página: completa lo que falte mirando la foto."
    const { unmount } = render(<ReviewScreen review={readingOf({ header: "done", detail: "failed" })} reviewDate="2026-11-14" />)
    expect(screen.getByText(failedText)).toBeDefined()
    unmount()
    render(<ReviewScreen review={readingOf({ header: "failed", detail: "done" })} reviewDate="2026-11-14" />)
    expect(screen.getByText(failedText)).toBeDefined()
    cleanup()
    render(<ReviewScreen review={readingOf({ header: "done", detail: "done" })} reviewDate="2026-11-14" />)
    expect(screen.queryByText(failedText)).toBeNull()
  })

  it("«Estado del equipo» distingue entre no haber elegido equipo y un equipo sin tipo en la flota", async () => {
    const base = reviewOf()
    const review = { ...base, vehicles: [{ id: "v-3", code: "X-1", plate: null, type: null, plannedRunId: "run-3" }] }
    render(<ReviewScreen review={review} reviewDate="2026-11-14" />)
    expect(screen.getByText(/Sin equipo elegido se muestran las filas comunes/)).toBeDefined()
    expect(screen.queryByText(/no tiene tipo en la flota/)).toBeNull()

    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /X-1/ }))
    expect(screen.getByText(/El equipo no tiene tipo en la flota/)).toBeDefined()
    expect(screen.queryByText(/Sin equipo elegido/)).toBeNull()
  })

  it("registra la falla propuesta por las observaciones con su comentario", async () => {
    register.mockResolvedValue({ ok: true, data: { runId: "r1", runCode: "INSP-0125", findings: 1, nextPendingPageId: null } })
    render(<ReviewScreen review={readingOf({ detail: "done" })} reviewDate="2026-11-14" />)
    await click(within(screen.getByRole("group", { name: "Equipos con reporte programado" })).getByRole("button", { name: /H-14/ }))
    await click(screen.getByRole("button", { name: "Marcar como Normal las filas sin responder" }))
    await click(screen.getByRole("button", { name: "Registrar y siguiente" }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const input = register.mock.calls[0]?.[0]
    expect(input).toMatchObject({ operadorEntrante: "Juan Pérez", area: "Patio madera", observaciones: "Alarma de retroceso mala", solucionado: "Se cambió la ampolleta", controlMantencion: { faltante_ac_motor: "250" } })
    expect(input.marks).toContainEqual({ itemId: "alarma_retroceso", result: "non_conforming", comment: "Alarma de retroceso mala" })
    expect(input.closing.result).toBe("operativo_con_observaciones")
  })

  it("ya leída, espera a saber si se registra sola y sigue refrescando mientras tanto", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
    const waiting = readingOf({ header: "done", detail: "done" })
    render(<ReviewScreen review={{ ...waiting, page: { ...waiting.page, autoRegister: { state: "waiting" } } }} reviewDate="2026-11-14" />)
    expect(screen.getByText("Comprobando si se registra sola")).toBeDefined()
    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("si no se registró sola, dice por qué y deja revisarla", () => {
    const base = readingOf({ header: "done", detail: "done" })
    const reasons = ["El papel marca 1 fila en Falla.", "El operador «Pedro Rojas» no figura en reportes anteriores de la faena: la primera vez lo confirma una persona."]
    render(<ReviewScreen review={{ ...base, page: { ...base.page, autoRegister: { state: "skipped", reasons } } }} reviewDate="2026-11-14" />)
    const callout = screen.getByText("No se registró sola").closest("[role]") ?? document.body
    for (const reason of reasons) expect(within(callout as HTMLElement).getByText(reason)).toBeDefined()
    expect(screen.getByRole("button", { name: "Registrar y siguiente" })).toBeDefined()
  })

  it("una página que se registró sola lo dice y lleva a la inspección", () => {
    const base = reviewOf()
    const page = summaryOf({
      status: "registered",
      autoRegister: { state: "registered" },
      run: { id: "r9", code: "INSP-2026-0009", subjectLabel: "H-14", scheduledFor: "2026-11-14" },
    })
    render(<ReviewScreen review={{ ...base, page }} reviewDate="2026-11-14" />)
    expect(screen.getByText("Esta página se registró sola")).toBeDefined()
    expect(screen.getByText(/La leyó Claude y no traía fallas ni datos dudosos/)).toBeDefined()
    expect(screen.getByRole("link", { name: "Abrir la inspección" }).getAttribute("href")).toBe("/prevencion/inspecciones/r9")
    expect(screen.queryByRole("button", { name: "Registrar y siguiente" })).toBeNull()
  })
})
