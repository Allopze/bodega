/**
 * Puntos de carga TAE (revisión UI/UX 2026-12-08): activar/desactivar valida su
 * entrada con zod y renombrar audita dentro de la misma transacción que el
 * cambio.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guardPermission: vi.fn(),
  findPoint: vi.fn(),
  transaction: vi.fn(),
  outsideUpdate: vi.fn(),
  recordAudit: vi.fn(async (..._args: unknown[]) => undefined),
}))

const session = { user: { id: "admin-tae", email: "tae@example.test", permissions: ["combustibles:tae_manage_config"], isGlobal: true, worksiteIds: [] } }

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: (...args: unknown[]) => mocks.guardPermission(...args),
  requirePermission: vi.fn(),
  can: () => true,
}))
vi.mock("@/lib/auth/scope", () => ({ canAccessWorksite: () => true, worksiteScopeSql: () => undefined }))
vi.mock("@/db", () => ({
  db: {
    query: { fuelTaeLoadingPoints: { findFirst: (...args: unknown[]) => mocks.findPoint(...args) } },
    transaction: (...args: unknown[]) => mocks.transaction(...args),
    update: (...args: unknown[]) => mocks.outsideUpdate(...args),
  },
}))
vi.mock("@/lib/audit", () => ({ recordAudit: (...args: unknown[]) => mocks.recordAudit(...args), recordStatusChange: vi.fn() }))
vi.mock("@/lib/services/fuel-tae", () => ({ createTaePublicLink: vi.fn(), revokeTaePublicLink: vi.fn(), reviewTaeSubmission: vi.fn() }))
vi.mock("@/lib/combustibles/control/projection", () => ({ projectTaeSubmissions: vi.fn() }))

const { renameTaeLoadingPointAction, setTaeLoadingPointActiveAction } = await import("./actions")

const point = { id: "p1", worksiteId: "w1", name: "Surtidor principa", isActive: true }

/** Un `tx` que registra cada escritura; `returning` devuelve los QR revocados. */
function fakeTx() {
  const writes: Array<{ table: unknown; values: unknown }> = []
  const tx = {
    writes,
    update: (table: unknown) => ({
      set: (values: unknown) => {
        writes.push({ table, values })
        const where = () => Object.assign(Promise.resolve(undefined), { returning: async () => [{ id: "l1" }, { id: "l2" }] })
        return { where }
      },
    }),
  }
  mocks.transaction.mockImplementation(async (callback: (t: typeof tx) => unknown) => callback(tx))
  return tx
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.guardPermission.mockResolvedValue({ session, error: null })
  mocks.findPoint.mockResolvedValue(point)
})

describe("activar y desactivar un punto de carga", () => {
  it.each([
    ["isActive no booleano", { id: "p1", isActive: "false", reason: "Se desmontó el surtidor" }],
    ["sin id", { id: "  ", isActive: false, reason: "Se desmontó el surtidor" }],
    ["desactivar sin motivo", { id: "p1", isActive: false, reason: "" }],
    ["desactivar con motivo corto", { id: "p1", isActive: false, reason: "no va" }],
    ["motivo sobre el tope", { id: "p1", isActive: false, reason: "x".repeat(1001) }],
  ])("rechaza %s sin tocar la base", async (_case, input) => {
    const result = await setTaeLoadingPointActiveAction(input as never)
    expect(result).toMatchObject({ ok: false })
    expect(mocks.findPoint).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("desactivar con motivo revoca los QR y audita el motivo dentro de la transacción", async () => {
    const tx = fakeTx()
    const result = await setTaeLoadingPointActiveAction({ id: "p1", isActive: false, reason: "  Se desmontó el surtidor  " })

    expect(result).toEqual({ ok: true, message: "Punto de carga desactivado. Se revocaron 2 enlaces QR." })
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "fuel_tae_loading_point", entityId: "p1", newState: { isActive: false }, reason: "Se desmontó el surtidor" }),
      tx,
    )
  })

  it("reactivar no pide motivo: el diálogo no lo ofrece y antes fallaba siempre con «Indica el motivo»", async () => {
    const tx = fakeTx()
    mocks.findPoint.mockResolvedValue({ ...point, isActive: false })

    const result = await setTaeLoadingPointActiveAction({ id: "p1", isActive: true, reason: "" })

    expect(result).toEqual({ ok: true, message: "Punto de carga reactivado" })
    expect(tx.writes).toHaveLength(1)
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ newState: { isActive: true }, reason: undefined }), tx)
  })
})

describe("renombrar un punto de carga", () => {
  it("el cambio y su auditoría van en la misma transacción", async () => {
    mocks.findPoint.mockResolvedValueOnce(point).mockResolvedValueOnce(undefined)
    const tx = fakeTx()

    const result = await renameTaeLoadingPointAction({ id: "p1", name: "Surtidor principal" })

    expect(result).toEqual({ ok: true, message: "Nombre actualizado" })
    expect(mocks.outsideUpdate).not.toHaveBeenCalled()
    expect(tx.writes).toEqual([{ table: expect.anything(), values: expect.objectContaining({ name: "Surtidor principal" }) }])
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: "p1", oldState: { name: "Surtidor principa" }, newState: { name: "Surtidor principal" } }),
      tx,
    )
  })

  it("si la auditoría falla, el error vuelve como mensaje y la transacción no se confirma", async () => {
    mocks.findPoint.mockResolvedValueOnce(point).mockResolvedValueOnce(undefined)
    fakeTx()
    mocks.recordAudit.mockRejectedValueOnce(new Error("audit_log caído"))

    const result = await renameTaeLoadingPointAction({ id: "p1", name: "Surtidor principal" })

    expect(result).toMatchObject({ ok: false })
    expect(mocks.outsideUpdate).not.toHaveBeenCalled()
  })
})
