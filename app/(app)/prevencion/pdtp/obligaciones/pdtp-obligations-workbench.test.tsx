// @vitest-environment jsdom
/**
 * PREV-M09: la bandeja de obligaciones se pagina en el servidor, así que sus
 * filtros viajan en la URL (`router.replace` sin scroll, como el resto de los
 * filtros de la plataforma) y el texto se busca en la base con su propio
 * input. PREV-I03: "Reportar trabajo" sólo en los casos propios.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { PdtpObligationsWorkbench as Workbench } from "./pdtp-obligations-workbench"
import { createPdtpObligationAction, reportPdtpObligationAction } from "./actions"

/** PageHeader proyecta su contenido en el TopBar: necesita el proveedor del shell. */
function PdtpObligationsWorkbench(props: React.ComponentProps<typeof Workbench>) {
  return <ShellHeaderProvider><Workbench {...props} /></ShellHeaderProvider>
}

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), search: new URLSearchParams() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push, refresh: nav.refresh }),
  usePathname: () => "/prevencion/pdtp/obligaciones",
  useSearchParams: () => nav.search,
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("./actions", () => ({
  createPdtpObligationAction: vi.fn(),
  reportPdtpObligationAction: vi.fn(),
  cancelPdtpObligationAction: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  nav.search = new URLSearchParams()
})
afterEach(() => cleanup())

function row(id: string, activityName: string, effectiveStatus: "pending" | "overdue" | "reported") {
  return {
    obligation: {
      id, activityId: `act-${id}`, worksiteId: "ws-1", dueAt: "2026-07-01T00:00:00.000Z", plannedQuantity: 1,
      status: effectiveStatus, sourceType: null, sourceId: null, sourceMetadataJson: {},
    },
    activityNumber: 1, activityName, worksiteName: "Faena Alfa", effectiveStatus,
  } as never
}

const BASE = {
  worksites: [{ id: "ws-1", name: "Faena Alfa" }],
  activities: [{ id: "act-1" }] as never,
  obligations: [row("o-1", "Inducción de hombre nuevo", "pending"), row("o-2", "Investigación de incidente", "overdue")],
  counts: { pending: 30, overdue: 12, reported: 4 },
  total: 46,
  pagination: <nav aria-label="Paginación">1 - 25 de 46</nav>,
  filters: { status: "open" as const, worksiteId: "all", search: "" },
  canExecute: true,
  canCancel: false,
  canApprove: true,
  fileRequiredObligationIds: [] as string[],
  reporterByObligationId: {} as Record<string, string>,
}

describe("PdtpObligationsWorkbench — filtros en la URL", () => {
  it("los tiles muestran los contadores del servidor, no los de la página", () => {
    render(<PdtpObligationsWorkbench {...BASE} />)
    const tile = screen.getByRole("button", { name: /Vencidas/ })
    expect(within(tile).getByText("12")).toBeDefined()
  })

  it("un tile filtra por estado reemplazando la URL, sin scroll y volviendo a la página 1", () => {
    nav.search = new URLSearchParams("page=3&faena=ws-1")
    render(<PdtpObligationsWorkbench {...BASE} />)
    fireEvent.click(screen.getByRole("button", { name: /Vencidas/ }))
    expect(nav.replace).toHaveBeenCalledWith("/prevencion/pdtp/obligaciones?faena=ws-1&estado=overdue", { scroll: false })
  })

  it("tiene su propio buscador (la búsqueda es en la base) y la paginación del servidor", () => {
    render(<PdtpObligationsWorkbench {...BASE} />)
    expect(screen.getByRole("searchbox", { name: "Buscar casos" })).toBeDefined()
    expect(screen.getByRole("navigation", { name: "Paginación" })).toBeDefined()
  })

  it("un caso cuyo reporte se rechazó dice el motivo mientras siga abierto", () => {
    const rejected = (id: string, status: "pending" | "reported") => ({ ...(row(id, `Caso ${id}`, status) as object), rejectionReason: "Falta la firma del jefe de terreno" }) as never
    render(<PdtpObligationsWorkbench {...BASE} obligations={[rejected("o-1", "pending"), rejected("o-2", "reported")]} />)
    const reasons = screen.getAllByText("Se rechazó el reporte. Motivo: Falta la firma del jefe de terreno")
    expect(reasons).toHaveLength(1)
    expect(reasons[0]!.closest("article")).toHaveTextContent("Caso o-1")
  })

  it("sin resultados con filtros ofrece limpiarlos", () => {
    render(<PdtpObligationsWorkbench {...BASE} obligations={[]} total={0} filters={{ status: "overdue", worksiteId: "all", search: "xyz" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(nav.replace).toHaveBeenCalledWith("/prevencion/pdtp/obligaciones", { scroll: false })
  })
})

/**
 * UIUX-116: los tiles no pueden contradecir a la lista. Sin actividades
 * operables la lista no se pinta, así que los tiles tampoco; y un tile en cero
 * dice qué pasa en palabras en vez de un «0» pelado.
 */
describe("PdtpObligationsWorkbench — UIUX-116", () => {
  it("sin actividades operables no muestra tiles que contradigan el estado vacío", () => {
    render(<PdtpObligationsWorkbench {...BASE} activities={[]} obligations={[]} total={0} />)
    expect(screen.queryByRole("button", { name: /Vencidas/ })).toBeNull()
    expect(screen.getByText("No hay actividades operables por evento")).toBeDefined()
  })

  it("el estado vacío sin actividades lleva al programa, no deja al usuario sin salida", () => {
    render(<PdtpObligationsWorkbench {...BASE} activities={[]} obligations={[]} total={0} />)
    expect(screen.getByRole("link", { name: "Abrir programas" }).getAttribute("href")).toBe("/prevencion/pdtp")
  })

  it("un tile en cero dice el estado en palabras y no pinta la cifra", () => {
    render(<PdtpObligationsWorkbench {...BASE} counts={{ pending: 0, overdue: 6, reported: 0 }} />)
    const pending = screen.getByRole("button", { name: /Pendientes/ })
    expect(within(pending).getByText("Sin pendientes")).toBeDefined()
    expect(within(pending).queryByText("0")).toBeNull()
    const overdue = screen.getByRole("button", { name: /Vencidas/ })
    expect(within(overdue).getByText("6")).toBeDefined()
  })

  it("el botón deshabilitado explica por qué y la ayuda se anuncia", () => {
    render(<PdtpObligationsWorkbench {...BASE} activities={[]} obligations={[]} total={0} />)
    const button = screen.getByRole("button", { name: "Registrar necesidad o evento" })
    expect(button.hasAttribute("disabled")).toBe(true)
    const help = document.getElementById(button.getAttribute("aria-describedby")!)
    expect(help?.textContent).toContain("Activa un programa")
  })
})

describe("PdtpObligationsWorkbench — PREV-I03", () => {
  it("'Reportar trabajo' sólo aparece en los casos que la persona puede reportar", () => {
    render(<PdtpObligationsWorkbench {...BASE} reportableObligationIds={["o-2"]} />)
    const own = screen.getByText("Investigación de incidente").closest("article")!
    const foreign = screen.getByText("Inducción de hombre nuevo").closest("article")!
    expect(within(own).queryByRole("button", { name: "Reportar trabajo" })).not.toBeNull()
    expect(within(foreign).queryByRole("button", { name: "Reportar trabajo" })).toBeNull()
  })
})

describe("PdtpObligationsWorkbench — aprobación y responsable", () => {
  it("sin permiso de aprobar no ofrece ir a Aprobaciones: dice que espera aprobación", () => {
    render(<PdtpObligationsWorkbench {...BASE} canApprove={false} obligations={[row("o-3", "Charla de inducción", "reported")]} />)
    expect(screen.queryByRole("button", { name: "Ir a aprobación" })).toBeNull()
    expect(screen.getByText("Esperando aprobación")).toBeDefined()
  })

  it("con permiso de aprobar ofrece ir a Aprobaciones", () => {
    render(<PdtpObligationsWorkbench {...BASE} obligations={[row("o-3", "Charla de inducción", "reported")]} />)
    fireEvent.click(screen.getByRole("button", { name: "Ir a aprobación" }))
    expect(nav.push).toHaveBeenCalledWith("/prevencion/pdtp/aprobaciones")
  })

  it("en un caso ajeno dice quién lo reporta", () => {
    render(<PdtpObligationsWorkbench {...BASE} reportableObligationIds={["o-2"]} reporterByObligationId={{ "o-1": "Prevencionista de faena" }} />)
    const foreign = screen.getByText("Inducción de hombre nuevo").closest("article")!
    expect(within(foreign).getByText("La reporta: Prevencionista de faena")).toBeDefined()
  })
})

const ACTIVITY = { id: "act-1", n: 4, activity: "Investigación", mode: "on_demand", triggerDescription: null, dueDays: 2, dueHours: null, evidenceRequirement: "Informe", programYear: 2026 }

describe("PdtpObligationsWorkbench — reportar trabajo", () => {
  function openReport(required: string[]) {
    render(<PdtpObligationsWorkbench {...BASE} fileRequiredObligationIds={required} />)
    fireEvent.click(screen.getAllByRole("button", { name: "Reportar trabajo" })[0]!)
    return within(screen.getByRole("dialog"))
  }

  it("si la actividad exige archivo, la descripción sola no habilita el envío", () => {
    const dialog = openReport(["o-1"])
    fireEvent.change(dialog.getByLabelText(/Descripción/), { target: { value: "Hecho en terreno" } })
    expect(dialog.getByRole("button", { name: "Enviar a aprobación" }).hasAttribute("disabled")).toBe(true)
    expect(dialog.getByText("Esta actividad exige un archivo: adjunta una foto o un PDF.")).toBeDefined()
  })

  it("si basta la observación, envía con la descripción y avisa el éxito", async () => {
    vi.mocked(reportPdtpObligationAction).mockResolvedValue({ ok: true })
    const dialog = openReport([])
    expect(dialog.getByText("Puedes adjuntar una foto o un PDF, o describir abajo dónde está el respaldo.")).toBeDefined()
    fireEvent.change(dialog.getByLabelText(/Descripción/), { target: { value: "Hecho en terreno" } })
    fireEvent.click(dialog.getByRole("button", { name: "Enviar a aprobación" }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Trabajo reportado. Queda esperando aprobación."))
  })
})

describe("PdtpObligationsWorkbench — registrar necesidad o evento", () => {
  function openCreate() {
    render(<PdtpObligationsWorkbench {...BASE} activities={[ACTIVITY] as never} />)
    fireEvent.click(screen.getByRole("button", { name: "Registrar necesidad o evento" }))
    const dialog = within(screen.getByRole("dialog"))
    fireEvent.change(dialog.getByLabelText(/Motivo del registro manual/), { target: { value: "Se produjo un incidente en faena" } })
    return dialog
  }

  it("la cantidad vacía queda vacía, muestra su error y no deja enviar", () => {
    const dialog = openCreate()
    const quantity = dialog.getByLabelText(/Cantidad esperada/) as HTMLInputElement
    fireEvent.change(quantity, { target: { value: "" } })
    expect(quantity.value).toBe("")
    expect(dialog.getByText("Escribe una cantidad mayor que cero.")).toBeDefined()
    expect(dialog.getByRole("button", { name: "Abrir obligación" }).hasAttribute("disabled")).toBe(true)
  })

  it("al abrir la obligación avisa el éxito", async () => {
    vi.mocked(createPdtpObligationAction).mockResolvedValue({ ok: true })
    const dialog = openCreate()
    fireEvent.click(dialog.getByRole("button", { name: "Abrir obligación" }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Caso registrado."))
  })
})
