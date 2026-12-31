// @vitest-environment jsdom
/**
 * Regla A5 (una dimensión = una representación interactiva): el estado del incidente
 * es una fila de pestañas con contador, sin `Select` de estado ni tarjetas por estado.
 * Las tarjetas que quedan son condiciones que cruzan los estados.
 */
import * as React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider, useSafeShellHeader } from "@/components/layout/header-context"
import { buildIncidentStatusCounts } from "@/lib/prevention/incident-list-filters"

let search = ""
const replace = vi.fn()
vi.mock("next/navigation", () => ({
  usePathname: () => "/prevencion/incidentes",
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}))

const { IncidentList } = await import("./incident-list")

const STATUS_COUNTS = buildIncidentStatusCounts([
  { status: "reported", total: 2 },
  { status: "under_investigation", total: 3 },
  { status: "closed", total: 5 },
])
const COUNTS = { overdueNotifications: 1, fatalOrSerious: 2 }

function incident(overrides: Partial<Parameters<typeof IncidentList>[0]["incidents"][number]> = {}) {
  return {
    id: "inc-1", code: "INC-0001", worksiteId: "ws-1", worksiteName: "Faena Norte", companyName: "Empresa Uno",
    eventType: "work_accident", status: "reported", occurredAt: "2026-05-20T15:00:00.000Z", knownAt: "2026-05-20T15:30:00.000Z",
    location: "Rampa", actualSeverity: "minor", potentialSeverity: "minor", isFatalOrSerious: false,
    hasOverdueNotifications: false, operationsSuspended: false,
    nextAction: null, nextActionDetail: null, nextActionUrgent: false, noticeTimes: [],
    source: "web", version: 1, ...overrides,
  }
}

function renderList(props: Partial<Parameters<typeof IncidentList>[0]> = {}) {
  return render(
    <IncidentList
      period={{}}
      incidents={[incident()]}
      worksites={[{ id: "ws-1", name: "Faena Norte" }]}
      counts={COUNTS}
      statusCounts={STATUS_COUNTS}
      canReport
      {...props}
    />,
  )
}

beforeEach(() => {
  search = ""
  replace.mockClear()
})
afterEach(cleanup)

