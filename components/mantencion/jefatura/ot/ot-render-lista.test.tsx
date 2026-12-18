// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"
import { otRow } from "./__tests__/ot-fixtures"
import { OT_FILTER_PARAMS, buildOtTabs, defaultOtTab, hasExplicitTab, hasWorkOrderFilters, isSearchResults, parseWorkOrderQuery } from "./ot-filters"
import { OtTable } from "./ot-table"
import { OT_STATUSES, OT_STATUS_LABELS } from "@/lib/mantencion/work-order-states"
import { OT_STATE_META, otEventLabel } from "./ot-labels"
import { table, cards } from "./__tests__/ot-render-support"

// Sólo `OtListFilters` lee la URL: el resto de lo que se prueba aquí no usa el router.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/ot",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

// La tabla suma «Asignar» y el lote (`ot-assign`), que importan acciones de servidor: aquí no se llaman.
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ assignWorkOrdersAction: vi.fn() }))
vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => ({ assignWorkOrderAction: vi.fn() }))

const { OtListFilters } = await import("./ot-list-filters")

beforeEach(() => navigation.replace.mockClear())

afterEach(cleanup)

describe("filtros y pestañas de la lista", () => {
  it("sin parámetros rige «Por asignar», página 1 y sin filtros", () => {
    const filters = parseWorkOrderQuery({})
    expect(filters).toMatchObject({ tab: "solicitada", page: 1, pageSize: 25 })
    expect(hasWorkOrderFilters(filters)).toBe(false)
    expect(hasExplicitTab({})).toBe(false)
    expect(hasExplicitTab({ estado: "cerrada" })).toBe(true)
    expect(hasExplicitTab({ estado: "SUBMITTED" })).toBe(false)
  })

  it("«?estado=abiertas» sigue siendo válido: los tiles del tablero enlazan a todas las abiertas", () => {
    expect(parseWorkOrderQuery({ estado: "abiertas" }).tab).toBe("abiertas")
  })

  it("lee estado, faena, equipo, mecánico, período, búsqueda y página de la URL", () => {
    const filters = parseWorkOrderQuery({ estado: "en_ejecucion", faena: "ws-1", equipo: "veh-1", mecanico: "u-1", desde: "2026-10-01", hasta: "2026-10-31", q: " KA-135 ", pagina: "3" })
    expect(filters).toMatchObject({ tab: "en_ejecucion", worksiteId: "ws-1", vehicleId: "veh-1", assignedToUserId: "u-1", from: "2026-10-01", to: "2026-10-31", q: "KA-135", page: 3 })
    expect(hasWorkOrderFilters(filters)).toBe(true)
  })

  it("ignora un estado desconocido, fechas mal formadas y páginas inválidas", () => {
    const filters = parseWorkOrderQuery({ estado: "SUBMITTED", desde: "ayer", hasta: "2026-13", pagina: "-2" })
    expect(filters).toMatchObject({ tab: "solicitada", page: 1 })
    expect(filters.from).toBeUndefined()
    expect(filters.to).toBeUndefined()
  })

  it("lee repuestos=pendientes como filtro y lo limpia con «Limpiar filtros»", () => {
    const filters = parseWorkOrderQuery({ estado: "en_ejecucion", repuestos: "pendientes" })
    expect(filters).toMatchObject({ tab: "en_ejecucion", partsPending: true })
    expect(hasWorkOrderFilters(filters)).toBe(true)
    expect(OT_FILTER_PARAMS).toContain("repuestos")
    // Cualquier otro valor se ignora: no hay un «repuestos=todos» que filtre.
    expect(parseWorkOrderQuery({ repuestos: "si" }).partsPending).toBe(false)
    expect(hasWorkOrderFilters(parseWorkOrderQuery({}))).toBe(false)

    // Es un chip removible (A2: no suma un control a la barra) y «Limpiar filtros» lo quita sin cambiar de pestaña.
    navigation.search = "estado=en_ejecucion&repuestos=pendientes&pagina=2"
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByText("Repuestos:")).toBeTruthy()
    expect(screen.getByText("pendientes")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?estado=en_ejecucion", { scroll: false })

    navigation.replace.mockClear()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Repuestos" }))
    expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?estado=en_ejecucion", { scroll: false })
    navigation.search = ""
  })

  it("lee cerradaDesde/cerradaHasta (día de cierre) y los limpia con «Limpiar filtros»; una fecha mal formada se ignora", () => {
    const filters = parseWorkOrderQuery({ estado: "cerrada", cerradaDesde: "2026-11-01", cerradaHasta: "2026-11-15" })
    expect(filters).toMatchObject({ tab: "cerrada", closedFrom: "2026-11-01", closedTo: "2026-11-15" })
    expect(hasWorkOrderFilters(filters)).toBe(true)
    expect(OT_FILTER_PARAMS).toEqual(expect.arrayContaining(["cerradaDesde", "cerradaHasta"]))
    const ignored = parseWorkOrderQuery({ cerradaDesde: "2026-02-31", cerradaHasta: "ayer" })
    expect(ignored.closedFrom).toBeUndefined()
    expect(ignored.closedTo).toBeUndefined()
    expect(hasWorkOrderFilters(ignored)).toBe(false)

    // Un solo chip removible («Cerradas entre …»), sin control primario nuevo (A2); quitarlo borra los dos extremos.
    navigation.search = "estado=cerrada&cerradaDesde=2026-11-01&cerradaHasta=2026-11-15&pagina=2"
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByText("Cerradas:")).toBeTruthy()
    expect(screen.getByText("entre 01-11-2026 y 15-11-2026")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Cerradas desde|Cerrada hasta/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Cerradas" }))
    expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?estado=cerrada", { scroll: false })

    navigation.replace.mockClear()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?estado=cerrada", { scroll: false })
    navigation.search = ""
  })

  it("«Pedida» es un período de rango (UI-OT-33): se lee en su control de la barra y no se repite como pastilla (OTN-16)", () => {
    navigation.search = "estado=abiertas&desde=2026-10-01&hasta=2026-10-31"
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    const grupo = screen.getByRole("group", { name: "Fecha de pedido" })
    expect(grupo).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Pedida desde/ })).toBeNull()
    // Con el período a la vista no hay fila «Filtros activos»: sólo «Limpiar filtros» sigue disponible.
    expect(screen.queryByText("Pedida:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Eliminar filtro Pedida" })).toBeNull()
    expect(screen.queryByText("Desde:")).toBeNull()
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeTruthy()
    navigation.search = ""
  })

  it("con un solo extremo o con los dos, el período no deja pastilla y «Limpiar filtros» limpia las dos fechas", () => {
    navigation.search = "estado=abiertas&desde=2026-10-01"
    const { unmount } = render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.queryByText("desde 01-10-2026")).toBeNull()
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeTruthy()
    unmount()
    navigation.search = "estado=abiertas&hasta=2026-10-31"
    const second = render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.queryByText("hasta 31-10-2026")).toBeNull()
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeTruthy()
    second.unmount()
    navigation.search = "estado=abiertas&desde=2026-10-01&hasta=2026-10-31"
    navigation.replace.mockClear()
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    const url = String(navigation.replace.mock.calls.at(-1)?.[0] ?? "")
    expect(url).not.toContain("desde=")
    expect(url).not.toContain("hasta=")
    navigation.search = ""
  })

  it("sin el parámetro no hay chip de repuestos", () => {
    navigation.search = "estado=abiertas"
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.queryByText("Repuestos:")).toBeNull()
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull()
    navigation.search = ""
  })

  it("el estado no es un filtro: limpiar filtros no cambia de pestaña (A5)", () => {
    expect(OT_FILTER_PARAMS).not.toContain("estado")
    expect(hasWorkOrderFilters(parseWorkOrderQuery({ estado: "cerrada" }))).toBe(false)
  })

  it("siete pestañas con su contador y todas con parámetro: «Abiertas» (la suma de cinco) ya no es una pestaña", () => {
    const counts: Record<WorkOrderTab, number> = { abiertas: 9, solicitada: 2, asignada: 1, en_ejecucion: 4, trabajo_terminado: 1, recepcionada: 1, cerrada: 30, anulada: 0 }
    const tabs = buildOtTabs(counts)
    expect(tabs.map((tab) => tab.label)).toEqual(["Por asignar", "Asignadas", "En taller", "Por recibir", "Por conformidad", "Cerradas", "Anuladas"])
    expect(tabs.map((tab) => tab.count)).toEqual([2, 1, 4, 1, 1, 30, 0])
    expect(tabs.every((tab) => tab.value !== "")).toBe(true)
    expect(tabs[0]!.value).toBe("solicitada")
    expect(tabs[2]!.value).toBe("en_ejecucion")
  })

  it("quien sólo ejecuta no ve «Por asignar»", () => {
    const counts = { abiertas: 0, solicitada: 0, asignada: 0, en_ejecucion: 0, trabajo_terminado: 0, recepcionada: 0, cerrada: 0, anulada: 0 } satisfies Record<WorkOrderTab, number>
    expect(buildOtTabs(counts, { hide: ["solicitada"] }).map((tab) => tab.label)).not.toContain("Por asignar")
  })

  it("abre en «Por asignar» y, si no hay nada por asignar, en la primera etapa con trabajo", () => {
    const base = { abiertas: 0, solicitada: 0, asignada: 0, en_ejecucion: 0, trabajo_terminado: 0, recepcionada: 0, cerrada: 7, anulada: 1 } satisfies Record<WorkOrderTab, number>
    expect(defaultOtTab({ ...base, solicitada: 2, en_ejecucion: 4 })).toBe("solicitada")
    expect(defaultOtTab({ ...base, en_ejecucion: 4, recepcionada: 1 })).toBe("en_ejecucion")
    // Sin trabajo abierto, no abre en «Cerradas»: la primera pestaña, que explica qué esperar.
    expect(defaultOtTab(base)).toBe("solicitada")
    expect(defaultOtTab({ ...base, solicitada: 3, asignada: 1 }, ["solicitada"])).toBe("asignada")
  })

  it("las etiquetas de estado salen de la máquina de estados: ninguno se muestra crudo", () => {
    for (const status of OT_STATUSES) expect(OT_STATE_META[status].label).toBe(OT_STATUS_LABELS[status])
  })
})

