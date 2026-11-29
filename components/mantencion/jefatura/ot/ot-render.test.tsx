// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"
import type { WorkOrderEventDetail, WorkOrderPartsRequest } from "@/lib/services/mantencion/work-orders/types"
import { otDetail, otRow } from "./ot-fixtures"
import { OT_FILTER_PARAMS, buildOtTabs, defaultOtTab, hasExplicitTab, hasWorkOrderFilters, parseWorkOrderQuery } from "./ot-filters"
import { OtAside } from "./ot-aside"
import {
  OtHeaderSection, OtItemsSection, OtObservationsSection, OtPartsRequestsSection, OtProgressSection, OtRejectionNotice, OtRepairSection, OtTransferredNotice, OtVoidedNotice, nextStepText,
} from "./ot-sections"
import { OtTable } from "./ot-table"
import { OT_STATUSES, OT_STATUS_LABELS } from "@/lib/mantencion/work-order-states"
import { OT_STATE_META, otEventLabel } from "./ot-labels"

// Sólo `OtListFilters` lee la URL: el resto de lo que se prueba aquí no usa el router.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/ot",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

const { OtListFilters } = await import("./ot-list-filters")

beforeEach(() => navigation.replace.mockClear())
afterEach(cleanup)

const cards = () => within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" }))
const table = () => within(screen.getByRole("region", { name: "Órdenes de trabajo" }))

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

  it("«Pedida» es un período de rango (UI-OT-33): las dos fechas se resumen en una sola pastilla, «Pedida entre … y …» (OTN-16)", () => {
    navigation.search = "estado=abiertas&desde=2026-10-01&hasta=2026-10-31"
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByRole("group", { name: "Pedida" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Pedida desde/ })).toBeNull()
    expect(screen.getByText("Pedida:")).toBeTruthy()
    expect(screen.getByText("entre 01-10-2026 y 31-10-2026")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Eliminar filtro Pedida" })).toBeTruthy()
    expect(screen.queryByText("Desde:")).toBeNull()
    navigation.search = ""
  })

  it("con un solo extremo, la pastilla dice «desde» o «hasta», y quitarla limpia las dos fechas", () => {
    navigation.search = "estado=abiertas&desde=2026-10-01"
    const { unmount } = render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByText("desde 01-10-2026")).toBeTruthy()
    unmount()
    navigation.search = "estado=abiertas&hasta=2026-10-31"
    const second = render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    expect(screen.getByText("hasta 31-10-2026")).toBeTruthy()
    second.unmount()
    navigation.search = "estado=abiertas&desde=2026-10-01&hasta=2026-10-31"
    navigation.replace.mockClear()
    render(<OtListFilters options={{ worksites: [], mechanics: [] }} equipment={[]} />)
    fireEvent.click(screen.getByRole("button", { name: "Eliminar filtro Pedida" }))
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

  it("una OT esperando repuesto lo dice en la celda de estado, en la tabla y en la tarjeta; las demás no", () => {
    render(<OtTable rows={[otRow({ waitingParts: true }), otRow({ id: "ot-2", folio: "OT-BIO-0002", waitingParts: false })]} />)
    expect(table().getAllByText("Esperando repuesto")).toHaveLength(1)
    expect(table().getByText("Esperando repuesto").closest("tr")?.textContent).toContain("OT-BIO-0001")
    expect(cards().getAllByText("Esperando repuesto")).toHaveLength(1)
    // El estado sigue siendo el de la OT: la espera es un aviso aparte, no otro estado.
    expect(table().getAllByText("En taller")).toHaveLength(2)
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

describe("OT de un equipo trasladado", () => {
  it("sin traslado la ficha no dice nada", () => {
    const { container } = render(<OtTransferredNotice detail={otDetail()} />)
    expect(container.textContent).toBe("")
  })

  it("con el equipo en otra faena, una línea: quién da la recepción y la conformidad y adónde van las horas", () => {
    render(<OtTransferredNotice detail={otDetail({ equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Mininco" })} />)
    expect(screen.getByRole("status").textContent).toContain(
      "El equipo está ahora en Mininco; la recepción y la conformidad las da esa faena. Las horas quedan imputadas a Biodiversa.",
    )
  })

  it("la lista marca «Equipo ahora en X» sólo en la OT trasladada, en la tabla y en la tarjeta", () => {
    render(<OtTable rows={[otRow({ id: "ot-1" }), otRow({ id: "ot-2", folio: "OT-BIO-0002", equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Mininco" })]} />)
    expect(screen.getAllByText("Equipo ahora en Mininco")).toHaveLength(2)
  })
})

describe("clasificación Trinorma en el detalle", () => {
  it("sin tipo declarado ni casillas claras dice «Sin clasificar» (como el Panel y el Historial); las casillas lo derivan", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail()} />)
    expect(screen.getByText("Tipo de acción").nextElementSibling?.textContent).toBe("Sin clasificar")
    expect(screen.getByText("Horas hombre").nextElementSibling?.textContent).toBe("—")
    rerender(<OtHeaderSection detail={otDetail({
      actionType: "preventiva", effectiveActionType: "preventiva", specialties: ["mecanica", "hidraulica"], laborHours: 6.5,
      executionWorksiteId: "ws-2", executionWorksiteName: "Santa Fe", status: "trabajo_terminado", daysStopped: 3,
    })} />)
    expect(screen.getByText("Tipo de acción").nextElementSibling?.textContent).toBe("Preventiva")
    expect(screen.getByText("Especialidades").nextElementSibling?.textContent).toBe("Mecánica, Hidráulica")
    expect(screen.getByText("Faena de ejecución").nextElementSibling?.textContent).toBe("Santa Fe")
    expect(screen.getByText("Horas hombre").nextElementSibling?.textContent).toContain("6,5")
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("3 días")
  })

  it("«Días en taller» de una OT en taller dice que sigue; una cerrada el mismo día dice «Mismo día», no «Desde hoy» (UI-OT-7, UI-FIC-4)", () => {
    const { rerender } = render(<OtHeaderSection detail={otDetail({ daysInWorkshop: 0 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("Desde hoy (sigue en taller)")
    rerender(<OtHeaderSection detail={otDetail({ daysInWorkshop: 3 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("3 días (sigue en taller)")
    rerender(<OtHeaderSection detail={otDetail({ status: "cerrada", daysInWorkshop: 0, daysStopped: 0 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("Mismo día")
    rerender(<OtHeaderSection detail={otDetail({ status: "trabajo_terminado", daysInWorkshop: 0, daysStopped: 1 })} />)
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("1 día")
  })

  it("las horas hombre se leen con hasta dos decimales, como en la lista y el Historial (UI-TRV-1)", () => {
    render(<OtHeaderSection detail={otDetail({ laborHours: 1.25 })} />)
    expect(screen.getByText("Horas hombre").nextElementSibling?.textContent).toBe("1,25 h")
  })
})

describe("secciones del detalle, en el orden del talonario", () => {
  it("cabecera: REPARACIÓN / MANTENCIÓN marcadas, fecha, solicitante y mecánico; folio, equipo y faena ya van en el título", () => {
    render(<OtHeaderSection detail={otDetail({ repair: true, maintenance: false })} />)
    const group = screen.getByRole("group", { name: "Tipo de trabajo" })
    expect(group.textContent).toContain("Reparación: marcada")
    expect(group.textContent).toContain("Mantención: sin marcar")
    expect(screen.getByText("Fecha de la orden")).toBeTruthy()
    expect(screen.queryByText("Fecha OT")).toBeNull()
    expect(screen.getByText("30-10-2026")).toBeTruthy()
    expect(screen.getAllByText("Ana Pérez", { selector: "dd" })).toHaveLength(2) // solicitante y creada por
    expect(screen.getByText(/Javier Roa · desde/)).toBeTruthy()
    // M6: lo que ya dice el título de la página no se repite en una tarjeta.
    expect(screen.queryByText("Nº (folio)")).toBeNull()
    expect(screen.queryByText("OT-BIO-0001")).toBeNull()
    expect(screen.queryByText("KA-135 · RBYD-98")).toBeNull()
    expect(screen.queryByText("Faena")).toBeNull()
  })

  it("la descripción de la reparación sólo aparece si se marcó REPARACIÓN", () => {
    const { rerender } = render(<OtRepairSection detail={otDetail()} />)
    expect(screen.getByText(/Pierde aceite/)).toBeTruthy()
    rerender(<OtRepairSection detail={otDetail({ repair: false, maintenance: true })} />)
    expect(screen.queryByText(/Pierde aceite/)).toBeNull()
  })

  it("trabajos anexos y mantenciones: líneas numeradas con Sí / No / Pendiente, nota y origen en taller", () => {
    render(
      <>
        <OtItemsSection detail={otDetail()} kind="anexo" />
        <OtItemsSection detail={otDetail()} kind="mantencion" />
      </>,
    )
    const anexos = within(screen.getByRole("region", { name: "Trabajos anexos (reparación)" }))
    expect(anexos.getByText("Sí")).toBeTruthy()
    expect(anexos.getByText("Pendiente")).toBeTruthy()
    expect(anexos.getByText("Agregado en el taller")).toBeTruthy()
    const mantenciones = within(screen.getByRole("region", { name: "Mantenciones solicitadas o asignadas en taller" }))
    expect(mantenciones.getByText("No")).toBeTruthy()
    expect(mantenciones.getByText("Falta el filtro")).toBeTruthy()
  })

  it("«Avance»: el estado y lo que sigue arriba, y las cuatro etapas en línea con «Pendiente» donde aún no ocurren", () => {
    render(<OtProgressSection detail={otDetail({ entry: null, status: "asignada" })} />)
    expect(screen.getByRole("heading", { name: "Avance" })).toBeTruthy()
    expect(screen.getByText("Asignada")).toBeTruthy()
    expect(screen.getByText(/Falta que Javier Roa registre el ingreso del equipo al taller/)).toBeTruthy()
    const stages = within(screen.getByRole("list", { name: "Etapas de la orden" })).getAllByRole("listitem")
    expect(stages.map((stage) => stage.querySelector("p")!.textContent)).toEqual(["Ingreso a taller", "Salida de taller", "Recepción del equipo", "Conformidad en faena"])
    for (const stage of stages) expect(stage.textContent).toContain("Pendiente")
    // Ya no hay cuatro tarjetas con «Aún no…» por etapa.
    expect(screen.queryByText(/aún no ingresa al taller/)).toBeNull()
    expect(screen.queryByText("Aún no se registra la recepción.")).toBeNull()
    expect(screen.queryByText("Aún sin conformidad en faena.")).toBeNull()
  })

  it("cada etapa cumplida lleva fecha y hora, quién la registró y quién recibió (sin «Sr.»)", () => {
    const detail = otDetail({
      status: "cerrada",
      exit: { exitAt: "2026-11-03T14:30:00.000Z", finishedByName: "Javier Roa" },
      reception: { receivedAt: "2026-11-03T18:00:00.000Z", receiverName: "Marco Vera", recordedByName: "Alexis Soto", recordedAt: "2026-11-03T18:05:00.000Z" },
      faenaReception: { receivedAt: "2026-11-04T13:00:00.000Z", receiverName: "Ana Pérez", recordedByName: "Ana Pérez", closedAt: "2026-11-04T13:01:00.000Z" },
    })
    render(<OtProgressSection detail={detail} />)
    const stages = within(screen.getByRole("list", { name: "Etapas de la orden" })).getAllByRole("listitem")
    expect(stages).toHaveLength(4)
    for (const stage of stages) expect(stage.textContent).not.toContain("Pendiente")
    expect(stages[0]!.textContent).toContain("Taller Los Aromos (externo)")
    expect(stages[0]!.textContent).toContain("Encargado Luis Mena")
    expect(stages[0]!.textContent).toContain("Operador Pedro Díaz")
    expect(stages[0]!.textContent).toContain("Odómetro 120.500 km")
    expect(stages[1]!.textContent).toContain("Registrada por Javier Roa")
    expect(stages[2]!.textContent).toContain("Recibió Marco Vera")
    expect(stages[3]!.textContent).toContain("Recibió Ana Pérez")
    expect(screen.queryByText("Sr.")).toBeNull()
    expect(screen.getByText("La orden está cerrada.")).toBeTruthy()
  })

  it("el siguiente paso sigue la cadena de estados y la entrega estimada sólo aparece mientras el equipo está en taller", () => {
    const base = { assignedToName: "Javier Roa", needsLinkedRecord: false }
    expect(nextStepText({ ...base, status: "solicitada" })).toBe("Falta asignar un mecánico.")
    expect(nextStepText({ ...base, status: "en_ejecucion", needsLinkedRecord: true })).toBe("Falta registrar el trabajo y la salida de taller.")
    expect(nextStepText({ ...base, status: "trabajo_terminado" })).toContain("recibir el equipo")
    expect(nextStepText({ ...base, status: "recepcionada" })).toContain("conformidad en faena")
    const { rerender } = render(<OtProgressSection detail={otDetail()} />)
    expect(screen.getByText(/Entrega estimada:/)).toBeTruthy()
    rerender(<OtProgressSection detail={otDetail({ status: "cerrada" })} />)
    expect(screen.queryByText(/Entrega estimada:/)).toBeNull()
  })

  it("una OT anulada se marca con su motivo; una devuelta muestra el último motivo de rechazo", () => {
    const { rerender } = render(<OtVoidedNotice detail={otDetail({ status: "anulada", voided: { at: "2026-11-02T10:00:00.000Z", byName: "Alexis Soto", reason: "Equipo equivocado" } })} />)
    expect(screen.getByText("Esta orden está anulada")).toBeTruthy()
    expect(screen.getByText("Motivo: Equipo equivocado")).toBeTruthy()
    rerender(<OtRejectionNotice detail={otDetail({ rejectionCount: 1 })} />)
    expect(screen.getByText("Esta orden fue devuelta una vez")).toBeTruthy()
    expect(screen.getByText("Motivo: Sigue la fuga de aceite")).toBeTruthy()
    rerender(<OtRejectionNotice detail={otDetail({ rejectionCount: 1, status: "cerrada" })} />)
    expect(screen.queryByText(/devuelta/)).toBeNull()
  })
})

const PEDIR_REPUESTOS = "/solicitudes/nueva?tipo=repuestos&ot=ot-1"

function partsLine(overrides: Partial<WorkOrderPartsRequest> = {}): WorkOrderPartsRequest {
  return {
    requestId: "req-1", requestCode: "REP-0007", requestStatus: "approved", itemId: "it-1", description: "Filtro hidráulico", productId: null, sku: null, partNumber: null, isSparePart: false, quantity: 3, unitOfMeasure: "unidad",
    itemStatus: "purchased", itemStatusLabel: "Pendiente de recepción", orderId: "oc-1", orderCode: "OC-2026-0100", orderStatus: "sent",
    estimatedDelivery: "2099-01-15", quantityReceived: 1, requestedAt: "2026-11-02T10:00:00.000Z", ...overrides,
  }
}

describe("«Solicitudes de compra» de la OT", () => {
  const partsTable = () => within(screen.getByRole("region", { name: "Solicitudes de compra" }))

  it("lista solicitud, repuesto, estado en español, orden de compra y entrega estimada; marca «Vencida» si la fecha pasó y falta recibir", () => {
    const detail = otDetail({
      partsRequests: [
        partsLine(),
        partsLine({ requestId: "req-2", requestCode: "REP-0008", itemId: "it-2", description: "Sello de pistón", quantity: 2, itemStatus: "approved", itemStatusLabel: "Aprobado", orderId: null, orderCode: null, orderStatus: null, estimatedDelivery: null, quantityReceived: 0 }),
        partsLine({ requestId: "req-3", requestCode: "REP-0009", itemId: "it-3", description: "Correa", quantity: 1, itemStatus: "purchased", orderCode: "OC-2026-0101", estimatedDelivery: "2020-02-03", quantityReceived: 0 }),
        // La fecha ya pasó, pero la línea llegó completa: no hay nada que esperar.
        partsLine({ requestId: "req-4", requestCode: "REP-0010", itemId: "it-4", description: "Perno", quantity: 4, itemStatus: "received", itemStatusLabel: "Recibido", orderCode: "OC-2026-0102", estimatedDelivery: "2020-02-04", quantityReceived: 4 }),
      ],
    })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)

    expect(screen.getByRole("heading", { name: "Solicitudes de compra" })).toBeTruthy()
    const rows = partsTable().getAllByRole("row")
    // Cabecera + cuatro líneas; cada una con su solicitud, repuesto y estado en español (nunca el valor crudo).
    expect(rows).toHaveLength(5)
    expect(rows[1]!.textContent).toContain("REP-0007")
    expect(rows[1]!.textContent).toContain("Filtro hidráulico")
    expect(rows[1]!.textContent).toContain("Pendiente de recepción")
    expect(rows[1]!.textContent).toContain("OC-2026-0100")
    expect(rows[1]!.textContent).toContain("15-01-2099")
    expect(rows[1]!.textContent).toContain("1/3")
    expect(screen.queryByText("purchased")).toBeNull()
    expect(rows[2]!.textContent).toContain("Aprobado")
    expect(rows[2]!.textContent).toContain("0/2")
    expect(rows[2]!.textContent).not.toContain("OC-")

    const overdue = partsTable().getAllByText("Vencida")
    expect(overdue).toHaveLength(1)
    expect(overdue[0]!.closest("[data-overdue]")?.textContent).toContain("03-02-2020")
    expect(partsTable().getByText("04-02-2020").closest("[data-overdue]")).toBeNull()
  })

  it("muestra «Declarados en los registros» con folio, cantidad y descripción", () => {
    const detail = otDetail({
      partsRequests: [partsLine()],
      partsUsed: [
        { recordId: "rec-1", recordFolio: "MC-BIO-0007", quantity: 2, description: "Manguera hidráulica" },
        { recordId: "rec-2", recordFolio: "MC-SAN-0002", quantity: 1, description: "Abrazadera" },
      ],
    })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    expect(screen.getByRole("heading", { name: "Declarados en los registros" })).toBeTruthy()
    const declared = within(screen.getByRole("list", { name: "Repuestos declarados en los registros" }))
    const items = declared.getAllByRole("listitem")
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain("2 × Manguera hidráulica")
    expect(items[0]!.textContent).toContain("MC-BIO-0007")
    // El folio enlaza al registro sólo cuando quien mira puede abrirlo (la fixture marca `rec-2` como cerrado).
    expect(declared.getByRole("link", { name: "MC-BIO-0007" }).getAttribute("href")).toBe("/mantencion/registros/rec-1")
    expect(declared.queryByRole("link", { name: "MC-SAN-0002" })).toBeNull()
  })

  it("con solicitudes pero sin consumos, no dibuja «Declarados en los registros» con relleno (UI-OT-18)", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()], partsUsed: [] })} canOpenRequests partsRequestHref={null} />)
    expect(screen.queryByText("Ningún registro enlazado declara repuestos.")).toBeNull()
    expect(screen.queryByText("Declarados en los registros")).toBeNull()
  })

  it("sin nada, una sola línea dice que no hay compras ni consumos, sin tarjeta vacía con botón suelto (UI-OT-18)", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    expect(screen.getByText("Sin compras ni consumos.")).toBeTruthy()
    expect(screen.queryByText("Sin solicitudes de compra")).toBeNull()
    const cta = screen.getAllByRole("link", { name: "Solicitar compra" })
    expect(cta).toHaveLength(1)
    expect(cta[0]!.getAttribute("href")).toBe(PEDIR_REPUESTOS)
    expect(screen.queryByRole("region", { name: "Solicitudes de compra" })).toBeNull()
  })

  it("«Pedir repuestos» (la nota de pedido) va primero y «Solicitar compra» queda como secundaria (UI-NP-11)", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} partsNoteHref="/mantencion/notas-pedido/nueva?ot=ot-1" />)
    const note = screen.getByRole("link", { name: "Pedir repuestos" })
    expect(note.getAttribute("href")).toBe("/mantencion/notas-pedido/nueva?ot=ot-1")
    const request = screen.getByRole("link", { name: "Solicitar compra" })
    // El orden del DOM es el de lectura: la nota antes que la compra directa.
    expect(note.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(/Pide repuestos con una nota: jefatura los reserva de la bodega o los compra\./)).toBeTruthy()
  })

  it("sin permiso para crear notas, «Pedir repuestos» no aparece", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests partsRequestHref={null} partsNoteHref={null} />)
    expect(screen.queryByRole("link", { name: "Pedir repuestos" })).toBeNull()
  })

  it("no tiene observaciones: la sección no se dibuja (UI-OT-18)", () => {
    const { container } = render(<OtObservationsSection detail={otDetail({ observations: null })} />)
    expect(container.firstChild).toBeNull()
  })

  it("una lista de ítems sin líneas no se dibuja (UI-OT-18)", () => {
    const { container } = render(<OtItemsSection detail={otDetail({ items: [] })} kind="anexo" />)
    expect(container.firstChild).toBeNull()
  })

  it("con solicitudes, «Solicitar compra» queda en la cabecera de la sección, una sola vez", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()] })} canOpenRequests partsRequestHref={PEDIR_REPUESTOS} />)
    const cta = screen.getAllByRole("link", { name: "Solicitar compra" })
    expect(cta).toHaveLength(1)
    expect(cta[0]!.getAttribute("href")).toBe(PEDIR_REPUESTOS)
  })

  it("sin permiso para pedir (o con la OT cerrada) no ofrece pedir y lo dice en una línea", () => {
    render(<OtPartsRequestsSection detail={otDetail()} canOpenRequests={false} partsRequestHref={null} />)
    expect(screen.getByText("Sin compras ni consumos.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Solicitar compra" })).toBeNull()
  })

  it("el SKU y el N° de parte no se parten a mitad de token (tarjetas móviles y tabla): sólo se corta entre campos (UX-9)", () => {
    // Chromium corta «QA-901» después del guion; a 390 px quedaba «QA-» en un renglón y «901» en el siguiente.
    const detail = otDetail({ partsRequests: [partsLine({ productId: "prod-1", sku: "RPT-004", partNumber: "QA-901", isSparePart: true })] })
    render(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts partsRequestHref={null} />)
    const cardList = within(screen.getByRole("list", { name: "Solicitudes de compra" }))
    for (const scope of [cardList, partsTable()]) {
      for (const token of ["RPT-004", "QA-901"]) {
        expect(scope.getByText(token).className).toContain("whitespace-nowrap")
      }
    }
    // El texto sigue siendo uno solo para quien lo lee o lo copia.
    expect(cardList.getByText("RPT-004").parentElement?.textContent).toBe("RPT-004 · N° de parte QA-901")
  })

  it("una línea con repuesto de catálogo muestra SKU y N° de parte; el nombre enlaza a la ficha sólo con repuestos:catalog", () => {
    const detail = otDetail({
      partsRequests: [
        partsLine({ productId: "prod-1", sku: "RPT-001", partNumber: "1R-0750", isSparePart: true }),
        partsLine({ itemId: "it-2", requestCode: "REP-0008", description: "Sello de pistón" }),
      ],
    })
    const { rerender } = render(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts partsRequestHref={null} />)
    const rows = partsTable().getAllByRole("row")
    expect(rows[1]!.textContent).toContain("RPT-001 · N° de parte 1R-0750")
    expect(partsTable().getByRole("link", { name: "Filtro hidráulico" }).getAttribute("href")).toBe("/mantencion/repuestos/prod-1")
    // El texto libre no trae identidad ni enlace.
    expect(rows[2]!.textContent).not.toContain("N° de parte")
    expect(partsTable().queryByRole("link", { name: "Sello de pistón" })).toBeNull()

    rerender(<OtPartsRequestsSection detail={detail} canOpenRequests canOpenSpareParts={false} partsRequestHref={null} />)
    expect(partsTable().queryByRole("link", { name: "Filtro hidráulico" })).toBeNull()
    expect(partsTable().getAllByRole("row")[1]!.textContent).toContain("RPT-001 · N° de parte 1R-0750")
  })

  it("sin permiso de solicitudes el código es texto, no enlace; con permiso lleva a la solicitud", () => {
    const detail = otDetail({ partsRequests: [partsLine()] })
    const { rerender } = render(<OtPartsRequestsSection detail={detail} canOpenRequests={false} partsRequestHref={null} />)
    expect(partsTable().getByText("REP-0007")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "REP-0007" })).toBeNull()
    rerender(<OtPartsRequestsSection detail={detail} canOpenRequests partsRequestHref={null} />)
    expect(partsTable().getByRole("link", { name: "REP-0007" }).getAttribute("href")).toBe("/solicitudes/req-1")
  })

  it("en móvil cada línea es una tarjeta con repuesto, solicitud, estado, cantidad y recibido", () => {
    render(<OtPartsRequestsSection detail={otDetail({ partsRequests: [partsLine()] })} canOpenRequests partsRequestHref={null} />)
    const cards = screen.getByRole("list", { name: "Solicitudes de compra" })
    expect(cards.className).toContain("md:hidden")
    const card = within(cards)
    expect(card.getByRole("link", { name: "REP-0007" }).getAttribute("href")).toBe("/solicitudes/req-1")
    expect(card.getByText("Cantidad")).toBeTruthy()
    expect(card.getByText("Recibido")).toBeTruthy()
    // La tabla de escritorio queda oculta bajo md.
    expect(screen.getByRole("region", { name: "Solicitudes de compra" }).parentElement!.className).toContain("hidden md:block")
  })
})