describe("lista de incidentes — el estado son pestañas con contador (A5)", () => {
  it("muestra una pestaña por estado más «Todos» y «Abiertos», cada una con su contador", () => {
    renderList()
    const tabs = screen.getByRole("navigation", { name: "Estado de los incidentes" })

    expect(within(tabs).getAllByRole("link").map((link) => link.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Todos 10", "Abiertos 5", "Reportado 2", "En triage 0", "Medidas inmediatas 0", "En investigación 3",
      "Pendiente CAPA 0", "Pendiente verificación 0", "Cerrado 5",
    ])
  })

  it("marca la pestaña del estado de la URL y no hay un Select de estado", () => {
    search = "status=closed"
    renderList()

    expect(screen.getByRole("link", { name: /^Cerrado\s*5$/ }).getAttribute("aria-current")).toBe("page")
    expect(screen.queryByRole("combobox", { name: "Estado del incidente" })).toBeNull()
    // Siguen los filtros de otras dimensiones.
    expect(screen.getByRole("combobox", { name: "Tipo de evento" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Faena" })).toBeTruthy()
  })

  it("«Abiertos» (el destino de ?quick=open del tablero) es una pestaña con su propio contador", () => {
    search = "status=open"
    renderList()

    const open = screen.getByRole("link", { name: /^Abiertos\s*5$/ })
    expect(open.getAttribute("aria-current")).toBe("page")
    expect(open.getAttribute("href")).toBe("/prevencion/incidentes?status=open")
  })

  it("cambiar de pestaña conserva el resto de los filtros, incluida la tarjeta activa", () => {
    search = "quick=overdue&eventType=work_accident"
    renderList()

    expect(screen.getByRole("link", { name: /^Cerrado\s*5$/ }).getAttribute("href"))
      .toBe("/prevencion/incidentes?quick=overdue&eventType=work_accident&status=closed")
    expect(screen.getByRole("link", { name: /^Todos\s*10$/ }).getAttribute("href"))
      .toBe("/prevencion/incidentes?quick=overdue&eventType=work_accident")
  })

  it("el estado elegido no se repite como chip de filtro activo", () => {
    search = "status=closed"
    renderList()

    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Estado" })).toBeNull()
  })
})

describe("lista de incidentes — las tarjetas son condiciones que cruzan los estados", () => {
  const tiles = () => screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-pressed"))

  it("sólo quedan «Plazos atrasados» y «Fatal o grave»: «Abiertos» y «Por investigar» eran estados", () => {
    renderList()

    expect(tiles().map((tile) => tile.textContent)).toEqual([
      expect.stringContaining("Plazos atrasados"),
      expect.stringContaining("Fatal o grave"),
    ])
    expect(within(tiles()[0]!).getByText("1")).toBeTruthy()
    expect(within(tiles()[1]!).getByText("2")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Por investigar/ })).toBeNull()
  })

  it("activar una tarjeta pone la condición en la URL sin perder el estado y sin saltar al inicio; volver a pulsarla la quita", () => {
    search = "status=closed"
    renderList()
    fireEvent.click(tiles()[0]!)

    expect(replace).toHaveBeenCalledWith("/prevencion/incidentes?status=closed&quick=overdue", { scroll: false })

    cleanup()
    search = "status=closed&quick=overdue"
    renderList()
    expect(tiles()[0]!.getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(tiles()[0]!)
    expect(replace).toHaveBeenLastCalledWith("/prevencion/incidentes?status=closed", { scroll: false })
  })

  it("tipo de evento y faena se leen en su select y no se repiten como chip, pero siguen contando para «Limpiar filtros»", () => {
    search = "eventType=work_accident&worksiteId=ws-1"
    renderList()

    expect(screen.getByRole("combobox", { name: "Tipo de evento" })).toHaveTextContent("Accidente del trabajo")
    expect(screen.getByRole("combobox", { name: "Faena" })).toHaveTextContent("Faena Norte")
    // Todo lo activo está en la barra: la fila «Filtros activos» no aparece, pero «Limpiar filtros» sigue.
    expect(screen.queryByText("Filtros activos:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Tipo de evento" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Faena" })).toBeNull()
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeTruthy()
  })

  it("«Limpiar filtros» conserva la pestaña (el estado no es un filtro) y quita lo demás", () => {
    search = "status=closed&quick=fatal&eventType=work_accident"
    renderList()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))

    expect(replace).toHaveBeenCalledWith("/prevencion/incidentes?status=closed", { scroll: false })
  })
})

describe("lista de incidentes — la lista llega filtrada del servidor", () => {
  it("muestra todas las filas recibidas: no vuelve a filtrar por estado, tipo ni condición en el navegador", () => {
    search = "status=closed&eventType=dangerous_incident&quick=fatal"
    renderList({ incidents: [incident(), incident({ id: "inc-2", code: "INC-0002", status: "under_investigation" })] })

    expect(screen.getAllByText("INC-0001").length).toBeGreaterThan(0)
    expect(screen.getAllByText("INC-0002").length).toBeGreaterThan(0)
  })

  it("una lista vacía por un filtro (estado incluido) lo dice y ofrece ver todos; sin filtros invita a reportar", () => {
    search = "status=closed"
    renderList({ incidents: [] })
    // La tabla pinta el estado vacío dos veces (móvil y escritorio): no se usa `getBy*`.
    expect(screen.getAllByText("No hay incidentes con estos filtros").length).toBeGreaterThan(0)
    expect(screen.getAllByRole("button", { name: "Ver todos" }).length).toBeGreaterThan(0)
    expect(screen.queryByText("Aún no hay incidentes canónicos")).toBeNull()

    cleanup()
    search = ""
    renderList({ incidents: [] })
    expect(screen.getAllByText("Aún no hay incidentes canónicos").length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link", { name: "Reportar incidente" }).length).toBeGreaterThan(0)
  })

  it("«Ver todos» limpia todo, también la pestaña", () => {
    search = "status=closed"
    renderList({ incidents: [] })
    fireEvent.click(screen.getAllByRole("button", { name: "Ver todos" })[0]!)

    expect(replace).toHaveBeenCalledWith("/prevencion/incidentes", { scroll: false })
  })
})

/** Escribe en el buscador de la barra superior, que es el que filtra la tabla en memoria. */
function TopBarSearch({ value }: { value: string }) {
  const { setSearchQuery } = useSafeShellHeader()
  React.useEffect(() => setSearchQuery(value), [value, setSearchQuery])
  return null
}

describe("lista de incidentes — el plazo legal vencido llega a la fila", () => {
  it("la fila marcada como atrasada dice «Aviso atrasado» (no «plazo legal»: el aviso inmediato no tiene plazo legal); la que no lo está no lo dice", () => {
    renderList({
      incidents: [
        incident({ id: "inc-1", code: "INC-0001", hasOverdueNotifications: true }),
        incident({ id: "inc-2", code: "INC-0002", hasOverdueNotifications: false }),
      ],
    })

    // La tabla y la tarjeta móvil se pintan juntas en el DOM: al menos una lo dice.
    expect(screen.getAllByText("Aviso atrasado").length).toBeGreaterThan(0)
    const row = screen.getAllByText("INC-0002")[0]!.closest("tr")!
    expect(within(row).queryByText("Aviso atrasado")).toBeNull()
  })
})

describe("lista de incidentes — la tarjeta móvil no repite la tabla", () => {
  it("lleva código, tipo, ocurrencia, gravedad y estado, sin botón «Ver» (el código ya enlaza)", () => {
    const { container } = renderList({ incidents: [incident({ id: "inc-1", code: "INC-0001", location: "Rampa norte" })] })

    const card = container.querySelector("article")!
    expect(card).toBeTruthy()
    expect(within(card as HTMLElement).queryByText("Ver incidente")).toBeNull()
    expect(within(card as HTMLElement).queryByText("Rampa norte")).toBeNull()
    expect(within(card as HTMLElement).queryByText("Empresa Uno")).toBeNull()
    expect(within(card as HTMLElement).getByRole("link", { name: "INC-0001" })).toBeTruthy()
  })
})

describe("lista de incidentes — el código anterior también se encuentra", () => {
  // La renumeración a folios correlativos dejó el código aleatorio viejo en `legacyCode`
  // y la ficha lo muestra («Código anterior»): quien lo guardó en un correo o un papel
  // tiene que poder escribirlo en el buscador y llegar al incidente renumerado.
  const incidents = [
    incident({ id: "inc-1", code: "EV-2026-0001", legacyCode: "INC-2026-AUIA6LVVHJ" }),
    incident({ id: "inc-2", code: "EV-2026-0002", legacyCode: null }),
  ]

  function renderWithSearch(value: string) {
    return render(
      <ShellHeaderProvider>
        <TopBarSearch value={value} />
        <IncidentList period={{}} incidents={incidents} worksites={[{ id: "ws-1", name: "Faena Norte" }]} counts={COUNTS} statusCounts={STATUS_COUNTS} canReport />
      </ShellHeaderProvider>,
    )
  }

  it("buscar el código aleatorio anterior encuentra el incidente renumerado y deja fuera al otro", () => {
    renderWithSearch("INC-2026-AUIA6LVVHJ")

    expect(screen.getAllByText("EV-2026-0001").length).toBeGreaterThan(0)
    expect(screen.queryByText("EV-2026-0002")).toBeNull()
  })

  it("la búsqueda no distingue mayúsculas y el incidente sin código anterior no rompe el filtro", () => {
    renderWithSearch("inc-2026-auia6lvvhj")

    expect(screen.getAllByText("EV-2026-0001").length).toBeGreaterThan(0)
    expect(screen.queryByText("EV-2026-0002")).toBeNull()
  })

  it("el código anterior no se muestra en la tabla: sólo se busca por él", () => {
    renderWithSearch("")

    expect(screen.queryByText("INC-2026-AUIA6LVVHJ")).toBeNull()
  })
})

describe("lista de incidentes — qué falta (INC-14)", () => {
  it("muestra la acción decidida en el servidor, que está suspendida y la hora de los avisos ya hechos", () => {
    const { container } = renderList({
      incidents: [incident({
        id: "inc-9", code: "EV-2026-0010", isFatalOrSerious: true, operationsSuspended: true,
        nextAction: "Presentar la DIAT", nextActionDetail: "Vence en 20 h",
        noticeTimes: ["Inspección del Trabajo: 24-11-2026 11:10", "SEREMI de Salud: 24-11-2026 11:18"],
      })],
    })
    expect(container.textContent).toContain("Presentar la DIAT")
    expect(container.textContent).toContain("Vence en 20 h")
    expect(container.textContent).toContain("Operación suspendida")
    expect(container.textContent).toContain("Avisado · Inspección del Trabajo: 24-11-2026 11:10 · SEREMI de Salud: 24-11-2026 11:18")
  })

  it("sin nada pendiente lo dice", () => {
    const { container } = renderList({ incidents: [incident({ id: "inc-8", code: "EV-2026-0008" })] })
    expect(container.textContent).toContain("Nada pendiente")
  })
})

