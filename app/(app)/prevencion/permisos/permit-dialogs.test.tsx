// @vitest-environment jsdom
/**
 * Layout 5 / A3: "Nuevo tipo" y "Nuevo permiso" eran dos botones en la barra
 * de filtros. Ahora hay un "Nuevo" junto a Exportar que pregunta qué crear, con
 * el gateo de siempre: tipo con `permits:manage`; permiso con
 * `permits:request`, un tipo activo y una faena.
 */
import type { ComponentProps } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const actions = vi.hoisted(() => ({
  createPermitTypeAction: vi.fn(async () => ({ ok: true })),
  createWorkPermitAction: vi.fn(async () => ({ ok: true })),
  listPermitRiskOptionsAction: vi.fn(async () => ({
    ok: true as const,
    options: [
      { id: "re-1", rowNumber: 1, hazard: "Caída de altura", risk: "Fractura", level: "intolerable", levelLabel: "Intolerable", controls: ["Arnés"] },
      { id: "re-2", rowNumber: 2, hazard: "Contacto eléctrico", risk: null, level: "moderate", levelLabel: "Moderado", controls: [] },
    ],
  })),
  seedChomePermitTypesAction: vi.fn(async () => ({ ok: true, message: "Se cargaron 5 tipo(s) de permiso: ALT, CAL, ECF, LOTO, IZA." })),
}))
vi.mock("./actions", () => actions)

import { PermitCreateButton, SeedChomeTypesButton } from "./permit-dialogs"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const types = [{
  id: "t-1", code: "ALT", name: "Trabajo en altura", requiresIsolation: false, requiresMeasurement: false,
  requiresJsa: true, requiresCrewAcknowledgement: true, maxDurationHours: 8,
}]
const worksites = [{ id: "ws-1", name: "Faena A" }]

function renderButton(props: { canManage: boolean; canRequest: boolean; types?: ComponentProps<typeof PermitCreateButton>["types"]; supervisors?: ComponentProps<typeof PermitCreateButton>["supervisors"] }) {
  return render(<PermitCreateButton
    canManage={props.canManage}
    canRequest={props.canRequest}
    types={props.types ?? types}
    worksites={worksites}
    workers={[]}
    supervisors={props.supervisors ?? [{ id: "u-1", name: "Yo", worksiteIds: ["ws-1"] }, { id: "u-2", name: "Otra persona", worksiteIds: ["ws-1"] }]}
    currentUserId="u-1"
  />)
}

