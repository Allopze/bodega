import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * El Excel de la lista comparte filtros con la URL. `exportFiltersSchema` descarta en silencio lo que
 * no declara: sin `partsPending` el botón exportaba TODAS las OT aunque la lista mostrara sólo las que
 * esperan repuesto.
 */

const guard = vi.hoisted(() => vi.fn())
const exportGuard = vi.hoisted(() => vi.fn())
const exportWorkOrders = vi.hoisted(() => vi.fn())

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({ guardAnyPermission: guard, guardPermission: exportGuard }))
vi.mock("@/lib/services/mantencion/work-orders/export", () => ({ exportWorkOrders }))
vi.mock("@/lib/services/mantencion/work-orders/create", () => ({ createWorkOrder: vi.fn() }))
const assignWorkOrders = vi.hoisted(() => vi.fn())
const revalidateQueue = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/mantencion/work-orders/transitions", () => ({ assignWorkOrders }))
vi.mock("@/lib/services/mantencion/work-orders/action-support", () => ({
  actorFromSession: (session: { user: { id: string } }) => ({ userId: session.user.id }),
  workOrderVehicleId: async (id: string) => `veh-${id}`,
}))
vi.mock("@/lib/services/mantencion/queue-revalidation", () => ({ revalidateQueueOfWorkOrder: revalidateQueue }))
vi.mock("@/lib/routing/revalidate-vehicle-ficha", () => ({ revalidateVehicleFicha: vi.fn() }))

const { exportWorkOrdersAction, assignWorkOrdersAction } = await import("./actions")

const SESSION = { user: { id: "u-jefe" } }

describe("exportWorkOrdersAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
    exportGuard.mockResolvedValue({ session: SESSION, error: null })
    exportWorkOrders.mockResolvedValue({ ok: true, data: { base64: "", filename: "ordenes.xlsx", truncated: false, rowLimit: 5000 } })
  })

  it("OT-12: exportar exige `mant:export`, además de ver OT: sin él no sale ni una fila", async () => {
    exportGuard.mockResolvedValue({ session: null, error: { ok: false, message: "Tu cuenta no puede exportar." } })
    expect(await exportWorkOrdersAction({ tab: "abiertas" })).toEqual({ ok: false, message: "Tu cuenta no puede exportar." })
    expect(exportGuard).toHaveBeenCalledWith("mant:export", "/mantencion/ot")
    expect(exportWorkOrders).not.toHaveBeenCalled()
  })

  it("pasa el filtro de repuestos pendientes al servicio de exportación", async () => {
    await exportWorkOrdersAction({ tab: "abiertas", partsPending: true })
    expect(exportWorkOrders).toHaveBeenCalledWith({ session: SESSION, filters: { tab: "abiertas", partsPending: true } })
  })

  it("sin el filtro exporta como siempre", async () => {
    await exportWorkOrdersAction({ tab: "abiertas" })
    expect(exportWorkOrders).toHaveBeenCalledWith({ session: SESSION, filters: { tab: "abiertas" } })
  })

  it("rechaza un valor que no es booleano en vez de ignorarlo", async () => {
    const result = await exportWorkOrdersAction({ tab: "abiertas", partsPending: "pendientes" as unknown as boolean })
    expect(result).toEqual({ ok: false, message: "Los filtros de la exportación no son válidos." })
    expect(exportWorkOrders).not.toHaveBeenCalled()
  })

  it("no exporta sin permiso", async () => {
    guard.mockResolvedValue({ error: { ok: false, message: "Sin permiso" } })
    expect(await exportWorkOrdersAction({ tab: "abiertas" })).toEqual({ ok: false, message: "Sin permiso" })
    expect(exportWorkOrders).not.toHaveBeenCalled()
  })

  it("rechaza una fecha que no existe (2026-02-31) en vez de dejar que reviente el SQL del Excel", async () => {
    const result = await exportWorkOrdersAction({ tab: "abiertas", from: "2026-02-31" })
    expect(result).toMatchObject({ ok: false })
    expect(exportWorkOrders).not.toHaveBeenCalled()
  })

  it("acepta un rango de fechas reales", async () => {
    await exportWorkOrdersAction({ tab: "abiertas", from: "2026-02-01", to: "2026-02-28" })
    expect(exportWorkOrders).toHaveBeenCalledWith({ session: SESSION, filters: { tab: "abiertas", from: "2026-02-01", to: "2026-02-28" } })
  })
})

