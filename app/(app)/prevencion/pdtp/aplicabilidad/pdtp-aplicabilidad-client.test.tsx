// @vitest-environment jsdom
/**
 * UIUX-121 / UIUX-174 — la matriz de aplicabilidad por faena.
 *
 *  · La insignia de auto-exclusión mostraba «&lt;25 trab.» tal cual: en una cadena
 *    JS la entidad no se decodifica.
 *  · Las dos acciones de la fila eran botones de sólo ícono con `title` como
 *    único nombre, y quien navega con teclado no las alcanzaba con nombre fiable.
 *  · «Aplica» llenaba una columna para decir lo normal (TB2): la columna avisa
 *    sólo la excepción.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { PdtpAplicabilidadClient } from "./pdtp-aplicabilidad-client"

const { mockAdjustment, mockRefresh } = vi.hoisted(() => ({
  mockAdjustment: vi.fn(),
  mockRefresh: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }) }))
vi.mock("../actions", () => ({ setPdtpActivityWorksiteAdjustmentAction: mockAdjustment }))

const WORKSITES = [
  { id: "ws-grande", name: "Planta", code: "P1", workerCount: 40 },
  { id: "ws-chica", name: "Teno", code: "T1", workerCount: 3 },
  { id: "ws-vacia", name: "Cabrero", code: "C1", workerCount: 0 },
  { id: "ws-borde", name: "Borde", code: "B1", workerCount: 25 },
]

const ACTIVITIES = [
  { id: "act-1", n: 1, activity: "Difundir el reglamento interno", scheduleMode: "monthly", indicatorMode: "count" },
  { id: "act-11", n: 11, activity: "Constituir el Comité Paritario", scheduleMode: "annual", indicatorMode: "coverage" },
]

type ClientProps = Parameters<typeof PdtpAplicabilidadClient>[0]

/** La tabla y las tarjetas de móvil conviven en el DOM: jsdom no aplica `md:`. */
const table = () => within(screen.getByRole("table"))

function renderClient(canManage = true, props: Partial<ClientProps> = {}) {
  return render(
    <PdtpAplicabilidadClient
      activities={ACTIVITIES}
      worksites={WORKSITES}
      exclusions={{}}
      params={{}}
      canManage={canManage}
      cphsActivityNumbers={[11]}
      programHref="/prevencion/pdtp/prog-1"
      {...props}
    />,
  )
}

function selectWorksite(name: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Faena a gestionar" }))
  fireEvent.click(screen.getByRole("option", { name: new RegExp(name) }))
}

afterEach(() => {
  cleanup()
  mockAdjustment.mockReset()
  mockRefresh.mockReset()
})

