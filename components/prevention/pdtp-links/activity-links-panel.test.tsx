// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  link: vi.fn(),
  unlink: vi.fn(),
  replace: vi.fn(),
  search: vi.fn(),
  push: vi.fn(),
  reconcilePreview: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  getPdtpActivityLinkOverviewAction: (...args: unknown[]) => mocks.overview(...args),
  linkPdtpInstrumentAction: (...args: unknown[]) => mocks.link(...args),
  unlinkPdtpInstrumentAction: (...args: unknown[]) => mocks.unlink(...args),
  replacePdtpInstrumentLinkAction: (...args: unknown[]) => mocks.replace(...args),
  searchPdtpInstrumentsAction: (...args: unknown[]) => mocks.search(...args),
}))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/link-reconciliation", () => ({
  previewPdtpLinkReconciliationAction: (...args: unknown[]) => mocks.reconcilePreview(...args),
  applyPdtpLinkReconciliationAction: vi.fn(),
}))

import { PdtpActivityLinksPanel } from "./activity-links-panel"
import { COURSE_KIND, instrument, link, overview, pendingOverview, reconciliationPreview } from "./test-fixtures"

const WORKSITES = [{ id: "w-1", name: "Faena Norte" }, { id: "w-2", name: "Faena Sur" }]

function renderPanel(over: Partial<React.ComponentProps<typeof PdtpActivityLinksPanel>> = {}) {
  const onChanged = vi.fn()
  render(
    <PdtpActivityLinksPanel
      activityId="act-1"
      connectorKey="training"
      kinds={[COURSE_KIND]}
      programWorksites={WORKSITES}
      canManage
      onChanged={onChanged}
      {...over}
    />,
  )
  return { onChanged }
}

function openRowMenu(name: string) {
  const trigger = screen.getByRole("button", { name })
  trigger.focus()
  fireEvent.keyDown(trigger, { key: "Enter" })
}

const configured = overview({ links: [link({ worksiteName: "Faena Norte", worksiteId: "w-1" })] })

beforeEach(() => {
  for (const [key, mock] of Object.entries(mocks)) {
    if (key === "toast") Object.values(mocks.toast).forEach((fn) => fn.mockReset())
    else (mock as ReturnType<typeof vi.fn>).mockReset()
  }
  mocks.search.mockResolvedValue({ ok: true, data: { items: [instrument()], page: 1, hasMore: false } })
})
afterEach(cleanup)

