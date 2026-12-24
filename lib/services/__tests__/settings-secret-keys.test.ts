import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

const { SHARED_KEYRING_SECRET_KEYS } = await import("../settings-secret-keys")
const { CHIPAX_SETTING_KEYS } = await import("@/lib/services/billing/chipax-settings")
const { ONWAY_SETTING_KEYS } = await import("@/lib/integrations/onway/onway-settings")
const { WIALON_SETTINGS } = await import("@/lib/integrations/wialon/wialon-settings")
const { CLOUDREVE_SETTING_KEYS } = await import("@/lib/services/cloudreve/setting-keys")
const { PAPER_READER_SETTINGS } = await import("@/lib/services/inspection-forms/paper-reader-settings")
const { TOLL_SETTINGS } = await import("@/lib/fleet/tolls/settings")
const { EXIT_SETTINGS } = await import("@/lib/fleet/tolls/exits")
const { RESEND_SETTINGS_GROUP } = await import("@/lib/services/resend-settings")
const { BREVO_SETTINGS_GROUP } = await import("@/lib/services/email-delivery-settings")

/**
 * El re-cifrado del llavero sólo re-envuelve lo que está en esta lista. Si una
 * integración renombra una key o suma un secreto y la lista no se entera, ese
 * secreto queda ilegible el día que se retira la clave anterior.
 */
describe("SHARED_KEYRING_SECRET_KEYS", () => {
  it("cubre los secretos de las integraciones que ya existían", () => {
    const registered = new Set<string>(SHARED_KEYRING_SECRET_KEYS)
    for (const key of [
      CHIPAX_SETTING_KEYS.appId,
      CHIPAX_SETTING_KEYS.secretKey,
      ONWAY_SETTING_KEYS.username,
      ONWAY_SETTING_KEYS.password,
      WIALON_SETTINGS.fields.token.key,
      CLOUDREVE_SETTING_KEYS.username,
      CLOUDREVE_SETTING_KEYS.password,
      RESEND_SETTINGS_GROUP.fields.apiKey.key,
      BREVO_SETTINGS_GROUP.fields.apiKey.key,
      PAPER_READER_SETTINGS.fields.anthropicApiKey.key,
      PAPER_READER_SETTINGS.fields.commandcodeApiKey.key,
      EXIT_SETTINGS.fields.privateKey.key,
      EXIT_SETTINGS.fields.passwords.key,
      ...Object.values(TOLL_SETTINGS.fields).filter((field) => field.secret).map((field) => field.key),
    ]) {
      expect(registered.has(key), key).toBe(true)
    }
  })

  it("no tiene repetidos ni keys del portal DTE (esas se rotan por prefijo)", () => {
    expect(new Set(SHARED_KEYRING_SECRET_KEYS).size).toBe(SHARED_KEYRING_SECRET_KEYS.length)
    expect(SHARED_KEYRING_SECRET_KEYS.some((key) => key.startsWith("dte."))).toBe(false)
  })
})
