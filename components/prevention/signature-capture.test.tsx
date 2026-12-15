// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// El lienzo se reemplaza por un botón que simula el fin de un trazo y otro que limpia.
vi.mock("@/components/ui/signature-pad", () => ({
  SignaturePad: ({ onChange }: { onChange?: (png: Blob | null) => void }) => (
    <div>
      <button type="button" onClick={() => onChange?.(new Blob(["png"], { type: "image/png" }))}>trazo</button>
      <button type="button" onClick={() => onChange?.(null)}>limpiar-lienzo</button>
    </div>
  ),
}))

vi.mock("@/components/prevention/evidence-field", () => ({
  EvidenceField: ({ label }: { label: string }) => <div>{label}</div>,
}))

import { SignatureCapture } from "./signature-capture"
import { SIGNATURE_PRESENCE_NOTICE } from "@/lib/prevention/signatures"

const fetchMock = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ path: "storage/signature-evidence/abc.png", checksumSha256: "a".repeat(64) }) })
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function flush() {
  await act(async () => { await vi.advanceTimersByTimeAsync(800) })
}

describe("SignatureCapture", () => {
  it("«Soy yo» pone el nombre de quien registra con un toque y desaparece al usarlo", () => {
    render(<SignatureCapture name="firma" title="Firma: Inspector" suggestedSignerName="Ana Rojas" />)
    expect((screen.getByLabelText("Nombre de quien firma") as HTMLInputElement).value).toBe("")
    fireEvent.click(screen.getByRole("button", { name: /Soy yo/ }))
    expect((screen.getByLabelText("Nombre de quien firma") as HTMLInputElement).value).toBe("Ana Rojas")
    expect(screen.queryByRole("button", { name: /Soy yo/ })).toBeNull()
  })

  it("informa el nombre escrito al montar y en cada cambio, para que quien lo aloja distinga «falta el nombre» de «falta la firma»", () => {
    const onSignerNameChange = vi.fn()
    const onChange = vi.fn()
    render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" onChange={onChange} onSignerNameChange={onSignerNameChange} />)
    expect(onSignerNameChange).toHaveBeenLastCalledWith("Juana Pérez")
    fireEvent.change(screen.getByLabelText("Nombre de quien firma"), { target: { value: "Ju" } })
    expect(onSignerNameChange).toHaveBeenLastCalledWith("Ju")
    // Sin firma completa `onChange` entrega null igual con o sin nombre: por eso hace falta el aviso aparte.
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("guarda sola la firma dibujada al terminar el trazo y emite los campos ocultos", async () => {
    const { container } = render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" signerNameEditable={false} />)
    expect(container.querySelector("input[name='firma.imagePath']")).toBeNull()
    fireEvent.click(screen.getByText("trazo"))
    expect(fetchMock).not.toHaveBeenCalled()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector<HTMLInputElement>("input[name='firma.imagePath']")?.value).toBe("storage/signature-evidence/abc.png")
    expect(screen.getByText("Firma guardada")).toBeTruthy()
  })

  it("mientras no se guarda avisa que hay que esperar el «Firma guardada»", () => {
    render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" />)
    fireEvent.click(screen.getByText("trazo"))
    expect(screen.getByRole("status").textContent).toMatch(/Firma guardada/)
  })

  it("si el lienzo se limpia antes de subir, no se guarda nada", async () => {
    const { container } = render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" />)
    fireEvent.click(screen.getByText("trazo"))
    fireEvent.click(screen.getByText("limpiar-lienzo"))
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.querySelector("input[name='firma.imagePath']")).toBeNull()
  })

  it("un fallo de subida no reintenta en bucle y deja reintentar a mano", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Sin conexión con el servidor." }) })
    render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" />)
    fireEvent.click(screen.getByText("trazo"))
    await flush()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alert").textContent).toMatch(/Sin conexión/)
    fireEvent.click(screen.getByRole("button", { name: "Guardar firma" }))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText("Firma guardada")).toBeTruthy()
  })

  it("el aviso de constancia de presencia acompaña sólo a la firma en pantalla", () => {
    render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" />)
    expect(screen.getAllByText(SIGNATURE_PRESENCE_NOTICE)).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Firma en papel (escaneo)" }))
    expect(screen.queryByText(SIGNATURE_PRESENCE_NOTICE)).toBeNull()
  })

  it("un formulario con varias firmas puede apagar el aviso en cada una", () => {
    render(<SignatureCapture name="firma" title="Firma de la persona" defaultSignerName="Juana Pérez" showPresenceNotice={false} />)
    expect(screen.queryByText(SIGNATURE_PRESENCE_NOTICE)).toBeNull()
  })
})
