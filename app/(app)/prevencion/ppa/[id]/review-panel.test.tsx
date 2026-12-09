// @vitest-environment jsdom
/**
 * UIUX-241 — la decisión se pide ANTES de los campos que sólo aplican al
 * aprobar/corregir. Antes la revisión de un PPA detenido pedía recorrer acción
 * correctiva, responsable, rol, plazo y prioridad para llegar a «Rechazar
 * inicio», cuyos cinco campos no se usan al rechazar.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../actions", () => ({ reviewPpaAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { ReviewPanel } from "./review-panel"

afterEach(cleanup)

function renderPanel() {
  return render(<ReviewPanel ppaId="p1" detenido worksiteAdminContratoLabel={null} />)
}

describe("ReviewPanel", () => {
  it("pide la decisión antes que los campos de la acción correctiva", () => {
    renderPanel()
    const group = screen.getByRole("group", { name: /Decisión/ })
    const accion = screen.getByLabelText("Acción correctiva")
    expect(group.compareDocumentPosition(accion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Antes la tarjeta llegaba deshabilitada hasta completar esos campos.
    expect(screen.getByRole("button", { name: /Definir corrección/ })).toBeEnabled()
  })

  it("con «Rechazar inicio» sólo pide el motivo: los cinco campos de la CAPA no aplican", () => {
    renderPanel()
    fireEvent.click(screen.getByRole("button", { name: /Rechazar inicio/ }))
    expect(screen.getByLabelText(/Motivo del rechazo/)).toBeInTheDocument()
    expect(screen.queryByLabelText("Acción correctiva")).toBeNull()
    expect(screen.queryByLabelText("Rol responsable")).toBeNull()
    expect(screen.queryByLabelText("Prioridad")).toBeNull()
  })

  it("«Definir corrección» no se bloquea esperando datos que aún no se pidieron", () => {
    renderPanel()
    expect(screen.getByRole("button", { name: /Definir corrección/ })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: /Definir corrección/ }))
    expect(screen.getByLabelText("Acción correctiva")).toBeInTheDocument()
  })

  it("el rechazo sin motivo marca el campo, no sólo un toast", () => {
    renderPanel()
    fireEvent.click(screen.getByRole("button", { name: /Rechazar inicio/ }))
    fireEvent.click(screen.getByRole("button", { name: "Registrar revisión" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Explica por qué se rechaza el trabajo en al menos 10 caracteres")
  })

  it("el responsable sugiere a las personas de la faena y acepta otro nombre escrito (UIUX-241)", () => {
    render(<ReviewPanel ppaId="p1" detenido worksiteAdminContratoLabel={null} responsibleNames={["Ana Pérez", "Luis Soto"]} />)
    fireEvent.click(screen.getByRole("button", { name: /Definir corrección/ }))
    const field = screen.getByRole("combobox", { name: "Responsable" })
    fireEvent.focus(field)
    expect(screen.getByRole("option", { name: "Ana Pérez" })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "Luis Soto" })).toBeInTheDocument()

    // Alguien de la contratista que no tiene cuenta: se escribe y queda al salir del campo.
    fireEvent.change(field, { target: { value: "Supervisor Contratista" } })
    fireEvent.blur(field)
    expect(field).toHaveValue("Supervisor Contratista")
  })

  it("sin elegir decisión el error queda en el grupo, no en un aviso efímero", () => {
    renderPanel()
    fireEvent.click(screen.getByRole("button", { name: "Registrar revisión" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Selecciona una decisión.")
  })
})
