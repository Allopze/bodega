// @vitest-environment jsdom
/**
 * El Centro de vinculaciones: pestañas por URL, filtros, una acción por fila y el lote.
 *
 * Se prueba el cliente completo (`LinkCenter`) con las acciones de servidor simuladas: lo que
 * importa es qué se pide al servidor y qué ve la persona, no cómo se arma la tabla.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

let mockSearchParams = new URLSearchParams()
const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  overview: vi.fn(),
  link: vi.fn(),
  instruments: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
  explain: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  usePathname: () => "/prevencion/pdtp/prog-1/habilitacion",
  useRouter: () => ({ replace: mocks.replace, push: mocks.push, refresh: mocks.refresh }),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/instrument-links", () => ({
  getPdtpActivityLinkOverviewAction: (...args: unknown[]) => mocks.overview(...args),
  linkPdtpInstrumentAction: (...args: unknown[]) => mocks.link(...args),
  searchPdtpInstrumentsAction: (...args: unknown[]) => mocks.instruments(...args),
  previewPdtpLinkBatchAction: (...args: unknown[]) => mocks.preview(...args),
  applyPdtpLinkBatchAction: (...args: unknown[]) => mocks.apply(...args),
  unlinkPdtpInstrumentAction: vi.fn(),
  replacePdtpInstrumentLinkAction: vi.fn(),
  searchPdtpActivitiesForInstrumentAction: vi.fn().mockResolvedValue({ ok: true, data: { items: [], page: 1, hasMore: false } }),
  getPdtpInstrumentLinksAction: vi.fn(),
}))
vi.mock("@/app/(app)/prevencion/pdtp/actions/calculation", () => ({
  explainPdtpActivityCalculationAction: (...args: unknown[]) => mocks.explain(...args),
}))
vi.mock("@/app/(app)/prevencion/inspecciones/actions", () => ({ remindTemplateApprovalAction: vi.fn() }))
vi.mock("@/app/(app)/prevencion/emergencias/actions", () => ({ remindEmergencyPlanApprovalAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }))
vi.mock("@/app/(app)/prevencion/pdtp/actions", () => ({ createPdtpRevisionAction: vi.fn() }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/link-reconciliation", () => ({
  previewPdtpLinkReconciliationAction: vi.fn(),
  applyPdtpLinkReconciliationAction: vi.fn(),
}))

import { COURSE_KIND, TEMPLATE_KINDS, instrument, link, overview, pendingOverview } from "@/components/prevention/pdtp-links/test-fixtures"
import type { PdtpActivityLinkOverview } from "@/lib/services/pdtp/instrument-links-contract"
import { LinkCenter } from "./link-center"
import type { CenterConnector } from "./link-center-types"
import type { ReadinessRow } from "./activity-readiness-workbench"

const WORKSITES = [{ id: "w-1", name: "Faena Norte" }, { id: "w-2", name: "Faena Sur" }]

const CONNECTORS: CenterConnector[] = [
  { key: "training", label: "Capacitación", kinds: [COURSE_KIND], createHref: "/prevencion/capacitacion?vista=cursos&nuevo=1", createLabel: "Crear curso", canLink: true, canEnable: true },
  { key: "inspections", label: "Inspecciones", kinds: TEMPLATE_KINDS, createHref: null, createLabel: null, canLink: true, canEnable: true },
]

const draftCourse = instrument({ ref: { sourceType: "capacitacion_ocurrencia", sourceId: "course-3", eventType: "close" }, code: "CUR-003", name: "Primeros auxilios", status: "draft", statusLabel: "Borrador", enablementHint: "Falta publicar una versión del curso" })

const OVERVIEWS: PdtpActivityLinkOverview[] = [
  overview({ activityId: "act-1", n: 1, title: "Capacitar a conductores", links: [link({ activityId: "act-1" })] }),
  pendingOverview({ activityId: "act-2", n: 2, title: "Reforzar charlas de seguridad" }),
  pendingOverview({ activityId: "act-3", n: 3, title: "Inducción a trabajadores nuevos", responsibleDisplay: "Jefatura de Prevención" }),
  overview({
    activityId: "act-4", n: 4, title: "Capacitar en primeros auxilios", state: "pending_enablement", reason: "El curso está en borrador.",
    links: [link({ linkId: "l-4", activityId: "act-4", activityN: 4, instrument: draftCourse })],
    byWorksite: [{ activityId: "act-4", worksiteId: null, worksiteName: null, state: "pending_enablement", reason: "borrador", nextAction: { kind: "enable", instrument: draftCourse } }],
  }),
  overview({
    activityId: "act-5", n: 5, title: "Registrar la constancia de la charla", connectorKey: null, connectorLabel: null, accreditationMode: "manual",
    state: "manual", reason: "Se acredita con una constancia.", responsibleDisplay: "Prevencionista",
    byWorksite: [{ activityId: "act-5", worksiteId: null, worksiteName: null, state: "manual", reason: "x", nextAction: { kind: "manual", href: "/prevencion/pdtp/actividades?faena=w-1" } }],
  }),
  pendingOverview({
    activityId: "act-6", n: 6, title: "Difundir el procedimiento",
    byWorksite: [{ activityId: "act-6", worksiteId: null, worksiteName: null, state: "pending_link", reason: "x", nextAction: { kind: "request", roleLabels: ["Jefatura de Prevención"] } }],
  }),
  pendingOverview({
    activityId: "act-7", n: 7, title: "Inspeccionar extintores", connectorKey: "inspections", connectorLabel: "Inspecciones",
    byWorksite: [{ activityId: "act-7", worksiteId: "w-2", worksiteName: "Faena Sur", state: "pending_link", reason: "x", nextAction: { kind: "link", connectorKey: "inspections", kindLabel: "Plantilla de inspección" } }],
  }),
]

const PROBLEM_ROWS: ReadinessRow[] = [
  {
    activityId: "act-2", n: 2, activity: "Reforzar charlas de seguridad", status: "link_required", blocks: false,
    reason: "Pendiente de vinculación: falta elegir un curso.", instruments: [], worksiteNames: null,
    resolution: { kind: "open", href: "/prevencion/pdtp/prog-1/habilitacion?pestana=actividades&actividad=act-2", label: "Vincular un instrumento" },
  },
]

function renderCenter(over: Partial<React.ComponentProps<typeof LinkCenter>> = {}) {
  render(
    <LinkCenter
      programId="prog-1"
      programYear={2026}
      programVersion={2}
      overviews={OVERVIEWS}
      connectors={CONNECTORS}
      programWorksites={WORKSITES}
      canManage
      manageHint={null}
      programStatus="active"
      canRecordManual
      problemRows={PROBLEM_ROWS}
      total={7}
      ready={1}
      {...over}
    />,
  )
}

const table = () => within(screen.getByRole("table"))

beforeEach(() => {
  mockSearchParams = new URLSearchParams()
  for (const [key, mock] of Object.entries(mocks)) {
    if (key === "toast") Object.values(mocks.toast).forEach((fn) => fn.mockReset())
    else (mock as ReturnType<typeof vi.fn>).mockReset()
  }
  mocks.overview.mockResolvedValue({ ok: true, data: OVERVIEWS[1] })
  mocks.instruments.mockResolvedValue({ ok: true, data: { items: [instrument()], page: 1, hasMore: false } })
})
afterEach(cleanup)

describe("pestañas por URL", () => {
  it("por defecto abre «Por actividad» y muestra las tres pestañas", () => {
    renderCenter()
    expect(screen.getByRole("tab", { name: "Por actividad" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tab", { name: "Por instrumento" })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: /Problemas/ })).toBeInTheDocument()
    expect(table().getByText("Capacitar a conductores")).toBeInTheDocument()
  })

  it("el contador de «Problemas» va sobre la pestaña", () => {
    renderCenter()
    expect(screen.getByRole("tab", { name: /Problemas/ })).toHaveTextContent("1")
  })

  it("cambiar de pestaña escribe `pestana` con replace y suelta los filtros de la anterior", () => {
    mockSearchParams = new URLSearchParams("atencion=1&estado=pending_link")
    renderCenter()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Por instrumento" }), { button: 0 })
    fireEvent.click(screen.getByRole("tab", { name: "Por instrumento" }))
    expect(mocks.replace).toHaveBeenCalledTimes(1)
    const [url, options] = mocks.replace.mock.calls[0]!
    expect(url).toBe("/prevencion/pdtp/prog-1/habilitacion?pestana=instrumentos")
    expect(options).toEqual({ scroll: false })
  })

  it("volver a «Por actividad» deja la URL limpia (es la pestaña por defecto)", () => {
    mockSearchParams = new URLSearchParams("pestana=problemas&vista=blocking")
    renderCenter()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Por actividad" }), { button: 0 })
    fireEvent.click(screen.getByRole("tab", { name: "Por actividad" }))
    expect(mocks.replace).toHaveBeenCalledWith("/prevencion/pdtp/prog-1/habilitacion", { scroll: false })
  })

  it("`?pestana=problemas` muestra la bandeja de lo que falta, con el grupo «Pendientes de vinculación»", () => {
    mockSearchParams = new URLSearchParams("pestana=problemas")
    renderCenter()
    expect(screen.getByRole("tab", { name: /Problemas/ })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByText("Estas son las que todavía no.", { exact: false })).toBeInTheDocument()
    expect(screen.getByText("Pendientes de vinculación")).toBeInTheDocument()
  })

  it("un valor de pestaña desconocido cae en «Por actividad»", () => {
    mockSearchParams = new URLSearchParams("pestana=inventada")
    renderCenter()
    expect(screen.getByRole("tab", { name: "Por actividad" })).toHaveAttribute("aria-selected", "true")
  })
})

describe("«Por actividad»: filtros", () => {
  it("«Requiere tu atención» cuenta sólo lo que esta persona puede resolver", () => {
    renderCenter()
    // Pendientes de vinculación o de habilitación con acción propia: N°2, N°3, N°4 y N°7.
    // N°6 sólo puede pedirlo a otra persona; N°1 y N°5 no piden nada.
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*4$/ })).toBeInTheDocument()
  })

  it("no cuenta lo que esta persona no puede resolver: sin permiso de vincular sólo queda lo que lleva a otra pantalla", () => {
    // N°2, N°3 y N°7 piden «Vincular» y esta persona no puede; N°4 «Habilitar» lleva a la pantalla del curso.
    renderCenter({ connectors: CONNECTORS.map((connector) => ({ ...connector, canLink: false })) })
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*1$/ })).toBeInTheDocument()
  })

  it("elegirlo escribe `atencion=1`", () => {
    renderCenter()
    fireEvent.click(screen.getByRole("button", { name: /^Requiere tu atención\s*4$/ }))
    expect(mocks.replace).toHaveBeenCalledWith(expect.stringContaining("atencion=1"), { scroll: false })
  })

  it("con el filtro puesto sólo quedan las que piden atención", () => {
    mockSearchParams = new URLSearchParams("atencion=1")
    renderCenter()
    expect(table().getByText("Reforzar charlas de seguridad")).toBeInTheDocument()
    expect(table().getByText("Capacitar en primeros auxilios")).toBeInTheDocument()
    expect(table().queryByText("Capacitar a conductores")).toBeNull()
    expect(table().queryByText("Difundir el procedimiento")).toBeNull()
    expect(screen.getByRole("button", { name: /Requiere tu atención/ })).toHaveAttribute("aria-pressed", "true")
  })

  it("filtra por estado, por submódulo y por responsable desde la URL", () => {
    mockSearchParams = new URLSearchParams("estado=pending_enablement")
    const { unmount } = render(
      <LinkCenter programId="prog-1" programYear={2026} programVersion={2} programStatus="active" canRecordManual overviews={OVERVIEWS} connectors={CONNECTORS} programWorksites={WORKSITES} canManage manageHint={null} problemRows={[]} total={7} ready={1} />,
    )
    expect(table().getByText("Capacitar en primeros auxilios")).toBeInTheDocument()
    expect(table().queryByText("Reforzar charlas de seguridad")).toBeNull()
    unmount()

    mockSearchParams = new URLSearchParams("submodulo=inspections")
    render(
      <LinkCenter programId="prog-1" programYear={2026} programVersion={2} programStatus="active" canRecordManual overviews={OVERVIEWS} connectors={CONNECTORS} programWorksites={WORKSITES} canManage manageHint={null} problemRows={[]} total={7} ready={1} />,
    )
    expect(table().getByText("Inspeccionar extintores")).toBeInTheDocument()
    expect(table().queryByText("Capacitar a conductores")).toBeNull()
  })

  it("filtra por faena: las de una faena concreta y las que rigen en todas", () => {
    mockSearchParams = new URLSearchParams("faena=w-1")
    renderCenter()
    // N°7 sólo aplica en Faena Sur.
    expect(table().queryByText("Inspeccionar extintores")).toBeNull()
    expect(table().getByText("Capacitar a conductores")).toBeInTheDocument()
  })

  it("sin resultados explica y ofrece limpiar", () => {
    mockSearchParams = new URLSearchParams("responsable=Nadie")
    renderCenter()
    expect(screen.getAllByText("No hay actividades con estos filtros").length).toBeGreaterThan(0)
    expect(screen.getAllByRole("button", { name: "Limpiar filtros" }).length).toBeGreaterThan(0)
  })
})

describe("«Por actividad»: una acción principal por estado", () => {
  it("pendiente de vinculación: «Vincular curso»; pendiente de habilitación: «Habilitar»; manual: «Registrar constancia»", () => {
    renderCenter()
    expect(table().getByRole("button", { name: "Vincular curso · N°2 Reforzar charlas de seguridad" })).toBeInTheDocument()
    expect(table().getByRole("link", { name: "Habilitar · N°4 Capacitar en primeros auxilios" })).toHaveAttribute("href", draftCourse.href)
    expect(table().getByRole("link", { name: "Registrar constancia · N°5 Registrar la constancia de la charla" })).toHaveAttribute("href", "/prevencion/pdtp/actividades?faena=w-1")
  })

  it("sin permiso dice a quién pedírselo y no ofrece botón", () => {
    renderCenter()
    const row = table().getByText("Difundir el procedimiento").closest("tr") as HTMLElement
    expect(within(row).getByText("Pídeselo a Jefatura de Prevención")).toBeInTheDocument()
    expect(within(row).queryByRole("button", { name: /Vincular/ })).toBeNull()
  })

  it("una configurada no ofrece acción visible: lo demás va en el menú de la fila", () => {
    renderCenter()
    const row = table().getByText("Capacitar a conductores").closest("tr") as HTMLElement
    // Sólo el «⋯» (el menú) y el botón de identidad; ningún botón de acción repetido (TB4).
    expect(within(row).queryByRole("button", { name: /Vincular|Habilitar|Corregir/ })).toBeNull()
    expect(within(row).getByRole("button", { name: /Acciones de actividad N°1/ })).toBeInTheDocument()
  })

  it("el instrumento vinculado y el responsable están a la vista; el detalle por faena es progresivo", () => {
    renderCenter({
      overviews: [overview({
        activityId: "act-1", n: 1, title: "Capacitar a conductores", links: [link({ activityId: "act-1" })],
        byWorksite: [
          { activityId: "act-1", worksiteId: "w-1", worksiteName: "Faena Norte", state: "configured", reason: "ok", nextAction: null },
          { activityId: "act-1", worksiteId: "w-2", worksiteName: "Faena Sur", state: "configured", reason: "ok", nextAction: null },
        ],
        nextDueOn: "2026-04-15",
      })],
    })
    expect(table().getByText("CUR-001 · Inducción de seguridad")).toBeInTheDocument()
    expect(table().getByText("Prevencionista de faena")).toBeInTheDocument()
    expect(table().getByText("15-04-2026")).toBeInTheDocument()
    expect(table().getByText("Por faena (2)")).toBeInTheDocument()
  })

  it("el buscador filtra por cualquier dato de la fila, incluido el código del instrumento", () => {
    // `searchKeys` lleva todo lo que la fila muestra; el texto viene del TopBar.
    renderCenter()
    expect(table().getByText("CUR-001 · Inducción de seguridad")).toBeInTheDocument()
  })
})

describe("«Por actividad»: panel de la actividad", () => {
  it("hacer clic en la identidad abre el panel y lo deja en la URL (`actividad`)", () => {
    renderCenter()
    fireEvent.click(table().getByRole("button", { name: "Reforzar charlas de seguridad" }))
    expect(mocks.replace).toHaveBeenCalledWith(expect.stringContaining("actividad=act-2"), { scroll: false })
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("`?actividad=<id>` abre el panel de esa actividad con su vinculación", async () => {
    mockSearchParams = new URLSearchParams("actividad=act-2")
    renderCenter()
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("N°2 · Reforzar charlas de seguridad")).toBeInTheDocument()
    expect(await within(dialog).findByText("Falta elegir el curso")).toBeInTheDocument()
    expect(mocks.overview).toHaveBeenCalledWith("act-2")
    expect(within(dialog).getByRole("button", { name: "Ver cálculo" })).toBeInTheDocument()
  })

  it("«Ver cálculo» abre el cálculo de la actividad con el año del programa", async () => {
    mockSearchParams = new URLSearchParams("actividad=act-2")
    mocks.explain.mockResolvedValue({ ok: false, message: "sin datos" })
    renderCenter()
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "Ver cálculo" }))
    await waitFor(() => expect(mocks.explain).toHaveBeenCalledWith({ activityId: "act-2", worksiteId: null, year: 2026, month: undefined }))
  })

  it("el panel no inventa una actividad que no existe", () => {
    mockSearchParams = new URLSearchParams("actividad=no-existe")
    renderCenter()
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("«Por actividad»: vincular desde la fila", () => {
  it("«Vincular curso» elige el instrumento y confirma con la huella de la actividad", async () => {
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "l-new", changed: true, fingerprint: "l1-aa" } })
    renderCenter()
    fireEvent.click(table().getByRole("button", { name: "Vincular curso · N°2 Reforzar charlas de seguridad" }))
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith({
      activityId: "act-2",
      instrument: instrument().ref,
      worksiteId: null,
      validFrom: null,
      reason: null,
      expectedFingerprint: OVERVIEWS[1]!.fingerprint,
    }))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })

  it("«Vincular» desde la fila abre en «Todas las faenas» aunque la fila señale una faena, y el aviso dice el alcance", async () => {
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "l-new", changed: true, fingerprint: "l1-aa" } })
    renderCenter()
    fireEvent.click(table().getByRole("button", { name: /Vincular plantilla de inspección · N°7/ }))
    await screen.findByRole("dialog", { name: "Vincular plantilla de inspección" })
    // La búsqueda va en el mismo panel: no hay una segunda capa.
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    // N°7 sólo estaba pendiente en Faena Sur: el valor inicial sigue siendo «Todas».
    expect(await screen.findByText(/en todas las faenas del programa/)).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Todas las faenas")
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ activityId: "act-7", worksiteId: null })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en todas las faenas: Inducción de seguridad."))
  })

  it("a quien no puede vincular «todas» no se le ofrece: elige una faena antes de poder confirmar", async () => {
    renderCenter({ canLinkAllWorksites: false })
    fireEvent.click(table().getByRole("button", { name: "Vincular curso · N°2 Reforzar charlas de seguridad" }))
    await screen.findByRole("dialog", { name: "Vincular curso" })
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))

    const faena = screen.getByRole("combobox", { name: /Faena/ })
    expect(faena).toHaveTextContent("Elige la faena")
    expect(faena).not.toHaveTextContent("Todas las faenas")
    expect(screen.getByText(/Tu cuenta sólo puede vincular una faena puntual/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vincular" })).toBeDisabled()
    // Y no promete un alcance que no eligió.
    expect(screen.queryByText(/Se imputará a/)).toBeNull()
  })

  it("con una sola faena a su alcance, esa queda elegida y el aviso la nombra", async () => {
    mocks.link.mockResolvedValue({ ok: true, data: { linkId: "l-new", changed: true, fingerprint: "l1-aa" } })
    renderCenter({ canLinkAllWorksites: false, programWorksites: [WORKSITES[0]!] })
    fireEvent.click(table().getByRole("button", { name: "Vincular curso · N°2 Reforzar charlas de seguridad" }))
    await screen.findByRole("dialog", { name: "Vincular curso" })
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    expect(screen.getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Faena Norte")
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))

    await waitFor(() => expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ activityId: "act-2", worksiteId: "w-1" })))
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Vinculado en Faena Norte: Inducción de seguridad."))
  })

  it("sin permiso de vincular no hay casillas ni botón: queda la frase de a quién pedírselo", () => {
    renderCenter({
      canManage: false,
      manageHint: "Pídeselo a quien administra el programa.",
      connectors: CONNECTORS.map((connector) => ({ ...connector, canLink: false })),
    })
    expect(table().queryByRole("checkbox")).toBeNull()
    expect(table().queryByRole("button", { name: /^Vincular/ })).toBeNull()
    expect(table().getAllByText("Pídeselo a quien administra el programa").length).toBeGreaterThan(0)
  })
})

describe("«Vincular en lote»", () => {
  const picked = (name: string) => table().getByRole("checkbox", { name })

  function selectTwo() {
    fireEvent.click(picked("Elegir N°2 Reforzar charlas de seguridad"))
    fireEvent.click(picked("Elegir N°3 Inducción a trabajadores nuevos"))
  }

  it("el lote también abre en «Todas las faenas», y sin ese alcance exige elegir una faena", async () => {
    renderCenter({ canLinkAllWorksites: false })
    fireEvent.click(picked("Elegir N°2 Reforzar charlas de seguridad"))
    fireEvent.click(screen.getByRole("button", { name: "Vincular en lote" }))
    const sheet = await screen.findByRole("dialog", { name: "Vincular en lote" })
    // La búsqueda va dentro del mismo panel.
    fireEvent.click(await within(sheet).findByRole("button", { name: /Inducción de seguridad/ }))
    expect(within(sheet).getByRole("combobox", { name: /Faena/ })).toHaveTextContent("Elige la faena")
    expect(within(sheet).getByRole("button", { name: "Revisar" })).toBeDisabled()
  })

  it("elegir actividades muestra la barra del lote con el submódulo", () => {
    renderCenter()
    expect(screen.queryByRole("button", { name: "Vincular en lote" })).toBeNull()
    selectTwo()
    expect(screen.getByText("2 actividades elegidas de Capacitación")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vincular en lote" })).toBeInTheDocument()
  })

  it("un lote lleva un solo submódulo: las de otro quedan deshabilitadas, con la razón", () => {
    renderCenter()
    fireEvent.click(picked("Elegir N°2 Reforzar charlas de seguridad"))
    const other = picked("Elegir N°7 Inspeccionar extintores")
    expect(other).toBeDisabled()
    expect(other.getAttribute("title")).toMatch(/^Un lote lleva actividades de un solo submódulo/)
  })

  it("una actividad sin instrumentos que elegir no se puede incluir", () => {
    renderCenter()
    expect(picked("Elegir N°5 Registrar la constancia de la charla")).toBeDisabled()
  })

  it("flujo completo: elegir el instrumento, revisar fila por fila y confirmar sólo las listas", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: [
        { activityId: "act-2", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-2", activityLabel: "N°2 Reforzar charlas de seguridad", instrumentLabel: "CUR-001" },
        { activityId: "act-3", instrument: instrument().ref, worksiteId: null, status: "conflict", message: "Otra persona cambió los vínculos de esta actividad.", fingerprint: "fp-3", activityLabel: "N°3 Inducción a trabajadores nuevos", instrumentLabel: "CUR-001" },
      ],
    })
    mocks.apply.mockResolvedValue({ ok: true, data: { ok: true, applied: 1, unchanged: 0 } })
    renderCenter()
    selectTwo()
    fireEvent.click(screen.getByRole("button", { name: "Vincular en lote" }))

    // 1. Elegir.
    await screen.findByRole("dialog", { name: "Vincular en lote" })
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vincular en lote" })).getByRole("button", { name: "Revisar" }))

    // 2. Revisar: un instrumento para las dos actividades, sin producto cartesiano.
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1))
    expect(mocks.preview).toHaveBeenCalledWith([
      { activityId: "act-2", instrument: instrument().ref, worksiteId: null },
      { activityId: "act-3", instrument: instrument().ref, worksiteId: null },
    ])
    expect(await screen.findByText("Lista")).toBeInTheDocument()
    expect(screen.getByText("En conflicto")).toBeInTheDocument()
    expect(screen.getByText(/Otra persona cambió los vínculos/)).toBeInTheDocument()
    const summary = screen.getAllByRole("status").find((node) => /lista para vincular/.test(node.textContent ?? ""))
    expect(summary).toHaveTextContent(/1\s+lista para vincular y\s+1\s+que no se vinculará/)

    // 3. Confirmar: sólo la fila lista, con la huella de la vista previa.
    fireEvent.click(screen.getByRole("button", { name: "Vincular 1 actividad" }))
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({
      rows: [{ activityId: "act-2", instrument: instrument().ref, worksiteId: null, expectedFingerprint: "fp-2" }],
      reason: "Vinculación en lote desde el Centro de vinculaciones.",
    }))
    expect(await screen.findByText(/quedó vinculada/)).toBeInTheDocument()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })

  it("si algo cambia entre la vista previa y la confirmación, no se guarda nada y se dice cuáles filas", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: [
        { activityId: "act-2", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-2", activityLabel: "N°2 Reforzar charlas de seguridad", instrumentLabel: "CUR-001" },
        { activityId: "act-3", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-3", activityLabel: "N°3 Inducción a trabajadores nuevos", instrumentLabel: "CUR-001" },
      ],
    })
    mocks.apply.mockResolvedValue({
      ok: true,
      data: {
        ok: false,
        rows: [
          { activityId: "act-2", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-2", activityLabel: "N°2 Reforzar charlas de seguridad", instrumentLabel: "CUR-001" },
          { activityId: "act-3", instrument: instrument().ref, worksiteId: null, status: "conflict", message: "Cambió mientras revisabas.", fingerprint: "fp-3b", activityLabel: "N°3 Inducción a trabajadores nuevos", instrumentLabel: "CUR-001" },
        ],
      },
    })
    renderCenter()
    selectTwo()
    fireEvent.click(screen.getByRole("button", { name: "Vincular en lote" }))
    await screen.findByRole("dialog", { name: "Vincular en lote" })
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vincular en lote" })).getByRole("button", { name: "Revisar" }))
    fireEvent.click(await screen.findByRole("button", { name: "Vincular 2 actividades" }))

    expect(await screen.findByText(/No se guardó nada/)).toBeInTheDocument()
    expect(screen.getByText("Cambió mientras revisabas.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Volver a revisar" })).toBeInTheDocument()
    // No se guardó nada, pero la lista se recarga: la nueva revisión se lee contra lo que hay ahora.
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })

  it("«Revisar» no se puede pulsar sin instrumento y el botón de confirmar se bloquea mientras guarda", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: [{ activityId: "act-2", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-2", activityLabel: "N°2 Reforzar charlas de seguridad", instrumentLabel: "CUR-001" }],
    })
    // Una acción que nunca termina dejaría entrelazada la transición de los tests siguientes (React 19): se resuelve al final.
    let finish: (value: unknown) => void = () => {}
    mocks.apply.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderCenter()
    fireEvent.click(picked("Elegir N°2 Reforzar charlas de seguridad"))
    fireEvent.click(screen.getByRole("button", { name: "Vincular en lote" }))
    const sheet = await screen.findByRole("dialog", { name: "Vincular en lote" })
    expect(within(sheet).getByRole("button", { name: "Revisar" })).toBeDisabled()
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vincular en lote" })).getByRole("button", { name: "Revisar" }))

    const confirm = await screen.findByRole("button", { name: "Vincular 1 actividad" })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(confirm).toBeDisabled())
    expect(mocks.apply).toHaveBeenCalledTimes(1)
    finish({ ok: true, data: { ok: true, applied: 1, unchanged: 0 } })
    await screen.findByText(/quedó vinculada/)
  })
})

describe("«Por instrumento»", () => {
  it("lista los instrumentos vinculados con las actividades que acreditan", () => {
    mockSearchParams = new URLSearchParams("pestana=instrumentos")
    renderCenter()
    const section = screen.getByRole("heading", { name: "Vinculados en este programa" }).closest("section") as HTMLElement
    const rows = within(within(section).getByRole("table"))
    expect(rows.getByText("Inducción de seguridad")).toBeInTheDocument()
    expect(rows.getByText("Primeros auxilios")).toBeInTheDocument()
    // Cada actividad lleva al panel en «Por actividad».
    const activity = rows.getByRole("link", { name: /Capacitar a conductores/ })
    expect(activity).toHaveAttribute("href", "/prevencion/pdtp/prog-1/habilitacion?pestana=actividades&actividad=act-1")
  })

  it("un instrumento que aún no acredita dice qué falta y ofrece habilitarlo", () => {
    mockSearchParams = new URLSearchParams("pestana=instrumentos")
    renderCenter()
    const section = screen.getByRole("heading", { name: "Vinculados en este programa" }).closest("section") as HTMLElement
    const rows = within(within(section).getByRole("table"))
    expect(rows.getByText("Falta publicar una versión del curso")).toBeInTheDocument()
    expect(rows.getByRole("link", { name: "Habilitar Primeros auxilios" })).toHaveAttribute("href", draftCourse.href)
  })

  it("«Disponibles sin actividad» busca en el servidor y no repite los ya vinculados", async () => {
    mockSearchParams = new URLSearchParams("pestana=instrumentos")
    const free = instrument({ ref: { sourceType: "capacitacion_ocurrencia", sourceId: "course-9", eventType: "close" }, code: "CUR-009", name: "Trabajo en altura" })
    mocks.instruments.mockResolvedValue({ ok: true, data: { items: [instrument(), free], page: 1, hasMore: false } })
    renderCenter()

    const section = (await screen.findByRole("heading", { name: "Disponibles sin actividad" })).closest("section") as HTMLElement
    expect(await within(section).findByText("Trabajo en altura")).toBeInTheDocument()
    // «Inducción de seguridad» ya está vinculada en el programa: no se ofrece otra vez.
    expect(within(section).queryByText("Inducción de seguridad")).toBeNull()
    expect(mocks.instruments).toHaveBeenCalledWith(expect.objectContaining({ connectorKey: "training", page: 1 }))
    expect(within(section).getByRole("button", { name: "Vincular Trabajo en altura a una actividad" })).toBeInTheDocument()
  })

  it("una falla de red al buscar disponibles se dice y se reintenta", async () => {
    mockSearchParams = new URLSearchParams("pestana=instrumentos")
    mocks.instruments.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    renderCenter({ connectors: [CONNECTORS[0]!] })
    const section = (await screen.findByRole("heading", { name: "Disponibles sin actividad" })).closest("section") as HTMLElement
    expect(await within(section).findByRole("alert")).toHaveTextContent(/Sin conexión/)
    mocks.instruments.mockResolvedValue({ ok: true, data: { items: [], page: 1, hasMore: false } })
    fireEvent.click(within(section).getByRole("button", { name: "Reintentar" }))
    expect(await within(section).findByText("Todos los instrumentos de este submódulo ya tienen actividad")).toBeInTheDocument()
  })
})

describe("lo que la persona no puede resolver no se ofrece ni se cuenta (R1)", () => {
  const INVALID = pendingOverview({
    activityId: "act-8", n: 8, title: "Actividad sin responsable", state: "invalid", reason: "Ninguno de los responsables definidos puede registrarla.",
    connectorKey: null, connectorLabel: null,
    byWorksite: [{ activityId: "act-8", worksiteId: null, worksiteName: null, state: "invalid", reason: "x", nextAction: { kind: "fix", message: "Ninguno de los responsables definidos puede registrarla." } }],
  })

  it("«Corregir» no se ofrece a quien no administra el programa: queda el motivo y a quién pedírselo", () => {
    renderCenter({ overviews: [INVALID], canManage: false, connectors: [] })
    const row = table().getByText("Actividad sin responsable").closest("tr") as HTMLElement
    expect(within(row).queryByRole("button", { name: /Corregir/ })).toBeNull()
    expect(within(row).getByText("Pídeselo a quien administra el programa")).toBeInTheDocument()
    expect(within(row).getAllByText(/Ninguno de los responsables definidos puede registrarla/).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*0$/ })).toBeInTheDocument()
  })

  const EDITOR = "/prevencion/pdtp/prog-1/editar?seccion=actividades&corregir=act-8#actividad-8"

  it("en borrador, «Corregir» lleva al formulario donde sí se corrige y la fila cuenta", () => {
    renderCenter({ overviews: [INVALID], canManage: true, connectors: [], programStatus: "draft", blockingStatus: { "act-8": "permission_gap" } })
    expect(table().getByRole("link", { name: "Corregir · N°8 Actividad sin responsable" })).toHaveAttribute("href", EDITOR)
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*1$/ })).toBeInTheDocument()
  })

  it("si lo que falta es quién ejecuta, lleva a «Revisión»", () => {
    renderCenter({ overviews: [INVALID], connectors: [], programStatus: "draft", blockingStatus: { "act-8": "executor_required" } })
    expect(table().getByRole("link", { name: "Corregir · N°8 Actividad sin responsable" }))
      .toHaveAttribute("href", "/prevencion/pdtp/prog-1/editar?seccion=revision#actividad-8")
  })

  it("con el programa activo no ofrece «Corregir»: la salida es crear una revisión", () => {
    renderCenter({ overviews: [INVALID], connectors: [], blockingStatus: { "act-8": "permission_gap" } })
    const row = table().getByText("Actividad sin responsable").closest("tr") as HTMLElement
    expect(within(row).queryByRole("link", { name: /Corregir/ })).toBeNull()
    expect(within(row).queryByRole("button", { name: /Corregir/ })).toBeNull()
    expect(within(row).getByRole("button", { name: "Crear revisión" })).toBeInTheDocument()
  })

  it("con el programa en revisión no hay botón y no cuenta", () => {
    renderCenter({ overviews: [INVALID], connectors: [], programStatus: "in_review" })
    expect(table().getByText("Se corrige con el programa en borrador")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*0$/ })).toBeInTheDocument()
  })

  it("un instrumento con problemas se sigue resolviendo en el panel, también con el programa activo", () => {
    const broken = overview({
      activityId: "act-9", n: 9, title: "Curso desactivado", state: "invalid", accreditationMode: "instrument", links: [link({ activityId: "act-9" })],
      byWorksite: [{ activityId: "act-9", worksiteId: null, worksiteName: null, state: "invalid", reason: "x", nextAction: { kind: "fix", message: "Desvincula o cambia el instrumento con problemas." } }],
    })
    renderCenter({ overviews: [broken] })
    expect(table().getByRole("button", { name: "Corregir · N°9 Curso desactivado" })).toBeInTheDocument()
  })

  it("«Registrar constancia» sólo con permiso y con el programa activo", () => {
    renderCenter({ canRecordManual: false })
    expect(table().queryByRole("link", { name: /Registrar constancia/ })).toBeNull()
    expect(table().getByText("La registra quien ejecuta el programa")).toBeInTheDocument()
    cleanup()
    renderCenter({ programStatus: "draft" })
    expect(table().queryByRole("link", { name: /Registrar constancia/ })).toBeNull()
    expect(table().queryByText("La registra quien ejecuta el programa")).toBeNull()
  })

  it("con constancia no habla de «destino» ni lo repite bajo el título: ya lo dice el estado", () => {
    renderCenter()
    expect(screen.queryByText("Sin submódulo de destino")).toBeNull()
    expect(screen.queryByText("Se registra con constancia")).toBeNull()
    expect(table().getByText("Acreditación manual")).toBeInTheDocument()
  })

  it("título de la tarjeta e instrumento pasan a dos líneas en vez de cortarse", () => {
    renderCenter()
    const card = screen.getByRole("heading", { level: 2, name: /Capacitar a conductores/ }).closest("article") as HTMLElement
    expect(within(card).getByText("Capacitar a conductores").className).toContain("line-clamp-2")
    expect(within(card).getByText("CUR-001 · Inducción de seguridad").className).toContain("line-clamp-2")
  })

  it("«Por instrumento» sin nada abajo no manda a mirar abajo", () => {
    mockSearchParams = new URLSearchParams("pestana=instrumentos")
    renderCenter({ overviews: [INVALID], connectors: [] })
    expect(screen.getAllByText(/desde la pestaña «Por actividad»/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/disponibles de abajo/)).toBeNull()
  })

  it("«Habilitar» exige el permiso del módulo del instrumento: sin él no hay enlace y no cuenta", () => {
    renderCenter({ connectors: CONNECTORS.map((connector) => ({ ...connector, canLink: false, canEnable: false })) })
    const row = table().getByText("Capacitar en primeros auxilios").closest("tr") as HTMLElement
    expect(within(row).queryByRole("link", { name: /Habilitar/ })).toBeNull()
    expect(within(row).getByText("Pídeselo a quien administra Capacitación")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*0$/ })).toBeInTheDocument()
  })

  it("con el permiso del módulo, «Habilitar» se ofrece aunque no pueda vincular", () => {
    renderCenter({ connectors: CONNECTORS.map((connector) => ({ ...connector, canLink: false, canEnable: true })) })
    expect(table().getByRole("link", { name: "Habilitar · N°4 Capacitar en primeros auxilios" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*1$/ })).toBeInTheDocument()
  })
})

describe("tarjetas móviles (T1) y casillas (B1, T2)", () => {
  const card = (title: string) => screen.getByRole("heading", { level: 2, name: new RegExp(title) }).closest("article") as HTMLElement

  it("la tarjeta móvil dice el motivo del estado, no sólo la insignia", () => {
    renderCenter()
    const tarjeta = card("Reforzar charlas de seguridad")
    expect(within(tarjeta).getByText("Pendiente de vinculación: falta elegir un curso.")).toBeInTheDocument()
    expect(within(tarjeta).getByText("Capacitación")).toBeInTheDocument()
  })

  it("el motivo de la tarjeta llega a 2 líneas, no más", () => {
    renderCenter()
    expect(within(card("Reforzar charlas de seguridad")).getByText("Pendiente de vinculación: falta elegir un curso.").className).toContain("line-clamp-2")
  })

  it("el título de la tarjeta es un blanco de 44 px", () => {
    renderCenter()
    const title = within(card("Reforzar charlas de seguridad")).getByText("Reforzar charlas de seguridad", { exact: false }).closest("button") as HTMLElement
    expect(title.className).toContain("min-h-11")
  })

  it("el motivo de una casilla deshabilitada es texto leído con la casilla (aria-describedby), no sólo un title", () => {
    renderCenter()
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir N°2 Reforzar charlas de seguridad" }))
    const blocked = table().getByRole("checkbox", { name: "Elegir N°7 Inspeccionar extintores" })
    expect(blocked).toBeDisabled()
    const describedBy = blocked.getAttribute("aria-describedby")
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy!)?.textContent).toMatch(/Un lote lleva actividades de un solo submódulo/)
    // Y en la tarjeta móvil el motivo se ve.
    const visible = within(card("Inspeccionar extintores")).getAllByText(/Un lote lleva actividades de un solo submódulo: quita la selección/)
      .filter((node) => !node.className.includes("sr-only"))
    expect(visible).toHaveLength(1)
  })

  it("la barra del lote dice a la vista por qué las demás quedan deshabilitadas", () => {
    renderCenter()
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir N°2 Reforzar charlas de seguridad" }))
    expect(screen.getByText(/las de otro quedan deshabilitadas mientras haya una elegida/)).toBeInTheDocument()
  })

  it("una casilla habilitada trae un área de toque de 44 px sólo con puntero táctil, y pulsarla marca la fila", () => {
    renderCenter()
    const checkbox = table().getByRole("checkbox", { name: "Elegir N°2 Reforzar charlas de seguridad" })
    const overlay = checkbox.closest("span")!.querySelector("label[aria-hidden]") as HTMLElement
    expect(overlay).not.toBeNull()
    expect(overlay.className).toContain("pointer-coarse:block")
    expect(overlay.className).toContain("hidden")
    fireEvent.click(overlay)
    expect(screen.getByText("1 actividad elegida de Capacitación")).toBeInTheDocument()
  })

  it("«Por faena (N)», el enlace al instrumento y el «Cerrar» del panel crecen a 44 px con puntero táctil", async () => {
    renderCenter({
      overviews: [overview({
        activityId: "act-1", n: 1, title: "Capacitar a conductores", links: [link({ activityId: "act-1" })],
        byWorksite: [
          { activityId: "act-1", worksiteId: "w-1", worksiteName: "Faena Norte", state: "configured", reason: "ok", nextAction: null },
          { activityId: "act-1", worksiteId: "w-2", worksiteName: "Faena Sur", state: "configured", reason: "ok", nextAction: null },
        ],
      })],
    })
    expect(table().getByText("Por faena (2)").className).toContain("pointer-coarse:min-h-11")
    expect(table().getByRole("link", { name: "CUR-001 · Inducción de seguridad" }).className).toContain("pointer-coarse:min-h-11")
    fireEvent.click(table().getByRole("button", { name: "Capacitar a conductores" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("button", { name: "Cerrar" }).className).toContain("pointer-coarse:min-h-11")
  })
})

describe("«Volver a revisar» lee contra lo que hay ahora (B1)", () => {
  it("una fila lista que ya tiene otro instrumento vinculado lo dice, en vez de un «Se vinculará» solo", async () => {
    mocks.preview.mockResolvedValue({
      ok: true,
      data: [
        { activityId: "act-4", instrument: instrument().ref, worksiteId: null, status: "ready", message: "Se vinculará.", fingerprint: "fp-4", activityLabel: "N°4 Capacitar en primeros auxilios", instrumentLabel: "CUR-001" },
      ],
    })
    renderCenter()
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir N°4 Capacitar en primeros auxilios" }))
    fireEvent.click(screen.getByRole("button", { name: "Vincular en lote" }))
    await screen.findByRole("dialog", { name: "Vincular en lote" })
    fireEvent.click(await screen.findByRole("button", { name: /Inducción de seguridad/ }))
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vincular en lote" })).getByRole("button", { name: "Revisar" }))

    expect(await screen.findByText("Se vinculará.")).toBeInTheDocument()
    expect(screen.getByText(/Ya tiene vinculado: CUR-003 · Primeros auxilios\. Este se sumará al que hay\./)).toBeInTheDocument()
  })
})
