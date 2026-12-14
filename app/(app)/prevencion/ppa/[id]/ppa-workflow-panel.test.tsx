// @vitest-environment jsdom
/**
 * UIUX-122 — las validaciones del panel de seguimiento del PPA vivían sólo en un
 * toast: aparecía unos segundos y no decía cuál campo fallaba. Ahora el error se
 * ancla al campo con `Field error` (role="alert") y el umbral del motivo es el
 * único del repo (`isValidReason`, 10 caracteres), no el 3/5 de antes.
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../actions", () => ({
  addPpaEvidenceAction: vi.fn(), authorizePpaRestartAction: vi.fn(), cancelPpaAction: vi.fn(),
  closePpaAction: vi.fn(), declarePpaCorrectionAction: vi.fn(), verifyPpaCorrectionAction: vi.fn(),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { PpaWorkflowPanel } from "./ppa-workflow-panel"

describe("PpaWorkflowPanel permission visibility", () => {
  it("renders no transition control when the user lacks dedicated permissions", () => {
    const { container } = render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="en_correccion" verified={false}
      capa={{ id: "c1", version: 2, status: "in_progress", evidenceCount: 1 }}
      canCorrect={false} canVerify={false} canAuthorize={false} canCancel={false} canClose={false}
    />)
    expect(container).toBeEmptyDOMElement()
  })

  it("does not expose restart authorization before verification", () => {
    render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="pendiente_verificacion" verified={false}
      capa={{ id: "c1", version: 3, status: "pending_verification", evidenceCount: 1 }}
      canCorrect={false} canVerify={true} canAuthorize={true} canCancel={false} canClose={false}
    />)
    expect(screen.queryByText("Autorizar reinicio de la tarea")).not.toBeInTheDocument()
    expect(screen.getByText("Verificar controles")).toBeInTheDocument()
  })
})

describe("PpaWorkflowPanel validaciones por campo", () => {
  function renderClose() {
    return render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="autorizado" verified
      capa={{ id: "c1", version: 4, status: "verified", evidenceCount: 1 }}
      canCorrect={false} canVerify={false} canAuthorize={false} canCancel={false} canClose
    />)
  }

  it("el motivo de cierre corto marca el campo con un error, no sólo un toast", () => {
    renderClose()
    fireEvent.change(screen.getByLabelText("Observación de cierre"), { target: { value: "ok" } })
    fireEvent.click(screen.getByRole("button", { name: "Cerrar administrativamente" }))
    const error = screen.getByRole("alert")
    expect(error).toHaveTextContent("Explica la observación de cierre en al menos 10 caracteres")
    expect(screen.getByLabelText("Observación de cierre")).toHaveAttribute("aria-invalid", "true")
  })

  it("diez caracteres ya pasan el umbral único del repositorio", () => {
    renderClose()
    fireEvent.change(screen.getByLabelText("Observación de cierre"), { target: { value: "Cierre ok." } })
    fireEvent.click(screen.getByRole("button", { name: "Cerrar administrativamente" }))
    expect(screen.queryByRole("alert")).toBeNull()
  })

  /*
   * El servidor topa los motivos en 1000 (`reasonSchema`) y la eficacia en 3000:
   * un campo que dejaba escribir más rebotaba con «al menos 10 caracteres».
   */
  it("cada campo deja escribir lo mismo que acepta el servidor", () => {
    render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="pendiente_verificacion" verified={false}
      capa={{ id: "c1", version: 3, status: "pending_verification", evidenceCount: 1 }}
      canCorrect={false} canVerify canAuthorize={false} canCancel canClose={false}
    />)
    expect(screen.getByLabelText("Resultado de la inspección")).toHaveAttribute("maxLength", "1000")
    expect(screen.getByLabelText("Comprobación de eficacia")).toHaveAttribute("maxLength", "3000")
    expect(screen.getByLabelText("Motivo obligatorio")).toHaveAttribute("maxLength", "1000")
  })

  it("una comprobación de eficacia de 1500 caracteres se acepta", async () => {
    const { verifyPpaCorrectionAction } = await import("../actions")
    vi.mocked(verifyPpaCorrectionAction).mockResolvedValue({ ok: true } as never)
    render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="pendiente_verificacion" verified={false}
      capa={{ id: "c1", version: 3, status: "pending_verification", evidenceCount: 1 }}
      canCorrect={false} canVerify canAuthorize={false} canCancel={false} canClose={false}
    />)
    fireEvent.change(screen.getByLabelText("Resultado de la inspección"), { target: { value: "Inspección en terreno sin hallazgos." } })
    fireEvent.change(screen.getByLabelText("Comprobación de eficacia"), { target: { value: "x".repeat(1500) } })
    fireEvent.click(screen.getByRole("button", { name: "Verificar controles" }))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(verifyPpaCorrectionAction).toHaveBeenCalledTimes(1)
  })

  it("la cancelación exige el mismo motivo de 10 caracteres y lo marca en su campo", () => {
    render(<PpaWorkflowPanel
      ppaId="p1" ppaVersion={2} status="detenido" verified={false}
      capa={{ id: "c1", version: 1, status: "in_progress", evidenceCount: 0 }}
      canCorrect={false} canVerify={false} canAuthorize={false} canCancel canClose={false}
    />)
    fireEvent.change(screen.getByLabelText("Motivo obligatorio"), { target: { value: "no va" } })
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Explica por qué se cancela la tarea en al menos 10 caracteres")
  })

  const correctionPanel = () => render(<PpaWorkflowPanel
    ppaId="p1" ppaVersion={1} status="en_correccion" verified={false}
    capa={{ id: "c1", version: 1, status: "in_progress", evidenceCount: 0 }}
    canCorrect canVerify={false} canAuthorize={false} canCancel={false} canClose={false}
  />)

  it("sin archivo, la evidencia se marca en su campo, no con un aviso efímero", () => {
    correctionPanel()
    fireEvent.click(screen.getByRole("button", { name: "Vincular evidencia" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Adjunta el archivo de la evidencia")
  })

  /* PREV-1 (F28): la foto o el documento se sube y la acción recibe la ruta con su SHA-256. */
  it("sube la foto y vincula la ruta con su checksum", async () => {
    const { addPpaEvidenceAction } = await import("../actions")
    vi.mocked(addPpaEvidenceAction).mockResolvedValue({ ok: true } as never)
    const checksum = "c".repeat(64)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ path: "storage/capa-evidence/foto.jpg", checksumSha256: checksum }),
    })
    vi.stubGlobal("fetch", fetchMock)
    correctionPanel()
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" })
    fireEvent.change(screen.getByLabelText("Archivo"), { target: { files: [file] } })
    fireEvent.click(screen.getByRole("button", { name: "Vincular evidencia" }))
    await waitFor(() => expect(addPpaEvidenceAction).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith("/api/prevencion/capa/evidence", expect.objectContaining({ method: "POST" }))
    expect(addPpaEvidenceAction).toHaveBeenCalledWith(expect.objectContaining({
      ppaId: "p1", actionId: "c1", kind: "photo", reference: "storage/capa-evidence/foto.jpg", checksumSha256: checksum,
    }))
    vi.unstubAllGlobals()
  })
})
