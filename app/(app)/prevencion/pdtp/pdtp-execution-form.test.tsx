// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mockMarkPdtpExecutionFormAction = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
const mockMarkDeclarative = vi.hoisted(() => vi.fn(async () => ({ ok: true, message: "Actividad marcada como declarativa." })))
const mockToast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("./actions", () => ({
  markPdtpExecutionFormAction: mockMarkPdtpExecutionFormAction,
  markPdtpActivityDeclarativeAction: mockMarkDeclarative,
}))
vi.mock("@/lib/toast", () => ({ toast: mockToast }))

import { PdtpExecutionForm } from "./pdtp-execution-form"

afterEach(cleanup)

beforeEach(() => {
  mockMarkPdtpExecutionFormAction.mockClear()
  mockToast.success.mockClear()
  mockToast.error.mockClear()
  vi.stubGlobal("fetch", vi.fn(async () => new Response(
    JSON.stringify({ path: "storage/pdtp-evidence/acta.pdf" }),
    { status: 201, headers: { "Content-Type": "application/json" } },
  )))
})

describe("PdtpExecutionForm", () => {
  it("en una semana aprobada parcialmente ofrece registrar un complemento (PRV-08)", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} defaultMonth={3} defaultWeek={1}
      partialApprovedCells={[{ month: 3, week: 1, executed: 1, planned: 3 }]} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByRole("heading", { name: /Registrar complemento/ })).toBeTruthy()
    expect(screen.getByText(/ya tiene 1 de 3 aprobadas/)).toBeTruthy()
  })

  it("en una semana rechazada dice el motivo; en otra no", () => {
    const rejectedCells = [{ month: 3, week: 1, reason: "La foto no muestra la fecha" }]
    const { unmount } = render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} defaultMonth={3} defaultWeek={1} rejectedCells={rejectedCells} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByText("Esta semana se rechazó. Motivo: La foto no muestra la fecha")).toBeTruthy()
    unmount()
    cleanup()
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} defaultMonth={3} defaultWeek={2} rejectedCells={rejectedCells} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByText(/se rechazó/)).toBeNull()
  })

  it("de una actividad retirada sólo ofrece las semanas anteriores al retiro, y abre en la última (F125)", async () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} defaultMonth={9} defaultWeek={4} retiredFrom="2025-03-15" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByLabelText("Mes")).toHaveTextContent(/^Mar/)
    expect(screen.getByLabelText("Semana")).toHaveTextContent("2")
    const options = (name: string) => [...document.querySelectorAll<HTMLOptionElement>(`select[name="${name}"] option`)].map((option) => option.value).filter(Boolean)
    expect(options("month")).toEqual(["1", "2", "3"])
    expect(options("week")).toEqual(["1", "2"])
  })

  it("vincula la subida de evidencia con la actividad que se está acreditando", async () => {
    render(<PdtpExecutionForm activityId="activity-constancia" worksiteId="ws-1" year={2026} />)

    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    const file = new File(["%PDF-1.4"], "acta.pdf", { type: "application/pdf" })
    fireEvent.change(screen.getByLabelText("Evidencia (foto o PDF)"), { target: { files: [file] } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar ejecución" }))

    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    const request = vi.mocked(fetch).mock.calls[0]![1] as RequestInit
    const upload = request.body as FormData
    expect(upload.get("activityId")).toBe("activity-constancia")
    expect(upload.get("worksiteId")).toBe("ws-1")
  })

  it("por defecto avisa que el archivo es obligatorio para declararla realizada (PREV-B02)", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByText(/sin un archivo la actividad no se puede declarar realizada/i)).toBeTruthy()
  })

  it("FR-06: «Marcar como declarativa» sólo se ofrece a quien gestiona el programa y pide un motivo", async () => {
    const { unmount } = render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByRole("button", { name: "Marcar como declarativa" })).toBeNull()
    unmount()
    cleanup()

    render(<PdtpExecutionForm activityId="act-9" worksiteId="ws-1" year={2026} canMarkDeclarative />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    fireEvent.click(screen.getByRole("button", { name: "Marcar como declarativa" }))
    const confirm = screen.getByRole("button", { name: "Confirmar" })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "El respaldo está en el sistema del mandante" } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(mockMarkDeclarative).toHaveBeenCalledWith("act-9", "El respaldo está en el sistema del mandante"))
  })

  it("FR-06: una actividad ya declarativa, o una constancia con requisito, no ofrece marcarla", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} canMarkDeclarative manualEvidencePolicy="declaration_allowed" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByRole("button", { name: "Marcar como declarativa" })).toBeNull()
    cleanup()
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} canMarkDeclarative mechanism="constancia" evidenceRequirement="Constancia firmada" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByRole("button", { name: "Marcar como declarativa" })).toBeNull()
  })

  it("con la excepción declarada explica que basta una observación escrita", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} manualEvidencePolicy="declaration_allowed" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByText(/basta una observación escrita/i)).toBeTruthy()
  })

  it("en una actividad de enganche avisa que la acreditación del módulo y la carga manual cuentan una sola vez (PREV-C02)", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} mechanism="enganche" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.getByText(/cuenta una sola vez/i)).toBeTruthy()
    expect((screen.getByLabelText("Cantidad") as HTMLInputElement).max).toBe("100000")
  })

  it("con cantidad 0 dice que no suma cumplimiento y ofrece el desvío; con otra no", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByText(/Con 0 no suma cumplimiento/)).toBeNull()
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "0" } })
    expect(screen.getByText(/Con 0 no suma cumplimiento/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "2" } })
    expect(screen.queryByText(/Con 0 no suma cumplimiento/)).toBeNull()
  })

  it("en una actividad sin fuente automática no muestra el aviso de fuente única", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} mechanism="constancia" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    expect(screen.queryByText(/cuenta una sola vez/i)).toBeNull()
  })

  it("el diálogo dice qué actividad se está registrando: N° y nombre (PREV-I01)", () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} activityN={42} activityName="Inspección de extintores" />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: /N°42/ })).toBeTruthy()
    expect(within(dialog).getByText("Inspección de extintores")).toBeTruthy()
  })

  it("si el servidor rechaza, lo escrito sigue puesto y el reintento registra lo mismo (F133)", async () => {
    mockMarkPdtpExecutionFormAction.mockResolvedValueOnce({ ok: false, message: "El mes está cerrado para esta faena." } as never)
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} defaultMonth={3} defaultWeek={2} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "7" } })
    fireEvent.change(screen.getByLabelText("Observación"), { target: { value: "Acta en la carpeta 3" } })
    const file = new File(["%PDF-1.4"], "acta.pdf", { type: "application/pdf" })
    fireEvent.change(screen.getByLabelText("Evidencia (foto o PDF)"), { target: { files: [file] } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar ejecución" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/está cerrado/)
    expect(screen.getByLabelText("Cantidad")).toHaveValue(7)
    expect(screen.getByLabelText("Observación")).toHaveValue("Acta en la carpeta 3")

    fireEvent.click(screen.getByRole("button", { name: "Guardar ejecución" }))
    await waitFor(() => expect(mockMarkPdtpExecutionFormAction).toHaveBeenCalledTimes(2))
    const [first, retry] = mockMarkPdtpExecutionFormAction.mock.calls.map((call) => Object.fromEntries((call as unknown as [FormData])[0]))
    expect(retry).toEqual(first)
    expect(retry).toMatchObject({ month: "3", week: "2", executedQuantity: "7", evidenceText: "Acta en la carpeta 3", evidenceUrl: "storage/pdtp-evidence/acta.pdf" })
  })

  it("sin señal avisa y conserva lo escrito, en vez de tumbar la página (F133)", async () => {
    mockMarkPdtpExecutionFormAction.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2025} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "7" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar ejecución" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    expect(screen.getByLabelText("Cantidad")).toHaveValue(7)
  })

  it("rechaza en el cliente un archivo sobre 25 MB sin intentar subirlo (PREV-I09)", async () => {
    render(<PdtpExecutionForm activityId="a" worksiteId="ws-1" year={2026} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }))
    const big = new File(["x"], "acta-grande.pdf", { type: "application/pdf" })
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText("Evidencia (foto o PDF)"), { target: { files: [big] } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar ejecución" }))

    await waitFor(() => expect(mockToast.error).toHaveBeenCalled())
    expect(String(mockToast.error.mock.calls[0]![0])).toMatch(/supera 25 MB/)
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
    expect(mockMarkPdtpExecutionFormAction).not.toHaveBeenCalled()
  })
})
