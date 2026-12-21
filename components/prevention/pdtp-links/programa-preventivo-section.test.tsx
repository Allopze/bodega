// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  links: vi.fn(),
  link: vi.fn(),
  unlink: vi.fn(),
  replace: vi.fn(),
  activities: vi.fn(),
  instruments: vi.fn(),
  push: vi.fn(),
  reconcilePreview: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  getPdtpInstrumentLinksAction: (...args: unknown[]) => mocks.links(...args),
  linkPdtpInstrumentAction: (...args: unknown[]) => mocks.link(...args),
  unlinkPdtpInstrumentAction: (...args: unknown[]) => mocks.unlink(...args),
  replacePdtpInstrumentLinkAction: (...args: unknown[]) => mocks.replace(...args),
  searchPdtpActivitiesForInstrumentAction: (...args: unknown[]) => mocks.activities(...args),
  searchPdtpInstrumentsAction: (...args: unknown[]) => mocks.instruments(...args),
}))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/link-reconciliation", () => ({
  previewPdtpLinkReconciliationAction: (...args: unknown[]) => mocks.reconcilePreview(...args),
  applyPdtpLinkReconciliationAction: vi.fn(),
}))

import { ProgramaPreventivoSection } from "./programa-preventivo-section"
import { candidate, instrument, link, reconciliationPreview } from "./test-fixtures"

const REF = instrument().ref

function data(over: Record<string, unknown> = {}) {
  return {
    ok: true as const,
    data: { links: [link()], catalogBindings: [], canManage: true, manageHint: null, ...over },
  }
}

function renderSection(over: Partial<React.ComponentProps<typeof ProgramaPreventivoSection>> = {}) {
  render(
    <ProgramaPreventivoSection instrument={REF} instrumentLabel="Inducción de seguridad (CUR-001)" kindLabel="Curso" {...over} />,
  )
}

function openRowMenu(name: string) {
  const trigger = screen.getByRole("button", { name })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
}

beforeEach(() => {
  for (const [key, mock] of Object.entries(mocks)) {
    if (key === "toast") Object.values(mocks.toast).forEach((fn) => fn.mockReset())
    else (mock as ReturnType<typeof vi.fn>).mockReset()
  }
  mocks.activities.mockResolvedValue({ ok: true, data: { items: [candidate()], page: 1, hasMore: false } })
})
afterEach(cleanup)

