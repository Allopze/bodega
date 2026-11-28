import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGuardPermission = vi.fn()
const mockCan = vi.fn()
const mockRevalidatePath = vi.fn()
const mockRecordAudit = vi.fn(async (..._args: unknown[]) => undefined)
const mockRecordStatusChange = vi.fn(async (..._args: unknown[]) => undefined)
const mockFindBatch = vi.fn()
const mockUpdateReturning = vi.fn()
const mockDeleteReturning = vi.fn()
const mockSelectSubmissions = vi.fn()
const mockForUpdate = vi.fn(() => mockSelectSubmissions())
const mockRecomputeVehicleSeries = vi.fn(async (..._args: unknown[]) => undefined)
// Lecturas planas previas al borrado (decisiones de revisión, evidencias, movimientos de sello), en orden de llamada.
const mockPlainSelect = vi.fn(async () => [] as unknown[])
const mockRemoveFile = vi.fn(async (..._args: unknown[]) => undefined)

const tx = {
  update: vi.fn(() => ({
    set: vi.fn(() => ({
      where: vi.fn(() => ({ returning: mockUpdateReturning })),
    })),
  })),
  // Usado dos veces: borrar los movimientos de sello de las cargas del lote
  // (sin .returning(), FK sin CASCADE — ver actions.ts) y borrar las cargas.
  // `where()` devuelve el mismo objeto siempre: el primer delete lo await
  // directo (sin llamar `.returning`, no-op inofensivo sobre un objeto plano),
  // el segundo sí invoca `.returning()`.
  delete: vi.fn(() => ({
    where: vi.fn(() => ({ returning: mockDeleteReturning })),
  })),
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: vi.fn(() => ({
        then: (resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) => mockPlainSelect().then(resolve, reject),
        for: mockForUpdate,
        // `reevaluateSealChainOfNextLoad` busca la carga siguiente y no hay
        // ninguna en este escenario: el limit devuelve vacío y la reversa sigue.
        orderBy: vi.fn(() => ({ limit: vi.fn().mockResolvedValue([]) })),
      })),
    })),
  })),
  insert: vi.fn(),
  query: { fuelTaeImportBatches: { findFirst: (...args: unknown[]) => mockFindBatch(...args) } },
}

vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args) }))
vi.mock("@/lib/auth/can", () => ({
  guardPermission: (...args: unknown[]) => mockGuardPermission(...args),
  can: (...args: unknown[]) => mockCan(...args),
}))
vi.mock("@/db", () => ({ db: { transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) } }))
vi.mock("@/lib/audit", () => ({
  recordAudit: (...args: unknown[]) => mockRecordAudit(...args),
  recordStatusChange: (...args: unknown[]) => mockRecordStatusChange(...args),
}))
vi.mock("@/lib/storage/helpers", () => ({ removeFile: (...args: unknown[]) => mockRemoveFile(...args) }))
vi.mock("@/lib/combustibles/control/projection", () => ({ recomputeVehicleSeries: (...args: unknown[]) => mockRecomputeVehicleSeries(...args) }))
vi.mock("@/lib/services/fuel-tae", () => ({ generateTaeImportDryRunReport: vi.fn(), generateTaeImportPreview: vi.fn() }))
vi.mock("@/lib/combustibles/tae-import-service", () => ({ importTaeLegacyWorkbook: vi.fn(), reprocessTaeImportRejectedRows: vi.fn() }))

import { revertTaeImportBatchAction } from "./actions"

const session = { user: { id: "user-1", email: "admin@example.com", permissions: ["combustibles:tae_import", "combustibles:revert"], roles: [], worksiteIds: [], isGlobal: true } }

beforeEach(() => {
  vi.clearAllMocks()
  mockGuardPermission.mockResolvedValue({ session, error: null })
  mockCan.mockReturnValue(true)
  mockUpdateReturning.mockResolvedValue([{ id: "batch-1", status: "reverted" }])
  mockDeleteReturning.mockResolvedValue([{ id: "submission-1" }, { id: "submission-2" }])
  mockSelectSubmissions.mockResolvedValue([
    { id: "submission-1", worksiteId: "worksite-1", vehicleId: "vehicle-1" },
    { id: "submission-2", worksiteId: "worksite-2", vehicleId: "vehicle-1" },
  ])
})

