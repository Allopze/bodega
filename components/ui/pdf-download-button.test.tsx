// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { PDF_ERROR_MESSAGE, PdfDownloadButton } from "./pdf-download-button"

const PDF_NAME = "orden-de-trabajo-OT-0007.pdf"

/** Respuesta del servidor con el PDF, como la arma `encodeContentDisposition`. */
function pdfResponse(): Response {
  // El cuerpo va como texto, no como `new Blob(...)`: en este entorno `Blob` es el de jsdom, que no tiene `.stream()`, y el
  // undici de Node 22 (el de producción y el del CI) lo exige al armar la respuesta («object.stream is not a function»).
  // `response.blob()` devuelve igual un Blob con el `Content-Type` de abajo.
  return new Response("%PDF-1.4", {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${PDF_NAME}"; filename*=UTF-8''${encodeURIComponent(PDF_NAME)}`,
    },
  })
}

/** Respuesta de error con JSON `{ error }`, como la de las rutas PDF ya migradas. */
function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } })
}

/** Respuesta de error en texto plano, como la que devuelven hoy las rutas PDF. */
function textError(status: number, text: string): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain" } })
}

let clicks: Array<{ href: string; download: string }> = []

beforeEach(() => {
  clicks = []
  toast.error.mockReset()
  URL.createObjectURL = vi.fn(() => "blob:pdf-mock")
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubFetch(impl: (url: string) => Promise<Response>) {
  const fetchMock = vi.fn((url: string) => impl(url))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

describe("PdfDownloadButton (UI-IMP-1)", () => {
  it("es un botón con el rótulo «Descargar PDF» y el ícono de PDF, no un enlace plano", () => {
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)
    const button = screen.getByRole("button", { name: "Descargar PDF" })
    expect(button.tagName).toBe("BUTTON")
    expect(button.getAttribute("type")).toBe("button")
    expect(button.querySelector("svg")).not.toBeNull()
    expect(screen.queryByRole("link", { name: "Descargar PDF" })).toBeNull()
  })

  it("mientras Chromium genera el PDF muestra «Generando…», queda deshabilitado y no lanza otra descarga", async () => {
    let resolve: (response: Response) => void = () => {}
    const fetchMock = stubFetch(() => new Promise<Response>((done) => { resolve = done }))
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    const pending = await screen.findByRole("button", { name: "Generando…" })
    expect(pending.hasAttribute("disabled")).toBe(true)
    expect(pending.getAttribute("aria-busy")).toBe("true")
    fireEvent.click(pending)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => { resolve(pdfResponse()) })
    await waitFor(() => expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy())
  })

  it("descarga el blob con el nombre que trae la respuesta y no avisa de nada", async () => {
    stubFetch(async () => pdfResponse())
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(clicks).toHaveLength(1))
    expect(clicks[0]!.download).toBe(PDF_NAME)
    expect(clicks[0]!.href).toBe("blob:pdf-mock")
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("con fileName fijo usa ese nombre aunque la respuesta traiga otro", async () => {
    stubFetch(async () => pdfResponse())
    render(<PdfDownloadButton href="/api/mantencion/registros/9/pdf" fileName="registro-9.pdf" />)
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(clicks).toHaveLength(1))
    expect(clicks[0]!.download).toBe("registro-9.pdf")
  })

  it("si el servidor responde error con JSON { error }, muestra ese mensaje y no descarga nada", async () => {
    stubFetch(async () => jsonError(404, "La orden no existe o no está en tu faena."))
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("La orden no existe o no está en tu faena."))
    expect(clicks).toHaveLength(0)
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy()
  })

  it("si el error no trae mensaje (texto plano o JSON sin error), usa el mensaje genérico en vez de bajar el texto como PDF", async () => {
    stubFetch(async () => textError(502, "Chromium no respondió"))
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(PDF_ERROR_MESSAGE))
    expect(clicks).toHaveLength(0)
  })

  it("si no hay conexión, avisa con el mensaje del PDF y no con el de un formulario", async () => {
    stubFetch(async () => { throw new TypeError("Failed to fetch") })
    render(<PdfDownloadButton href="/api/mantencion/ot/7/pdf" />)
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(PDF_ERROR_MESSAGE))
    expect(clicks).toHaveLength(0)
  })

  it("los rótulos son configurables y `ariaLabel` da el nombre accesible completo", () => {
    render(<PdfDownloadButton href="/mantencion/informe/pdf" label="PDF" ariaLabel="Descargar PDF del informe del Panel" />)
    expect(screen.getByRole("button", { name: "Descargar PDF del informe del Panel" }).textContent).toContain("PDF")
  })
})