describe("columna lateral", () => {
  it("los movimientos van de lo más reciente a lo más antiguo y deja ver el motivo de un rechazo", () => {
    render(<OtAside detail={otDetail()} />)
    const history = within(screen.getByRole("list", { name: "Movimientos de la orden de trabajo" }))
    const items = history.getAllByRole("listitem").map((item) => item.textContent ?? "")
    expect(items[0]).toContain("Rechazada")
    expect(items[0]).toContain("Sigue la fuga de aceite")
    expect(items.at(-1)).toContain("Orden solicitada")
    // El cambio de fecha dice de qué a qué.
    expect(history.getByText("03-11-2026 → 05-11-2026")).toBeTruthy()
  })

  it("una corrección del tipo de acción se lee «Tipo de acción corregido», con el motivo y qué cambió (antes → después)", () => {
    const detail = otDetail({
      events: [
        ...otDetail().events,
        {
          id: "e5", type: "edited", fromStatus: null, toStatus: null, reason: "Era una mantención programada", actorName: "Alexis Soto", createdAt: "2026-11-04T10:00:00.000Z",
          changeSet: {
            scope: "clasificacion", reason: "Era una mantención programada",
            before: { actionType: "correctiva", specialties: ["mecanica"], executionWorksiteId: null, executionWorksiteName: null, laborHours: 8 },
            after: { actionType: "preventiva", specialties: ["mecanica", "soldadura"], executionWorksiteId: "ws-2", executionWorksiteName: "Santa Fe", laborHours: 2.5 },
          },
        },
        { id: "e6", type: "edited", fromStatus: null, toStatus: null, reason: null, actorName: "Ana Pérez", createdAt: "2026-10-30T13:00:00.000Z", changeSet: { before: {}, after: {} } },
      ],
    })
    render(<OtAside detail={detail} />)
    const history = within(screen.getByRole("list", { name: "Movimientos de la orden de trabajo" }))
    const item = history.getByText("Tipo de acción corregido").closest("li")!
    expect(item.textContent).toContain("Era una mantención programada")
    expect(item.textContent).toContain("Tipo de acción: Correctiva → Preventiva")
    expect(item.textContent).toContain("Especialidades: Mecánica → Mecánica, Soldadura")
    expect(item.textContent).toContain("Faena de ejecución: La del equipo → Santa Fe")
    expect(item.textContent).toContain("Horas hombre: 8 h → 2,5 h")
    // La edición común de la orden conserva su rótulo.
    expect(history.getByText("Orden editada")).toBeTruthy()
  })

  it("el detalle no dibuja costo de la OT (decisión 2026-11-17)", () => {
    render(<OtAside detail={otDetail()} />)
    expect(screen.queryByText(/Mano de obra|Costo/)).toBeNull()
  })

  it("enlaza el registro sólo cuando se puede abrir", () => {
    render(<OtAside detail={otDetail()} />)
    expect(screen.getByRole("link", { name: "MC-BIO-0007" }).getAttribute("href")).toBe("/mantencion/registros/rec-1")
    expect(screen.queryByRole("link", { name: "MC-SAN-0002" })).toBeNull()
    expect(screen.getByText(/sin acceso para abrirlo/)).toBeTruthy()
  })

  it("un hallazgo de inspección enlaza a la inspección y a la CAPA", () => {
    render(<OtAside detail={otDetail({ inspectionFinding: { id: "f1", runId: "run-9", capaActionId: "capa-3" } })} />)
    expect(screen.getByRole("link", { name: "Ver la inspección de origen" }).getAttribute("href")).toBe("/prevencion/inspecciones/run-9")
    expect(screen.getByRole("link", { name: "Ver la acción correctiva (CAPA)" }).getAttribute("href")).toBe("/prevencion/capa/capa-3")
  })
})