describe("PdtpActivityLinksPanel", () => {
  it("carga el estado y los instrumentos vinculados con su faena, vigencia y origen", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel()

    expect(await screen.findByText("Configurada")).toBeInTheDocument()
    expect(screen.getByText("Acredita con el curso CUR-001.")).toBeInTheDocument()
    expect(screen.getByText("Inducción de seguridad")).toBeInTheDocument()
    expect(screen.getByText(/Faena Norte · Desde 01-03-2026 · Vinculada a mano · Ana Prevención/)).toBeInTheDocument()
    expect(mocks.overview).toHaveBeenCalledWith("act-1")
  })

  it("mientras carga se anuncia como ocupado, sin inventar datos", () => {
    mocks.overview.mockReturnValue(new Promise(() => {}))
    renderPanel()
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true")
    expect(screen.getByText(/Cargando las vinculaciones/)).toBeInTheDocument()
  })

  it("sin instrumento dice qué pasa mientras tanto y ofrece vincularlo", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    renderPanel()
    expect(await screen.findByText("Todavía no hay instrumento vinculado")).toBeInTheDocument()
    expect(screen.getByText(/no acredita hechos de Capacitación/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vincular curso" })).toBeInTheDocument()
  })

  it("vincular: elige el instrumento y confirma con la huella que la persona vio", async () => {
    const pending = pendingOverview({ activityId: "act-1" })
    mocks.overview.mockResolvedValue({ ok: true, data: pending })
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-9", changed: true, fingerprint: "l1-x" } })
    const { onChanged } = renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    expect(await screen.findByText(/Se imputará a N°2 Inspeccionar extintores, en todas las faenas del programa/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledTimes(1))
    expect(mocks.link).toHaveBeenCalledWith({
      activityId: "act-1",
      instrument: instrument().ref,
      worksiteId: null,
      validFrom: null,
      reason: null,
      expectedFingerprint: pending.fingerprint,
    })
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    // Tras escribir, el panel vuelve a pedir el estado.
    await waitFor(() => expect(mocks.overview.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it("el motivo opcional viaja con el vínculo y queda en el historial", async () => {
    const pending = pendingOverview({ activityId: "act-1" })
    mocks.overview.mockResolvedValue({ ok: true, data: pending })
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-9", changed: true, fingerprint: "l1-x" } })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.change(await screen.findByLabelText("Motivo"), { target: { value: "  Acredita las charlas del turno  " } })
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ reason: "Acredita las charlas del turno" })))
  })

  it("el botón de confirmar no deja mandar dos veces (doble clic)", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    // Una acción que nunca termina dejaría entrelazada la transición de los tests siguientes (React 19): se resuelve al final.
    let finish: (value: unknown) => void = () => {}
    mocks.link.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    const confirm = await screen.findByRole("button", { name: "Vincular" })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(confirm).toBeDisabled())
    expect(mocks.link).toHaveBeenCalledTimes(1)
    finish({ ok: true, data: { linkId: "link-9", changed: true, fingerprint: "l1-x" } })
    await waitFor(() => expect(mocks.overview.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it("un conflicto de huella se dice y ofrece actualizar, sin perder lo elegido", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    mocks.link.mockResolvedValue({ ok: false, message: "Las vinculaciones de esta actividad cambiaron mientras las editabas.", conflict: true })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Vincular" }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("cambiaron mientras las editabas")
    // Lo elegido sigue ahí.
    expect(screen.getByText("Inducción de seguridad")).toBeInTheDocument()
    const calls = mocks.overview.mock.calls.length
    fireEvent.click(within(alert).getByRole("button", { name: "Actualizar" }))
    await waitFor(() => expect(mocks.overview.mock.calls.length).toBeGreaterThan(calls))
  })

  it("repetir un vínculo idéntico avisa que no hubo cambios y no lo celebra", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-1", changed: false, fingerprint: "l1-x" } })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.toast.info).toHaveBeenCalledWith("Ya estaba vinculado: no hubo cambios."))
    expect(mocks.toast.success).not.toHaveBeenCalled()
  })

  it("desvincular exige un motivo de 10 caracteres y manda la huella", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    mocks.unlink.mockResolvedValue({ ok: true, data: { linkId: "link-1", changed: true, fingerprint: "l0-811c9dc5" } })
    renderPanel()
    await screen.findByText("Inducción de seguridad")

    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desvincular" }))

    const dialog = await screen.findByRole("dialog")
    const confirm = within(dialog).getByRole("button", { name: "Desvincular" })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Se reemplazó el curso" } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)

    await waitFor(() => expect(mocks.unlink).toHaveBeenCalledWith({
      linkId: "link-1", reason: "Se reemplazó el curso", expectedFingerprint: configured.fingerprint,
    }))
  })

  it("«Cambiar» manda el instrumento nuevo con su motivo", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    mocks.replace.mockResolvedValue({ ok: true, data: { linkId: "link-2", changed: true, fingerprint: "l1-y" } })
    const other = instrument({ ref: { sourceType: "capacitacion_ocurrencia", sourceId: "course-2", eventType: "close" }, code: "CUR-002", name: "Manejo defensivo" })
    mocks.search.mockResolvedValue({ ok: true, data: { items: [other], page: 1, hasMore: false } })
    renderPanel()
    await screen.findByText("Inducción de seguridad")

    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cambiar" }))
    await screen.findByRole("dialog", { name: /Cambiar instrumento/ })
    fireEvent.click(await screen.findByRole("button", { name: /Manejo defensivo/ }))
    fireEvent.change(within(screen.getByRole("dialog", { name: /Cambiar instrumento/ })).getByLabelText(/Motivo del cambio/), { target: { value: "Versión nueva del curso" } })
    fireEvent.click(within(screen.getByRole("dialog", { name: /Cambiar instrumento/ })).getByRole("button", { name: "Cambiar" }))

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith({
      linkId: "link-1", instrument: other.ref, reason: "Versión nueva del curso", expectedFingerprint: configured.fingerprint,
    }))
  })

  it("sin permiso muestra el estado y los instrumentos, y dice a quién pedírselo", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel({ canManage: false, manageHint: "Pídeselo a Jefatura de Prevención." })

    expect(await screen.findByText("Inducción de seguridad")).toBeInTheDocument()
    expect(screen.getByText("Pídeselo a Jefatura de Prevención.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Vincular/ })).toBeNull()
    openRowMenu("Acciones de vínculo Inducción de seguridad")
    expect(await screen.findByRole("menuitem", { name: "Ver curso" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Desvincular" })).toBeNull()
    expect(screen.queryByRole("menuitem", { name: "Cambiar" })).toBeNull()
  })

  it("sin decir a quién, pide a quien administra el programa; con `null` (quien mira ya lo administra) no pide nada", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel({ canManage: false })
    expect(await screen.findByText("Pídeselo a quien administra el programa.")).toBeInTheDocument()
    cleanup()

    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel({ canManage: false, manageHint: null })
    expect(await screen.findByText("Inducción de seguridad")).toBeInTheDocument()
    expect(screen.queryByText(/Pídeselo/)).toBeNull()
  })

  it("«Revisar registros anteriores» abre la hoja de ese vínculo, también para quien no puede vincular", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    mocks.reconcilePreview.mockResolvedValue({ ok: true, data: reconciliationPreview() })
    renderPanel({ canManage: false })
    await screen.findByText("Inducción de seguridad")

    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Revisar registros anteriores" }))

    const dialog = await screen.findByRole("dialog", { name: "Registros anteriores" })
    expect(within(dialog).getByText(/Inducción de seguridad en N°1 Capacitar a conductores/)).toBeInTheDocument()
    expect(mocks.reconcilePreview).toHaveBeenCalledWith("link-1")
  })

  it("un vínculo ya cerrado no ofrece revisar registros anteriores", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: overview({ links: [link({ validUntil: "2026-05-01" })] }) })
    renderPanel()
    await screen.findByText("Inducción de seguridad")
    openRowMenu("Acciones de vínculo Inducción de seguridad")
    expect(await screen.findByRole("menuitem", { name: "Cambiar" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Revisar registros anteriores" })).toBeNull()
  })

  it("«Ver curso» lleva a la pantalla del instrumento", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel({ canManage: false })
    await screen.findByText("Inducción de seguridad")
    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ver curso" }))
    expect(mocks.push).toHaveBeenCalledWith("/prevencion/capacitacion?vista=cursos&curso=course-1")
  })

  it("el detalle por faena es progresivo: sólo aparece si hay varias", async () => {
    mocks.overview.mockResolvedValue({
      ok: true,
      data: overview({
        state: "pending_link",
        reason: "Falta elegir un curso en Faena Sur.",
        links: [link({ worksiteId: "w-1", worksiteName: "Faena Norte" })],
        byWorksite: [
          { activityId: "act-1", worksiteId: "w-1", worksiteName: "Faena Norte", state: "configured", reason: "Acredita con el curso.", nextAction: null },
          { activityId: "act-1", worksiteId: "w-2", worksiteName: "Faena Sur", state: "pending_link", reason: "Falta elegir un curso.", nextAction: { kind: "link", connectorKey: "training", kindLabel: "Curso" } },
        ],
      }),
    })
    renderPanel()
    expect(await screen.findByText("Estado por faena (2)")).toBeInTheDocument()
  })

  it("los vínculos generales del catálogo se muestran de sólo lectura", async () => {
    mocks.overview.mockResolvedValue({
      ok: true,
      data: overview({
        links: [],
        catalogBindings: [{ bindingId: "b-1", instrument: instrument(), catalogActivityId: "cat-1", catalogCode: "PDT-CAP-001", catalogTitle: "Capacitar" }],
      }),
    })
    renderPanel()
    expect(await screen.findByText("Vínculos generales del catálogo")).toBeInTheDocument()
    expect(screen.getByText(/se editan en el submódulo/)).toBeInTheDocument()
    expect(screen.queryByText("Todavía no hay instrumento vinculado")).toBeNull()
  })

  it("una actividad que no admite instrumentos dice cómo se acredita", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: overview({ connectorKey: null, connectorLabel: null, accreditationMode: "manual", state: "manual", reason: "Se acredita con una constancia." }) })
    renderPanel({ connectorKey: null, kinds: [] })
    expect(await screen.findByText("Esta actividad no admite instrumentos vinculados")).toBeInTheDocument()
    expect(screen.getAllByText("Se acredita con una constancia.").length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /Vincular/ })).toBeNull()
  })

  it("una caída de red al cargar se dice y se puede reintentar", async () => {
    mocks.overview.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    renderPanel()
    expect(await screen.findByRole("alert")).toHaveTextContent(/Sin conexión/)
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Inducción de seguridad")).toBeInTheDocument()
  })
})

