// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

const { closeAction, toast, push } = vi.hoisted(() => ({
  closeAction: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  push: vi.fn(),
}))
vi.mock("../actions", () => ({ closeCommitteeMeetingAction: closeAction }))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }))

import { CloseMeetingDialog } from "./committee-minutes-dialog"

const members = [
  { id: "m-1", workerName: "Ana Pérez", representation: "company", seat: "titular", role: null, status: "active" },
  { id: "m-2", workerName: "Beto Rojas", representation: "workers", seat: "titular", role: null, status: "active" },
]
const meeting = { id: "mt-1", code: "CPHS-2026-0001", triggerRef: null, requiresSignedMinutes: false, version: 3 }
const MINUTES = "Se revisó el accidente y se acordó reforzar la señalética."
const DRAFT_KEY = "chome:draft:cphs-acta:mt-1"

function renderDialog(userId: string | null = "u-1") {
  return render(<CloseMeetingDialog meeting={meeting} members={members} assignees={[]} userId={userId} />)
}
async function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Cerrar acta" }))
  return screen.findByRole("dialog", { name: /Cerrar acta CPHS-2026-0001/ })
}
const minutesField = () => screen.getByRole("textbox", { name: /^Acta/ }) as HTMLTextAreaElement
const typeMinutes = (value = MINUTES) => fireEvent.change(minutesField(), { target: { value } })

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })
afterEach(cleanup)

describe("cierre de acta: no perder lo tecleado (F51)", () => {
  it("Esc con el acta tecleada pregunta antes de cerrar y «Seguir editando» conserva el texto", async () => {
    renderDialog()
    const dialog = await openDialog()
    typeMinutes()
    fireEvent.keyDown(dialog, { key: "Escape" })

    const confirm = await screen.findByRole("dialog", { name: "El acta todavía no está cerrada" })
    expect(within(confirm).getByText(/queda como borrador en este equipo/)).toBeTruthy()
    fireEvent.click(within(confirm).getByRole("button", { name: "Seguir editando" }))

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "El acta todavía no está cerrada" })).toBeNull())
    expect(screen.getByRole("dialog", { name: /Cerrar acta CPHS-2026-0001/ })).toBeTruthy()
    expect(minutesField().value).toBe(MINUTES)
  })

  it("sin nada tecleado, Esc cierra sin preguntar y no deja borrador", async () => {
    renderDialog()
    const dialog = await openDialog()
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("«Cerrar y guardar borrador» deja el texto a mano: reabrir y recargar la página lo devuelven", async () => {
    const first = renderDialog()
    const dialog = await openDialog()
    typeMinutes()
    fireEvent.keyDown(dialog, { key: "Escape" })
    const confirm = await screen.findByRole("dialog", { name: "El acta todavía no está cerrada" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Cerrar y guardar borrador" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}").values.minutes).toBe(MINUTES)

    // Reabrir en la misma página.
    await openDialog()
    expect(minutesField().value).toBe(MINUTES)
    first.unmount()

    // Recargar: otro montaje lee el borrador y avisa que no se envió.
    renderDialog()
    await openDialog()
    await waitFor(() => expect(minutesField().value).toBe(MINUTES))
    expect(screen.getByText(/Guardado en este equipo.*Aún no se envió/)).toBeTruthy()
    expect(screen.getByText("El acta firmada no se guarda en el borrador: vuelve a adjuntarla.")).toBeTruthy()
  })

  it("el borrador es de quien lo tecleó: otra persona no lo ve", async () => {
    const first = renderDialog("u-1")
    await openDialog()
    typeMinutes()
    first.unmount()

    renderDialog("u-2")
    await openDialog()
    expect(minutesField().value).toBe("")
  })

  it("«Descartar borrador» vacía el formulario y el almacenamiento", async () => {
    renderDialog()
    await openDialog()
    typeMinutes()
    await waitFor(() => expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Descartar borrador" }))
    expect(minutesField().value).toBe("")
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("si el almacenamiento está bloqueado, la confirmación dice que lo escrito se pierde", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("cuota") })
    try {
      renderDialog()
      const dialog = await openDialog()
      typeMinutes()
      fireEvent.keyDown(dialog, { key: "Escape" })
      const confirm = await screen.findByRole("dialog", { name: "El acta todavía no está cerrada" })
      expect(within(confirm).getByText(/se pierde/)).toBeTruthy()
      expect(within(confirm).getByRole("button", { name: "Cerrar y perder lo escrito" })).toBeTruthy()
    } finally {
      setItem.mockRestore()
    }
  })
})

