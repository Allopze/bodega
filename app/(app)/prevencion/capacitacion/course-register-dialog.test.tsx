// @vitest-environment jsdom
/**
 * «Registrar curso o sesión de capacitación»: el campo «Curso» es opcional.
 * Sin curso la sesión se registra como siempre; con curso viaja su id, el tipo
 * de sesión pasa a «Capacitación específica» (una sesión de un curso propio no
 * puede contar como curso del art. 16) y el nombre se completa solo.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const createSession = vi.fn()
const listCourses = vi.fn()
const getLinks = vi.fn()
const toastSuccess = vi.fn()

vi.mock("./actions", () => ({
  createCourseSessionAction: (...args: unknown[]) => createSession(...args),
  listTrainingCoursesAction: (...args: unknown[]) => listCourses(...args),
  listWorksiteWorkersAction: vi.fn(),
}))
const getImputation = vi.fn()
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  getPdtpInstrumentLinksAction: (...args: unknown[]) => getLinks(...args),
  getPdtpFactImputationAction: (...args: unknown[]) => getImputation(...args),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
// La nómina y los campos de la sesión tienen su propia prueba: aquí basta un borrador completo.
vi.mock("./course-session-fields", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./course-session-fields")>()
  return {
    ...actual,
    CourseSessionFields: ({ onChange }: { onChange: (draft: import("./course-session-fields").CourseSessionDraft) => void }) => (
      <button
        type="button"
        onClick={() => onChange({
          ...actual.emptyCourseSessionDraft(),
          startsOn: "2026-12-01",
          durationMinutes: "120",
          facilitatorName: "Ana Prevención",
          attendees: { "w-1": "aprobado" },
        })}
      >
        Completar la sesión
      </button>
    ),
  }
})

const { CourseRegisterDialog } = await import("./course-register-dialog")

const WORKSITES = [{ id: "ws-1", name: "Faena Uno" }, { id: "ws-2", name: "Faena Dos" }]
const COURSE = { id: "c-1", code: "CUR-001", title: "Primeros auxilios", itemType: "course", audience: "Todo el personal", origin: "user", isActive: true, sessionCount: 0, linkCount: 1 }

beforeEach(() => {
  createSession.mockResolvedValue({ ok: true, message: "Sesión registrada con su nómina." })
  listCourses.mockResolvedValue({ ok: true, data: { items: [COURSE], page: 1, hasMore: false } })
  getLinks.mockResolvedValue({ ok: true, data: { links: [], catalogBindings: [], canManage: true, manageHint: null } })
  getImputation.mockResolvedValue({ ok: true, data: { activities: [] } })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function openDialog(over: Partial<React.ComponentProps<typeof CourseRegisterDialog>> = {}) {
  render(<CourseRegisterDialog worksites={WORKSITES} defaultWorksiteId="ws-1" year={2026} {...over} />)
  fireEvent.click(screen.getByRole("button", { name: over.triggerLabel ?? "Registrar curso o sesión" }))
  return screen.findByRole("dialog", { name: "Registrar curso o sesión de capacitación" })
}

describe("registrar una sesión con o sin curso", () => {
  it("sin curso se registra como siempre: sin id de curso y como curso del art. 16", async () => {
    const dialog = await openDialog()
    fireEvent.click(within(dialog).getByRole("button", { name: "Completar la sesión" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Registrar sesión" }))
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1))
    expect(createSession.mock.calls[0]![0]).toMatchObject({
      worksiteId: "ws-1",
      kind: "curso_art16",
      trainingCatalogItemId: null,
      isPriorRecord: false,
      attendees: [{ workerId: "w-1", attended: true, evaluationResult: "aprobado" }],
    })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Sesión registrada con su nómina."))
  })

  it("elegir un curso completa su nombre, pasa el tipo a «Capacitación específica» y manda su id", async () => {
    const dialog = await openDialog()
    const course = await within(dialog).findByRole("combobox", { name: /Curso/ })
    await waitFor(() => expect(course).toHaveProperty("disabled", false))
    fireEvent.focus(course)
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Primeros auxilios/ }))

    expect((within(dialog).getByLabelText(/Nombre del curso o módulo/) as HTMLInputElement).value).toBe("Primeros auxilios")
    expect(within(dialog).getByRole("combobox", { name: /Tipo de sesión/ }).textContent).toContain("Capacitación específica")
    // Un curso propio nunca se ofrece como curso del art. 16.
    expect(within(dialog).queryByText("Temas que cubrió esta sesión")).toBeNull()

    fireEvent.click(within(dialog).getByRole("button", { name: "Completar la sesión" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Registrar sesión" }))
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1))
    expect(createSession.mock.calls[0]![0]).toMatchObject({
      worksiteId: "ws-1",
      kind: "especifica",
      title: "Primeros auxilios",
      trainingCatalogItemId: "c-1",
      isPriorRecord: false,
      topics: [],
    })
  })

  it("el CAP-03 del programa anual sigue siendo la capacitación de EPP", async () => {
    listCourses.mockResolvedValue({ ok: true, data: { items: [{ ...COURSE, id: "c-3", code: "CAP-03", title: "Uso y mantención de EPP", origin: "catalog" }], page: 1, hasMore: false } })
    const dialog = await openDialog()
    const course = await within(dialog).findByRole("combobox", { name: /Curso/ })
    await waitFor(() => expect(course).toHaveProperty("disabled", false))
    fireEvent.focus(course)
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Uso y mantención de EPP/ }))
    expect(within(dialog).getByRole("combobox", { name: /Tipo de sesión/ }).textContent).toContain("Capacitación de EPP")
  })

  it("con el curso y la faena elegidos dice a qué actividades cuenta la sesión", async () => {
    const dialog = await openDialog()
    const course = await within(dialog).findByRole("combobox", { name: /Curso/ })
    await waitFor(() => expect(course).toHaveProperty("disabled", false))
    fireEvent.focus(course)
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Primeros auxilios/ }))
    expect(await within(dialog).findByText("Este curso todavía no está vinculado al programa preventivo.")).toBeTruthy()
    expect(getImputation).toHaveBeenCalledWith({ instrument: { sourceType: "capacitacion_ocurrencia", sourceId: "c-1", eventType: "close" }, worksiteId: "ws-1" })
  })

  it("el diálogo tiene descripción: Radix no avisa «Missing Description or aria-describedby»", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const dialog = await openDialog()
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)).toBeTruthy()
    expect(warn.mock.calls.filter(([message]) => String(message).includes("Missing `Description`"))).toEqual([])
    warn.mockRestore()
  })

  it("el botón de la vista de cursos se llama «Registrar sesión» y abre el mismo diálogo", async () => {
    const dialog = await openDialog({ triggerLabel: "Registrar sesión" })
    expect(dialog).toBeTruthy()
    expect(listCourses).toHaveBeenCalledWith({ year: 2026, page: 1 })
  })
})
