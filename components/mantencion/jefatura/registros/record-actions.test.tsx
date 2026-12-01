// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const exportRecordAction = vi.fn()
const downloaded = vi.fn()
const observeRecordAction = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/app/(app)/mantencion/registros/[id]/actions", () => ({
  exportRecordAction: (...args: unknown[]) => exportRecordAction(...args),
  markRecordReviewedAction: vi.fn(),
  observeRecordAction,
  voidRecordAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))
// La descarga real crea un <a> con data URI; aquí sólo importa que se pida con el nombre correcto.
HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { downloaded(this.download) }

const { RecordActions } = await import("./record-actions")

const BASE = {
  recordId: "rec-1", folio: "MP-BIO-0001", status: "vigente" as const, review: "pendiente" as const,
  canExport: true, canObserve: false, canReview: false, canVoid: false, correctHref: null, queue: null,
}

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals() })

describe("RecordActions: exportar", () => {
  it("el Excel es el «Exportar Excel» de la plataforma y el PDF es una acción aparte", async () => {
    exportRecordAction.mockResolvedValue({ ok: true, data: { base64: "AAAA", filename: "registro-MP-BIO-0001.xlsx" } })
    render(<RecordActions {...BASE} />)
    // Ya no hay un menú «Exportar ▾» que esconda las dos descargas.
    expect(screen.queryByRole("button", { name: "Exportar" })).toBeNull()

    // El PDF es un botón con estado de carga (UI-IMP-1), no un enlace plano.
    expect(screen.queryByRole("link", { name: "Descargar PDF" })).toBeNull()
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Exportar Excel" }))
    await waitFor(() => expect(downloaded).toHaveBeenCalledWith("registro-MP-BIO-0001.xlsx"))
    expect(exportRecordAction).toHaveBeenCalledWith({ recordId: "rec-1" })
  })

  it("sin permiso de exportar no se dibuja ninguna de las dos descargas", () => {
    render(<RecordActions {...BASE} canExport={false} />)
    expect(screen.queryByRole("button", { name: "Exportar Excel" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Descargar PDF" })).toBeNull()
  })

  it("si el servidor no genera el PDF, avisa con su mensaje `{ error }` y no baja nada", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "El registro no tiene PDF disponible." }), {
      status: 404, headers: { "Content-Type": "application/json" },
    }))
    vi.stubGlobal("fetch", fetchMock)
    render(<RecordActions {...BASE} />)
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("El registro no tiene PDF disponible."))
    expect(fetchMock).toHaveBeenCalledWith("/api/mantencion/registros/rec-1/pdf")
    expect(downloaded).not.toHaveBeenCalled()
  })
})

describe("RecordActions: observar", () => {
  const observable = { ...BASE, canObserve: true }

  it("cancelar descarta lo escrito: al volver a abrir, el campo sale vacío (UI-REG-2)", () => {
    render(<RecordActions {...observable} />)
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    fireEvent.change(screen.getByLabelText(/¿Qué hay que revisar\?/), { target: { value: "Falta la lectura" } })
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    expect((screen.getByLabelText(/¿Qué hay que revisar\?/) as HTMLTextAreaElement).value).toBe("")
  })

  it("al enviar, avisa con el mensaje del servidor además de cerrar (UI-REG-3)", async () => {
    observeRecordAction.mockResolvedValue({ ok: true, message: "Observación enviada al mecánico (MP-BIO-0001)." })
    render(<RecordActions {...observable} />)
    fireEvent.click(screen.getByRole("button", { name: "Observar" }))
    fireEvent.change(screen.getByLabelText(/¿Qué hay que revisar\?/), { target: { value: "Falta la lectura" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar observación" }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Observación enviada al mecánico (MP-BIO-0001)."))
    expect(observeRecordAction).toHaveBeenCalledWith({ recordId: "rec-1", text: "Falta la lectura" })
  })

  it("al cerrar con Esc, el foco vuelve al botón «Observar» (UI-TRV-17)", async () => {
    render(<RecordActions {...observable} />)
    const trigger = screen.getByRole("button", { name: "Observar" })
    trigger.focus()
    fireEvent.click(trigger)
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy())
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})

describe("RecordActions: lo propio", () => {
  it("donde iría «Marcar revisado», dice por qué no está: lo revisa otra persona", () => {
    render(<RecordActions {...BASE} canReview={false} ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByRole("button", { name: /Marcar revisado/ })).toBeNull()
    expect(screen.getByText("Lo registraste tú: lo revisa otra persona.")).toBeTruthy()
  })

  it("no lo dice si ya está revisado o anulado: ahí no falta nada", () => {
    const { unmount } = render(<RecordActions {...BASE} review="revisado" ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByText(/lo revisa otra persona/)).toBeNull()
    unmount()
    render(<RecordActions {...BASE} status="anulado" ownReviewNote="Lo registraste tú: lo revisa otra persona." />)
    expect(screen.queryByText(/lo revisa otra persona/)).toBeNull()
  })
})
