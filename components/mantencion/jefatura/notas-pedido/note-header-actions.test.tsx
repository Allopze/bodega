// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NoteHeaderActions } from "./note-header-actions"

const { refresh, actions, toastSuccess } = vi.hoisted(() => ({
  refresh: vi.fn(),
  actions: {
    resolveNoteItemFromStockAction: vi.fn(),
    rejectNoteItemAction: vi.fn(),
    voidPartsNoteAction: vi.fn(),
    acceptPartsNoteAction: vi.fn(),
    holdPartsNoteAction: vi.fn(),
    rejectPartsNoteAction: vi.fn(),
    reopenPartsNoteAction: vi.fn(),
  },
  toastSuccess: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("@/app/(app)/mantencion/notas-pedido/actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn() } }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("NoteHeaderActions", () => {
  const mount = (keys: React.ComponentProps<typeof NoteHeaderActions>["actions"]) => render(<NoteHeaderActions noteId="n1" code="NP-2026-0001" actions={keys} />)
  const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent)

  it("muestra sólo las acciones que se le pasan, en su orden, y nada si no hay ninguna", () => {
    mount(["aceptar", "en_espera", "rechazar", "anular"])
    expect(buttons()).toEqual(["Aceptar y enviar a compra", "Poner en espera", "Rechazar nota", "Anular nota"])
    cleanup()
    mount(["reabrir"])
    expect(buttons()).toEqual(["Reabrir"])
    cleanup()
    const { container } = mount([])
    expect(container.textContent).toBe("")
  })

  it("«Aceptar» llama a la acción de inmediato: sin diálogo de confirmación ni motivo", async () => {
    actions.acceptPartsNoteAction.mockResolvedValue({ ok: true, message: "La nota NP-2026-0001 quedó aceptada." })
    mount(["aceptar"])
    fireEvent.click(screen.getByRole("button", { name: "Aceptar y enviar a compra" }))
    await waitFor(() => expect(actions.acceptPartsNoteAction).toHaveBeenCalledWith({ noteId: "n1" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(toastSuccess).toHaveBeenCalledWith("La nota NP-2026-0001 quedó aceptada.")
  })

  it("«Aceptar y enviar a compra» deja a la vista el enlace a la solicitud que salió, o avisa que quedó esperando aprobación", async () => {
    actions.acceptPartsNoteAction.mockResolvedValue({
      ok: true, message: "Aceptada. 2 líneas a Compras (SOL-2026-0007).",
      data: { requestId: "rq-7", requestCode: "SOL-2026-0007", approved: true },
    })
    mount(["aceptar"])
    fireEvent.click(screen.getByRole("button", { name: "Aceptar y enviar a compra" }))
    const link = await screen.findByRole("link", { name: "SOL-2026-0007" })
    expect(link.getAttribute("href")).toBe("/solicitudes/rq-7")
    expect(screen.getByText(/Quedó en Compras con la solicitud/)).toBeTruthy()
    cleanup()

    actions.acceptPartsNoteAction.mockResolvedValue({
      ok: true, message: "Aceptada. La solicitud SOL-2026-0008 quedó enviada a aprobación: No tienes acceso a esta faena.",
      data: { requestId: "rq-8", requestCode: "SOL-2026-0008", approved: false },
    })
    mount(["aceptar"])
    fireEvent.click(screen.getByRole("button", { name: "Aceptar y enviar a compra" }))
    expect((await screen.findByRole("link", { name: "SOL-2026-0008" })).getAttribute("href")).toBe("/solicitudes/rq-8")
    expect(screen.getByText(/Quedó esperando aprobación en la solicitud/)).toBeTruthy()
  })

  it("si «Aceptar» se rechaza por algo que no es un conflicto (un permiso), la página no se refresca ni se cierra nada", async () => {
    actions.acceptPartsNoteAction.mockResolvedValue({ ok: false, message: "No tienes permiso para resolver notas de pedido." })
    mount(["aceptar"])
    fireEvent.click(screen.getByRole("button", { name: "Aceptar y enviar a compra" }))
    await waitFor(() => expect(actions.acceptPartsNoteAction).toHaveBeenCalled())
    expect(refresh).not.toHaveBeenCalled()
  })

  it.each([
    ["Poner en espera", "holdPartsNoteAction", "Poner NP-2026-0001 en espera", "Nota en espera"],
    ["Rechazar nota", "rejectPartsNoteAction", "Rechazar NP-2026-0001", "Nota rechazada"],
    ["Anular nota", "voidPartsNoteAction", "Anular NP-2026-0001", "Nota anulada"],
    ["Reabrir", "reopenPartsNoteAction", "Reabrir NP-2026-0001", "Nota reabierta"],
  ] as const)("«%s» pide un motivo de al menos 10 caracteres antes de llamar a %s", async (label, action, title, success) => {
    actions[action].mockResolvedValue({ ok: true })
    mount([label === "Poner en espera" ? "en_espera" : label === "Rechazar nota" ? "rechazar" : label === "Anular nota" ? "anular" : "reabrir"])
    fireEvent.click(screen.getByRole("button", { name: label }))
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByText(title)).toBeTruthy()
    const submit = dialog.getByRole("button", { name: label }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo/ }), { target: { value: "no" } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo/ }), { target: { value: "  Falta confirmar el equipo  " } })
    fireEvent.click(submit)
    await waitFor(() => expect(actions[action]).toHaveBeenCalledWith({ noteId: "n1", reason: "Falta confirmar el equipo" }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(success))
  })

  it("el rechazo del servidor queda dentro del diálogo, con lo escrito, y el diálogo sigue abierto", async () => {
    actions.voidPartsNoteAction.mockResolvedValue({ ok: false, message: "«Filtro» tiene una compra en curso: anula esa solicitud antes de anular la nota NP-2026-0001." })
    mount(["anular"])
    fireEvent.click(screen.getByRole("button", { name: "Anular nota" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.change(dialog.getByRole("textbox", { name: /Motivo/ }), { target: { value: "Se pidió para el equipo equivocado" } })
    fireEvent.click(dialog.getByRole("button", { name: "Anular nota" }))
    expect((await dialog.findByRole("alert")).textContent).toContain("tiene una compra en curso")
    expect((dialog.getByRole("textbox", { name: /Motivo/ }) as HTMLTextAreaElement).value).toBe("Se pidió para el equipo equivocado")
  })
})

describe("el impedimento para anular enlaza sólo lo que quien mira puede abrir (M1, UI-NP-1)", () => {
  const otBlocker = { reason: "r", text: "libérala en la OT", linkLabel: "OT-BIO-0001", href: "/mantencion/ot/ot-1", target: "ot" as const }
  const requestBlocker = { reason: "r", text: "Anula primero la solicitud", linkLabel: "SOL-0007", href: "/solicitudes/req-7", target: "solicitud" as const }

  it("con permiso de la OT el folio enlaza la OT; sin él queda como texto", () => {
    const { unmount } = render(<NoteHeaderActions noteId="n1" code="NP-1" actions={["anular"]} voidBlocker={otBlocker} canOpenWorkOrder />)
    expect(screen.getByRole("link", { name: "OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    unmount()
    render(<NoteHeaderActions noteId="n1" code="NP-1" actions={["anular"]} voidBlocker={otBlocker} canOpenRequests />)
    expect(screen.queryByRole("link", { name: "OT-BIO-0001" })).toBeNull()
    expect(screen.getByText("OT-BIO-0001")).toBeTruthy()
  })

  it("una solicitud sólo se enlaza con permiso de solicitudes, no con el de la OT", () => {
    const { unmount } = render(<NoteHeaderActions noteId="n1" code="NP-1" actions={["anular"]} voidBlocker={requestBlocker} canOpenWorkOrder />)
    expect(screen.queryByRole("link", { name: "SOL-0007" })).toBeNull()
    unmount()
    render(<NoteHeaderActions noteId="n1" code="NP-1" actions={["anular"]} voidBlocker={requestBlocker} canOpenRequests />)
    expect(screen.getByRole("link", { name: "SOL-0007" }).getAttribute("href")).toBe("/solicitudes/req-7")
  })
})

describe("aceptar sobre una nota que cambió refresca la cabecera (M4)", () => {
  it("si el servidor dice que la nota ya no admite la acción, la pantalla se refresca", async () => {
    actions.acceptPartsNoteAction.mockResolvedValue({ ok: false, message: "La nota NP-1 está cerrada: no se puede aceptar.", stale: true })
    render(<NoteHeaderActions noteId="n1" code="NP-1" actions={["aceptar"]} />)
    fireEvent.click(screen.getByRole("button", { name: "Aceptar y enviar a compra" }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })
})
