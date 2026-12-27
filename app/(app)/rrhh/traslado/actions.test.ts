import ExcelJS from "exceljs"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guardPermission: vi.fn(), loadHrActor: vi.fn(), recordAudit: vi.fn(), loadSettings: vi.fn(), start: vi.fn(), runHrTransfer: vi.fn(),
  loadTransferOverview: vi.fn(), listTransferItems: vi.fn(), receiptProgress: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/audit", () => ({ recordAudit: mocks.recordAudit }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: mocks.guardPermission }))
vi.mock("@/lib/services/hr/actor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/hr/actor")>()), loadHrActor: mocks.loadHrActor,
}))
vi.mock("@/lib/services/cron-lock", () => ({ startCronJobInBackground: mocks.start }))
vi.mock("@/lib/integrations/talana/talana-settings", () => ({ loadTalanaConfig: async () => ({ hasCredentials: true }) }))
vi.mock("@/lib/integrations/talana/hr/hr-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/integrations/talana/hr/hr-settings")>()), loadHrTransferSettings: mocks.loadSettings,
}))
vi.mock("@/lib/integrations/talana/hr/hr-transfer", () => ({ HR_TRANSFER_JOB: "rrhh-traslado", runHrTransfer: mocks.runHrTransfer }))
vi.mock("@/lib/integrations/talana/hr/hr-read", () => ({
  CHANGE_OUTCOMES: ["creado"], ISSUE_OUTCOMES: ["diferencia"],
  loadTransferOverview: mocks.loadTransferOverview, listTransferItems: mocks.listTransferItems, transferProgress: vi.fn(),
}))
vi.mock("@/lib/integrations/talana/hr/hr-receipts", () => ({ receiptProgress: mocks.receiptProgress }))

import * as actions from "./actions"

const SESSION = { user: { id: "u-paula", name: "Paula", email: "paula@prueba.cl", roles: [], permissions: [], worksiteIds: [] }, expires: "2030-01-01" }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.guardPermission.mockResolvedValue({ session: SESSION, error: null })
  mocks.loadHrActor.mockResolvedValue({ userId: "u-paula", permissions: ["rrhh:transfer:manage"] })
  mocks.loadSettings.mockResolvedValue({ mode: "simulate", sending: "manual", contacts: "masked" })
  mocks.start.mockImplementation(async (_job: string, run: () => Promise<unknown>) => { await run(); return "started" })
})

describe("acciones del traslado", () => {
  it("ninguna hace algo sin el permiso", async () => {
    const denied = { ok: false, message: "No tienes permisos para realizar esta acción" }
    mocks.guardPermission.mockResolvedValue({ session: null, error: denied })

    const results = await Promise.all([
      actions.startTransferAction("simulate"), actions.transferProgressAction(), actions.exportTransferAction(),
      actions.saveTransferSettingsAction({ mode: "apply", sending: "manual", contacts: "real" }),
      actions.acceptBlockAction("run"), actions.explainItemAction({ ok: false }, new FormData()), actions.withdrawExplanationAction("item"),
      actions.bringAbsenceAction("item"),
      actions.markOutboxHandledAction("envio"), actions.openWorksiteAction("faena"), actions.returnWorksiteAction({ worksiteId: "faena", reason: "porque sí" }),
    ])

    expect(results).toHaveLength(Object.keys(actions).length)
    expect(results.every((result) => result.ok === false && result.message === denied.message)).toBe(true)
    expect(mocks.guardPermission.mock.calls.every(([permission]) => permission === "rrhh:transfer:manage")).toBe(true)
    expect(mocks.loadHrActor).not.toHaveBeenCalled()
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it("a mano se aplica sólo si está configurado para aplicar", async () => {
    await expect(actions.startTransferAction("apply")).resolves.toMatchObject({ ok: false, message: expect.stringContaining("Configurar") })
    await expect(actions.startTransferAction("cualquiera" as "apply")).resolves.toMatchObject({ ok: false })
    expect(mocks.start).not.toHaveBeenCalled()

    await expect(actions.startTransferAction("simulate")).resolves.toEqual({ ok: true })
    expect(mocks.runHrTransfer).toHaveBeenLastCalledWith({ trigger: "manual", mode: "simulate", actorUserId: "u-paula" })

    mocks.loadSettings.mockResolvedValue({ mode: "apply", sending: "manual", contacts: "real" })
    await expect(actions.startTransferAction("apply")).resolves.toEqual({ ok: true })
    expect(mocks.runHrTransfer).toHaveBeenLastCalledWith({ trigger: "manual", mode: "apply", actorUserId: "u-paula" })
  })

  it("el Excel lleva cada hoja con nombre y RUT, y queda anotado quién lo bajó", async () => {
    const count = { received: 3, current: 2, archived: 1, rejected: 0, created: 1, updated: 0, unchanged: 1, voided: 0 }
    mocks.loadTransferOverview.mockResolvedValue({
      completed: {
        id: "run-1", mode: "apply", startedAt: "2027-01-05T09:45:00.000Z",
        summary: {
          personas: count, contratos: count, saldos: count, vacaciones: count, ausencias: count, balanceCheck: { compared: 2, equal: 1, different: 1 },
        },
      },
    })
    const item = {
      name: "Ana Soto", rut: "11.111.111-1", worksiteName: "Biodiversa", subject: "Saldo de vacaciones", label: "Saldo distinto",
      detail: "10 días en Chome y 12 en Talana", help: "Revísalo.", outcome: "diferencia", explanation: { text: "Ajuste de diciembre", by: "Paula", at: "2027-01-05" },
    }
    mocks.listTransferItems.mockImplementation(async (_actor: unknown, _runId: string, outcomes: string[]) =>
      (outcomes.includes("diferencia") ? [item] : [{ ...item, outcome: "creado", label: "Nuevo", explanation: null }]))
    mocks.receiptProgress.mockResolvedValue({ unavailable: [{ name: "Luis Rojas", rut: "22.222.222-2", startsOn: "2026-02-02", endsOn: "2026-02-06" }] })

    const result = await actions.exportTransferAction()
    if (!result.ok) throw new Error(result.message)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(result.data.base64, "base64") as unknown as ArrayBuffer)
    const row = (sheet: string, number: number) => (workbook.getWorksheet(sheet)!.getRow(number).values as unknown[]).slice(1)

    expect(workbook.worksheets.map((sheet) => sheet.name))
      .toEqual(["Resumen", "Por resolver", "Diferencias", "Cambios", "Comprobantes que faltan", "Metadatos"])
    expect(row("Resumen", 2)).toEqual(["Personas", 3, 2, 1, 0, 1, 0, 0])
    expect(row("Diferencias", 2)).toEqual([
      "Ana Soto", "11.111.111-1", "Biodiversa", "Saldo de vacaciones", "Saldo distinto", "10 días en Chome y 12 en Talana", "Revísalo.", "Ajuste de diciembre",
    ])
    expect(row("Cambios", 2).slice(0, 2)).toEqual(["Ana Soto", "11.111.111-1"])
    expect(row("Comprobantes que faltan", 2).slice(0, 2)).toEqual(["Luis Rojas", "22.222.222-2"])
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-paula", action: "export", entityType: "hr_transfer", entityId: "run-1" }))
  })
})
