/**
 * «Exportar carpeta» de la ficha preventiva: la hoja «Habilitación» lleva datos de
 * salud (tipo, vigencia y estado apto) cuando quien exporta tiene el permiso de
 * salud. Esa salida se audita como `export` en la auditoría de accesos sensibles
 * —no como una lectura de restricciones— y la bitácora general dice si el archivo
 * incluye datos de salud.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guardPermission: vi.fn(),
  recordAudit: vi.fn(),
  getWorkerPreventiveFile: vi.fn(),
  workerFolderSheets: vi.fn(),
  buildXlsxBuffer: vi.fn(),
}))

vi.mock("@/lib/auth/can", () => ({ guardPermission: mocks.guardPermission }))
vi.mock("@/lib/audit", () => ({ recordAudit: mocks.recordAudit }))
vi.mock("@/lib/reports/export", () => ({ buildXlsxBuffer: mocks.buildXlsxBuffer }))
vi.mock("@/lib/services/prevention-worker-folder", () => ({
  getWorkerPreventiveFile: mocks.getWorkerPreventiveFile,
  workerFolderSheets: mocks.workerFolderSheets,
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { exportWorkerFolderAction } from "./folder-actions"

const session = { user: { id: "u-exp", email: "prevencion@example.test", permissions: ["prevention:training:export"] } }

const WORKER = { id: "wk-1", name: "Ana Sol", rut: null, position: null, worksiteId: "ws-1", worksiteName: "Faena Uno" }

function file(health: unknown) {
  return { worker: WORKER, strip: [], riskInformation: null, training: null, gaps: null, deliveries: null, license: null, health }
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.guardPermission.mockResolvedValue({ session, error: null })
  mocks.workerFolderSheets.mockReturnValue([{ worksheetName: "Resumen", headers: ["Dato", "Valor"], rows: [] }])
  mocks.buildXlsxBuffer.mockResolvedValue(Buffer.from("xlsx"))
})

describe("exportWorkerFolderAction", () => {
  it("lee la salud de la ficha para EXPORTAR: la auditoría sensible la anota como «export»", async () => {
    mocks.getWorkerPreventiveFile.mockResolvedValue(file(null))

    const result = await exportWorkerFolderAction("wk-1")

    expect(result.ok).toBe(true)
    expect(mocks.getWorkerPreventiveFile).toHaveBeenCalledWith(session, "wk-1", { healthAuditAction: "export" })
  })

  it("la bitácora general dice que el archivo incluye datos de salud cuando los incluye", async () => {
    mocks.getWorkerPreventiveFile.mockResolvedValue(file({
      records: [{ id: "phr-1", recordType: "aptitud", fitnessStatus: "apto", validUntil: "2027-01-01", validity: "vigente" }],
      surveillance: [{ id: "enr-1", dueOn: "2026-12-28", status: "pending", validity: "por_vencer" }],
    }))

    await exportWorkerFolderAction("wk-1")

    expect(mocks.recordAudit).toHaveBeenCalledTimes(1)
    const entry = mocks.recordAudit.mock.calls[0]![0] as { reason: string; newState: Record<string, unknown>; worksiteId: string; action: string }
    expect(entry).toMatchObject({
      action: "export",
      entityType: "prevention_worker_folder_export",
      worksiteId: "ws-1",
      newState: { workerId: "wk-1", worksiteId: "ws-1", includesHealth: true, healthRecords: 1, surveillanceControls: 1 },
    })
    expect(entry.reason).toContain("incluye datos de salud")
    expect(entry.reason).not.toContain("no incluye")
  })

  it("sin permiso de salud (o sin registros) dice que el archivo no los incluye", async () => {
    mocks.getWorkerPreventiveFile.mockResolvedValue(file(null))
    await exportWorkerFolderAction("wk-1")
    mocks.getWorkerPreventiveFile.mockResolvedValue(file({ records: [], surveillance: [] }))
    await exportWorkerFolderAction("wk-1")

    expect(mocks.recordAudit).toHaveBeenCalledTimes(2)
    for (const [entry] of mocks.recordAudit.mock.calls as Array<[{ reason: string; newState: Record<string, unknown> }]>) {
      expect(entry.newState).toMatchObject({ includesHealth: false, healthRecords: 0, surveillanceControls: 0 })
      expect(entry.reason).toContain("no incluye datos de salud")
    }
  })

  it("una persona fuera del alcance no exporta ni deja bitácora", async () => {
    mocks.getWorkerPreventiveFile.mockResolvedValue(null)

    const result = await exportWorkerFolderAction("wk-9")

    expect(result).toEqual({ ok: false, message: "Persona no encontrada o fuera de tu alcance." })
    expect(mocks.buildXlsxBuffer).not.toHaveBeenCalled()
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it("sin el permiso de exportación no lee nada", async () => {
    mocks.guardPermission.mockResolvedValue({ session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } })

    const result = await exportWorkerFolderAction("wk-1")

    expect(result.ok).toBe(false)
    expect(mocks.guardPermission).toHaveBeenCalledWith("prevention:training:export")
    expect(mocks.getWorkerPreventiveFile).not.toHaveBeenCalled()
  })
})
