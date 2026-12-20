// @vitest-environment jsdom
/**
 * Respaldos (revisión visual 2026-12-19): la hora se pide y se muestra en hora
 * de Chile, se convierte a UTC al guardar, hay un solo «Guardar cambios» y los
 * errores de todos los campos salen a la vez.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const updateBackupConfigAction = vi.hoisted(() => vi.fn())
vi.mock("./actions", () => ({ updateBackupConfigAction, probeCloudreveBackupAction: vi.fn() }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import type { BackupConfig } from "@/lib/services/backups"
import { BackupSettingsForm, validateBackupDraft } from "./backup-settings-form"

const CONFIG: BackupConfig = {
  backupHour: 3,
  retentionDays: 30,
  maxAgeHours: 36,
  manualTimeoutMinutes: 30,
  cloudreveBackupsEnabled: false,
  cloudreveBackupsPath: "backups/plataforma",
}

describe("BackupSettingsForm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Invierno en Chile (UTC−4): las 03:00 UTC son las 23:00 de Chile.
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-07-10T12:00:00Z"))
  })
  afterEach(() => vi.useRealTimers())

  it("muestra la hora en Chile, no en UTC", () => {
    render(<BackupSettingsForm initialConfig={CONFIG} />)
    expect(screen.getByRole("spinbutton", { name: /Hora del respaldo diario/ })).toHaveValue(23)
  })

  it("guarda sin cambios deshabilitado y dice por qué", () => {
    render(<BackupSettingsForm initialConfig={CONFIG} />)
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled()
    expect(screen.getByText("Cambia un valor para poder guardar.")).toBeTruthy()
  })

  it("convierte la hora de Chile a UTC al guardar y sólo envía lo que cambió", async () => {
    updateBackupConfigAction.mockResolvedValue({ ok: true, config: { ...CONFIG, backupHour: 2 }, message: "Guardado" })
    render(<BackupSettingsForm initialConfig={CONFIG} />)

    fireEvent.change(screen.getByRole("spinbutton", { name: /Hora del respaldo diario/ }), { target: { value: "22" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))

    // 22:00 de Chile (UTC−4) = 02:00 UTC.
    await waitFor(() => expect(updateBackupConfigAction).toHaveBeenCalledWith({ backupHour: 2 }))
  })

  it("marca todos los campos inválidos a la vez y no guarda", () => {
    render(<BackupSettingsForm initialConfig={CONFIG} />)
    fireEvent.change(screen.getByRole("spinbutton", { name: /Días que se conservan/ }), { target: { value: "0" } })
    fireEvent.change(screen.getByRole("spinbutton", { name: /Alerta por antigüedad/ }), { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))

    expect(screen.getAllByRole("alert")).toHaveLength(2)
    expect(screen.getByText("Completa este campo")).toBeTruthy()
    expect(updateBackupConfigAction).not.toHaveBeenCalled()
  })

  it("Descartar cambios vuelve a lo guardado", () => {
    render(<BackupSettingsForm initialConfig={CONFIG} />)
    fireEvent.change(screen.getByRole("spinbutton", { name: /Días que se conservan/ }), { target: { value: "60" } })
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }))
    expect(screen.getByRole("spinbutton", { name: /Días que se conservan/ })).toHaveValue(30)
  })
})

describe("validateBackupDraft", () => {
  it("acepta valores dentro de rango", () => {
    expect(validateBackupDraft({ backupHour: "23", retentionDays: "30", maxAgeHours: "36", manualTimeoutMinutes: "30" })).toEqual({})
  })

  it("no toma un campo vacío por 0 y rechaza decimales y fuera de rango", () => {
    const errors = validateBackupDraft({ backupHour: "", retentionDays: "1.5", maxAgeHours: "169", manualTimeoutMinutes: "4" })
    expect(Object.keys(errors).sort()).toEqual(["backupHour", "manualTimeoutMinutes", "maxAgeHours", "retentionDays"])
    expect(errors.backupHour).toBe("Completa este campo")
  })
})
