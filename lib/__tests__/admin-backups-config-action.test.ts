/**
 * Revisión UI/UX 2026-12-08 (Baja) y 2026-12-06: `updateBackupConfigAction`
 * aceptaba cualquier clave —una desconocida quedaba en la bitácora como
 * «Cambio de undefined»—, auditaba también lo que no cambió y escribía la
 * auditoría fuera de la transacción del cambio.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const tx = vi.hoisted(() => ({ marker: "tx" }))
const mockTransaction = vi.hoisted(() => vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback(tx)))
const mockGetBackupConfig = vi.hoisted(() => vi.fn())
const mockUpdateBackupConfig = vi.hoisted(() => vi.fn())
const mockRecordAudit = vi.hoisted(() => vi.fn())

const CONFIG = {
  backupHour: 3,
  retentionDays: 30,
  maxAgeHours: 36,
  manualTimeoutMinutes: 30,
  cloudreveBackupsEnabled: false,
  cloudreveBackupsPath: "backups/plataforma",
}

vi.mock("@/db", () => ({ db: { transaction: mockTransaction } }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "admin-1", email: "admin@chome.cl" } })),
}))
vi.mock("@/lib/audit", () => ({ recordAudit: mockRecordAudit }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/services/backups", () => ({
  createBackupLog: vi.fn(),
  completeBackupLog: vi.fn(),
  getBackupConfig: mockGetBackupConfig,
  updateBackupConfig: mockUpdateBackupConfig,
}))
vi.mock("@/lib/services/cloudreve/client", () => ({ probeCloudreveBackupPath: vi.fn() }))
vi.mock("@/lib/services/backup-run", () => ({
  buildOrchestratorEnv: vi.fn(),
  describeFailedStep: vi.fn(),
  readBackupStatusForRun: vi.fn(),
  successfulBackupCompletion: vi.fn(),
}))

const { updateBackupConfigAction } = await import("@/app/(app)/admin/backups/actions")

describe("updateBackupConfigAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetBackupConfig.mockResolvedValue(CONFIG)
    mockUpdateBackupConfig.mockImplementation(async (input: Partial<typeof CONFIG>) => ({ ...CONFIG, ...input }))
  })

  it.each([
    [{ nadaQueVer: 1 }],
    [{ retentionDays: 10, extra: true }],
    [{ retentionDays: "10" }],
    [{ cloudreveBackupsEnabled: "true" }],
    [null],
  ])("rechaza una entrada con claves o tipos desconocidos (%j) sin tocar la política", async (input) => {
    const result = await updateBackupConfigAction(input)

    expect(result.ok).toBe(false)
    expect(mockTransaction).not.toHaveBeenCalled()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("audita sólo la clave que cambió, dentro de la transacción del cambio", async () => {
    const result = await updateBackupConfigAction({ retentionDays: 10 })

    expect(result).toMatchObject({ ok: true, message: "Guardado: días de retención actualizado." })
    expect(mockGetBackupConfig).toHaveBeenCalledWith(tx)
    expect(mockUpdateBackupConfig).toHaveBeenCalledWith({ retentionDays: 10 }, tx)
    expect(mockRecordAudit).toHaveBeenCalledTimes(1)
    expect(mockRecordAudit).toHaveBeenCalledWith({
      userId: "admin-1",
      userEmail: "admin@chome.cl",
      action: "update",
      entityType: "backup_settings",
      entityId: "default",
      oldState: { retentionDays: 30 },
      newState: { retentionDays: 10 },
      reason: "Cambio de días de retención",
    }, tx)
  })

  it("de varias claves, la bitácora sólo nombra las que cambiaron", async () => {
    await updateBackupConfigAction({ cloudreveBackupsEnabled: true, cloudreveBackupsPath: "backups/plataforma" })

    expect(mockRecordAudit).toHaveBeenCalledWith(expect.objectContaining({
      oldState: { cloudreveBackupsEnabled: false },
      newState: { cloudreveBackupsEnabled: true },
      reason: "Cambio de respaldo en Cloudreve",
    }), tx)
  })

  it("si nada cambió no deja fila de auditoría", async () => {
    const result = await updateBackupConfigAction({ backupHour: 3 })

    expect(result).toMatchObject({ ok: true, message: "Sin cambios: hora del respaldo ya tenía ese valor." })
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("si la auditoría falla, la acción falla (el cambio va en la misma transacción)", async () => {
    mockRecordAudit.mockRejectedValueOnce(new Error("bitácora caída"))

    const result = await updateBackupConfigAction({ retentionDays: 10 })

    expect(result.ok).toBe(false)
  })

  it("traduce el rango del servicio", async () => {
    mockUpdateBackupConfig.mockRejectedValueOnce(new Error("retentionDays must be 1-365"))

    await expect(updateBackupConfigAction({ retentionDays: 999 }))
      .resolves.toEqual({ ok: false, message: "Los días de retención deben estar entre 1 y 365." })
  })
})
