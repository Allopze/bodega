// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { writeLocalFormDraft } from "@/lib/pwa/local-form-draft"

const { recordAction, toast, push } = vi.hoisted(() => ({
  recordAction: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  push: vi.fn(),
}))
vi.mock("../actions", () => ({ recordHeldCommitteeMeetingAction: recordAction, closeCommitteeMeetingAction: vi.fn(), scheduleCommitteeMeetingAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }))
// El archivo firmado se sube por red: aquí basta un botón que entregue la ruta ya subida.
vi.mock("@/components/prevention/evidence-field", () => ({
  EvidenceField: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange("storage/cphs-evidence/acta-firmada.pdf")}>Adjuntar acta firmada</button>
  ),
}))

import { RecordHeldMeetingDialog } from "./committee-held-meeting-dialog"

const members = [
  { id: "m-1", workerName: "Ana Pérez", representation: "company", seat: "titular", role: null, status: "active" },
  { id: "m-2", workerName: "Beto Rojas", representation: "workers", seat: "titular", role: null, status: "active" },
]
const MINUTES = "Se revisó el accidente y se acordó reforzar la señalética."
const DRAFT_KEY = "chome:draft:cphs-sesion-realizada:c-1"

const suggestion = (id: string, reason: "accidente_grave" | "accidente_fatal" = "accidente_grave") => ({ id, reason, sourceRef: `incident:inc-${id}`, createdAt: "2026-12-01T15:00:00.000Z" })
const renderDialog = (userId: string | null = "u-1", suggestions: ReturnType<typeof suggestion>[] = []) => render(<RecordHeldMeetingDialog committeeId="c-1" members={members} assignees={[]} userId={userId} suggestions={suggestions} />)
async function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Registrar sesión realizada" }))
  return screen.findByRole("dialog", { name: "Registrar sesión realizada" })
}
const minutesField = () => screen.getByRole("textbox", { name: /^Acta/ }) as HTMLTextAreaElement
const submitButton = () => screen.getByRole("button", { name: "Registrar sesión" }) as HTMLButtonElement

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })
afterEach(cleanup)

