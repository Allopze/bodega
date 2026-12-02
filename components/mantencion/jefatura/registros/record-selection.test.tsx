// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RecordListRow } from "@/lib/services/mantencion/records-query"

const markRecordsReviewedAction = vi.hoisted(() => vi.fn())
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }))
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/app/(app)/mantencion/registros/[id]/actions", () => ({ markRecordsReviewedAction }))
vi.mock("@/lib/toast", () => ({ toast: toastMock }))

const { RecordSelectionProvider, RecordsBulkBar, RecordsSelectAll } = await import("./record-selection")
const { RecordsTable } = await import("./records-table")

const equipment = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }

function row(id: string, overrides: Partial<RecordListRow> = {}): RecordListRow {
  return {
    id, folio: `MP-${id}`, kind: "P", vehicleId: "veh-1", equipment, worksiteName: "Biodiversa", reading: 40_312, unit: "km",
    workDate: "2026-10-27", signedAt: "2026-10-27T15:00:00.000Z", receivedAt: "2026-10-27T15:01:00.000Z", status: "vigente", review: "pendiente",
    intervalValue: 40_000, executorKind: "yo", executorName: "Javier Roa", registeredById: "u-1", registeredByName: "Javier Roa", notDoneCount: 0,
    alerts: { jump: false, outOfWorksite: false, manualSchedule: false, milestoneToConfirm: false, duplicate: false, withoutWorkOrder: false }, workshop: null,
    canAct: true, ownRecord: false, ...overrides,
  }
}

const ROWS = [
  row("1"),
  row("2", { review: "observado" }),
  row("3", { review: "revisado" }),
  row("4", { status: "anulado" }),
]

function renderList(rows = ROWS, selectable = true) {
  return render(
    <RecordSelectionProvider rows={rows.map((item) => ({
      id: item.id, status: item.status, review: item.review, canAct: item.canAct, ownRecord: item.ownRecord,
      alerted: Object.values(item.alerts).some(Boolean),
    }))}>
      <RecordsBulkBar />
      <RecordsSelectAll />
      <RecordsTable rows={rows} sort="fecha" dir="desc" sortHref={() => "/x"} listQuery="" selectable={selectable} />
    </RecordSelectionProvider>,
  )
}

/** La tabla y las tarjetas conviven en el DOM: se mira cada una por separado. */
const table = () => within(screen.getByRole("region", { name: "Registros de mantención" }))
const cards = () => within(screen.getByRole("list", { name: "Registros de mantención como tarjetas" }))