describe("PdtpActivityLinksPanel — vincular: faena, capas y foco", () => {
  const withWorksiteAction = () => pendingOverview({
    activityId: "act-1",
    byWorksite: [{
      activityId: "act-1", worksiteId: "w-1", worksiteName: "Faena Norte", state: "pending_link", reason: "Falta.",
      nextAction: { kind: "link", connectorKey: "training", kindLabel: "Curso" },
    }],
  })

  it("abre en «Todas las faenas» aunque la actividad esté pendiente sólo en una, y el aviso dice el alcance", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: withWorksiteAction() })
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-9", changed: true, fingerprint: "l1-x" } })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    expect(screen.getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Todas las faenas")
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ worksiteId: null })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en todas las faenas: Inducción de seguridad."))
  })

  it("sin alcance para «todas» (`canLinkAllWorksites: false`) no se ofrece y hay que elegir una faena", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: { ...withWorksiteAction(), canLinkAllWorksites: false } })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    const faena = screen.getByRole("combobox", { name: /Faena/ })
    expect(faena).toHaveTextContent("Elige la faena")
    expect(faena).not.toHaveTextContent("Todas las faenas")
    expect(screen.getByRole("button", { name: "Vincular" })).toBeDisabled()
  })

  it("con una sola faena a su alcance queda elegida y el aviso la nombra", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: { ...withWorksiteAction(), canLinkAllWorksites: false } })
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "link-9", changed: true, fingerprint: "l1-x" } })
    renderPanel({ programWorksites: [WORKSITES[0]!] })

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    expect(screen.getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Faena Norte")
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ worksiteId: "w-1" })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en Faena Norte: Inducción de seguridad."))
  })

  it("vincular es UN panel: la búsqueda de instrumentos va dentro, sin abrir otro encima", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    const sheet = await screen.findByRole("dialog", { name: "Vincular curso" })
    expect(within(sheet).getByRole("searchbox", { name: "Buscar curso" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Elegir curso/ })).toBeNull()
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
  })

  it("el foco sigue al que elige: a «Cambiar curso» al elegir y al buscador al volver a la lista", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    const change = await screen.findByRole("button", { name: "Cambiar curso" })
    await waitFor(() => expect(document.activeElement).toBe(change))

    fireEvent.click(change)
    const search = await screen.findByRole("searchbox", { name: "Buscar curso" })
    await waitFor(() => expect(document.activeElement).toBe(search))
  })

  it("«Cambiar instrumento» dice qué se cambia con una oración completa", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel()
    await screen.findByText("Inducción de seguridad")
    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cambiar" }))
    const dialog = await screen.findByRole("dialog", { name: /Cambiar instrumento/ })
    expect(within(dialog).getByText(/^Cambias el instrumento de la actividad N°1 Capacitar a conductores\. El vínculo actual se cierra hoy/)).toBeInTheDocument()
    // La búsqueda va dentro del mismo diálogo.
    expect(within(dialog).getByRole("searchbox", { name: "Buscar curso" })).toBeInTheDocument()
  })

  it("«Desvincular» también: «Vas a desvincular …»", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: configured })
    renderPanel()
    await screen.findByText("Inducción de seguridad")
    openRowMenu("Acciones de vínculo Inducción de seguridad")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desvincular" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Vas a desvincular «Inducción de seguridad» de la actividad N°1 Capacitar a conductores\./)).toBeInTheDocument()
  })
})