describe("avisos, lateral y lista de la OT (2026-11-29)", () => {
  it("UI-OT-12: el aviso de devolución sólo vive en taller y dice el último motivo, sea rechazo o reapertura", () => {
    const rejected: WorkOrderEventDetail = { id: "e1", type: "rejected", fromStatus: "recepcionada", toStatus: "en_ejecucion", reason: "Falta la pintura", changeSet: { stage: "conformidad" }, actorName: "Ana", createdAt: "2026-11-20T12:00:00.000Z" }
    const reopened: WorkOrderEventDetail = { id: "e2", type: "reopened", fromStatus: "cerrada", toStatus: "en_ejecucion", reason: "Nueva falla", changeSet: null, actorName: "Ana", createdAt: "2026-11-25T12:00:00.000Z" }
    const { container, rerender } = render(<OtRejectionNotice detail={otDetail({ status: "en_ejecucion", rejectionCount: 1, events: [rejected, reopened] })} />)
    expect(screen.getByText("Esta orden fue reabierta")).toBeTruthy()
    expect(screen.getByText("Motivo: Nueva falla")).toBeTruthy()
    rerender(<OtRejectionNotice detail={otDetail({ status: "recepcionada", rejectionCount: 1, events: [rejected] })} />)
    expect(container.firstChild).toBeNull()
  })

  it("UI-OT-27: el aviso de que la faena del equipo da la recepción sale sólo mientras la OT está abierta", () => {
    const moved = { status: "en_ejecucion" as const, worksiteId: "ws-1", worksiteName: "Biodiversa", equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Santa Fe" }
    const { container, rerender } = render(<OtTransferredNotice detail={moved} />)
    expect(container.textContent).toContain("El equipo está ahora en Santa Fe")
    rerender(<OtTransferredNotice detail={{ ...moved, status: "cerrada" }} />)
    expect(container.firstChild).toBeNull()
  })

  it("UI-OT-30, UI-NP-15 y UI-OT-19: la asignación dice a quién, el rechazo dice en qué etapa, la línea de nota dice qué pasó y sin registros dice «Sin registros firmados.»", () => {
    const events: WorkOrderEventDetail[] = [
      { id: "a1", type: "assigned", fromStatus: "solicitada", toStatus: "asignada", reason: null, changeSet: { from: null, to: "u-2", toName: "Marta Lillo" }, actorName: "Ana", createdAt: "2026-11-20T10:00:00.000Z" },
      { id: "a2", type: "rejected", fromStatus: "recepcionada", toStatus: "en_ejecucion", reason: "Falta", changeSet: { stage: "conformidad" }, actorName: "Ana", createdAt: "2026-11-21T10:00:00.000Z" },
      { id: "a3", type: "parts_note_resolved", fromStatus: null, toStatus: null, reason: null, changeSet: { noteId: "n-1", code: "NP-2026-0007", resolution: "rechazada", itemDescription: "Filtro de combustible", quantity: 2 }, actorName: "Ana", createdAt: "2026-11-22T10:00:00.000Z" },
    ]
    render(<OtAside detail={otDetail({ events, linkedRecords: [] })} canOpenNotes />)
    expect(screen.getByText("Mecánico: Marta Lillo")).toBeTruthy()
    expect(screen.getByText("Rechazada en la conformidad")).toBeTruthy()
    expect(screen.getByText("Línea rechazada")).toBeTruthy()
    expect(screen.getByRole("link", { name: "2 × Filtro de combustible · NP-2026-0007" }).getAttribute("href")).toBe("/mantencion/notas-pedido/n-1")
    expect(screen.getByText("Sin registros firmados.")).toBeTruthy()
  })

  it("UI-OT-13: «Por asignar» enseña cuándo se pidió y quién, sin columnas de ingreso ni días en taller", () => {
    render(<OtTable tab="solicitada" rows={[otRow({ status: "solicitada", assignedToName: null, workshopEntryAt: null, daysInWorkshop: null, estimatedDeliveryDate: null })]} />)
    expect(table().getByRole("columnheader", { name: "Pedida el" })).toBeTruthy()
    expect(table().getByRole("columnheader", { name: "Solicitante" })).toBeTruthy()
    expect(table().getByRole("columnheader", { name: "Tipo de acción" })).toBeTruthy()
    expect(table().queryByRole("columnheader", { name: "Ingreso" })).toBeNull()
    expect(table().queryByRole("columnheader", { name: "Días en taller" })).toBeNull()
  })

  it("UI-OT-35: el folio es el enlace de la tarjeta; no hay botón «Ver la OT» que doble su alto", () => {
    render(<OtTable rows={[otRow()]} />)
    expect(cards().getByRole("link", { name: "Ver la OT OT-BIO-0001" }).textContent).toBe("OT-BIO-0001")
    expect(cards().queryByRole("button", { name: /Ver la OT/ })).toBeNull()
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

  it("UI-OT-11 en la lista: lo deducido de la casilla se rotula como en la ficha; lo declarado no", () => {
    render(<OtTable tab="en_ejecucion" rows={[
      otRow({ actionType: null, repair: true, maintenance: false }),
      otRow({ id: "ot-2", folio: "OT-BIO-0002", actionType: "preventiva", repair: false, maintenance: true }),
    ]} />)
    expect(table().getByText("Correctiva (por Reparación)")).toBeTruthy()
    expect(table().getByText("Preventiva")).toBeTruthy()
    expect(table().queryByText("Preventiva (por Mantención)")).toBeNull()
  })
})