describe("PermitCreateButton", () => {
  it("con los dos permisos pregunta qué crear", () => {
    renderButton({ canManage: true, canRequest: true })
    expect(screen.queryByRole("button", { name: "Nuevo tipo" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Nuevo permiso" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo" }))
    const chooser = screen.getByRole("dialog", { name: "¿Qué quieres crear?" })
    expect(Array.from(chooser.querySelectorAll("[data-choice]")).map((node) => node.getAttribute("data-choice"))).toEqual(["permiso", "tipo"])
  })

  it("el permiso abierto desde el selector trae el inicio prellenado", async () => {
    renderButton({ canManage: true, canRequest: true })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo" }))
    fireEvent.click(within(screen.getByRole("dialog", { name: "¿Qué quieres crear?" })).getByRole("button", { name: /Permiso de trabajo/ }))
    const start = await screen.findByLabelText(/Inicio planificado/)
    await expect.poll(() => (start as HTMLInputElement).value).not.toBe("")
  })

  it("sin tipos activos, quien sólo solicita no ve alta", () => {
    const { container } = renderButton({ canManage: false, canRequest: true, types: [] })
    expect(container).toBeEmptyDOMElement()
  })

  it("con sólo manage abre directo el tipo", () => {
    renderButton({ canManage: true, canRequest: false })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo tipo" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })
})

describe("Tanda 3 · tipos de Chome y vínculo con la MIPER", () => {
  const alturaType = {
    id: "t-alt", code: "ALT", name: "Trabajo en altura", requiresIsolation: false, requiresMeasurement: false,
    requiresJsa: true, requiresCrewAcknowledgement: true, maxDurationHours: 8, category: "altura",
    minimumControls: ["Arnés certificado", "Plan de rescate"],
  }

  it("el alta de tipo deja elegir la categoría, pide controles mínimos y el ejemplo cita el DS 44, arts. 9-10", () => {
    renderButton({ canManage: true, canRequest: false })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo tipo" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByLabelText("Categoría del tipo de permiso")).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Controles mínimos/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Fundamento normativo/)).toHaveAttribute("placeholder", "DS 44, arts. 9-10")
  })

  it("envía la categoría y los controles mínimos del tipo, uno por línea", async () => {
    renderButton({ canManage: true, canRequest: false })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo tipo" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/^Código/), { target: { value: "TIPO-X" } })
    fireEvent.change(within(dialog).getByLabelText(/^Nombre/), { target: { value: "Tipo de prueba" } })
    fireEvent.change(within(dialog).getByLabelText(/Controles mínimos/), { target: { value: "Extintor al alcance\n\n Vigía designado " } })
    fireEvent.change(within(dialog).getByLabelText(/Fundamento normativo/), { target: { value: "DS 44, arts. 9-10" } })
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(actions.createPermitTypeAction).toHaveBeenCalledTimes(1))
    expect(actions.createPermitTypeAction).toHaveBeenCalledWith(expect.objectContaining({
      category: "otro", minimumControls: ["Extintor al alcance", "Vigía designado"],
    }))
  })

  it("un permiso de categoría crítica pide un peligro de la MIPER antes de poder crearse", async () => {
    renderButton({ canManage: false, canRequest: true, types: [alturaType] })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }))
    const dialog = screen.getByRole("dialog")
    await waitFor(() => expect(actions.listPermitRiskOptionsAction).toHaveBeenCalledWith("ws-1"))
    expect(await within(dialog).findByText("Caída de altura")).toBeInTheDocument()
    expect(within(dialog).getByText(/Este tipo de permiso exige al menos un peligro/)).toBeInTheDocument()
    expect(within(dialog).getByText(/agrega 2 controles obligatorios/)).toBeInTheDocument()
    const create = within(dialog).getByRole("button", { name: "Crear permiso" })
    expect(create).toBeDisabled()

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Vincular el peligro Contacto eléctrico" }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Vincular el peligro Caída de altura" }))
    expect(create).toBeEnabled()
    expect(within(dialog).getByText("Principal")).toBeInTheDocument()
  })

  it("el primer peligro marcado es el principal y viaja con todos los vinculados", async () => {
    renderButton({ canManage: false, canRequest: true, types: [alturaType] })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Caída de altura")
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Vincular el peligro Contacto eléctrico" }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Vincular el peligro Caída de altura" }))
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(actions.createWorkPermitAction).toHaveBeenCalledTimes(1))
    expect(actions.createWorkPermitAction).toHaveBeenCalledWith(expect.objectContaining({
      riskEntryId: "re-2", riskEntryIds: ["re-2", "re-1"], ptsDocumentId: null,
    }))
  })

  it("PT-4: sugiere al solicitante como supervisor, no al primero de la lista, y dice qué falta", async () => {
    renderButton({ canManage: false, canRequest: true, types: [alturaType], supervisors: [{ id: "u-2", name: "Otra persona", worksiteIds: ["ws-1"] }] })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Caída de altura")
    const create = within(dialog).getByRole("button", { name: "Crear permiso" })
    expect(create).toBeDisabled()
    expect(create).toHaveAttribute("aria-describedby", "permit-create-missing")
    expect(within(dialog).getByText(/Falta: supervisor, peligro de la MIPER vigente\./)).toBeInTheDocument()
  })

  it("un tipo «otro» no exige peligro", async () => {
    renderButton({ canManage: false, canRequest: true, types: [{ ...alturaType, category: "otro", minimumControls: [] }] })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Caída de altura")
    expect(within(dialog).getByText(/Opcional para este tipo/)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Crear permiso" })).toBeEnabled()
    expect(within(dialog).getByText(/Tú, como solicitante/)).toBeInTheDocument()
  })

  it("PT-5: cada peligro dice si precarga el AST", async () => {
    renderButton({ canManage: false, canRequest: true, types: [alturaType] })
    fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Caída de altura")
    expect(within(dialog).getByText("Precarga el AST")).toBeInTheDocument()
    expect(within(dialog).getByText("Sin controles: AST a mano")).toBeInTheDocument()
  })

  it("la variante primary es el botón principal", () => {
    render(<SeedChomeTypesButton variant="primary" />)
    expect(screen.getByRole("button", { name: "Cargar tipos de Chome" })).toBeTruthy()
  })

  it("«Cargar tipos de Chome» llama la acción de carga y avisa el resultado", async () => {
    render(<SeedChomeTypesButton />)
    fireEvent.click(screen.getByRole("button", { name: "Cargar tipos de Chome" }))
    await waitFor(() => expect(actions.seedChomePermitTypesAction).toHaveBeenCalledTimes(1))
  })
})
