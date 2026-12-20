/**
 * Acciones del correo saliente (Brevo principal, Resend de respaldo): permiso
 * `admin:smtp`, mensajes, que ninguna clave vuelva al cliente, el orden de los
 * proveedores y la prueba por proveedor. Los servicios (cifrado, auditoría,
 * caché) se prueban en `lib/services/__tests__/resend-settings.test.ts` y
 * `lib/services/__tests__/email-delivery-settings.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  revalidatePath: vi.fn(),
  saveResendSettings: vi.fn(),
  clearResendSettings: vi.fn(),
  saveBrevoSettings: vi.fn(),
  clearBrevoSettings: vi.fn(),
  saveEmailRoutingSettings: vi.fn(),
  clearEmailRoutingSettings: vi.fn(),
  testProviderConnection: vi.fn(),
  recordAudit: vi.fn(),
  logError: vi.fn(),
}))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock("@/lib/auth/can", () => ({ requirePermission: mocks.requirePermission }))
vi.mock("@/lib/audit", () => ({ recordAudit: mocks.recordAudit }))
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: mocks.logError, info: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/services/system-settings", () => ({ setEmailsEnabled: vi.fn() }))
vi.mock("@/lib/services/smtp-settings", () => ({ testProviderConnection: mocks.testProviderConnection }))
vi.mock("@/lib/services/resend-settings", () => ({
  saveResendSettings: mocks.saveResendSettings,
  clearResendSettings: mocks.clearResendSettings,
}))
// Se conserva la clase de error real: la acción la reconoce con `instanceof`.
vi.mock("@/lib/services/email-delivery-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/email-delivery-settings")>()),
  saveBrevoSettings: mocks.saveBrevoSettings,
  clearBrevoSettings: mocks.clearBrevoSettings,
  saveEmailRoutingSettings: mocks.saveEmailRoutingSettings,
  clearEmailRoutingSettings: mocks.clearEmailRoutingSettings,
}))

const {
  saveResendApiKeyAction,
  restoreResendSettingsAction,
  saveBrevoApiKeyAction,
  restoreBrevoSettingsAction,
  saveEmailRoutingAction,
  restoreEmailRoutingAction,
  testProviderAction,
} = await import("./actions")
const { EncryptedSettingsError } = await import("@/lib/services/encrypted-settings")
const { EmailRoutingValidationError } = await import("@/lib/services/email-delivery-settings")

const SESSION = { user: { id: "u1", email: "admin@chome.cl" } }
const ACTOR = { userId: "u1", userEmail: "admin@chome.cl" }
const INITIAL = { ok: false }

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requirePermission.mockResolvedValue(SESSION)
  mocks.saveResendSettings.mockResolvedValue({ changed: true, updated: ["apiKey"], cleared: [] })
  mocks.clearResendSettings.mockResolvedValue({ changed: true })
  mocks.saveBrevoSettings.mockResolvedValue({ changed: true, updated: ["apiKey"], cleared: [] })
  mocks.clearBrevoSettings.mockResolvedValue({ changed: true })
  mocks.saveEmailRoutingSettings.mockResolvedValue({ changed: true, updated: ["primary", "secondary"], cleared: [] })
  mocks.clearEmailRoutingSettings.mockResolvedValue({ changed: true })
  mocks.testProviderConnection.mockResolvedValue({ ok: true })
  mocks.recordAudit.mockResolvedValue(undefined)
})

describe("saveResendApiKeyAction", () => {
  it("exige admin:smtp y no toca nada sin el permiso", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_new_key" }))
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result).toEqual({ ok: false, message: "Sin permisos para configurar el correo" })
    expect(mocks.saveResendSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("guarda la clave recortada con el actor y refresca la pantalla", async () => {
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "  re_new_key \n" }))
    expect(mocks.saveResendSettings).toHaveBeenCalledWith({ apiKey: "re_new_key", clearApiKey: false }, ACTOR)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result).toEqual({ ok: true, message: "Clave de Resend guardada" })
  })

  it("jamás devuelve la clave en la respuesta", async () => {
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_super_secret_key" }))
    expect(JSON.stringify(result)).not.toContain("re_super_secret_key")
  })

  it("«Borrar» pasa la bandera y lo dice con claridad", async () => {
    mocks.saveResendSettings.mockResolvedValue({ changed: true, updated: [], cleared: ["apiKey"] })
    const result = await saveResendApiKeyAction(INITIAL, form({ clearApiKey: "on" }))
    expect(mocks.saveResendSettings).toHaveBeenCalledWith({ apiKey: "", clearApiKey: true }, ACTOR)
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/borrada/i)
  })

  it("sin escribir nada ni marcar «Borrar» no llama al servicio", async () => {
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "   " }))
    expect(mocks.saveResendSettings).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, unchanged: true, message: "No hay cambios que guardar" })
  })

  it("si el servicio no cambió nada lo informa", async () => {
    mocks.saveResendSettings.mockResolvedValue({ changed: false, updated: [], cleared: [] })
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_same_key" }))
    expect(result).toEqual({ ok: true, unchanged: true, message: "No hay cambios que guardar" })
  })

  it("rechaza una clave con espacios en medio sin llegar al servicio", async () => {
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_new key" }))
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/formato válido/i)
    expect(mocks.saveResendSettings).not.toHaveBeenCalled()
  })

  it("sin llavero explica el motivo y no refresca como si hubiera guardado", async () => {
    mocks.saveResendSettings.mockRejectedValue(new EncryptedSettingsError("SETTINGS_KEYRING_REQUIRED"))
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_new_key" }))
    expect(result.ok).toBe(false)
    expect(result.message).toContain("llavero")
    expect(result.message).not.toContain("DTE_SETTINGS_KEYRING")
    expect(result.message).not.toContain("SETTINGS_KEYRING_REQUIRED")
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("escribir y borrar a la vez tiene su propio mensaje", async () => {
    mocks.saveResendSettings.mockRejectedValue(new EncryptedSettingsError("SETTINGS_FIELD_CONFLICT"))
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_new_key", clearApiKey: "on" }))
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Borrar/)
  })

  it("un error del driver no se filtra al cliente", async () => {
    const driverError = Object.assign(new Error("Failed query: insert into system_settings ... params: re_new_key"), {
      query: "insert into system_settings",
    })
    mocks.saveResendSettings.mockRejectedValue(driverError)
    const result = await saveResendApiKeyAction(INITIAL, form({ apiKey: "re_new_key" }))
    expect(result).toEqual({ ok: false, message: "No fue posible guardar la clave de Resend." })
  })
})

describe("restoreResendSettingsAction", () => {
  it("exige admin:smtp", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await restoreResendSettingsAction()
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result.ok).toBe(false)
    expect(mocks.clearResendSettings).not.toHaveBeenCalled()
  })

  it("borra lo guardado con el actor y refresca la pantalla", async () => {
    const result = await restoreResendSettingsAction()
    expect(mocks.clearResendSettings).toHaveBeenCalledWith(ACTOR)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/servidor/i)
  })

  it("si falla lo dice y no refresca", async () => {
    mocks.clearResendSettings.mockRejectedValue(new Error("db down"))
    const result = await restoreResendSettingsAction()
    expect(result.ok).toBe(false)
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })
})

describe("saveBrevoApiKeyAction", () => {
  it("exige admin:smtp y no toca nada sin el permiso", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-new" }))
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result).toEqual({ ok: false, message: "Sin permisos para configurar el correo" })
    expect(mocks.saveBrevoSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("guarda la clave recortada con el actor y refresca la pantalla", async () => {
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "  xkeysib-new \n" }))
    expect(mocks.saveBrevoSettings).toHaveBeenCalledWith({ apiKey: "xkeysib-new", clearApiKey: false }, ACTOR)
    expect(mocks.saveResendSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result).toEqual({ ok: true, message: "Clave de Brevo guardada" })
  })

  it("jamás devuelve la clave, ni en el éxito ni en el error", async () => {
    const ok = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-super-secret" }))
    expect(JSON.stringify(ok)).not.toContain("xkeysib-super-secret")

    mocks.saveBrevoSettings.mockRejectedValue(
      Object.assign(new Error("Failed query: insert ... params: xkeysib-super-secret"), { query: "insert" }),
    )
    const failed = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-super-secret" }))
    expect(failed.ok).toBe(false)
    expect(JSON.stringify(failed)).not.toContain("xkeysib-super-secret")
  })

  it("«Borrar» pasa la bandera y lo dice con claridad", async () => {
    mocks.saveBrevoSettings.mockResolvedValue({ changed: true, updated: [], cleared: ["apiKey"] })
    const result = await saveBrevoApiKeyAction(INITIAL, form({ clearApiKey: "on" }))
    expect(mocks.saveBrevoSettings).toHaveBeenCalledWith({ apiKey: "", clearApiKey: true }, ACTOR)
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/Brevo borrada/)
  })

  it("sin escribir nada ni marcar «Borrar» no llama al servicio", async () => {
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "   " }))
    expect(mocks.saveBrevoSettings).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, unchanged: true, message: "No hay cambios que guardar" })
  })

  it("si el servicio no cambió nada lo informa", async () => {
    mocks.saveBrevoSettings.mockResolvedValue({ changed: false, updated: [], cleared: [] })
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-same" }))
    expect(result).toEqual({ ok: true, unchanged: true, message: "No hay cambios que guardar" })
  })

  it("rechaza una clave con espacios en medio o demasiado larga sin llegar al servicio", async () => {
    const withSpace = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib new" }))
    expect(withSpace.ok).toBe(false)
    expect(withSpace.message).toMatch(/formato válido/i)

    const tooLong = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "x".repeat(257) }))
    expect(tooLong.ok).toBe(false)
    expect(tooLong.message).toMatch(/formato válido/i)
    expect(mocks.saveBrevoSettings).not.toHaveBeenCalled()
  })

  it("sin llavero explica el motivo, nombra a Brevo y no refresca como si hubiera guardado", async () => {
    mocks.saveBrevoSettings.mockRejectedValue(new EncryptedSettingsError("SETTINGS_KEYRING_REQUIRED"))
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-new" }))
    expect(result.ok).toBe(false)
    expect(result.message).toContain("llavero")
    expect(result.message).not.toContain("DTE_SETTINGS_KEYRING")
    expect(result.message).toContain("Brevo")
    expect(result.message).not.toContain("SETTINGS_KEYRING_REQUIRED")
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("escribir y borrar a la vez tiene su propio mensaje", async () => {
    mocks.saveBrevoSettings.mockRejectedValue(new EncryptedSettingsError("SETTINGS_FIELD_CONFLICT"))
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-new", clearApiKey: "on" }))
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Borrar/)
  })

  it("un error del driver no se filtra al cliente", async () => {
    mocks.saveBrevoSettings.mockRejectedValue(
      Object.assign(new Error("Failed query: insert into system_settings"), { query: "insert into system_settings" }),
    )
    const result = await saveBrevoApiKeyAction(INITIAL, form({ apiKey: "xkeysib-new" }))
    expect(result).toEqual({ ok: false, message: "No fue posible guardar la clave de Brevo." })
  })
})

describe("restoreBrevoSettingsAction", () => {
  it("exige admin:smtp", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await restoreBrevoSettingsAction()
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result).toEqual({ ok: false, message: "Sin permisos para configurar el correo" })
    expect(mocks.clearBrevoSettings).not.toHaveBeenCalled()
  })

  it("borra lo guardado con el actor y refresca la pantalla", async () => {
    const result = await restoreBrevoSettingsAction()
    expect(mocks.clearBrevoSettings).toHaveBeenCalledWith(ACTOR)
    expect(mocks.clearResendSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/Brevo/)
  })

  it("si falla lo dice y no refresca", async () => {
    mocks.clearBrevoSettings.mockRejectedValue(new Error("db down"))
    const result = await restoreBrevoSettingsAction()
    expect(result.ok).toBe(false)
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })
})

describe("saveEmailRoutingAction", () => {
  it("exige admin:smtp y no toca nada sin el permiso", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "resend" }))
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result).toEqual({ ok: false, message: "Sin permisos para configurar el correo" })
    expect(mocks.saveEmailRoutingSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("guarda el orden con el actor, refresca y dice la ruta resultante", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "resend" }))
    expect(mocks.saveEmailRoutingSettings).toHaveBeenCalledWith({ primary: "brevo", secondary: "resend" }, ACTOR)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result).toEqual({ ok: true, message: "Ruta de envío guardada: Brevo → Resend" })
  })

  it("con el orden invertido lo dice en ese orden", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "resend", secondary: "brevo" }))
    expect(result.message).toBe("Ruta de envío guardada: Resend → Brevo")
  })

  it("«Sin respaldo» (none) queda como «sólo» el principal", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "none" }))
    expect(mocks.saveEmailRoutingSettings).toHaveBeenCalledWith({ primary: "brevo", secondary: "none" }, ACTOR)
    expect(result).toEqual({ ok: true, message: "Ruta de envío guardada: sólo Brevo" })
  })

  it("principal y secundario iguales quedan sin respaldo, como lo guarda el servicio", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "resend", secondary: "resend" }))
    expect(result).toEqual({ ok: true, message: "Ruta de envío guardada: sólo Resend" })
  })

  it("un proveedor principal desconocido se rechaza con el error en su campo, sin llegar al servicio", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "sendgrid", secondary: "resend" }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.primary).toHaveLength(1)
    expect(result.fieldErrors?.secondary).toBeUndefined()
    expect(mocks.saveEmailRoutingSettings).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("un secundario desconocido se rechaza con el error en su campo", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "mailgun" }))
    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.secondary).toHaveLength(1)
    expect(mocks.saveEmailRoutingSettings).not.toHaveBeenCalled()
  })

  it("campos ausentes se rechazan (no se asume un defecto)", async () => {
    const result = await saveEmailRoutingAction(INITIAL, form({}))
    expect(result.ok).toBe(false)
    expect(mocks.saveEmailRoutingSettings).not.toHaveBeenCalled()
  })

  it("sin cambios lo informa y no promete una ruta nueva", async () => {
    mocks.saveEmailRoutingSettings.mockResolvedValue({ changed: false, updated: [], cleared: [] })
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "resend" }))
    expect(result).toEqual({ ok: true, unchanged: true, message: "No hay cambios que guardar" })
  })

  it("el error de validación del servicio llega con su mensaje en español", async () => {
    mocks.saveEmailRoutingSettings.mockRejectedValue(new EmailRoutingValidationError("Proveedor principal inválido: debe ser brevo o resend."))
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "resend" }))
    expect(result).toEqual({ ok: false, message: "Proveedor principal inválido: debe ser brevo o resend." })
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("un error del driver no se filtra al cliente", async () => {
    mocks.saveEmailRoutingSettings.mockRejectedValue(
      Object.assign(new Error("Failed query: insert into system_settings"), { query: "insert into system_settings" }),
    )
    const result = await saveEmailRoutingAction(INITIAL, form({ primary: "brevo", secondary: "resend" }))
    expect(result).toEqual({ ok: false, message: "No fue posible guardar la ruta de envío." })
  })
})

describe("restoreEmailRoutingAction", () => {
  it("exige admin:smtp", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await restoreEmailRoutingAction()
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result.ok).toBe(false)
    expect(mocks.clearEmailRoutingSettings).not.toHaveBeenCalled()
  })

  it("borra el orden guardado con el actor y refresca la pantalla", async () => {
    const result = await restoreEmailRoutingAction()
    expect(mocks.clearEmailRoutingSettings).toHaveBeenCalledWith(ACTOR)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result.ok).toBe(true)
    expect(result.message).toMatch(/servidor/)
  })

  it("si falla lo dice y no refresca", async () => {
    mocks.clearEmailRoutingSettings.mockRejectedValue(new Error("db down"))
    const result = await restoreEmailRoutingAction()
    expect(result.ok).toBe(false)
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })
})

describe("testProviderAction", () => {
  it("exige admin:smtp y no envía nada sin el permiso", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("FORBIDDEN"))
    const result = await testProviderAction("brevo")
    expect(mocks.requirePermission).toHaveBeenCalledWith("admin:smtp")
    expect(result.ok).toBe(false)
    expect(mocks.testProviderConnection).not.toHaveBeenCalled()
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it("un id que no es proveedor (llega del cliente) se rechaza sin enviar ni auditar", async () => {
    const result = await testProviderAction("sendgrid" as never)
    expect(result.ok).toBe(false)
    expect(mocks.testProviderConnection).not.toHaveBeenCalled()
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it("un valor que ni siquiera es texto también se rechaza", async () => {
    const result = await testProviderAction({ toString: () => "brevo" } as never)
    expect(result.ok).toBe(false)
    expect(mocks.testProviderConnection).not.toHaveBeenCalled()
  })

  it("sin correo registrado en la sesión no hay a quién enviar", async () => {
    mocks.requirePermission.mockResolvedValue({ user: { id: "u1", email: null } })
    const result = await testProviderAction("brevo")
    expect(result.ok).toBe(false)
    expect(mocks.testProviderConnection).not.toHaveBeenCalled()
  })

  it("éxito: prueba por ESE proveedor, audita con su entityId y nombra proveedor y destinatario", async () => {
    const result = await testProviderAction("brevo")
    expect(mocks.testProviderConnection).toHaveBeenCalledWith("brevo", "admin@chome.cl")
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      userId: "u1",
      entityType: "smtp_delivery_test",
      entityId: "brevo",
      newState: expect.objectContaining({ recipient: "admin@chome.cl", result: "sent" }),
    }))
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/correo-smtp")
    expect(result).toEqual({ ok: true, message: "Correo de prueba enviado por Brevo a admin@chome.cl", provider: "brevo" })
  })

  it("la prueba de Resend audita con entityId «resend»", async () => {
    const result = await testProviderAction("resend")
    expect(mocks.testProviderConnection).toHaveBeenCalledWith("resend", "admin@chome.cl")
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ entityId: "resend" }))
    expect(result.message).toBe("Correo de prueba enviado por Resend a admin@chome.cl")
  })

  it("falla: devuelve el motivo y la auditoría registra el error con el proveedor probado", async () => {
    mocks.testProviderConnection.mockResolvedValue({ ok: false, error: "Clave de Brevo no configurada" })
    const result = await testProviderAction("brevo")
    expect(result).toEqual({ ok: false, message: "Clave de Brevo no configurada", provider: "brevo" })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityType: "smtp_delivery_test",
      entityId: "brevo",
      newState: expect.objectContaining({ result: "failed", error: "Clave de Brevo no configurada" }),
    }))
  })

  it("una excepción del proveedor se audita como prueba fallida sin filtrar detalles del driver", async () => {
    mocks.testProviderConnection.mockRejectedValue(
      Object.assign(new Error("Failed query: select ... apikey=xkeysib-secret"), { query: "select" }),
    )
    const result = await testProviderAction("brevo")
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toContain("xkeysib-secret")
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityId: "brevo",
      newState: expect.objectContaining({ result: "failed" }),
    }))
  })

  it("si la auditoría falla lo dice, aunque el correo haya salido", async () => {
    mocks.recordAudit.mockRejectedValue(new Error("audit down"))
    const result = await testProviderAction("brevo")
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/auditoría/)
  })
})