/**
 * «Asignar a…» en lote (crítica 2026-12-01, P1). El permiso grueso es el de la ficha (`mant:ot:manage`); el servicio
 * vuelve a comprobar permiso, alcance y versión OT por OT (lo prueba `mantencion-work-orders-asignacion-lote-pglite`).
 */
describe("assignWorkOrdersAction", () => {
  const input = { assignedToUserId: "u-mec", workOrders: [{ workOrderId: "ot-1", expectedVersion: 2 }, { workOrderId: "ot-2", expectedVersion: 5 }] }

  beforeEach(() => {
    vi.clearAllMocks()
    exportGuard.mockResolvedValue({ session: SESSION, error: null })
  })

  it("sin `mant:ot:manage` no se intenta ninguna", async () => {
    exportGuard.mockResolvedValue({ session: null, error: { ok: false, message: "No tienes permiso." } })
    expect(await assignWorkOrdersAction(input)).toEqual({ ok: false, message: "No tienes permiso." })
    expect(exportGuard).toHaveBeenCalledWith("mant:ot:manage", "/mantencion/ot")
    expect(assignWorkOrders).not.toHaveBeenCalled()
  })

  it("rechaza un lote vacío, uno de más de 50 y uno con una OT repetida", async () => {
    expect(await assignWorkOrdersAction({ ...input, workOrders: [] })).toMatchObject({ ok: false })
    const many = Array.from({ length: 51 }, (_, index) => ({ workOrderId: `ot-${index}`, expectedVersion: 1 }))
    expect(await assignWorkOrdersAction({ ...input, workOrders: many })).toMatchObject({ ok: false })
    expect(await assignWorkOrdersAction({ ...input, workOrders: [input.workOrders[0], input.workOrders[0]] })).toMatchObject({ ok: false })
    expect(assignWorkOrders).not.toHaveBeenCalled()
  })

  it("fallo parcial: ok con lo que quedó, dice cuántas de cuántas y refresca sólo las asignadas", async () => {
    assignWorkOrders.mockResolvedValue({ ok: true, value: { assigned: [{ workOrderId: "ot-1", version: 3 }], failed: [{ workOrderId: "ot-2", message: "La OT cambió en otra sesión." }] } })
    const result = await assignWorkOrdersAction(input)
    expect(assignWorkOrders).toHaveBeenCalledWith({ userId: "u-jefe" }, input)
    expect(result).toEqual({
      ok: true,
      message: "Se asignaron 1 de 2 órdenes.",
      data: { assigned: [{ workOrderId: "ot-1", version: 3 }], failed: [{ workOrderId: "ot-2", message: "La OT cambió en otra sesión." }] },
    })
    expect(revalidateQueue).toHaveBeenCalledTimes(1)
    expect(revalidateQueue).toHaveBeenCalledWith("ot-1")
  })

  it("si ninguna quedó, no es éxito: el motivo común es el mensaje y no se refresca nada", async () => {
    assignWorkOrders.mockResolvedValue({ ok: true, value: { assigned: [], failed: [{ workOrderId: "ot-1", message: "Fuera de tu alcance." }, { workOrderId: "ot-2", message: "Fuera de tu alcance." }] } })
    expect(await assignWorkOrdersAction(input)).toMatchObject({ ok: false, message: "Fuera de tu alcance." })
    expect(revalidateQueue).not.toHaveBeenCalled()
  })

  it("un mecánico no elegible rechaza el lote entero con el error en su campo", async () => {
    assignWorkOrders.mockResolvedValue({ ok: false, message: "Ese mecánico no existe.", field: "assignedToUserId", code: "invalid" })
    expect(await assignWorkOrdersAction(input)).toEqual({ ok: false, message: "Ese mecánico no existe.", fieldErrors: { assignedToUserId: ["Ese mecánico no existe."] } })
  })
})