describe("«Registrar sesión realizada» en un paso (CPHS-5, F50)", () => {
  it("explica que no avisa a nadie y no pide convocar antes", async () => {
    renderDialog()
    const dialog = await openDialog()
    expect(within(dialog).getByText(/No se avisa a los integrantes/)).toBeTruthy()
    expect(within(dialog).queryByRole("button", { name: /Convocar/ })).toBeNull()
  })

  it("«Marcar a todos presentes» marca a cada integrante, alcanza el quórum y se deshace con «Quitar a todos»", async () => {
    renderDialog()
    const dialog = await openDialog()
    expect(within(dialog).getByText("No alcanzado")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "Marcar a todos presentes" }))
    expect(within(dialog).getByText("Alcanzado")).toBeTruthy()
    for (const name of [/Ana Pérez/, /Beto Rojas/]) expect((within(dialog).getByRole("checkbox", { name }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(dialog).getByRole("button", { name: "Quitar a todos" }))
    expect(within(dialog).getByText("No alcanzado")).toBeTruthy()
  })

  it("no deja registrar sin quórum ni sin el acta firmada, y con ambos envía todo en una sola acción", async () => {
    recordAction.mockResolvedValue({ ok: true, data: { meetingId: "mt-9", code: "CPHS-2026-0009" } })
    renderDialog()
    const dialog = await openDialog()
    typeMinutes()
    expect(submitButton().disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole("button", { name: "Marcar a todos presentes" }))
    expect(submitButton().disabled).toBe(true) // falta el acta firmada
    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    expect(submitButton().disabled).toBe(false)

    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar acuerdo" }))
    const [description, action] = within(dialog).getAllByRole("textbox").filter((node) => node.tagName === "TEXTAREA").slice(-2) as HTMLTextAreaElement[]
    fireEvent.change(description!, { target: { value: "Reforzar la señalética" } })
    fireEvent.change(action!, { target: { value: "Instalar letreros" } })
    fireEvent.submit(dialog.querySelector("form")!)

    await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1))
    expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({
      committeeId: "c-1",
      meetingType: "ordinary",
      extraordinaryReason: null,
      triggerRef: null,
      agenda: null,
      minutes: MINUTES,
      minutesPath: "storage/cphs-evidence/acta-firmada.pdf",
      attendedMemberIds: ["m-1", "m-2"],
      // D45: el plazo del acuerdo parte en 30 días corridos.
      agreements: [expect.objectContaining({ targetDate: addDaysToPlainDate(todayInChile(), 30) })],
    }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sesión CPHS-2026-0009 registrada y acta cerrada.", expect.objectContaining({ action: expect.objectContaining({ label: "Ver acta" }) })))
    ;(toast.success.mock.calls[0]![1] as { action: { onClick: () => void } }).action.onClick()
    expect(push).toHaveBeenCalledWith("/prevencion/cphs/reuniones/mt-9/print")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("el cuadro se cierra con lo tecleado sólo tras confirmar, y el borrador devuelve incluso el tipo y el motivo", async () => {
    writeLocalFormDraft("cphs-sesion-realizada:c-1", { userId: "u-1" }, {
      heldAt: "2026-12-10T10:00", minutes: MINUTES, attendedMemberIds: ["m-1", "m-2"], excuses: "{}", agreements: "[]", rulings: "[]",
      extras: JSON.stringify({ meetingType: "extraordinary", reason: "accidente_grave", triggerRef: "incident:inc-1" }),
    })
    recordAction.mockResolvedValue({ ok: true, data: { meetingId: "mt-9", code: "CPHS-2026-0009" } })
    renderDialog()
    const dialog = await openDialog()
    await waitFor(() => expect(minutesField().value).toBe(MINUTES))
    expect(within(dialog).getByRole("combobox", { name: /Motivo de la reunión extraordinaria/ })).toHaveTextContent("Accidente grave")
    expect((within(dialog).getByRole("textbox", { name: /Hecho que la origina/ }) as HTMLInputElement).value).toBe("incident:inc-1")

    // Esc no la descarta sin avisar.
    fireEvent.keyDown(dialog, { key: "Escape" })
    const confirm = await screen.findByRole("dialog", { name: "La sesión todavía no está registrada" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Seguir editando" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "La sesión todavía no está registrada" })).toBeNull())

    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1))
    expect(recordAction).toHaveBeenCalledWith(expect.objectContaining({
      meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-1",
    }))
  })

  it("si el servidor rechaza, el cuadro sigue abierto con el motivo y no se anuncia nada", async () => {
    recordAction.mockResolvedValue({ ok: false, message: "La asistencia sólo admite integrantes de este comité." })
    renderDialog()
    const dialog = await openDialog()
    typeMinutes()
    fireEvent.click(within(dialog).getByRole("button", { name: "Marcar a todos presentes" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    fireEvent.submit(dialog.querySelector("form")!)
    expect(await screen.findByText("La asistencia sólo admite integrantes de este comité.")).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()
    expect(minutesField().value).toBe(MINUTES)
  })
})

function typeMinutes() {
  fireEvent.change(minutesField(), { target: { value: MINUTES } })
}

describe("«Registrar sesión realizada» resuelve la reunión extraordinaria por decidir (F47)", () => {
  async function fillAndSubmit(dialog: HTMLElement) {
    typeMinutes()
    fireEvent.click(within(dialog).getByRole("button", { name: "Marcar a todos presentes" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1))
    return recordAction.mock.calls[0]![0] as Record<string, unknown>
  }
  const suggestionSelect = (dialog: HTMLElement) => within(dialog).getByRole("combobox", { name: /Reunión extraordinaria por decidir/ })

  beforeEach(() => recordAction.mockResolvedValue({ ok: true, data: { meetingId: "mt-9", code: "CPHS-2026-0009" } }))

  it("con exactamente una por decidir parte elegida, con su tipo, motivo y hecho, y la envía; abrir el cuadro no deja borrador", async () => {
    renderDialog("u-1", [suggestion("s1")])
    const dialog = await openDialog()
    expect(suggestionSelect(dialog)).toHaveTextContent(/Accidente grave · Incidente reportado/)
    // El tipo y el motivo son los de la sugerencia: no se pueden cambiar a la vez.
    expect(within(dialog).getByRole("combobox", { name: /^Tipo/ })).toBeDisabled()
    expect(within(dialog).getByRole("combobox", { name: /Motivo de la reunión extraordinaria/ })).toBeDisabled()
    expect((within(dialog).getByRole("textbox", { name: /Hecho que la origina/ }) as HTMLInputElement).value).toBe("incident:inc-s1")
    // Lección 6: una preselección no es «cambios sin guardar».
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()

    const payload = await fillAndSubmit(dialog)
    expect(payload).toMatchObject({ meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-s1", suggestionId: "s1" })
  })

  it("el gatillo de la sugerencia ofrece también registrar la reunión post accidente", async () => {
    renderDialog("u-1", [suggestion("s1")])
    const dialog = await openDialog()
    expect(within(dialog).getByRole("checkbox", { name: "Registrar también como reunión post accidente" })).toBeTruthy()
  })

  it("con varias por decidir no preselecciona ninguna: es una sesión corriente hasta que la persona elige", async () => {
    renderDialog("u-1", [suggestion("s1"), suggestion("s2", "accidente_fatal")])
    const dialog = await openDialog()
    expect(suggestionSelect(dialog)).toHaveTextContent("Ninguna: es otra sesión")
    expect(within(dialog).getByRole("combobox", { name: /^Tipo/ })).not.toBeDisabled()
    const payload = await fillAndSubmit(dialog)
    expect(payload).toMatchObject({ meetingType: "ordinary", extraordinaryReason: null, triggerRef: null, suggestionId: null })
  })

  it("quien eligió «Ninguna» con una sola por decidir lo conserva (también tras recargar) y no resuelve nada", async () => {
    writeLocalFormDraft("cphs-sesion-realizada:c-1", { userId: "u-1" }, {
      heldAt: "2026-12-10T10:00", minutes: MINUTES, attendedMemberIds: ["m-1", "m-2"], excuses: "{}", agreements: "[]", rulings: "[]",
      extras: JSON.stringify({ suggestionId: "none" }),
    })
    renderDialog("u-1", [suggestion("s1")])
    const dialog = await openDialog()
    await waitFor(() => expect(suggestionSelect(dialog)).toHaveTextContent("Ninguna: es otra sesión"))
    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1))
    expect(recordAction.mock.calls[0]![0]).toMatchObject({ meetingType: "ordinary", suggestionId: null })
  })

  it("una sugerencia que ya no está por decidir (borrador viejo) no se envía", async () => {
    writeLocalFormDraft("cphs-sesion-realizada:c-1", { userId: "u-1" }, {
      heldAt: "2026-12-10T10:00", minutes: MINUTES, attendedMemberIds: ["m-1", "m-2"], excuses: "{}", agreements: "[]", rulings: "[]",
      extras: JSON.stringify({ suggestionId: "s-vieja" }),
    })
    renderDialog("u-1", [suggestion("s1"), suggestion("s2")])
    const dialog = await openDialog()
    await waitFor(() => expect(minutesField().value).toBe(MINUTES))
    fireEvent.click(within(dialog).getByRole("button", { name: "Adjuntar acta firmada" }))
    fireEvent.submit(dialog.querySelector("form")!)
    await waitFor(() => expect(recordAction).toHaveBeenCalledTimes(1))
    expect(recordAction.mock.calls[0]![0]).toMatchObject({ meetingType: "ordinary", suggestionId: null })
  })

  it("sin sugerencias por decidir no muestra el selector", async () => {
    renderDialog()
    const dialog = await openDialog()
    expect(within(dialog).queryByRole("combobox", { name: /Reunión extraordinaria por decidir/ })).toBeNull()
  })
})