describe("tabla de la lista", () => {
  it("el folio lleva al detalle y el estado es un badge con etiqueta en español", () => {
    render(<OtTable rows={[otRow()]} />)
    expect(table().getByRole("link", { name: "Ver la OT OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    expect(table().getByText("En taller")).toBeTruthy()
    expect(screen.queryByText("en_ejecucion")).toBeNull()
  })

  it("muestra tipo, mecánico y días en taller; sin mecánico dice «Sin asignar»", () => {
    render(<OtTable rows={[otRow(), otRow({ id: "ot-2", folio: "OT-BIO-0002", status: "solicitada", assignedToName: null, assignedToUserId: null, repair: false, maintenance: true, workshopEntryAt: null, daysInWorkshop: null, estimatedDeliveryDate: null })]} />)
    const t = table()
    expect(t.getByText("Reparación")).toBeTruthy()
    expect(t.getByText("Mantención")).toBeTruthy()
    expect(t.getByText("Javier Roa")).toBeTruthy()
    expect(t.getByText("Sin asignar")).toBeTruthy()
    expect(t.getByText("2 días")).toBeTruthy()
  })

  it("una entrega estimada vencida se marca con texto «Vencida», no sólo con color", () => {
    render(<OtTable rows={[otRow({ estimateOverdue: true, estimatedDeliveryDate: "2026-10-28" }), otRow({ id: "ot-2", folio: "OT-BIO-0002" })]} />)
    const overdue = table().getAllByText("Vencida")
    expect(overdue).toHaveLength(1)
    expect(overdue[0]!.closest("[data-overdue]")?.textContent).toContain("28-10-2026")
    expect(table().getByText("05-11-2026").closest("[data-overdue]")).toBeNull()
  })

  it("una OT esperando repuestos lo dice en la celda de estado, en la tabla y en la tarjeta; las demás no", () => {
    render(<OtTable rows={[otRow({ waitingParts: true }), otRow({ id: "ot-2", folio: "OT-BIO-0002", waitingParts: false })]} />)
    expect(table().getAllByText("Esperando repuestos")).toHaveLength(1)
    expect(table().getByText("Esperando repuestos").closest("tr")?.textContent).toContain("OT-BIO-0001")
    expect(cards().getAllByText("Esperando repuestos")).toHaveLength(1)
    // El estado sigue siendo el de la OT: la espera es un aviso aparte, no otro estado.
    expect(table().getAllByText("En taller")).toHaveLength(2)
  })

  it("dice QUÉ espera la OT: la etapa y desde cuándo se pidió (M4)", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-14T15:00:00Z"))
    try {
      render(<OtTable rows={[
        otRow({ waitingParts: true, partsWait: { stage: "en_compra", since: "2026-12-08" } }),
        otRow({ id: "ot-2", folio: "OT-BIO-0002", waitingParts: true, partsWait: { stage: "llego_parte", since: "2026-12-13" } }),
        otRow({ id: "ot-3", folio: "OT-BIO-0003", waitingParts: true, partsWait: { stage: "pedido", since: "2026-12-14" } }),
      ]} />)
      expect(table().getByText("En compra · pedido hace 6 días")).toBeTruthy()
      expect(table().getByText("Llegó una parte · pedido ayer")).toBeTruthy()
      expect(table().getByText("Pedido hoy")).toBeTruthy()
      expect(cards().getByText("En compra · pedido hace 6 días")).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it("sin la etapa (una fila armada a mano) sigue diciendo «Esperando repuestos», sin inventar la segunda línea", () => {
    render(<OtTable rows={[otRow({ waitingParts: true })]} />)
    expect(table().getByText("Esperando repuestos")).toBeTruthy()
    expect(table().queryByText(/pedido/)).toBeNull()
  })

  it("una OT devuelta lo dice en la celda de estado", () => {
    render(<OtTable rows={[otRow({ rejectionCount: 2 })]} />)
    expect(table().getByText("Devuelta 2 veces")).toBeTruthy()
  })

  it("también hay tarjetas para móvil con una acción de 44 px", () => {
    render(<OtTable rows={[otRow()]} />)
    expect(cards().getByRole("link", { name: "Ver la OT OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
  })
})

describe("limpiar filtros y rótulos (revisión 2026-11-29)", () => {
  it("«Limpiar filtros» quita «todas las abiertas» (estado), pero en las demás pestañas no cambia de pestaña (A5)", () => {
    navigation.search = "estado=abiertas&q=zzz"
    const { unmount } = render(<OtListFilters openTab options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByText("todas las abiertas")).toBeTruthy()
    navigation.replace.mockClear()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(String(navigation.replace.mock.calls.at(-1)?.[0])).not.toContain("estado=")
    unmount()
    navigation.search = "estado=cerrada&q=zzz"
    navigation.replace.mockClear()
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?estado=cerrada", { scroll: false })
    navigation.search = ""
  })

  it("UI-NP-15: cada línea de nota en el historial dice qué pasó: reservada, en parte, vuelta a pendiente, rechazada o enviada a compra", () => {
    const note = (changeSet: Record<string, unknown>) => ({ type: "parts_note_resolved" as const, changeSet })
    expect(otEventLabel(note({ resolution: "desde_stock", quantity: 2 }))).toBe("Línea reservada")
    expect(otEventLabel(note({ resolution: "desde_stock", quantity: 3, releasedQuantity: 2 }))).toBe("Reserva liberada en parte")
    expect(otEventLabel(note({ resolution: "pendiente", previousResolution: "desde_stock", releasedQuantity: 5 }))).toBe("Línea vuelta a pendiente")
    expect(otEventLabel(note({ resolution: "rechazada", releasedQuantity: 1 }))).toBe("Línea rechazada")
    expect(otEventLabel(note({ resolution: "en_compra" }))).toBe("Línea enviada a compra")
    expect(otEventLabel(note({}))).toBe("Nota de pedido resuelta")
  })

  it("P1 (2026-12-01): el tipo va en UNA columna; lo que la casilla ya dice no se repite y lo declarado distinto se suma", () => {
    render(<OtTable tab="en_ejecucion" rows={[
      otRow({ actionType: null, repair: true, maintenance: false }),
      otRow({ id: "ot-2", folio: "OT-BIO-0002", actionType: "preventiva", repair: false, maintenance: true }),
      otRow({ id: "ot-3", folio: "OT-BIO-0003", actionType: "predictiva", repair: true, maintenance: false }),
    ]} />)
    expect(table().getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Folio", "Equipo", "Tipo", "Estado", "Mecánico", "Ingreso", "Entrega estimada", "Días en taller"])
    expect(table().getByText("Reparación")).toBeTruthy()
    expect(table().getByText("Mantención")).toBeTruthy()
    expect(table().getByText("Reparación · Predictiva")).toBeTruthy()
    expect(table().queryByText(/\(por /)).toBeNull()
    // La faena va bajo el equipo, no en una columna propia.
    expect(table().getAllByText("Biodiversa")).toHaveLength(3)
  })
})

describe("«Por asignar» (crítica 2026-12-01, P1)", () => {
  const pending = (overrides: Parameters<typeof otRow>[0] = {}) => otRow({
    status: "solicitada", assignedToUserId: null, assignedToName: null, workshopEntryAt: null, estimatedDeliveryDate: null, daysInWorkshop: null,
    version: 1, problem: "Fuga de aceite en la manguera del cilindro de levante", ...overrides,
  })

  it("columnas: folio, equipo con su faena, problema con el tipo debajo, pedida con «hace», solicitante", () => {
    render(<OtTable tab="solicitada" rows={[pending({ requestDate: "2020-01-01" })]} />)
    expect(table().getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Folio", "Equipo", "Problema", "Pedida", "Solicitante"])
    const problem = table().getByText("Fuga de aceite en la manguera del cilindro de levante")
    // El texto completo queda en `title`: la celda lo corta a dos líneas.
    expect(problem.getAttribute("title")).toBe("Fuga de aceite en la manguera del cilindro de levante")
    expect(problem.className).toContain("line-clamp-2")
    expect(table().getByText("Reparación")).toBeTruthy()
    expect(table().getByText(/^Hace \d+ días$/)).toBeTruthy()
    expect(table().getByText("Biodiversa")).toBeTruthy()
  })

  it("sin descripción lo dice en tenue; el equipo detenido según Flota se dice con texto", () => {
    render(<OtTable tab="solicitada" rows={[pending({ problem: null, equipmentStopped: true })]} />)
    expect(table().getByText("Sin descripción")).toBeTruthy()
    expect(table().getByText("Equipo detenido")).toBeTruthy()
    expect(cards().getByText("Equipo detenido")).toBeTruthy()
  })

  it("sin permiso de asignar (sin `assignable`) no hay casillas ni «Asignar»", () => {
    render(<OtTable tab="solicitada" rows={[pending()]} />)
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.queryByRole("button", { name: /^Asignar/ })).toBeNull()
  })
})

describe("resultados de la búsqueda, de todos los estados (SIM-OT-10)", () => {
  it("con búsqueda o equipo y sin pestaña elegida, la consulta ignora la pestaña (`allStates`); con pestaña, no", () => {
    expect(parseWorkOrderQuery({ q: " KA-59 " })).toMatchObject({ q: "KA-59", allStates: true })
    expect(parseWorkOrderQuery({ equipo: "veh-1" })).toMatchObject({ vehicleId: "veh-1", allStates: true })
    // Una pestaña elegida (o el enlace de la ficha del equipo, que trae `estado=`) sigue viendo esa pestaña.
    expect(parseWorkOrderQuery({ q: "KA-59", estado: "cerrada" })).not.toHaveProperty("allStates")
    expect(parseWorkOrderQuery({ equipo: "veh-1", estado: "abiertas" })).not.toHaveProperty("allStates")
    // Sin búsqueda ni equipo, nada cambia: se redirige a la pestaña por defecto.
    expect(parseWorkOrderQuery({ faena: "ws-1", mecanico: "u-1" })).not.toHaveProperty("allStates")
    expect(parseWorkOrderQuery({})).not.toHaveProperty("allStates")
    expect(isSearchResults({ q: "KA-59" }, { q: "KA-59" })).toBe(true)
    expect(isSearchResults({ q: "KA-59", estado: "asignada" }, { q: "KA-59" })).toBe(false)
    // Un estado desconocido no es una pestaña: también son resultados.
    expect(isSearchResults({ q: "KA-59", estado: "SUBMITTED" }, { q: "KA-59" })).toBe(true)
  })

  it("«Todas» encabeza las pestañas sólo con búsqueda y suma sus coincidencias; las demás conservan su cifra", () => {
    const counts = { abiertas: 3, solicitada: 1, asignada: 1, en_ejecucion: 1, trabajo_terminado: 0, recepcionada: 0, cerrada: 2, anulada: 0 } satisfies Record<WorkOrderTab, number>
    expect(buildOtTabs(counts).map((tab) => tab.value)).toEqual(["solicitada", "asignada", "en_ejecucion", "trabajo_terminado", "recepcionada", "cerrada", "anulada"])
    const tabs = buildOtTabs(counts, { all: { count: 5 } })
    expect(tabs[0]).toEqual({ value: "", label: "Todas", count: 5 })
    expect(tabs.find((tab) => tab.value === "cerrada")?.count).toBe(2)
  })

  it("la tabla sin pestaña enseña el estado de cada fila (también «Por asignar») y no ofrece «Asignar»", () => {
    const rows = [
      otRow({ id: "ot-1", folio: "OT-BIO-0001", status: "cerrada" }),
      otRow({ id: "ot-2", folio: "OT-BIO-0002", status: "solicitada", assignedToName: null, assignedToUserId: null, version: 1 }),
      otRow({ id: "ot-3", folio: "OT-BIO-0003", status: "anulada" }),
    ]
    render(<OtTable rows={rows} cardHeadingLevel={3} />)
    expect(table().getAllByRole("columnheader").map((th) => th.textContent)).toContain("Estado")
    for (const label of [OT_STATUS_LABELS.cerrada, OT_STATUS_LABELS.solicitada, OT_STATUS_LABELS.anulada]) {
      expect(table().getAllByText(label).length).toBeGreaterThan(0)
    }
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.queryByRole("button", { name: /^Asignar/ })).toBeNull()
    // Las tarjetas cuelgan del título «Resultados de la búsqueda» (h2): son h3.
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3)
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0)
  })

  it("al buscar se quita la pestaña elegida (para que la búsqueda recorra todos los estados) y se vuelve a la primera página", () => {
    vi.useFakeTimers()
    try {
      navigation.search = "estado=cerrada&pagina=2"
      render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
      fireEvent.change(screen.getByRole("searchbox", { name: /Buscar órdenes de trabajo/ }), { target: { value: "KA-59" } })
      vi.advanceTimersByTime(400)
      expect(navigation.replace).toHaveBeenCalledWith("/mantencion/ot?q=KA-59", { scroll: false })
    } finally {
      vi.useRealTimers()
      navigation.search = ""
    }
  })
})
