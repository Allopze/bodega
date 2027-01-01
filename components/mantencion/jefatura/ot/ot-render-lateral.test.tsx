// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WorkOrderEventDetail } from "@/lib/services/mantencion/work-orders/types"
import { otDetail, otRow } from "./__tests__/ot-fixtures"
import { OtAside } from "./ot-aside"
import { OtRejectionNotice, OtTransferredNotice } from "./ot-sections"
import { OtTable } from "./ot-table"
import { table, cards } from "./__tests__/ot-render-support"

// Sólo `OtListFilters` lee la URL: el resto de lo que se prueba aquí no usa el router.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/ot",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

beforeEach(() => navigation.replace.mockClear())

afterEach(cleanup)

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

  it("la bitácora dice la parte y la detención en palabras, con antes → después, en la corrección y en «Editar orden»", () => {
    const detail = otDetail({
      events: [
        ...otDetail().events,
        {
          id: "e5", type: "edited", fromStatus: null, toStatus: null, reason: "Se informó en taller", actorName: "Alexis Soto", createdAt: "2026-11-04T10:00:00.000Z",
          changeSet: {
            scope: "clasificacion", reason: "Se informó en taller",
            before: { affectedSystems: [], canKeepWorking: null },
            after: { affectedSystems: ["motor", "frenos"], canKeepWorking: false },
          },
        },
        {
          id: "e6", type: "edited", fromStatus: null, toStatus: null, reason: null, actorName: "Ana Pérez", createdAt: "2026-11-03T13:00:00.000Z",
          changeSet: {
            before: { affectedSystems: null, canKeepWorking: true },
            after: { affectedSystems: ["electrico"], canKeepWorking: false, repair: true },
          },
        },
        {
          id: "e7", type: "edited", fromStatus: null, toStatus: null, reason: "Se corrigieron observaciones", actorName: "Ana Pérez", createdAt: "2026-11-03T12:00:00.000Z",
          changeSet: {
            before: { affectedSystems: ["motor"], canKeepWorking: true },
            after: { affectedSystems: ["motor"], canKeepWorking: true },
          },
        },
      ],
    })
    render(<OtAside detail={detail} />)
    const history = within(screen.getByRole("list", { name: "Movimientos de la orden de trabajo" }))
    const correction = history.getByText("Tipo de acción corregido").closest("li")!
    expect(correction.textContent).toContain("Parte que falla: — → Motor y Frenos")
    expect(correction.textContent).toContain("¿Puede seguir trabajando?: — → No, queda detenido")
    const edited = history.getAllByText("Orden editada").map((label) => label.closest("li")!)
    const withChanges = edited.find((item) => item.textContent?.includes("Eléctrico"))!
    expect(withChanges.textContent).toContain("Parte que falla: — → Eléctrico")
    expect(withChanges.textContent).toContain("¿Puede seguir trabajando?: Sí, sigue trabajando → No, queda detenido")
    // «Editar orden» trae la solicitud completa: lo que no cambió no se repite.
    const untouched = edited.find((item) => item.textContent?.includes("Se corrigieron observaciones"))!
    expect(untouched.textContent).not.toContain("Parte que falla")
    expect(untouched.textContent).not.toContain("¿Puede seguir trabajando?")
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

  it("SIM-OT-2: sin registros pero con hallazgo, la tarjeta sólo trae el origen; sin ninguno de los dos no se dibuja", () => {
    const { container, rerender } = render(<OtAside detail={otDetail({ linkedRecords: [], inspectionFinding: { id: "f1", runId: "run-9", capaActionId: null } })} />)
    expect(screen.getByText("Registros y origen")).toBeTruthy()
    expect(screen.queryByText("Registros firmados")).toBeNull()
    expect(screen.getByRole("link", { name: "Ver la inspección de origen" })).toBeTruthy()
    rerender(<OtAside detail={otDetail({ linkedRecords: [], inspectionFinding: null })} />)
    expect(container.textContent).not.toContain("Registros y origen")
  })

  it("SIM-TRV-4: un registro anulado se pinta como en Registros (rojo, `RecordStatusBadges`), no con una insignia gris propia", () => {
    const [first] = otDetail().linkedRecords
    render(<OtAside detail={otDetail({ linkedRecords: [{ ...first!, status: "anulado" }] })} />)
    const badge = screen.getByText("Anulado")
    expect(badge.className).toContain("danger")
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

  it("UI-OT-30, UI-NP-15 y UI-OT-19: la asignación dice a quién, el rechazo dice en qué etapa, la línea de nota dice qué pasó y sin registros ni hallazgo no hay tarjeta «Registros y origen»", () => {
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
    expect(screen.queryByText("Registros y origen")).toBeNull()
    expect(screen.queryByText("Sin registros firmados.")).toBeNull()
  })

  it("UI-OT-13: «Por asignar» enseña cuándo se pidió y quién, sin columnas de ingreso ni días en taller", () => {
    render(<OtTable tab="solicitada" rows={[otRow({ status: "solicitada", assignedToName: null, workshopEntryAt: null, daysInWorkshop: null, estimatedDeliveryDate: null })]} />)
    // Desde el 2026-12-01 la cola dice qué hay que resolver: «Problema» reemplaza a «Tipo» y «Tipo de acción».
    expect(table().getByRole("columnheader", { name: "Problema" })).toBeTruthy()
    expect(table().getByRole("columnheader", { name: "Pedida" })).toBeTruthy()
    expect(table().getByRole("columnheader", { name: "Solicitante" })).toBeTruthy()
    expect(table().queryByRole("columnheader", { name: "Tipo de acción" })).toBeNull()
    expect(table().queryByRole("columnheader", { name: "Ingreso" })).toBeNull()
    expect(table().queryByRole("columnheader", { name: "Días en taller" })).toBeNull()
  })

  it("UI-OT-35: el folio es el enlace de la tarjeta; no hay botón «Ver la OT» que doble su alto", () => {
    render(<OtTable rows={[otRow()]} />)
    expect(cards().getByRole("link", { name: "Ver la OT OT-BIO-0001" }).textContent).toBe("OT-BIO-0001")
    expect(cards().queryByRole("button", { name: /Ver la OT/ })).toBeNull()
  })
})