describe("cierre de acta: confirmar que quedó (F79)", () => {
  async function fillAndSubmit() {
    const dialog = await openDialog()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Ana Pérez/ }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Beto Rojas/ }))
    typeMinutes()
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar acuerdo" }))
    const [description, action] = within(dialog).getAllByRole("textbox").filter((node) => node.tagName === "TEXTAREA").slice(-2) as HTMLTextAreaElement[]
    fireEvent.change(description!, { target: { value: "Reforzar la señalética" } })
    fireEvent.change(action!, { target: { value: "Instalar letreros" } })
    fireEvent.submit(dialog.querySelector("form")!)
  }

  it("al cerrar el acta avisa «Acta … cerrada» con enlace a «Ver acta», limpia el borrador y propone el plazo a 30 días", async () => {
    closeAction.mockResolvedValue({ ok: true })
    renderDialog()
    await fillAndSubmit()

    await waitFor(() => expect(closeAction).toHaveBeenCalledTimes(1))
    expect(closeAction).toHaveBeenCalledWith(expect.objectContaining({
      meetingId: "mt-1",
      expectedVersion: 3,
      minutes: MINUTES,
      attendedMemberIds: ["m-1", "m-2"],
      agreements: [expect.objectContaining({
        description: "Reforzar la señalética",
        actionDescription: "Instalar letreros",
        targetDate: addDaysToPlainDate(todayInChile(), 30),
      })],
    }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Acta CPHS-2026-0001 cerrada.", expect.objectContaining({ action: expect.objectContaining({ label: "Ver acta" }) })))
    const options = toast.success.mock.calls[0]![1] as { action: { onClick: () => void } }
    options.action.onClick()
    expect(push).toHaveBeenCalledWith("/prevencion/cphs/reuniones/mt-1/print")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("si el servidor rechaza, el cuadro sigue abierto con el motivo y lo tecleado queda guardado", async () => {
    closeAction.mockResolvedValue({ ok: false, message: "La sesión no alcanzó quórum." })
    renderDialog()
    await fillAndSubmit()

    expect(await screen.findByText("La sesión no alcanzó quórum.")).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()
    expect(minutesField().value).toBe(MINUTES)
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull()
  })
})

describe("cierre de acta: también como reunión post accidente (IR-10, F53)", () => {
  const incidentMeeting = { ...meeting, triggerRef: "incident:inc-1" }
  const reinstruction = () => screen.getByRole("textbox", { name: /Reinstrucción de la persona/ }) as HTMLTextAreaElement

  async function openIncidentMeeting() {
    render(<CloseMeetingDialog meeting={incidentMeeting} members={members} assignees={[]} userId="u-1" />)
    return openDialog()
  }

  it("sólo se ofrece cuando la sesión nace de un incidente", async () => {
    renderDialog()
    await openDialog()
    expect(screen.queryByRole("checkbox", { name: "Registrar también como reunión post accidente" })).toBeNull()
  })

  it("al marcarla precarga desde el acta, pide la reinstrucción y envía la reunión junto con el acta", async () => {
    closeAction.mockResolvedValue({ ok: true, data: { postAccident: { recorded: true } } })
    const dialog = await openIncidentMeeting()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Ana Pérez/ }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Beto Rojas/ }))
    typeMinutes()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Registrar también como reunión post accidente" }))

    expect((within(dialog).getByRole("textbox", { name: /Revisión de causas y medidas con la persona/ }) as HTMLTextAreaElement).value).toBe(MINUTES)
    // Falta la reinstrucción de la persona: no sale del acta, así que no se puede cerrar todavía.
    expect(screen.getByText(/Falta las nuevas medidas, la reinstrucción de la persona/)).toBeTruthy()
    expect((within(dialog).getByRole("button", { name: "Cerrar acta" }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(within(dialog).getByRole("textbox", { name: /Nuevas medidas acordadas/ }), { target: { value: "Instalar resguardo fijo" } })
    fireEvent.change(reinstruction(), { target: { value: "Reinstruida por la jefatura el día del reintegro" } })
    expect((within(dialog).getByRole("button", { name: "Cerrar acta" }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.submit(dialog.querySelector("form")!)

    await waitFor(() => expect(closeAction).toHaveBeenCalledTimes(1))
    expect(closeAction).toHaveBeenCalledWith(expect.objectContaining({
      postAccidentMeeting: {
        reintegrationDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        causesReviewed: MINUTES,
        newMeasures: "Instalar resguardo fijo",
        reinstruction: "Reinstruida por la jefatura el día del reintegro",
      },
    }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Acta CPHS-2026-0001 cerrada.", expect.objectContaining({
      description: "También quedó registrada la reunión post accidente en el expediente.",
    })))
  })

  it("sin marcar la casilla no envía la reunión y el aviso del acta no menciona nada más", async () => {
    closeAction.mockResolvedValue({ ok: true, data: { postAccident: null } })
    const dialog = await openIncidentMeeting()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Ana Pérez/ }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Beto Rojas/ }))
    typeMinutes()
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(closeAction).toHaveBeenCalledTimes(1))
    expect(closeAction.mock.calls[0]![0].postAccidentMeeting).toBeNull()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Acta CPHS-2026-0001 cerrada.", expect.objectContaining({ description: undefined })))
  })

  it("si el expediente no admitió la reunión, el acta queda cerrada y el aviso dice por qué no se registró", async () => {
    closeAction.mockResolvedValue({ ok: true, data: { postAccident: { recorded: false, message: "El incidente está cerrado." } } })
    const dialog = await openIncidentMeeting()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Ana Pérez/ }))
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Beto Rojas/ }))
    typeMinutes()
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Registrar también como reunión post accidente" }))
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Nuevas medidas acordadas/ }), { target: { value: "Instalar resguardo fijo" } })
    fireEvent.change(reinstruction(), { target: { value: "Reinstruida por la jefatura" } })
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Acta CPHS-2026-0001 cerrada.", expect.objectContaining({
      description: "El acta quedó cerrada, pero la reunión post accidente no se registró: El incidente está cerrado. Regístrala desde la etapa 7 del expediente.",
    })))
  })
})
