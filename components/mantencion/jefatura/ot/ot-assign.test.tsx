// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { otRow } from "./__tests__/ot-fixtures"

/**
 * Asignar desde «Por asignar» sin abrir cada ficha (crítica 2026-12-01, P1): «Asignar» en la fila con el mismo diálogo y
 * la misma acción que la ficha; casillas y «Asignar a…» en lote; el diálogo pone primero a la gente de la faena del
 * equipo y dice la carga de cada uno.
 */

const refresh = vi.fn()
const toastSuccess = vi.fn()
const assignWorkOrderAction = vi.fn()
const assignWorkOrdersAction = vi.fn()

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => ({ assignWorkOrderAction: (...args: unknown[]) => assignWorkOrderAction(...args) }))
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ assignWorkOrdersAction: (...args: unknown[]) => assignWorkOrdersAction(...args) }))
vi.mock("@/lib/toast", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

const { OtTable } = await import("./ot-table")
const { OtAssignBulkBar, OtAssignProvider, batchOutcome, foliosText } = await import("./ot-assign")
const { AssignDialog, initialMechanicId } = await import("./ot-action-dialogs/assign-dialog")
const { groupMechanicsByWorksite, mechanicLoadText } = await import("./ot-action-dialogs/mechanic-picker")
const { workOrderKindText } = await import("./ot-labels")

const MECHANICS = [
  { id: "u-ana", name: "Ana Soto", worksiteNames: ["Santa Fe"], worksiteIds: ["ws-sf"], openWorkOrders: 0 },
  { id: "u-luis", name: "Luis Campos", worksiteNames: ["Biodiversa"], worksiteIds: ["ws-1"], openWorkOrders: 3 },
  { id: "u-pedro", name: "Pedro Roa", worksiteNames: ["Biodiversa", "Cholguan"], worksiteIds: ["ws-1", "ws-cho"], openWorkOrders: 1 },
]

const pending = (id: string, folio: string, overrides: Parameters<typeof otRow>[0] = {}) => otRow({
  id, folio, status: "solicitada", assignedToUserId: null, assignedToName: null, workshopEntryAt: null, estimatedDeliveryDate: null, daysInWorkshop: null,
  version: 2, problem: "Ruido en la transmisión", ...overrides,
})

function renderList(rows = [pending("ot-1", "OT-BIO-0001"), pending("ot-2", "OT-BIO-0002"), pending("ot-3", "OT-CHO-0003", { equipmentWorksiteId: "ws-cho", equipmentWorksiteName: "Cholguan", worksiteId: "ws-cho", worksiteName: "Cholguan" })], blocked: string[] = []) {
  const assignRows = rows.map((row) => ({
    id: row.id, folio: row.folio, version: row.version ?? 1, worksiteId: row.equipmentWorksiteId, worksiteName: row.equipmentWorksiteName, canAssign: !blocked.includes(row.id),
  }))
  const assignable = new Set(assignRows.filter((row) => row.canAssign).map((row) => row.id))
  return render(
    <OtAssignProvider rows={assignRows} mechanics={MECHANICS}>
      <OtTable tab="solicitada" rows={rows} assignable={assignable} />
      <OtAssignBulkBar />
    </OtAssignProvider>,
  )
}

const desk = () => within(screen.getByRole("region", { name: "Órdenes de trabajo" }))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("«Asignar» en la fila", () => {
  it("abre el diálogo de la ficha sin salir de la lista: primero la gente de la faena, con su carga; envía la versión de la fila", async () => {
    assignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 3, status: "asignada" } })
    renderList()
    expect(desk().getAllByRole("columnheader").map((th) => th.textContent?.trim())).toEqual(["Elegir todas las órdenes de esta página", "Folio", "Equipo", "Problema", "Pedida", "Solicitante", "Acciones"])
    fireEvent.click(desk().getByRole("button", { name: "Asignar OT-BIO-0001" }))
    const dialog = within(await screen.findByRole("dialog", { name: "Asignar OT-BIO-0001" }))
    const near = within(dialog.getByRole("group", { name: "De Biodiversa" }))
    expect(near.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual(["Luis Campos3 OT abiertas", "Pedro Roa1 OT abierta"])
    const rest = within(dialog.getByRole("group", { name: "Otras faenas" }))
    expect(rest.getByRole("radio", { name: /Ana Soto.*Santa Fe.*Sin OT abiertas/ })).toBeTruthy()
    fireEvent.click(dialog.getByRole("radio", { name: /Pedro Roa/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar" }))
    await waitFor(() => expect(assignWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 2, assignedToUserId: "u-pedro" }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("OT-BIO-0001 asignada a Pedro Roa"))
    expect(refresh).toHaveBeenCalled()
  })

  it("un error del servidor queda dentro del diálogo, que sigue abierto", async () => {
    assignWorkOrderAction.mockResolvedValue({ ok: false, message: "El equipo de esta OT es de otra faena: no es de tu alcance." })
    renderList()
    fireEvent.click(desk().getByRole("button", { name: "Asignar OT-BIO-0002" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("radio", { name: /Luis Campos/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar" }))
    expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "El equipo de esta OT es de otra faena: no es de tu alcance.")
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("la fila que quien mira no puede asignar no tiene casilla ni botón; la tarjeta del móvil lleva «Asignar» de 44 px", () => {
    renderList(undefined, ["ot-2"])
    expect(desk().queryByRole("button", { name: "Asignar OT-BIO-0002" })).toBeNull()
    expect(desk().queryByRole("checkbox", { name: "Elegir la OT OT-BIO-0002" })).toBeNull()
    const cardButton = within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" })).getByRole("button", { name: "Asignar OT-BIO-0001" })
    expect(cardButton.className).toContain("min-h-11")
  })
})

/**
 * D26 (2026-12-14): la OT que el mecánico pidió desde la app sigue «por asignar» y la asigna la jefatura, pero su diálogo de
 * «Asignar» trae elegido a quien la pidió, rotulado, para confirmarlo con un toque.
 */
describe("«Asignar» con quien pidió la OT ya elegido (D26)", () => {
  function renderSuggested(suggestedMechanicId: string | null) {
    const row = pending("ot-1", "OT-BIO-0001")
    const assignRows = [{ id: row.id, folio: row.folio, version: row.version ?? 1, worksiteId: row.equipmentWorksiteId, worksiteName: row.equipmentWorksiteName, canAssign: true, suggestedMechanicId }]
    return render(
      <OtAssignProvider rows={assignRows} mechanics={MECHANICS}>
        <OtTable tab="solicitada" rows={[row]} assignable={new Set(["ot-1"])} />
        <OtAssignBulkBar />
      </OtAssignProvider>,
    )
  }

  it("el diálogo abre con el solicitante elegido y rotulado, y un toque en «Asignar» lo asigna a él", async () => {
    assignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 3, status: "asignada" } })
    renderSuggested("u-luis")
    fireEvent.click(desk().getByRole("button", { name: "Asignar OT-BIO-0001" }))
    const dialog = within(await screen.findByRole("dialog", { name: "Asignar OT-BIO-0001" }))
    expect((dialog.getByRole("radio", { name: /Luis Campos/ }) as HTMLInputElement).checked).toBe(true)
    expect(dialog.getByRole("radio", { name: /Luis Campos\s*\(pidió la OT desde la app\)/ })).toBeTruthy()
    // Nadie más viene elegido ni rotulado.
    expect(dialog.getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(1)
    expect(dialog.getAllByText(/pidió la OT desde la app/)).toHaveLength(1)
    const assign = dialog.getByRole("button", { name: "Asignar" }) as HTMLButtonElement
    expect(assign.disabled).toBe(false)
    fireEvent.click(assign)
    await waitFor(() => expect(assignWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 2, assignedToUserId: "u-luis" }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("OT-BIO-0001 asignada a Luis Campos"))
  })

  it("la jefatura puede elegir a otro: lo que se envía es lo último que eligió", async () => {
    assignWorkOrderAction.mockResolvedValue({ ok: true, data: { version: 3, status: "asignada" } })
    renderSuggested("u-luis")
    fireEvent.click(desk().getByRole("button", { name: "Asignar OT-BIO-0001" }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("radio", { name: /Pedro Roa/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar" }))
    await waitFor(() => expect(assignWorkOrderAction).toHaveBeenCalledWith({ workOrderId: "ot-1", expectedVersion: 2, assignedToUserId: "u-pedro" }))
  })

  it("sin sugerido, o con un sugerido que ya no puede ejecutar órdenes (no está en la lista), no viene nadie elegido y «Asignar» espera", async () => {
    for (const suggested of [null, "u-ya-no-ejecuta"]) {
      const view = renderSuggested(suggested)
      fireEvent.click(desk().getByRole("button", { name: "Asignar OT-BIO-0001" }))
      const dialog = within(await screen.findByRole("dialog"))
      expect(dialog.getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(0)
      expect(dialog.queryByText(/pidió la OT desde la app/)).toBeNull()
      expect((dialog.getByRole("button", { name: "Asignar" }) as HTMLButtonElement).disabled).toBe(true)
      view.unmount()
    }
    expect(assignWorkOrderAction).not.toHaveBeenCalled()
  })

  it("al reasignar no se sugiere a nadie: ya hubo una decisión; y «Asignar a…» en lote tampoco preselecciona", async () => {
    render(
      <AssignDialog open onOpenChange={() => {}} base={{ workOrderId: "ot-1", expectedVersion: 2 }} folio="OT-BIO-0001" mechanics={MECHANICS} currentUserId="u-pedro" suggestedMechanicId="u-luis" worksite={{ id: "ws-1", name: "Biodiversa" }} />,
    )
    const dialog = within(await screen.findByRole("dialog", { name: "Reasignar OT-BIO-0001" }))
    expect(dialog.getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(0)
    expect(dialog.queryByText(/pidió la OT desde la app/)).toBeNull()
    cleanup()

    renderSuggested("u-luis")
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir la OT OT-BIO-0001" }))
    fireEvent.click(within(screen.getByRole("region", { name: "Acciones sobre las órdenes elegidas" })).getByRole("button", { name: /Asignar a/ }))
    const batch = within(await screen.findByRole("dialog", { name: "Asignar 1 orden" }))
    expect(batch.getAllByRole("radio").filter((radio) => (radio as HTMLInputElement).checked)).toHaveLength(0)
    expect(batch.queryByText(/pidió la OT desde la app/)).toBeNull()
  })

  it("initialMechanicId: sólo con la OT sin asignar y el sugerido entre los asignables", () => {
    expect(initialMechanicId("u-luis", null, MECHANICS)).toBe("u-luis")
    expect(initialMechanicId("u-luis", "u-pedro", MECHANICS)).toBe("")
    expect(initialMechanicId("u-otro", null, MECHANICS)).toBe("")
    expect(initialMechanicId(null, null, MECHANICS)).toBe("")
    expect(initialMechanicId(undefined, null, MECHANICS)).toBe("")
  })
})

describe("«Asignar a…» en lote", () => {
  it("elegir dos muestra la barra; el diálogo agrupa por las faenas involucradas y envía cada OT con su versión", async () => {
    assignWorkOrdersAction.mockResolvedValue({ ok: true, message: "2 órdenes asignadas.", data: { assigned: [{ workOrderId: "ot-1", version: 3 }, { workOrderId: "ot-3", version: 3 }], failed: [] } })
    renderList()
    expect(screen.queryByRole("region", { name: "Acciones sobre las órdenes elegidas" })).toBeNull()
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir la OT OT-BIO-0001" }))
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir la OT OT-CHO-0003" }))
    const bar = within(screen.getByRole("region", { name: "Acciones sobre las órdenes elegidas" }))
    expect(bar.getByText("órdenes elegidas", { exact: false })).toBeTruthy()
    fireEvent.click(bar.getByRole("button", { name: /Asignar a/ }))
    const dialog = within(await screen.findByRole("dialog", { name: "Asignar 2 órdenes" }))
    expect(dialog.getByText(/OT-BIO-0001 y OT-CHO-0003/)).toBeTruthy()
    expect(dialog.getByRole("group", { name: "De Biodiversa y Cholguan" })).toBeTruthy()
    fireEvent.click(dialog.getByRole("radio", { name: /Pedro Roa/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar 2 órdenes" }))
    await waitFor(() => expect(assignWorkOrdersAction).toHaveBeenCalledWith({
      assignedToUserId: "u-pedro",
      workOrders: [{ workOrderId: "ot-1", expectedVersion: 2 }, { workOrderId: "ot-3", expectedVersion: 2 }],
    }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("2 órdenes asignadas a Pedro Roa."))
    expect(refresh).toHaveBeenCalled()
  })

  it("fallo parcial: la barra dice cuántas quedaron y cuáles no, con su motivo; la que falló sigue elegida", async () => {
    assignWorkOrdersAction.mockResolvedValue({
      ok: true,
      message: "Se asignaron 1 de 2 órdenes.",
      data: { assigned: [{ workOrderId: "ot-1", version: 3 }], failed: [{ workOrderId: "ot-2", message: "La OT cambió en otra sesión. Recarga e inténtalo de nuevo." }] },
    })
    renderList()
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir todas las órdenes de esta página" }))
    // Elegir todas: las tres de la página.
    expect(desk().getAllByRole("checkbox", { checked: true })).toHaveLength(4)
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir la OT OT-CHO-0003" }))
    fireEvent.click(within(screen.getByRole("region", { name: "Acciones sobre las órdenes elegidas" })).getByRole("button", { name: /Asignar a/ }))
    const dialog = within(await screen.findByRole("dialog"))
    fireEvent.click(dialog.getByRole("radio", { name: /Luis Campos/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar 2 órdenes" }))
    const failures = await screen.findByRole("list", { name: "Órdenes que no se asignaron" })
    expect(failures.textContent).toBe("OT-BIO-0002: La OT cambió en otra sesión. Recarga e inténtalo de nuevo.")
    expect(screen.getByText("Se asignaron 1 de 2 órdenes a Luis Campos. Ésta sigue por asignar:")).toBeTruthy()
    expect(toastSuccess).not.toHaveBeenCalled()
    await act(async () => {})
    expect((desk().getByRole("checkbox", { name: "Elegir la OT OT-BIO-0002" }) as HTMLInputElement).checked).toBe(true)
    expect((desk().getByRole("checkbox", { name: "Elegir la OT OT-BIO-0001" }) as HTMLInputElement).checked).toBe(false)
  })

  it("si no quedó ninguna, cada una con su motivo se queda dentro del diálogo", async () => {
    assignWorkOrdersAction.mockResolvedValue({
      ok: false,
      message: "No se asignó ninguna orden.",
      data: { assigned: [], failed: [{ workOrderId: "ot-1", message: "La OT está «Asignada»: ya no admite esta acción." }] },
    })
    renderList()
    fireEvent.click(desk().getByRole("checkbox", { name: "Elegir la OT OT-BIO-0001" }))
    fireEvent.click(within(screen.getByRole("region", { name: "Acciones sobre las órdenes elegidas" })).getByRole("button", { name: /Asignar a/ }))
    const dialog = within(await screen.findByRole("dialog", { name: "Asignar 1 orden" }))
    fireEvent.click(dialog.getByRole("radio", { name: /Luis Campos/ }))
    fireEvent.click(dialog.getByRole("button", { name: "Asignar 1 orden" }))
    expect((await dialog.findByRole("alert")).textContent).toContain("OT-BIO-0001: La OT está «Asignada»: ya no admite esta acción.")
  })
})

describe("textos", () => {
  it("carga, agrupación por faena, folios y resultado", () => {
    expect([mechanicLoadText(0), mechanicLoadText(1), mechanicLoadText(4), mechanicLoadText(undefined)]).toEqual(["Sin OT abiertas", "1 OT abierta", "4 OT abiertas", null])
    const grouped = groupMechanicsByWorksite(MECHANICS, ["ws-cho"])
    expect(grouped.near.map((mechanic) => mechanic.id)).toEqual(["u-pedro"])
    expect(grouped.rest.map((mechanic) => mechanic.id)).toEqual(["u-ana", "u-luis"])
    expect(foliosText(["A"])).toBe("A")
    expect(foliosText(["A", "B", "C"])).toBe("A, B y C")
    expect(foliosText(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D y 2 más")
    const outcome = batchOutcome([{ id: "1", folio: "OT-1" }, { id: "2", folio: "OT-2" }], { assigned: [], failed: [{ workOrderId: "1", message: "x" }, { workOrderId: "2", message: "y" }] }, "Luis")
    expect(outcome).toEqual({ done: false, headline: "No se asignó ninguna de las 2 órdenes.", failed: [{ folio: "OT-1", message: "x" }, { folio: "OT-2", message: "y" }] })
  })

  it("tipo en una sola línea: la casilla; y el tipo de acción sólo si dice algo más", () => {
    expect(workOrderKindText({ repair: true, maintenance: false, actionType: null })).toBe("Reparación")
    expect(workOrderKindText({ repair: true, maintenance: false, actionType: "correctiva" })).toBe("Reparación")
    expect(workOrderKindText({ repair: false, maintenance: true, actionType: "preventiva" })).toBe("Mantención")
    expect(workOrderKindText({ repair: true, maintenance: true, actionType: "correctiva" })).toBe("Reparación y mantención · Correctiva")
    expect(workOrderKindText({ repair: false, maintenance: true, actionType: "predictiva" })).toBe("Mantención · Predictiva")
  })
})