describe("PdtpAplicabilidadClient", () => {
  it("si por dotación no se exige y nadie la excluyó, dice que sigue contando", () => {
    renderClient()
    selectWorksite("Teno")
    expect(table().getByText("No se exige con 25 trabajadores o menos, pero sigue contando")).toBeInTheDocument()
    expect(screen.queryByText(/&lt;/)).toBeNull()
  })

  it("con dotación 0 avisa que no está cargada en vez de excluir en silencio (PRG-25)", () => {
    renderClient()
    selectWorksite("Cabrero")
    expect(screen.getByText("Dotación no cargada: la regla de CPHS no se puede evaluar")).toBeInTheDocument()
    expect(table().getByText("Dotación no cargada")).toBeInTheDocument()
    expect(screen.queryByText("No se exige con 25 trabajadores o menos, pero sigue contando")).toBeNull()
  })

  it("no repite «Aplica» en cada fila: la columna sólo marca la excepción", () => {
    renderClient()
    selectWorksite("Planta")
    expect(screen.queryByText("Aplica")).toBeNull()
    expect(screen.queryByText("No se exige con 25 trabajadores o menos, pero sigue contando")).toBeNull()
  })

  it("cada fila ofrece sus acciones en un menú con nombre accesible por actividad", async () => {
    renderClient()
    const menus = table().getAllByRole("button", { name: /^Acciones de la actividad N° \d+$/ })
    expect(menus).toHaveLength(ACTIVITIES.length)

    menus[0]!.focus()
    fireEvent.keyDown(menus[0]!, { key: "Enter" })
    expect(await screen.findByRole("menuitem", { name: "Configurar los parámetros por faena" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Excluir de esta faena" })).toBeInTheDocument()
  })

  it("sin permiso de gestión no dibuja la columna de acciones", () => {
    renderClient(false)
    expect(screen.queryByRole("button", { name: /^Acciones de la actividad/ })).toBeNull()
  })

  it("la que no se exige por dotación se puede excluir: mientras tanto cuenta en el cumplimiento", async () => {
    renderClient()
    selectWorksite("Teno")
    const row = table().getByText("Constituir el Comité Paritario").closest("tr") as HTMLElement
    const trigger = within(row).getByRole("button", { name: "Acciones de la actividad N° 11" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    const item = await screen.findByRole("menuitem", { name: "Excluir de esta faena" })
    expect(item).not.toHaveAttribute("data-disabled")
  })

  it("con 25 trabajadores justos no aplica, igual que en el servidor", () => {
    renderClient()
    selectWorksite("Borde")
    expect(table().getByText("No se exige con 25 trabajadores o menos, pero sigue contando")).toBeInTheDocument()
  })

  it("la regla de CPHS sólo marca las actividades que el servidor excluye", () => {
    renderClient(true, { activities: [{ id: "act-12", n: 12, activity: "Otra actividad", scheduleMode: "annual", indicatorMode: "count" }] })
    selectWorksite("Teno")
    expect(screen.queryByText("No se exige con 25 trabajadores o menos, pero sigue contando")).toBeNull()
  })

  it("con el contenido bloqueado no ofrece excluir ni readmitir y dice cómo hacerlo", async () => {
    renderClient(true, { contentLocked: true })
    expect(screen.getByRole("status")).toHaveTextContent("aquí sólo puedes ajustar los sujetos esperados")
    expect(screen.getByRole("link", { name: "Ir al programa" })).toHaveAttribute("href", "/prevencion/pdtp/prog-1")

    const trigger = table().getByRole("button", { name: "Acciones de la actividad N° 1" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    expect(await screen.findByRole("menuitem", { name: "Ajustar sujetos esperados" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: /Excluir|Incluir/ })).toBeNull()
  })

  it("con el contenido bloqueado el diálogo no pide la meta y guarda sólo los sujetos", async () => {
    mockAdjustment.mockResolvedValue({ ok: true })
    renderClient(true, { contentLocked: true, params: { "act-1:ws-grande": { expectedSubjectCount: 4, targetCoveragePercent: 90 } } })

    const trigger = table().getByRole("button", { name: "Acciones de la actividad N° 1" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ajustar sujetos esperados" }))

    expect(screen.queryByLabelText(/Meta de cobertura/)).toBeNull()
    fireEvent.change(screen.getByLabelText(/Sujetos esperados/), { target: { value: "6" } })
    fireEvent.change(screen.getByLabelText(/Motivo del ajuste/), { target: { value: "Cambió la dotación del turno." } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar parámetros" }))

    await vi.waitFor(() => expect(mockAdjustment).toHaveBeenCalled())
    const input = mockAdjustment.mock.calls[0]![0]
    expect(input).toMatchObject({ expectedSubjectCount: 6, excluded: false })
    expect(input.targetCoveragePercent).toBeUndefined()
  })

  it("con el contenido bloqueado una actividad excluida no ofrece acciones: el servidor las rechaza", () => {
    renderClient(true, { contentLocked: true, exclusions: { "act-1:ws-grande": { reason: "No hay faena de este tipo." } } })
    expect(table().queryByRole("button", { name: "Acciones de la actividad N° 1" })).toBeNull()
  })

  it("en móvil cada actividad es una tarjeta con su aviso, parámetros y menú", () => {
    renderClient(true, { exclusions: { "act-1:ws-grande": { reason: "No hay faena de este tipo." } } })
    const card = within(screen.getByRole("heading", { name: /N° 1 · Difundir el reglamento interno/ }).closest("article") as HTMLElement)
    expect(card.getByText("Excluida")).toBeInTheDocument()
    expect(card.getByText("No hay faena de este tipo.")).toBeInTheDocument()
    expect(card.queryByText("Parámetros por faena")).toBeNull()
    expect(card.getByRole("button", { name: "Acciones de la actividad N° 1" })).toBeInTheDocument()
  })

  it("en móvil la tarjeta dice los parámetros sólo cuando la faena tiene propios", () => {
    renderClient(true, { params: { "act-1:ws-grande": { expectedSubjectCount: 4, targetCoveragePercent: 90 } } })
    const card = within(screen.getByRole("heading", { name: /N° 1 · Difundir el reglamento interno/ }).closest("article") as HTMLElement)
    expect(card.getByText("Parámetros por faena")).toBeInTheDocument()
  })
})