describe("ProgramaPreventivoSection", () => {
  it("lista las actividades que el instrumento acredita, con programa, faena, vigencia y estado", async () => {
    mocks.links.mockResolvedValue(data({ links: [link({ worksiteName: "Faena Norte", worksiteId: "w-1" })] }))
    renderSection()

    expect(await screen.findByText("Capacitar a conductores")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Programa preventivo" })).toBeInTheDocument()
    expect(screen.getByText("N°1")).toBeInTheDocument()
    expect(screen.getByText(/2026 · v1 · Activo · Faena Norte · Desde 01-03-2026/)).toBeInTheDocument()
    expect(screen.getByText("Configurada")).toBeInTheDocument()
    expect(mocks.links).toHaveBeenCalledWith(REF)
  })

  it("un instrumento que aún no acredita deja el vínculo «pendiente de habilitación» y dice qué falta", async () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", enablementHint: "Falta publicar una versión del curso" })
    mocks.links.mockResolvedValue(data({ links: [link({ instrument: draft })] }))
    renderSection()
    expect(await screen.findByText("Pendiente de habilitación")).toBeInTheDocument()
    expect(screen.getByText("Falta publicar una versión del curso")).toBeInTheDocument()
  })

  it("sin vínculos explica para qué sirve y ofrece vincular", async () => {
    mocks.links.mockResolvedValue(data({ links: [] }))
    renderSection()
    expect(await screen.findByText("Todavía no acredita ninguna actividad")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Vincular actividad/ })).toBeInTheDocument()
  })

  it("sin permiso muestra el estado y dice a quién pedírselo, sin botones que fallarían", async () => {
    mocks.links.mockResolvedValue(data({ canManage: false, manageHint: "Pídeselo a Jefatura de Prevención." }))
    renderSection()
    expect(await screen.findByText("Capacitar a conductores")).toBeInTheDocument()
    expect(screen.getByText("Pídeselo a Jefatura de Prevención.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Vincular actividad/ })).toBeNull()
    openRowMenu("Acciones de vínculo con la actividad N°1")
    expect(await screen.findByRole("menuitem", { name: "Ver actividad" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Desvincular" })).toBeNull()
  })

  it("los vínculos generales del catálogo van de sólo lectura junto al editor de siempre", async () => {
    mocks.links.mockResolvedValue(data({
      links: [],
      catalogBindings: [{ bindingId: "b-1", instrument: instrument(), catalogActivityId: "cat-1", catalogCode: "PDT-CAP-001", catalogTitle: "Capacitar a conductores" }],
    }))
    renderSection({ catalogEditor: <button type="button">Editar vínculos del catálogo</button> })
    expect(await screen.findByText("Vínculos generales del catálogo")).toBeInTheDocument()
    expect(screen.getByText("PDT-CAP-001")).toBeInTheDocument()
    expect(screen.getByText("General")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Editar vínculos del catálogo" })).toBeInTheDocument()
    // Con vínculos generales ya no está «vacío».
    expect(screen.queryByText("Todavía no acredita ninguna actividad")).toBeNull()
  })

  it("vincular una actividad: elige, ve a qué se imputa y confirma con la huella de la actividad", async () => {
    // Con un vínculo previo se conoce cuándo acredita el instrumento y la frase lo dice.
    mocks.links.mockResolvedValue(data({ links: [link({ linkId: "l-9", activityId: "act-9", activityN: 9, activityTitle: "Otra actividad" })] }))
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-5", changed: true, fingerprint: "l1-z" } })
    renderSection()

    fireEvent.click(await screen.findByRole("button", { name: /Vincular actividad/ }))
    fireEvent.click(await screen.findByRole("radio", { name: /Capacitar a conductores/ }))
    expect(await screen.findByText(/Se imputará a N°1 Capacitar a conductores \(2026 · v1\), en todas las faenas del programa/)).toBeInTheDocument()
    expect(screen.getByText(/Acreditará la actividad al cerrar una sesión o capacitación del curso/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith({
      activityId: "act-1",
      instrument: REF,
      worksiteId: null,
      validFrom: null,
      reason: null,
      expectedFingerprint: "l0-811c9dc5",
    }))
    await waitFor(() => expect(mocks.links.mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(mocks.toast.success).toHaveBeenCalled()
  })

  it("«Revisar registros anteriores» abre la hoja del vínculo desde el submódulo", async () => {
    mocks.links.mockResolvedValue(data({ canManage: false, manageHint: "Pídeselo a Jefatura de Prevención." }))
    mocks.reconcilePreview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderSection()
    await screen.findByText("Capacitar a conductores")

    openRowMenu("Acciones de vínculo con la actividad N°1")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Revisar registros anteriores" }))

    const dialog = await screen.findByRole("dialog", { name: "Registros anteriores" })
    expect(within(dialog).getByText("Inducción de seguridad (CUR-001) en N°1 Capacitar a conductores")).toBeInTheDocument()
    expect(mocks.reconcilePreview).toHaveBeenCalledWith("link-1")
  })

  it("un vínculo cerrado no ofrece revisar registros anteriores", async () => {
    mocks.links.mockResolvedValue(data({ links: [link({ validUntil: "2026-05-01" })] }))
    renderSection()
    await screen.findByText("Capacitar a conductores")
    openRowMenu("Acciones de vínculo con la actividad N°1")
    expect(await screen.findByRole("menuitem", { name: "Ver actividad" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Revisar registros anteriores" })).toBeNull()
  })

  it("«Ver actividad» abre el Centro de vinculaciones sobre esa actividad", async () => {
    mocks.links.mockResolvedValue(data())
    renderSection()
    await screen.findByText("Capacitar a conductores")
    openRowMenu("Acciones de vínculo con la actividad N°1")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ver actividad" }))
    expect(mocks.push).toHaveBeenCalledWith("/prevencion/pdtp/prog-1/habilitacion?pestana=actividades&actividad=act-1")
  })

  it("desvincular pide motivo y recarga la lista", async () => {
    mocks.links.mockResolvedValue(data())
    mocks.unlink.mockResolvedValue({ ok: true, data: { linkId: "link-1", changed: true, fingerprint: "l0-811c9dc5" } })
    renderSection()
    await screen.findByText("Capacitar a conductores")

    openRowMenu("Acciones de vínculo con la actividad N°1")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desvincular" }))
    const dialog = await screen.findByRole("dialog")
    // Una oración completa: dice qué se va a desvincular y de qué actividad.
    expect(within(dialog).getByText(/Vas a desvincular «Inducción de seguridad \(CUR-001\)» de la actividad N°1 Capacitar a conductores\./)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Ya no corresponde a esta actividad" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Desvincular" }))

    await waitFor(() => expect(mocks.unlink).toHaveBeenCalledWith({
      linkId: "link-1", reason: "Ya no corresponde a esta actividad", expectedFingerprint: null,
    }))
    await waitFor(() => expect(mocks.links.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it("un rechazo al desvincular se queda dentro del diálogo, con el motivo escrito", async () => {
    mocks.links.mockResolvedValue(data())
    mocks.unlink.mockResolvedValue({ ok: false, message: "El período de este mes ya está cerrado." })
    renderSection()
    await screen.findByText("Capacitar a conductores")

    openRowMenu("Acciones de vínculo con la actividad N°1")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desvincular" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Ya no corresponde a esta actividad" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Desvincular" }))

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("ya está cerrado")
    expect(within(dialog).getByLabelText(/Motivo/)).toHaveValue("Ya no corresponde a esta actividad")
  })

  it("una falla al cargar se dice y se reintenta", async () => {
    mocks.links.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    renderSection()
    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    mocks.links.mockResolvedValue(data())
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Capacitar a conductores")).toBeInTheDocument()
  })

  it("ordena por programa reciente y número de actividad", async () => {
    mocks.links.mockResolvedValue(data({
      links: [
        link({ linkId: "l-a", activityId: "a-a", activityN: 5, activityTitle: "Actividad cinco", programYear: 2025 }),
        link({ linkId: "l-b", activityId: "a-b", activityN: 9, activityTitle: "Actividad nueve", programYear: 2026 }),
        link({ linkId: "l-c", activityId: "a-c", activityN: 2, activityTitle: "Actividad dos", programYear: 2026 }),
      ],
    }))
    renderSection()
    await screen.findByText("Actividad dos")
    const titles = screen.getAllByText(/^Actividad (dos|nueve|cinco)$/).map((node) => node.textContent)
    expect(titles).toEqual(["Actividad dos", "Actividad nueve", "Actividad cinco"])
  })
})

describe("ProgramaPreventivoSection — vincular: faena", () => {
  const WORKSITES = [{ id: "w-1", name: "Faena Norte" }, { id: "w-2", name: "Faena Sur" }]

  async function pickActivity(over: Parameters<typeof candidate>[0] = {}) {
    mocks.activities.mockResolvedValue({ ok: true, data: { items: [candidate(over)], page: 1, hasMore: false } })
    fireEvent.click(await screen.findByRole("button", { name: /Vincular actividad/ }))
    fireEvent.click(await screen.findByRole("radio", { name: /Capacitar a conductores/ }))
  }

  it("abre en «Todas las faenas», como desde la actividad y como en el lote, y el aviso dice el alcance", async () => {
    mocks.links.mockResolvedValue(data({ links: [] }))
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-5", changed: true, fingerprint: "l1-z" } })
    renderSection()
    await pickActivity({ worksites: WORKSITES })

    expect(screen.getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Todas las faenas")
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))
    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ worksiteId: null })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en todas las faenas: Inducción de seguridad (CUR-001)."))
  })

  it("sin alcance para «todas» no se ofrece: hay que elegir una faena de la actividad", async () => {
    mocks.links.mockResolvedValue(data({ links: [], canLinkAllWorksites: false }))
    renderSection()
    await pickActivity({ worksites: WORKSITES })

    const faena = screen.getByRole("combobox", { name: /Faena/ })
    expect(faena).toHaveTextContent("Elige la faena")
    expect(faena).not.toHaveTextContent("Todas las faenas")
    expect(screen.getByRole("button", { name: "Vincular" })).toBeDisabled()
  })

  it("una actividad que rige en todas sin listarlas no se puede vincular con ese alcance, y lo dice", async () => {
    mocks.links.mockResolvedValue(data({ links: [], canLinkAllWorksites: false }))
    renderSection()
    await pickActivity({ worksites: null })

    expect(await screen.findByText(/sólo puede vincular una faena puntual y esta actividad rige en todas sin listarlas/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vincular" })).toBeDisabled()
  })
})

describe("ProgramaPreventivoSection — instrumento de una sola faena (plan de emergencia)", () => {
  async function openWithOwnWorksite(ownWorksite: unknown, extra: Record<string, unknown> = {}) {
    mocks.links.mockResolvedValue(data({ links: [], ownWorksite, ...extra }))
    mocks.activities.mockResolvedValue({ ok: true, data: { items: [candidate({ worksites: null })], page: 1, hasMore: false } })
    renderSection()
    fireEvent.click(await screen.findByRole("button", { name: /Vincular actividad/ }))
    fireEvent.click(await screen.findByRole("radio", { name: /Capacitar a conductores/ }))
  }

  it("abre fijado a la faena del plan: no ofrece «Todas las faenas» ni otras, y dice por qué", async () => {
    await openWithOwnWorksite({ id: "w-9", name: "Cholguan" })
    const group = await screen.findByRole("group", { name: "Faena" })
    expect(within(group).getByText("Cholguan", { selector: "p" })).toBeInTheDocument()
    expect(within(group).getByText(/Este instrumento pertenece a una sola faena \(Cholguan\): sólo puede vincularse a esa faena\./)).toBeInTheDocument()
    expect(screen.queryByRole("combobox", { name: /Faena/ })).toBeNull()
    // (El «Todas las faenas» del filtro del selector de actividades es otra cosa: aquí no hay opción de alcance.)
    expect(within(group).queryByText(/Todas las faenas/)).toBeNull()
    expect(screen.getByText(/Se imputará a N°1 Capacitar a conductores \(2026 · v1\), en la faena Cholguan/)).toBeInTheDocument()
  })

  it("vincula en esa faena y el aviso nombra la faena real", async () => {
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-5", changed: true, fingerprint: "l1-z" } })
    await openWithOwnWorksite({ id: "w-9", name: "Cholguan" })
    fireEvent.click(await screen.findByRole("button", { name: "Vincular" }))
    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ worksiteId: "w-9" })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en Cholguan: Inducción de seguridad (CUR-001)."))
  })

  it("también entiende la forma `{ worksiteId, worksiteName }` del payload", async () => {
    await openWithOwnWorksite({ worksiteId: "w-9", worksiteName: "Cholguan" })
    expect(await screen.findByRole("group", { name: "Faena" })).toHaveTextContent("Cholguan")
  })

  it("sin `ownWorksite` el formulario sigue como siempre", async () => {
    await openWithOwnWorksite(undefined)
    expect(await screen.findByRole("combobox", { name: /Faena/ })).toHaveTextContent("Todas las faenas")
    expect(screen.queryByRole("group", { name: "Faena" })).toBeNull()
  })

  it("el aviso de habilitación no deja «.:» cuando la pista termina en punto (V2)", async () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", enablementHint: "Aprueba el plan de emergencia." })
    await openWithOwnWorksite({ id: "w-9", name: "Cholguan" }, { links: [link({ linkId: "l-9", activityId: "act-9", activityN: 9, instrument: draft })] })
    const note = await screen.findByText(/el vínculo queda reservado y la actividad figura como pendiente de habilitación/)
    expect(note.textContent).toContain("Aprueba el plan de emergencia: el vínculo queda reservado")
    expect(note.textContent).not.toContain(".:")
  })
})
