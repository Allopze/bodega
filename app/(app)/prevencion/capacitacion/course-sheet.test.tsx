// @vitest-environment jsdom
/**
 * La ficha de un curso: su programa preventivo primero, luego las sesiones con
 * sus asistentes. Anular una asistencia o una sesión pide motivo (≥ 10) y se
 * puede desde la ficha; activar y desactivar sólo existe para los cursos propios.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { TrainingCourseDetail } from "@/lib/services/prevention-training-course-detail"

const detailAction = vi.fn()
const annulAttendee = vi.fn()
const annulSession = vi.fn()
const setActive = vi.fn()
const toastSuccess = vi.fn()

vi.mock("next/navigation", () => ({
  usePathname: () => "/prevencion/capacitacion",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("./actions", () => ({
  annulCourseAttendeeAction: (...args: unknown[]) => annulAttendee(...args),
  annulCourseSessionAction: (...args: unknown[]) => annulSession(...args),
  setTrainingCourseActiveAction: (...args: unknown[]) => setActive(...args),
}))
vi.mock("./course-detail-actions", () => ({ getTrainingCourseDetailAction: (...args: unknown[]) => detailAction(...args) }))
vi.mock("@/components/prevention/pdtp-links/programa-preventivo-section", () => ({
  ProgramaPreventivoSection: (props: { instrument: unknown; instrumentLabel: string }) => (
    <section aria-label="Programa preventivo" data-instrument={JSON.stringify(props.instrument)}>{props.instrumentLabel}</section>
  ),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const { CourseSheet } = await import("./course-sheet")

const detail = (over: Partial<TrainingCourseDetail> = {}): TrainingCourseDetail => ({
  id: "ptci-2",
  code: "CUR-001",
  title: "Primeros auxilios",
  itemType: "course",
  audience: "Todo el personal",
  origin: "user",
  isActive: true,
  catalogVersion: "programa-capacitacion-2026-v1",
  year: 2026,
  sessionsTruncated: false,
  sessions: [{
    id: "s-1",
    worksiteId: "ws-1",
    worksiteName: "Faena Uno",
    title: "Primeros auxilios",
    kind: "especifica",
    startsOn: "2026-11-10",
    durationMinutes: 120,
    facilitatorName: "Ana Prevención",
    status: "cerrada",
    attendeeCount: 2,
    attendees: [
      { workerId: "w-1", name: "Beto Pérez", rut: "11.111.111-1", attended: true, evaluationResult: "aprobado", annulmentReason: null },
      { workerId: "w-2", name: "Carla Soto", rut: null, attended: false, evaluationResult: null, annulmentReason: "Se registró por error." },
    ],
  }],
  ...over,
})

function renderSheet(over: Partial<React.ComponentProps<typeof CourseSheet>> = {}) {
  const onClose = vi.fn()
  render(<CourseSheet courseId="ptci-2" canRecord returnHref={null} onClose={onClose} {...over} />)
  return { onClose }
}

/** Abre el desplegable de la sesión (jsdom no alterna `<details>` con el clic). */
function openSession() {
  const summary = screen.getByText("10-11-2026").closest("summary")!
  ;(summary.parentElement as HTMLDetailsElement).open = true
}

