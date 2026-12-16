/**
 * Prueba del informe diario de flota a una persona elegida
 * (`sendFleetReportPreviewAction`): permiso, destino por defecto, quién puede
 * recibirla y la fila de auditoría. El armado y el envío del informe se prueban
 * en `lib/services/fleet-daily-report-pglite.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  listFleetReportUsersByIds: vi.fn(),
  sendFleetDailyReportPreview: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({ requirePermission: mocks.requirePermission }))
vi.mock("@/lib/audit", () => ({ recordAudit: mocks.recordAudit }))
vi.mock("@/lib/services/fleet-daily-report", () => ({
  listFleetReportUsersByIds: mocks.listFleetReportUsersByIds,
  sendFleetDailyReportPreview: mocks.sendFleetDailyReportPreview,
}))

const { sendFleetReportPreviewAction } = await import("./actions")

const SESSION = { user: { id: "admin", email: "admin@chome.cl" } }
const PEOPLE = {
  admin: { id: "admin", name: "Admin", email: "admin@chome.cl", isActive: true, emailNotifications: false },
  ana: { id: "ana", name: "Ana Pérez", email: "ana@chome.cl", isActive: true, emailNotifications: true },
  optOut: { id: "optOut", name: "Luis Soto", email: "luis@chome.cl", isActive: true, emailNotifications: false },
  inactive: { id: "inactive", name: "Ex Usuario", email: "ex@chome.cl", isActive: false, emailNotifications: true },
} as const

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requirePermission.mockResolvedValue(SESSION)
  mocks.listFleetReportUsersByIds.mockImplementation(async (ids: string[]) =>
    ids.flatMap((id) => (id in PEOPLE ? [PEOPLE[id as keyof typeof PEOPLE]] : [])))
  mocks.sendFleetDailyReportPreview.mockResolvedValue({ sent: true, reportDay: "2026-12-15" })
  mocks.recordAudit.mockResolvedValue(undefined)
})

describe("sendFleetReportPreviewAction", () => {
  it("exige admin:ops_settings y no envía sin el permiso", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    expect(await sendFleetReportPreviewAction({ userId: "ana" })).toEqual({ ok: false, message: "Sin permisos" })
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:ops_settings")
    expect(mocks.sendFleetDailyReportPreview).not.toHaveBeenCalled()
  })

  it("sin destino elegido se la manda a quien la pide, aunque haya apagado sus correos", async () => {
    const result = await sendFleetReportPreviewAction()
    expect(result).toEqual({ ok: true, message: "Te enviamos el informe de prueba a admin@chome.cl" })
    expect(mocks.sendFleetDailyReportPreview).toHaveBeenCalledWith({ to: "admin@chome.cl" })
  })

  it("se la manda a la persona elegida y deja la auditoría con el destinatario", async () => {
    const result = await sendFleetReportPreviewAction({ userId: "ana" })
    expect(result).toEqual({ ok: true, message: "Enviamos el informe de prueba a Ana Pérez (ana@chome.cl)" })
    expect(mocks.sendFleetDailyReportPreview).toHaveBeenCalledWith({ to: "ana@chome.cl" })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "admin",
      entityType: "fleet_report_preview",
      entityId: "ana",
      newState: { recipient: "ana@chome.cl", result: "sent" },
    }))
  })

  it("no se la manda a quien apagó los correos ni a un usuario desactivado", async () => {
    expect(await sendFleetReportPreviewAction({ userId: "optOut" })).toEqual({
      ok: false,
      message: "Luis Soto tiene los correos apagados en su perfil.",
    })
    expect(await sendFleetReportPreviewAction({ userId: "inactive" })).toEqual({
      ok: false,
      message: "Ex Usuario está desactivado.",
    })
    expect(await sendFleetReportPreviewAction({ userId: "nadie" })).toMatchObject({ ok: false })
    expect(mocks.sendFleetDailyReportPreview).not.toHaveBeenCalled()
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it("si el correo falla lo dice y lo deja auditado", async () => {
    mocks.sendFleetDailyReportPreview.mockResolvedValue({ sent: false, reason: "Envío de correos desactivado" })
    const result = await sendFleetReportPreviewAction({ userId: "ana" })
    expect(result).toEqual({ ok: false, message: "No se pudo enviar la prueba: Envío de correos desactivado" })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      newState: { recipient: "ana@chome.cl", result: "failed", error: "Envío de correos desactivado" },
    }))
  })
})
