// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DocumentPreviewFrame } from "./document-preview-frame"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("DocumentPreviewFrame (GOB-16)", () => {
  it("incrusta el archivo sólo cuando la consulta previa confirma que existe", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    render(<DocumentPreviewFrame documentId="doc-1" fileName="procedimiento.pdf" />)

    expect(await screen.findByTitle("Previsualización de procedimiento.pdf")).toHaveAttribute("src", "/api/prevencion/documentacion/doc-1")
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/prevencion/documentacion/doc-1?check=1")
  })

  it("si el archivo falta, explica en español y nunca pinta el JSON de error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Archivo no encontrado" }), { status: 404 }),
    ))
    const { container } = render(<DocumentPreviewFrame documentId="doc-1" fileName="procedimiento.pdf" />)

    expect(await screen.findByRole("alert")).toHaveTextContent(/el archivo no está en el almacenamiento/)
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument()
    expect(container.querySelector("iframe")).toBeNull()
    expect(container.textContent).not.toMatch(/\{"error"|Archivo no encontrado/)
  })

  it("sin permiso, lo dice sin ofrecer reintentar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })))
    render(<DocumentPreviewFrame documentId="doc-1" fileName="a.pdf" />)
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes permiso para ver este archivo.")
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull()
  })

  it("si la red falla, ofrece reintentar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    render(<DocumentPreviewFrame documentId="doc-1" fileName="a.pdf" />)
    expect(await screen.findByRole("alert")).toHaveTextContent(/No se pudo cargar la vista previa/)
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument()
  })
})