beforeEach(() => {
  detailAction.mockResolvedValue({ ok: true, data: detail() })
  annulAttendee.mockResolvedValue({ ok: true, message: "Asistencia anulada: la persona deja de contar por esta sesión." })
  annulSession.mockResolvedValue({ ok: true, message: "Sesión anulada: deja de contar y se revocó su aporte al programa." })
  setActive.mockResolvedValue({ ok: true, message: "Curso desactivado." })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("ficha del curso", () => {
  it("muestra los datos del curso y su «Programa preventivo» listo para vincular", async () => {
    renderSheet()
    const dialog = await screen.findByRole("dialog", { name: /Primeros auxilios/ })
    expect(await within(dialog).findByText("CUR-001")).toBeTruthy()
    expect(within(dialog).getByText("Creado en la plataforma · Todo el personal · Programa 2026")).toBeTruthy()
    const section = within(dialog).getByRole("region", { name: "Programa preventivo" })
    expect(JSON.parse(section.getAttribute("data-instrument")!)).toEqual({ sourceType: "capacitacion_ocurrencia", sourceId: "ptci-2", eventType: "close" })
  })

  it("«Programa preventivo» va antes que las sesiones", async () => {
    renderSheet()
    const section = await screen.findByRole("region", { name: "Programa preventivo" })
    const sessions = screen.getByRole("heading", { name: /Sesiones registradas/ })
    expect(section.compareDocumentPosition(sessions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("mientras carga lo dice, y si falla ofrece reintentar", async () => {
    detailAction.mockResolvedValueOnce({ ok: false, message: "No se pudo cargar el curso." })
    renderSheet()
    expect(screen.getByText("Cargando el curso…")).toBeTruthy()
    expect(await screen.findByText("No se pudo cargar el curso.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    await waitFor(() => expect(detailAction).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole("region", { name: "Programa preventivo" })).toBeTruthy()
  })

  it("lista la sesión con su fecha, faena, personas y duración; sus asistentes, con el resultado o el motivo de la anulación", async () => {
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    const summary = screen.getByText("10-11-2026").closest("summary")!
    expect(summary.textContent).toContain("Faena Uno")
    expect(summary.textContent).toContain("2 personas")
    openSession()
    expect(screen.getByText("Beto Pérez")).toBeTruthy()
    expect(screen.getByText("Aprobado")).toBeTruthy()
    expect(screen.getByText("Anulada")).toBeTruthy()
    expect(screen.getByText("Motivo: Se registró por error.")).toBeTruthy()
  })

  it("sin sesiones explica cómo se registran", async () => {
    detailAction.mockResolvedValue({ ok: true, data: detail({ sessions: [] }) })
    renderSheet()
    expect(await screen.findByText(/Todavía no hay sesiones de este curso/)).toBeTruthy()
  })

  it("con ?volver= ofrece «Volver al programa preventivo» a ese enlace", async () => {
    renderSheet({ returnHref: "/prevencion/pdtp/p-1/habilitacion?pestana=actividades" })
    await screen.findByRole("region", { name: "Programa preventivo" })
    expect(screen.getByRole("link", { name: "Volver al programa preventivo" }).getAttribute("href")).toBe("/prevencion/pdtp/p-1/habilitacion?pestana=actividades")
  })
})

describe("anular asistencia y sesión", () => {
  it("«Anular asistencia» pide un motivo de al menos 10 caracteres y manda sesión, persona y motivo", async () => {
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    fireEvent.pointerDown(screen.getByRole("button", { name: "Acciones de asistente Beto Pérez" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Anular asistencia" }))

    const dialog = await screen.findByRole("dialog", { name: "Anular asistencia" })
    const confirm = within(dialog).getByRole("button", { name: "Anular asistencia" })
    expect(confirm).toHaveProperty("disabled", true)
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "corto" } })
    expect(confirm).toHaveProperty("disabled", true)
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "No asistió a esta sesión." } })
    expect(confirm).toHaveProperty("disabled", false)
    fireEvent.click(confirm)

    await waitFor(() => expect(annulAttendee).toHaveBeenCalledWith({ sessionId: "s-1", workerId: "w-1", reason: "No asistió a esta sesión." }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Asistencia anulada: la persona deja de contar por esta sesión."))
    // La ficha se relee: el curso es el mismo, el detalle cambió.
    await waitFor(() => expect(detailAction).toHaveBeenCalledTimes(2))
  })

  it("una persona con la asistencia ya anulada no ofrece volver a anularla", async () => {
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    expect(screen.queryByRole("button", { name: "Acciones de asistente Carla Soto" })).toBeNull()
  })

  it("«Anular sesión» explica que revoca lo que aportó y manda el motivo", async () => {
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    fireEvent.pointerDown(screen.getByRole("button", { name: "Acciones de sesión del 10-11-2026" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Anular sesión" }))
    const dialog = await screen.findByRole("dialog", { name: "Anular sesión" })
    expect(within(dialog).getByText(/se revoca lo que aportó/)).toBeTruthy()
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Se registró en otra faena." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Anular sesión" }))
    await waitFor(() => expect(annulSession).toHaveBeenCalledWith({ sessionId: "s-1", reason: "Se registró en otra faena." }))
  })

  it("el rechazo del servidor se queda dentro del diálogo, con el motivo escrito", async () => {
    annulAttendee.mockResolvedValue({ ok: false, message: "Sólo se anula la asistencia de una sesión cerrada." })
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    fireEvent.pointerDown(screen.getByRole("button", { name: "Acciones de asistente Beto Pérez" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Anular asistencia" }))
    const dialog = await screen.findByRole("dialog", { name: "Anular asistencia" })
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Motivo suficiente." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Anular asistencia" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Sólo se anula la asistencia de una sesión cerrada.")
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it("quien sólo consulta no ve acciones de anulación ni de activar", async () => {
    renderSheet({ canRecord: false })
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    expect(screen.queryByRole("button", { name: /^Acciones de/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /curso$/ })).toBeNull()
  })

  it("una sesión en borrador no se anula (el servidor sólo anula las cerradas)", async () => {
    const base = detail()
    detailAction.mockResolvedValue({ ok: true, data: { ...base, sessions: [{ ...base.sessions[0]!, status: "borrador" }] } })
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    openSession()
    expect(screen.queryByRole("button", { name: /^Acciones de/ })).toBeNull()
  })
})

describe("activar y desactivar", () => {
  it("un curso propio activo se desactiva desde la ficha, con confirmación", async () => {
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    fireEvent.click(screen.getByRole("button", { name: "Desactivar curso" }))
    const dialog = await screen.findByRole("dialog", { name: "Desactivar CUR-001" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar curso" }))
    await waitFor(() => expect(setActive).toHaveBeenCalledWith({ id: "ptci-2", active: false }))
    await waitFor(() => expect(detailAction).toHaveBeenCalledTimes(2))
  })

  it("uno inactivo se marca y se activa de inmediato", async () => {
    detailAction.mockResolvedValue({ ok: true, data: detail({ isActive: false }) })
    setActive.mockResolvedValue({ ok: true, message: "Curso activado." })
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    expect(screen.getByText("Inactivo")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Activar curso" }))
    await waitFor(() => expect(setActive).toHaveBeenCalledWith({ id: "ptci-2", active: true }))
    expect(screen.queryByRole("dialog", { name: /Desactivar/ })).toBeNull()
  })

  it("un curso del programa anual no ofrece activar ni desactivar", async () => {
    detailAction.mockResolvedValue({ ok: true, data: detail({ origin: "catalog", code: "CAP-12" }) })
    renderSheet()
    await screen.findByRole("region", { name: "Programa preventivo" })
    expect(screen.queryByRole("button", { name: /Desactivar curso|Activar curso/ })).toBeNull()
    expect(screen.getByText(/Del programa anual/)).toBeTruthy()
  })
})