describe("revertTaeImportBatchAction", () => {
  it("requires the generic lot-reversal permission in addition to TAE import", async () => {
    mockCan.mockReturnValue(false)

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/permiso/i)
    expect(tx.update).not.toHaveBeenCalled()
  })

  it("reverts the batch, removes its submissions and audits both records atomically", async () => {
    const result = await revertTaeImportBatchAction("batch-1")

    expect(result).toMatchObject({ ok: true, data: { removed: 2 } })
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "delete",
      entityType: "fuel_tae_import_batch",
      entityId: "batch-1",
      oldState: expect.objectContaining({ status: "imported", submissions: 2 }),
      newState: expect.objectContaining({ status: "reverted", submissions: 0 }),
    }), tx)
    expect(mockRecordStatusChange).toHaveBeenCalledWith(expect.objectContaining({
      fromStatus: "imported",
      toStatus: "reverted",
    }), tx)
    // Una sola invalidación de todo `/combustibles` (Archivos importados, Cargas, Cuadratura…), no rutas sueltas.
    expect(mockRevalidatePath).toHaveBeenCalledWith("/combustibles", "layout")
    expect(mockRevalidatePath).not.toHaveBeenCalledWith(expect.stringContaining("/tae/importar"))
    // Los movimientos de sello ya no se borran: se archivan (2.6/4.9) para que
    // el historial sobreviva a la reversa. Sólo se eliminan las cargas del lote.
    expect(tx.select).toHaveBeenCalled()
    expect(mockForUpdate).toHaveBeenCalledWith("update")
    expect(tx.update).toHaveBeenCalled()
    expect(tx.delete).toHaveBeenCalledTimes(1)
    // El rendimiento de los equipos afectados se recalcula sin las cargas revertidas.
    expect(mockRecomputeVehicleSeries).toHaveBeenCalledTimes(1)
    expect(mockRecomputeVehicleSeries).toHaveBeenCalledWith(tx, "vehicle-1")
  })

  it("audita qué decisiones de revisión se borran con el lote y borra las fotos sólo después del commit", async () => {
    mockPlainSelect
      .mockResolvedValueOnce([
        { loadId: "load-1", submissionId: "submission-1", reviewStatus: "approved" },
        { loadId: "load-2", submissionId: "submission-2", reviewStatus: "rejected" },
      ])
      .mockResolvedValueOnce([{ filePath: "storage/fuel-tae/a.jpg" }, { filePath: "storage/fuel-tae/b.jpg" }])
      // b.jpg lo cita un movimiento de sello archivado: su historial lo conserva.
      .mockResolvedValueOnce([{ filePath: "storage/fuel-tae/b.jpg" }])
    mockRecordAudit.mockImplementationOnce(async () => {
      // Dentro de la transacción todavía no se ha tocado el disco.
      expect(mockRemoveFile).not.toHaveBeenCalled()
    })

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "fuel_tae_import_batch",
      newState: expect.objectContaining({
        reviewDecisionsDeleted: 2,
        reviewDecisions: [
          { loadId: "load-1", submissionId: "submission-1", reviewStatus: "approved" },
          { loadId: "load-2", submissionId: "submission-2", reviewStatus: "rejected" },
        ],
      }),
    }), tx)
    expect(mockRemoveFile).toHaveBeenCalledTimes(1)
    expect(mockRemoveFile).toHaveBeenCalledWith(expect.stringMatching(/fuel-tae[\\/]a\.jpg$/))
  })

  it("no borra fotos del disco si la reversa falla", async () => {
    mockPlainSelect.mockResolvedValueOnce([]).mockResolvedValueOnce([{ filePath: "storage/fuel-tae/a.jpg" }]).mockResolvedValueOnce([])
    mockRecordStatusChange.mockRejectedValueOnce(new Error("boom"))

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result.ok).toBe(false)
    expect(mockRemoveFile).not.toHaveBeenCalled()
  })

  it("skips the seal-movements cleanup when the batch has no submissions", async () => {
    mockSelectSubmissions.mockResolvedValue([])
    mockDeleteReturning.mockResolvedValue([])

    await revertTaeImportBatchAction("batch-1")

    // Un solo delete (las cargas) — no hay ids para borrar movimientos de sello.
    expect(tx.delete).toHaveBeenCalledTimes(1)
  })

  it("does not repeat a reversal when the conditional state update changes no row", async () => {
    mockUpdateReturning.mockResolvedValue([])
    mockFindBatch.mockResolvedValue({ status: "reverted" })

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/ya fue revertido/i)
    expect(mockDeleteReturning).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("permite a un rol scoped revertir sólo cuando cubre todas las faenas del lote", async () => {
    mockGuardPermission.mockResolvedValue({
      session: { ...session, user: { ...session.user, isGlobal: false, worksiteIds: ["worksite-1", "worksite-2"] } },
      error: null,
    })

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result.ok).toBe(true)
    expect(mockRecordAudit).toHaveBeenCalled()
  })

  it("rechaza antes de borrar derivados un lote que contiene una faena fuera del alcance", async () => {
    mockGuardPermission.mockResolvedValue({
      session: { ...session, user: { ...session.user, isGlobal: false, worksiteIds: ["worksite-1"] } },
      error: null,
    })

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result).toMatchObject({ ok: false })
    expect(result.message).toMatch(/fuera de alcance/i)
    expect(tx.delete).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
    expect(mockRecordStatusChange).not.toHaveBeenCalled()
  })

  it("un rol scoped no puede apropiarse de un lote sin cargas que demuestren su alcance", async () => {
    mockGuardPermission.mockResolvedValue({
      session: { ...session, user: { ...session.user, isGlobal: false, worksiteIds: ["worksite-1"] } },
      error: null,
    })
    mockSelectSubmissions.mockResolvedValue([])

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result).toMatchObject({ ok: false })
    expect(tx.delete).not.toHaveBeenCalled()
  })

  it("un rol sin faenas no puede revertir ningún lote", async () => {
    mockGuardPermission.mockResolvedValue({
      session: { ...session, user: { ...session.user, isGlobal: false, worksiteIds: [] } },
      error: null,
    })

    const result = await revertTaeImportBatchAction("batch-1")

    expect(result).toMatchObject({ ok: false })
    expect(tx.delete).not.toHaveBeenCalled()
  })

  it("no revela a un rol scoped si un lote ajeno existe o ya fue revertido", async () => {
    mockGuardPermission.mockResolvedValue({
      session: { ...session, user: { ...session.user, isGlobal: false, worksiteIds: ["worksite-1"] } },
      error: null,
    })
    mockUpdateReturning.mockResolvedValue([])
    mockFindBatch.mockResolvedValue({ status: "reverted" })

    const result = await revertTaeImportBatchAction("foreign-batch")

    expect(result).toMatchObject({ ok: false, message: "Lote no encontrado o fuera de alcance" })
    expect(mockFindBatch).not.toHaveBeenCalled()
  })
})