describe("PdtpActivityLinksPanel — cuándo acredita y puntuación", () => {
  it("dice si la plantilla acredita al ejecutar o al revisar", async () => {
    const execute = instrument({ ref: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" }, kindLabel: "Plantilla de inspección", eventLabel: "al declarar ejecutada una inspección", name: "Extintores", code: "INS-014" })
    const review = instrument({ ref: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "review" }, kindLabel: "Plantilla de inspección (revisión)", eventLabel: "al revisar y cerrar una inspección", name: "Extintores", code: "INS-014" })
    mocks.overview.mockResolvedValue({
      ok: true,
      data: overview({ links: [link({ linkId: "l-a", instrument: execute }), link({ linkId: "l-b", instrument: review })] }),
    })
    renderPanel()
    expect(await screen.findByText("Acredita al declarar ejecutada una inspección")).toBeInTheDocument()
    expect(screen.getByText("Acredita al revisar y cerrar una inspección")).toBeInTheDocument()
  })

  it("la pista de habilitación que termina en punto no deja «.:» en el aviso", async () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", enablementHint: "Aprueba la plantilla." })
    mocks.search.mockResolvedValue({ ok: true, data: { items: [draft], page: 1, hasMore: false } })
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    renderPanel()

    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    const note = await screen.findByText(/el vínculo queda reservado y la actividad figura como pendiente de habilitación/)
    expect(note.textContent).toContain("Aprueba la plantilla: el vínculo queda reservado")
    expect(note.textContent).not.toContain(".:")
  })

  it("el «Cerrar» del panel de vincular tiene blanco táctil de 44 px", async () => {
    mocks.overview.mockResolvedValue({ ok: true, data: pendingOverview({ activityId: "act-1" }) })
    renderPanel()
    fireEvent.click(await screen.findByRole("button", { name: "Vincular curso" }))
    const sheet = await screen.findByRole("dialog", { name: "Vincular curso" })
    expect(within(sheet).getByRole("button", { name: "Cerrar" }).className).toContain("pointer-coarse:min-h-11")
  })
})
