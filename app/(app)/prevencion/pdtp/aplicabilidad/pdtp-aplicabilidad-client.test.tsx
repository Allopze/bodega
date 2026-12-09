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
]

const ACTIVITIES = [
  { id: "act-1", n: 1, activity: "Difundir el reglamento interno", scheduleMode: "monthly", indicatorMode: "count" },
  { id: "act-11", n: 11, activity: "Constituir el Comité Paritario", scheduleMode: "annual", indicatorMode: "coverage" },
]

function renderClient(canManage = true) {
  return render(
    <PdtpAplicabilidadClient
      activities={ACTIVITIES}
      worksites={WORKSITES}
      exclusions={{}}
      params={{}}
      canManage={canManage}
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
  it("la insignia de auto-exclusión dice el texto en palabras, sin entidades HTML", () => {
    renderClient()
    selectWorksite("Teno")
    expect(screen.getByText("No aplica (25 trabajadores o menos)")).toBeInTheDocument()
    expect(screen.queryByText(/&lt;/)).toBeNull()
  })

  it("con dotación 0 avisa que no está cargada en vez de excluir en silencio (PRG-25)", () => {
    renderClient()
    selectWorksite("Cabrero")
    expect(screen.getByText("Dotación no cargada: la regla de CPHS no se puede evaluar")).toBeInTheDocument()
    expect(screen.getByText("Dotación no cargada")).toBeInTheDocument()
    expect(screen.queryByText("No aplica (25 trabajadores o menos)")).toBeNull()
  })

  it("no repite «Aplica» en cada fila: la columna sólo marca la excepción", () => {
    renderClient()
    selectWorksite("Planta")
    expect(screen.queryByText("Aplica")).toBeNull()
    expect(screen.queryByText("No aplica (25 trabajadores o menos)")).toBeNull()
  })

  it("cada fila ofrece sus acciones en un menú con nombre accesible por actividad", async () => {
    renderClient()
    const menus = screen.getAllByRole("button", { name: /^Acciones de la actividad N° \d+$/ })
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

  it("la actividad auto-excluida por CPHS no se puede excluir a mano", async () => {
    renderClient()
    selectWorksite("Teno")
    const row = screen.getByText("Constituir el Comité Paritario").closest("tr") as HTMLElement
    const trigger = within(row).getByRole("button", { name: "Acciones de la actividad N° 11" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    const item = await screen.findByRole("menuitem", { name: "Excluir de esta faena" })
    expect(item).toHaveAttribute("data-disabled")
  })
})