beforeEach(() => {
  markRecordsReviewedAction.mockResolvedValue({ ok: true, message: "2 registros marcados como revisados", data: { marked: 2, markedIds: ["1", "2"], skipped: [] } })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("elegir registros para revisarlos en lote", () => {
  it("sólo los que admiten revisión llevan casilla: ni el ya revisado ni el anulado", () => {
    renderList()
    expect(table().getAllByRole("checkbox", { name: /^Elegir el registro/ }).map((box) => box.closest("label")?.textContent)).toEqual([
      "Elegir el registro MP-1", "Elegir el registro MP-2",
    ])
    expect(table().queryByRole("checkbox", { name: "Elegir el registro MP-3" })).toBeNull()
    expect(table().queryByRole("checkbox", { name: "Elegir el registro MP-4" })).toBeNull()
  })

  it("funciona también en las tarjetas, y la tabla y las tarjetas marcan lo mismo", () => {
    renderList()
    fireEvent.click(cards().getByRole("checkbox", { name: "Elegir el registro MP-1" }))
    expect((table().getByRole("checkbox", { name: "Elegir el registro MP-1" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole("region", { name: "Registros elegidos" }).textContent).toContain("1 registro elegido")
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir el registro MP-1" }))
    expect(screen.queryByRole("region", { name: "Registros elegidos" })).toBeNull()
  })

  it("«Seleccionar todos los de esta página» elige sólo los que admiten revisión y se puede quitar", () => {
    renderList()
    const all = screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }) as HTMLInputElement
    fireEvent.click(all)
    expect(screen.getByRole("button", { name: "Marcar 2 como revisados" })).toBeDefined()
    fireEvent.click(all)
    expect(screen.queryByRole("button", { name: /Marcar .* como revisad/ })).toBeNull()
  })

  it("marcar no pide confirmación: envía los ids, avisa con el mensaje del servidor, limpia y refresca", async () => {
    renderList()
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }))
    fireEvent.click(screen.getByRole("button", { name: "Marcar 2 como revisados" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(markRecordsReviewedAction).toHaveBeenCalledWith({ recordIds: ["1", "2"] }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("2 registros marcados como revisados"))
    expect(router.refresh).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole("region", { name: "Registros elegidos" })).toBeNull())
  })

  it("si no se marcó ninguno avisa como información, no como éxito", async () => {
    markRecordsReviewedAction.mockResolvedValue({ ok: true, message: "No se marcó ninguno: 1 ya estaba revisado", data: { marked: 0, markedIds: [], skipped: [] } })
    renderList()
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir el registro MP-1" }))
    fireEvent.click(screen.getByRole("button", { name: "Marcar 1 como revisado" }))
    await waitFor(() => expect(toastMock.info).toHaveBeenCalledWith("No se marcó ninguno: 1 ya estaba revisado"))
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it("si el servidor rechaza el lote, muestra el error y conserva la selección", async () => {
    markRecordsReviewedAction.mockResolvedValue({ ok: false, message: "No tienes permiso para marcar registros como revisados." })
    renderList()
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir el registro MP-1" }))
    fireEvent.click(screen.getByRole("button", { name: "Marcar 1 como revisado" }))
    expect((await screen.findByRole("alert")).textContent).toContain("No tienes permiso")
    expect(screen.getByRole("region", { name: "Registros elegidos" })).toBeDefined()
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it("lo propio y lo de otra faena no se elige: la fila dice «De otra faena: sólo lectura» y no lleva casilla", () => {
    renderList([
      row("1"),
      row("5", { ownRecord: true }),
      row("6", { canAct: false, worksiteName: "Santa Fe" }),
    ])
    const boxes = table().getAllByRole("checkbox", { name: /^Elegir el registro/ }).map((box) => box.closest("label")?.textContent)
    expect(boxes).toEqual(["Elegir el registro MP-1"])
    expect(table().getByText("De otra faena: sólo lectura")).toBeTruthy()
    expect(cards().getByText("De otra faena: sólo lectura")).toBeTruthy()
  })

  it("«Seleccionar todos» no cuenta lo propio ni lo de otra faena", () => {
    renderList([row("1"), row("2"), row("5", { ownRecord: true }), row("6", { canAct: false })])
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }))
    expect(screen.getByRole("button", { name: "Marcar 2 como revisados" })).toBeDefined()
  })

  it("«Seleccionar todos» deja fuera lo que tiene alerta y la barra lo dice; a mano sí se puede elegir, y la barra lo cuenta", () => {
    const jump = { jump: true, outOfWorksite: false, manualSchedule: false, milestoneToConfirm: false, duplicate: false, withoutWorkOrder: false }
    renderList([
      row("1", { alerts: jump }),
      row("8", { alerts: { ...jump, jump: false, milestoneToConfirm: true } }),
      row("2", { review: "observado" }),
      row("7"),
    ])
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }))
    expect(screen.getByRole("button", { name: "Marcar 2 como revisados" })).toBeDefined()
    const bar = screen.getByRole("region", { name: "Registros elegidos" })
    expect(bar.textContent).toContain("2 con alerta no se incluyen: revísalos uno a uno.")
    expect(bar.textContent).toContain("De ellos, 1 observado.")
    expect(bar.textContent).toContain("Un observado sin respuesta del mecánico se cierra sin respuesta al marcarlo.")
    expect((screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }) as HTMLInputElement).checked).toBe(true)
    // Una fila con alerta se sigue pudiendo marcar a mano: es una decisión explícita, sin diálogo.
    fireEvent.click(table().getByRole("checkbox", { name: "Elegir el registro MP-1" }))
    expect(screen.getByRole("button", { name: "Marcar 3 como revisados" })).toBeDefined()
    expect(bar.textContent).toContain("De ellos, 1 con alerta y 1 observado.")
    expect(bar.textContent).toContain("1 con alerta no se incluye: revísalo por separado.")
    expect(screen.queryByRole("dialog")).toBeNull()
    // Quitar «todos» suelta también lo elegido a mano.
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todos los de esta página" }))
    expect(screen.queryByRole("region", { name: "Registros elegidos" })).toBeNull()
  })

  it("lo propio dice por qué no tiene casilla («Lo registraste tú» o «Lo hiciste tú»), sólo para quien revisa", () => {
    const rows = [row("1"), row("5", { ownRecord: true, ownedAs: "registro" }), row("6", { ownRecord: true, ownedAs: "ejecucion" }), row("9", { ownRecord: true, ownedAs: "registro", review: "revisado" })]
    renderList(rows)
    const rowOf = (folio: string) => within(table().getByRole("link", { name: `Ver el registro ${folio}` }).closest("tr") as HTMLElement)
    expect(rowOf("MP-5").getByText("Lo registraste tú")).toBeTruthy()
    expect(rowOf("MP-6").getByText("Lo hiciste tú")).toBeTruthy()
    // Ya revisado no hay casilla que echar de menos.
    expect(rowOf("MP-9").queryByText(/Lo registraste tú/)).toBeNull()
    expect(cards().getByText("Lo registraste tú")).toBeTruthy()
    cleanup()
    render(<RecordsTable rows={rows} sort="fecha" dir="desc" sortHref={() => "/x"} listQuery="" />)
    expect(screen.queryByText("Lo registraste tú")).toBeNull()
  })

  it("en el teléfono la casilla de la tarjeta tiene 44 px para el pulgar sin agrandar su dibujo", () => {
    renderList()
    const box = cards().getByRole("checkbox", { name: "Elegir el registro MP-1" })
    expect(box.className).toContain("h-4 w-4")
    expect(box.closest("label")!.parentElement!.className).toContain("[&>label]:size-11")
  })

  it("sin proveedor (quien no revisa) o sin `selectable` no hay casillas", () => {
    render(<RecordsTable rows={ROWS} sort="fecha" dir="desc" sortHref={() => "/x"} listQuery="" />)
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0)
    cleanup()
    renderList(ROWS, false)
    expect(screen.queryAllByRole("checkbox", { name: /^Elegir el registro/ })).toHaveLength(0)
  })
})
