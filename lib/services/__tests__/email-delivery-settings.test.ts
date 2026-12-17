/**
 * Orden y claves del correo saliente: Brevo principal, Resend de respaldo,
 * administrables desde Administración › Correo con el `.env` como respaldo.
 *
 * Usa el helper compartido `encrypted-settings` de verdad (cifrado incluido, con
 * un llavero de prueba) y simula sólo la BD. Lo que se fija acá:
 *
 * - precedencia por campo: lo guardado gana, el `.env` es el respaldo, y sin
 *   ninguno rigen los defectos (Brevo → Resend);
 * - normalización: valor inválido → defecto, principal == secundario → `none`;
 * - la cadena de envío trae sólo a los proveedores con clave, en orden;
 * - un sobre ilegible NO cae al `.env` (sería enviar con la clave antigua);
 * - la caché de 30 s se invalida al guardar/restaurar cualquiera de los tres
 *   grupos (el de Resend incluido) y no se repuebla con una lectura vieja;
 * - el estado para la pantalla jamás trae una clave, ni un prefijo;
 * - sin llavero no se guarda una clave (el orden sí: no es un secreto).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const BREVO_KEY = "email.brevo.api_key"
const RESEND_KEY = "email.resend.api_key"
const PRIMARY_KEY = "email.delivery.primary"
const SECONDARY_KEY = "email.delivery.secondary"

/** Una recarga de la caché lee los tres grupos: Brevo, Resend y el orden. */
const SELECTS_PER_LOAD = 3

const mocks = vi.hoisted(() => ({
  rows: [] as { key: string; value: string }[],
  failRead: false,
  selects: 0,
  /** Si está puesta, la lectura toma su foto de las filas y espera a que se libere. */
  hold: null as Promise<void> | null,
  audits: [] as Record<string, unknown>[],
  warnings: [] as string[],
}))

// `inArray` devuelve las keys pedidas: así el mock de la BD filtra por grupo
// como lo haría Postgres (sin esto los tres grupos leerían las mismas filas).
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  inArray: (_column: unknown, keys: string[]) => ({ __keys: keys }),
}))

type KeysCondition = { __keys: string[] }

function selectChain() {
  return {
    from: () => ({
      where: async (condition: KeysCondition) => {
        mocks.selects += 1
        if (mocks.failRead) throw new Error("db down")
        const snapshot = mocks.rows.filter((row) => condition.__keys.includes(row.key)).map((row) => ({ ...row }))
        if (mocks.hold) await mocks.hold
        return snapshot
      },
    }),
  }
}

vi.mock("@/db", () => ({
  db: {
    select: () => selectChain(),
    transaction: async <T,>(callback: (tx: unknown) => Promise<T>) => callback({
      __tx: true,
      select: () => selectChain(),
      insert: () => ({
        values: (value: { key: string; value: string }) => ({
          onConflictDoUpdate: async () => {
            mocks.rows = [...mocks.rows.filter((row) => row.key !== value.key), { key: value.key, value: value.value }]
          },
        }),
      }),
      delete: () => ({
        where: async (condition: KeysCondition) => {
          mocks.rows = mocks.rows.filter((row) => !condition.__keys.includes(row.key))
        },
      }),
    }),
  },
}))
vi.mock("@/lib/audit", () => ({
  recordAudit: async (params: Record<string, unknown>) => { mocks.audits.push(params) },
}))
vi.mock("@/lib/logger", () => ({
  logger: { warn: (message: string) => { mocks.warnings.push(message) }, error: () => {} },
}))

const {
  BREVO_SETTINGS_GROUP,
  EMAIL_ROUTING_SETTINGS_GROUP,
  EmailRoutingValidationError,
  clearBrevoSettings,
  clearEmailRoutingSettings,
  invalidateEmailDeliveryConfigCache,
  normalizePrimary,
  normalizeSecondary,
  readEmailDeliveryAdminStatus,
  readEmailDeliveryConfig,
  saveBrevoSettings,
  saveEmailRoutingSettings,
} = await import("../email-delivery-settings")
const { clearResendSettings, saveResendSettings } = await import("../resend-settings")
const { encryptDteSetting, isEncryptedDteSetting } = await import("@/lib/services/dte-portal/settings-crypto")

const TEST_KEY = Buffer.alloc(32, 7).toString("base64url")
function stubKeyring() {
  vi.stubEnv("DTE_SETTINGS_KEYRING", JSON.stringify({ k1: TEST_KEY }))
  vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "k1")
}
function stubNoKeyring() {
  vi.stubEnv("DTE_SETTINGS_KEYRING", "")
  vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "")
}

const actor = { userId: "u1", userEmail: "admin@chome.cl" }

/** Guarda una clave cifrada con el llavero de prueba (hay que fijarlo antes). */
function storedSecret(key: string, plaintext: string) {
  return { key, value: encryptDteSetting(plaintext, key) }
}

beforeEach(() => {
  mocks.rows = []
  mocks.failRead = false
  mocks.selects = 0
  mocks.hold = null
  mocks.audits = []
  mocks.warnings = []
  invalidateEmailDeliveryConfigCache()
  vi.stubEnv("BREVO_API_KEY", "")
  vi.stubEnv("RESEND_API_KEY", "")
  vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "")
  vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "")
  stubNoKeyring()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("grupos de ajustes", () => {
  it("Brevo audita bajo brevo_settings/brevo y su clave física es la registrada", () => {
    expect(BREVO_SETTINGS_GROUP.entityType).toBe("brevo_settings")
    expect(BREVO_SETTINGS_GROUP.entityId).toBe("brevo")
    expect(BREVO_SETTINGS_GROUP.fields.apiKey).toEqual({ key: BREVO_KEY, secret: true })
  })

  it("el orden audita bajo email_routing_settings/email_routing y no es secreto", () => {
    expect(EMAIL_ROUTING_SETTINGS_GROUP.entityType).toBe("email_routing_settings")
    expect(EMAIL_ROUTING_SETTINGS_GROUP.entityId).toBe("email_routing")
    expect(EMAIL_ROUTING_SETTINGS_GROUP.fields.primary).toEqual({ key: PRIMARY_KEY, secret: false })
    expect(EMAIL_ROUTING_SETTINGS_GROUP.fields.secondary).toEqual({ key: SECONDARY_KEY, secret: false })
  })
})

describe("normalizePrimary / normalizeSecondary", () => {
  it("el principal acepta brevo y resend (sin importar mayúsculas ni espacios)", () => {
    expect(normalizePrimary("brevo")).toBe("brevo")
    expect(normalizePrimary("resend")).toBe("resend")
    expect(normalizePrimary("  Resend ")).toBe("resend")
  })

  it("el principal inválido o ausente cae a brevo", () => {
    expect(normalizePrimary(undefined)).toBe("brevo")
    expect(normalizePrimary(null)).toBe("brevo")
    expect(normalizePrimary("")).toBe("brevo")
    expect(normalizePrimary("sendgrid")).toBe("brevo")
    expect(normalizePrimary("none")).toBe("brevo")
  })

  it("el secundario acepta resend, brevo y none", () => {
    expect(normalizeSecondary("resend", "brevo")).toBe("resend")
    expect(normalizeSecondary("brevo", "resend")).toBe("brevo")
    expect(normalizeSecondary("none", "brevo")).toBe("none")
    expect(normalizeSecondary(" NONE ", "resend")).toBe("none")
  })

  it("el secundario inválido o ausente cae a resend", () => {
    expect(normalizeSecondary(undefined, "brevo")).toBe("resend")
    expect(normalizeSecondary("", "brevo")).toBe("resend")
    expect(normalizeSecondary("mailgun", "brevo")).toBe("resend")
  })

  it("si el secundario coincide con el principal queda en none", () => {
    expect(normalizeSecondary("brevo", "brevo")).toBe("none")
    expect(normalizeSecondary("resend", "resend")).toBe("none")
  })

  it("sin secundario válido, el respaldo es el otro proveedor", () => {
    expect(normalizeSecondary(undefined, "resend")).toBe("brevo")
    expect(normalizeSecondary("mailgun", "resend")).toBe("brevo")
  })
})

describe("readEmailDeliveryConfig · defectos y .env", () => {
  it("sin nada: Brevo → Resend, pero sin claves la cadena queda vacía", async () => {
    expect(await readEmailDeliveryConfig()).toEqual({
      primary: "brevo",
      secondary: "resend",
      chain: [],
      apiKeys: { brevo: "", resend: "" },
      providers: {
        brevo: { configured: false, unreadable: false },
        resend: { configured: false, unreadable: false },
      },
    })
  })

  it("con las dos claves del entorno envía por Brevo y respalda con Resend", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    const config = await readEmailDeliveryConfig()
    expect(config.chain).toEqual([
      { id: "brevo", apiKey: "xkeysib-env" },
      { id: "resend", apiKey: "re_env" },
    ])
    expect(config.apiKeys).toEqual({ brevo: "xkeysib-env", resend: "re_env" })
    expect(config.providers.brevo.configured).toBe(true)
    expect(config.providers.resend.configured).toBe(true)
  })

  it("recorta los espacios de las claves del entorno", async () => {
    vi.stubEnv("BREVO_API_KEY", "  xkeysib-env \n")
    vi.stubEnv("RESEND_API_KEY", " re_env ")
    expect((await readEmailDeliveryConfig()).apiKeys).toEqual({ brevo: "xkeysib-env", resend: "re_env" })
  })

  it("el orden sale del entorno: resend primero, brevo de respaldo", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "resend")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "brevo")
    const config = await readEmailDeliveryConfig()
    expect(config.primary).toBe("resend")
    expect(config.secondary).toBe("brevo")
    expect(config.chain.map((entry) => entry.id)).toEqual(["resend", "brevo"])
  })

  it("principal resend sin secundario explícito: el respaldo pasa a ser brevo", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "resend")
    const config = await readEmailDeliveryConfig()
    expect(config.secondary).toBe("brevo")
    expect(config.chain.map((entry) => entry.id)).toEqual(["resend", "brevo"])
  })
})

describe("readEmailDeliveryConfig · normalización", () => {
  it("valores inválidos en el entorno caen a los defectos", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "sendgrid")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "mailgun")
    const config = await readEmailDeliveryConfig()
    expect(config.primary).toBe("brevo")
    expect(config.secondary).toBe("resend")
    expect(config.chain.map((entry) => entry.id)).toEqual(["brevo", "resend"])
  })

  it("un valor inválido guardado cae al defecto (no al entorno: lo guardado ya ganó el campo)", async () => {
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "resend")
    mocks.rows = [{ key: PRIMARY_KEY, value: "sendgrid" }]
    expect((await readEmailDeliveryConfig()).primary).toBe("brevo")
  })

  it("principal igual a secundario deja el secundario en none", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "brevo")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "brevo")
    const config = await readEmailDeliveryConfig()
    expect(config.secondary).toBe("none")
    expect(config.chain).toEqual([{ id: "brevo", apiKey: "xkeysib-env" }])
  })

  it("secundario none: sólo el principal, aunque el otro tenga clave", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "none")
    const config = await readEmailDeliveryConfig()
    expect(config.secondary).toBe("none")
    expect(config.chain).toEqual([{ id: "brevo", apiKey: "xkeysib-env" }])
    // La clave sigue disponible para la prueba directa de ese proveedor.
    expect(config.apiKeys.resend).toBe("re_env")
  })
})

describe("readEmailDeliveryConfig · cadena de envío", () => {
  it("sólo trae a los proveedores con clave: sin Brevo, el envío va por Resend", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_env")
    const config = await readEmailDeliveryConfig()
    expect(config.chain).toEqual([{ id: "resend", apiKey: "re_env" }])
    expect(config.providers).toEqual({
      brevo: { configured: false, unreadable: false },
      resend: { configured: true, unreadable: false },
    })
  })

  it("sólo con Brevo, la cadena es Brevo solo", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    expect((await readEmailDeliveryConfig()).chain).toEqual([{ id: "brevo", apiKey: "xkeysib-env" }])
  })

  it("el principal sin clave se salta: el secundario sube al primer lugar", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "brevo")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "resend")
    expect((await readEmailDeliveryConfig()).chain.map((entry) => entry.id)).toEqual(["resend"])
  })

  it("ningún proveedor configurado: cadena vacía", async () => {
    const config = await readEmailDeliveryConfig()
    expect(config.chain).toEqual([])
    expect(config.providers.brevo.configured).toBe(false)
    expect(config.providers.resend.configured).toBe(false)
  })
})

describe("readEmailDeliveryConfig · lo guardado gana, campo por campo", () => {
  it("la clave de Brevo guardada gana sobre la del entorno", async () => {
    stubKeyring()
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored")]
    const config = await readEmailDeliveryConfig()
    expect(config.apiKeys.brevo).toBe("xkeysib-stored")
    expect(config.chain[0]).toEqual({ id: "brevo", apiKey: "xkeysib-stored" })
  })

  it("la clave de Resend guardada gana sobre la del entorno", async () => {
    stubKeyring()
    vi.stubEnv("RESEND_API_KEY", "re_env")
    mocks.rows = [storedSecret(RESEND_KEY, "re_stored")]
    expect((await readEmailDeliveryConfig()).apiKeys.resend).toBe("re_stored")
  })

  it("cada campo decide por su cuenta: principal guardado + secundario del entorno", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "brevo")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "none")
    mocks.rows = [{ key: PRIMARY_KEY, value: "resend" }]
    const config = await readEmailDeliveryConfig()
    expect(config.primary).toBe("resend") // guardado
    expect(config.secondary).toBe("none") // del entorno
    expect(config.chain.map((entry) => entry.id)).toEqual(["resend"])
  })

  it("el orden guardado gana sobre el entorno", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "brevo")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "resend")
    mocks.rows = [
      { key: PRIMARY_KEY, value: "resend" },
      { key: SECONDARY_KEY, value: "brevo" },
    ]
    expect((await readEmailDeliveryConfig()).chain.map((entry) => entry.id)).toEqual(["resend", "brevo"])
  })

  it("ignora una clave guardada en claro (sólo puede venir de una escritura a mano)", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    mocks.rows = [{ key: BREVO_KEY, value: "xkeysib-en-claro" }]
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-env")
  })

  it("un sobre ilegible de Brevo NO cae al entorno: sin clave y marcado unreadable", async () => {
    stubKeyring()
    const envelope = encryptDteSetting("xkeysib-stored", BREVO_KEY)
    vi.stubEnv("DTE_SETTINGS_KEYRING", JSON.stringify({ k2: Buffer.alloc(32, 9).toString("base64url") }))
    vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "k2")
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    mocks.rows = [{ key: BREVO_KEY, value: envelope }]

    const config = await readEmailDeliveryConfig()
    expect(config.apiKeys.brevo).toBe("")
    expect(config.providers.brevo).toEqual({ configured: false, unreadable: true })
    expect(JSON.stringify(config)).not.toContain("xkeysib-env")
    // La cadena sigue con el otro proveedor: el correo no se apaga.
    expect(config.chain).toEqual([{ id: "resend", apiKey: "re_env" }])
    expect(config.providers.resend.unreadable).toBe(false)
  })

  it("un sobre ilegible de Resend tampoco cae al entorno", async () => {
    stubKeyring()
    const envelope = encryptDteSetting("re_stored", RESEND_KEY)
    vi.stubEnv("DTE_SETTINGS_KEYRING", JSON.stringify({ k2: Buffer.alloc(32, 9).toString("base64url") }))
    vi.stubEnv("DTE_SETTINGS_ACTIVE_KEY_ID", "k2")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    mocks.rows = [{ key: RESEND_KEY, value: envelope }]
    const config = await readEmailDeliveryConfig()
    expect(config.apiKeys.resend).toBe("")
    expect(config.providers.resend).toEqual({ configured: false, unreadable: true })
  })

  it("si la BD no responde usa el entorno y lo deja en el log", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "none")
    mocks.failRead = true
    const config = await readEmailDeliveryConfig()
    expect(config.chain).toEqual([{ id: "brevo", apiKey: "xkeysib-env" }])
    expect(mocks.warnings.some((w) => w.includes("no se pudieron leer"))).toBe(true)
  })
})

describe("readEmailDeliveryConfig · caché de 30 s", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"))
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
  })

  it("dos lecturas hacen una sola recarga (una consulta por grupo)", async () => {
    await readEmailDeliveryConfig()
    await readEmailDeliveryConfig()
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD)
  })

  it("vuelve a consultar cuando pasan los 30 s", async () => {
    await readEmailDeliveryConfig()
    vi.advanceTimersByTime(29_000)
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD)
    vi.advanceTimersByTime(2_000)
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD * 2)
  })

  it("las lecturas simultáneas comparten una sola recarga", async () => {
    const results = await Promise.all([readEmailDeliveryConfig(), readEmailDeliveryConfig(), readEmailDeliveryConfig()])
    expect(mocks.selects).toBe(SELECTS_PER_LOAD)
    expect(new Set(results.map((result) => result.apiKeys.brevo))).toEqual(new Set(["xkeysib-env"]))
  })

  it("invalidateEmailDeliveryConfigCache fuerza una lectura nueva", async () => {
    await readEmailDeliveryConfig()
    invalidateEmailDeliveryConfigCache()
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD * 2)
  })

  it("una lectura que empezó antes de invalidar no repuebla la caché con el valor viejo", async () => {
    stubKeyring()
    let release!: () => void
    mocks.hold = new Promise<void>((resolve) => { release = resolve })

    const stale = readEmailDeliveryConfig() // toma la foto sin clave guardada y espera
    invalidateEmailDeliveryConfigCache()
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-new")]
    mocks.hold = null
    release()
    expect((await stale).apiKeys.brevo).toBe("xkeysib-env")

    // Si la lectura vieja hubiera repoblado la caché, esto devolvería xkeysib-env.
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-new")
    expect(mocks.selects).toBe(SELECTS_PER_LOAD * 2)
  })
})

describe("las escrituras dejan vigente lo nuevo de inmediato (invalidan la caché)", () => {
  it("guardar la clave de Brevo", async () => {
    stubKeyring()
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-env") // puebla la caché

    await saveBrevoSettings({ apiKey: "xkeysib-new" }, actor)
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-new")
  })

  it("guardar la clave de Resend (la caché es de esta configuración, no sólo la de Resend)", async () => {
    stubKeyring()
    vi.stubEnv("RESEND_API_KEY", "re_env")
    expect((await readEmailDeliveryConfig()).apiKeys.resend).toBe("re_env") // puebla la caché

    await saveResendSettings({ apiKey: "re_new" }, actor)
    expect((await readEmailDeliveryConfig()).apiKeys.resend).toBe("re_new")
  })

  it("restaurar la clave de Resend", async () => {
    stubKeyring()
    vi.stubEnv("RESEND_API_KEY", "re_env")
    mocks.rows = [storedSecret(RESEND_KEY, "re_stored")]
    expect((await readEmailDeliveryConfig()).apiKeys.resend).toBe("re_stored") // puebla la caché

    await clearResendSettings(actor)
    expect((await readEmailDeliveryConfig()).apiKeys.resend).toBe("re_env")
  })

  it("guardar el orden", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    vi.stubEnv("RESEND_API_KEY", "re_env")
    expect((await readEmailDeliveryConfig()).chain.map((entry) => entry.id)).toEqual(["brevo", "resend"]) // puebla

    await saveEmailRoutingSettings({ primary: "resend", secondary: "brevo" }, actor)
    expect((await readEmailDeliveryConfig()).chain.map((entry) => entry.id)).toEqual(["resend", "brevo"])
  })

  it("restaurar la clave de Brevo y restaurar el orden", async () => {
    stubKeyring()
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    mocks.rows = [
      storedSecret(BREVO_KEY, "xkeysib-stored"),
      { key: PRIMARY_KEY, value: "resend" },
    ]
    let config = await readEmailDeliveryConfig() // puebla la caché
    expect(config.apiKeys.brevo).toBe("xkeysib-stored")
    expect(config.primary).toBe("resend")

    await clearBrevoSettings(actor)
    config = await readEmailDeliveryConfig()
    expect(config.apiKeys.brevo).toBe("xkeysib-env")
    expect(config.primary).toBe("resend")

    await clearEmailRoutingSettings(actor)
    expect((await readEmailDeliveryConfig()).primary).toBe("brevo")
  })

  it("también cuando el guardado falla (no deja un valor dudoso en caché)", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD)
    await expect(saveBrevoSettings({ apiKey: "xkeysib-new" }, actor)).rejects.toThrow() // sin llavero
    await readEmailDeliveryConfig()
    expect(mocks.selects).toBe(SELECTS_PER_LOAD * 2)
  })
})

describe("readEmailDeliveryAdminStatus · lo que llega a la pantalla", () => {
  it("sin nada guardado ni en el entorno: defectos, sin claves, sin «Restaurar»", async () => {
    expect(await readEmailDeliveryAdminStatus()).toEqual({
      primary: "brevo",
      secondary: "resend",
      routingSource: { primary: "missing", secondary: "missing" },
      hasStoredRouting: false,
      providers: {
        brevo: { configured: false, source: "missing", hasStoredSettings: false },
        resend: { configured: false, source: "missing", hasStoredSettings: false },
      },
      canStoreSecrets: false,
    })
  })

  it("dice qué hay y de dónde viene, sin ninguna clave ni un prefijo", async () => {
    stubKeyring()
    vi.stubEnv("RESEND_API_KEY", "re_env_supersecretenv")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "none")
    mocks.rows = [
      storedSecret(BREVO_KEY, "xkeysib-supersecretstored"),
      { key: PRIMARY_KEY, value: "brevo" },
    ]
    const status = await readEmailDeliveryAdminStatus()
    expect(status).toEqual({
      primary: "brevo",
      secondary: "none",
      routingSource: { primary: "system_settings", secondary: "environment" },
      hasStoredRouting: true,
      providers: {
        brevo: { configured: true, source: "system_settings", hasStoredSettings: true },
        resend: { configured: true, source: "environment", hasStoredSettings: false },
      },
      canStoreSecrets: true,
    })
    const serialized = JSON.stringify(status)
    expect(serialized).not.toContain("supersecret")
    expect(serialized).not.toContain("xkeysib")
    expect(serialized).not.toContain("re_env")
  })

  it("normaliza igual que el envío: lo guardado inválido se muestra como el defecto", async () => {
    mocks.rows = [
      { key: PRIMARY_KEY, value: "resend" },
      { key: SECONDARY_KEY, value: "resend" },
    ]
    const status = await readEmailDeliveryAdminStatus()
    expect(status.primary).toBe("resend")
    expect(status.secondary).toBe("none")
  })

  it("no usa la caché: refleja de inmediato lo recién guardado", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    await readEmailDeliveryConfig() // puebla la caché
    stubKeyring()
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored")]
    expect((await readEmailDeliveryAdminStatus()).providers.brevo.source).toBe("system_settings")
  })

  it("sin llavero avisa que no se pueden guardar claves", async () => {
    expect((await readEmailDeliveryAdminStatus()).canStoreSecrets).toBe(false)
    stubKeyring()
    expect((await readEmailDeliveryAdminStatus()).canStoreSecrets).toBe(true)
  })
})

describe("saveBrevoSettings", () => {
  it("guarda la clave cifrada, sin rastro en claro", async () => {
    stubKeyring()
    const result = await saveBrevoSettings({ apiKey: "xkeysib-new" }, actor)
    expect(result).toEqual({ changed: true, updated: ["apiKey"], cleared: [] })

    const stored = mocks.rows.find((row) => row.key === BREVO_KEY)!
    expect(isEncryptedDteSetting(stored.value)).toBe(true)
    expect(stored.value).not.toContain("xkeysib-new")
  })

  it("recorta los espacios de lo pegado", async () => {
    stubKeyring()
    await saveBrevoSettings({ apiKey: "  xkeysib-new \n" }, actor)
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-new")
  })

  it("audita qué cambió, nunca la clave", async () => {
    stubKeyring()
    await saveBrevoSettings({ apiKey: "xkeysib-new" }, actor)
    expect(mocks.audits).toHaveLength(1)
    expect(mocks.audits[0]).toMatchObject({
      userId: "u1",
      userEmail: "admin@chome.cl",
      action: "update",
      entityType: "brevo_settings",
      entityId: "brevo",
      newState: { apiKeyUpdated: true },
    })
    expect(JSON.stringify(mocks.audits)).not.toContain("xkeysib-new")
  })

  it("un campo vacío conserva la clave guardada y no audita", async () => {
    stubKeyring()
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored")]
    const before = mocks.rows[0]!.value
    const result = await saveBrevoSettings({ apiKey: "" }, actor)
    expect(result.changed).toBe(false)
    expect(mocks.rows[0]!.value).toBe(before)
    expect(mocks.audits).toHaveLength(0)
  })

  it("sin llavero rechaza el guardado sin escribir ni auditar", async () => {
    await expect(saveBrevoSettings({ apiKey: "xkeysib-new" }, actor))
      .rejects.toMatchObject({ code: "SETTINGS_KEYRING_REQUIRED" })
    expect(mocks.rows).toEqual([])
    expect(mocks.audits).toEqual([])
  })

  it("«Borrar» retira la clave guardada y vuelve la del entorno", async () => {
    stubKeyring()
    vi.stubEnv("BREVO_API_KEY", "xkeysib-env")
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored")]
    const result = await saveBrevoSettings({ clearApiKey: true }, actor)
    expect(result).toEqual({ changed: true, updated: [], cleared: ["apiKey"] })
    expect(mocks.audits[0]).toMatchObject({ newState: { apiKeyCleared: true } })
    expect((await readEmailDeliveryConfig()).apiKeys.brevo).toBe("xkeysib-env")
  })

  it("escribir y borrar la clave a la vez se rechaza", async () => {
    stubKeyring()
    await expect(saveBrevoSettings({ apiKey: "xkeysib-new", clearApiKey: true }, actor))
      .rejects.toMatchObject({ code: "SETTINGS_FIELD_CONFLICT" })
    expect(mocks.rows).toEqual([])
  })
})

describe("clearBrevoSettings", () => {
  it("borra lo guardado, audita y devuelve el mando al entorno", async () => {
    stubKeyring()
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored"), storedSecret(RESEND_KEY, "re_stored")]
    expect(await clearBrevoSettings(actor)).toEqual({ changed: true })
    // Sólo Brevo: la clave de Resend y el orden son de otros grupos.
    expect(mocks.rows.map((row) => row.key)).toEqual([RESEND_KEY])
    expect(mocks.audits[0]).toMatchObject({ action: "delete", entityType: "brevo_settings", entityId: "brevo" })
  })

  it("sin nada guardado no cambia ni audita", async () => {
    expect(await clearBrevoSettings(actor)).toEqual({ changed: false })
    expect(mocks.audits).toEqual([])
  })

  it("funciona sin llavero: restaurar no necesita cifrar nada", async () => {
    stubKeyring()
    mocks.rows = [storedSecret(BREVO_KEY, "xkeysib-stored")]
    stubNoKeyring()
    expect(await clearBrevoSettings(actor)).toEqual({ changed: true })
  })
})

describe("saveEmailRoutingSettings", () => {
  it("guarda principal y secundario en claro, sin necesitar llavero", async () => {
    const result = await saveEmailRoutingSettings({ primary: "resend", secondary: "brevo" }, actor)
    expect(result.changed).toBe(true)
    expect(result.updated.sort()).toEqual(["primary", "secondary"])
    expect(mocks.rows).toEqual(expect.arrayContaining([
      { key: PRIMARY_KEY, value: "resend" },
      { key: SECONDARY_KEY, value: "brevo" },
    ]))
  })

  it("acepta none como secundario", async () => {
    await saveEmailRoutingSettings({ primary: "brevo", secondary: "none" }, actor)
    expect(mocks.rows.find((row) => row.key === SECONDARY_KEY)?.value).toBe("none")
    expect((await readEmailDeliveryAdminStatus()).secondary).toBe("none")
  })

  it("si ambos coinciden guarda none (lo guardado es lo que rige)", async () => {
    await saveEmailRoutingSettings({ primary: "resend", secondary: "resend" }, actor)
    expect(mocks.rows.find((row) => row.key === PRIMARY_KEY)?.value).toBe("resend")
    expect(mocks.rows.find((row) => row.key === SECONDARY_KEY)?.value).toBe("none")
  })

  it("rechaza un principal inválido sin escribir ni auditar", async () => {
    for (const primary of ["", "none", "sendgrid"]) {
      await expect(saveEmailRoutingSettings({ primary, secondary: "resend" }, actor))
        .rejects.toBeInstanceOf(EmailRoutingValidationError)
    }
    expect(mocks.rows).toEqual([])
    expect(mocks.audits).toEqual([])
  })

  it("rechaza un secundario inválido sin escribir ni auditar", async () => {
    for (const secondary of ["", "mailgun", "ninguno"]) {
      await expect(saveEmailRoutingSettings({ primary: "brevo", secondary }, actor))
        .rejects.toBeInstanceOf(EmailRoutingValidationError)
    }
    expect(mocks.rows).toEqual([])
    expect(mocks.audits).toEqual([])
  })

  it("el mensaje del rechazo dice qué valores valen", async () => {
    await expect(saveEmailRoutingSettings({ primary: "x", secondary: "none" }, actor))
      .rejects.toThrow(/principal.*brevo o resend/i)
    await expect(saveEmailRoutingSettings({ primary: "brevo", secondary: "x" }, actor))
      .rejects.toThrow(/secundario.*none/i)
  })

  it("audita los valores anterior y nuevo (no son secretos)", async () => {
    mocks.rows = [{ key: PRIMARY_KEY, value: "brevo" }]
    await saveEmailRoutingSettings({ primary: "resend", secondary: "brevo" }, actor)
    expect(mocks.audits).toHaveLength(1)
    expect(mocks.audits[0]).toMatchObject({
      action: "update",
      entityType: "email_routing_settings",
      entityId: "email_routing",
      oldState: { primary: "brevo" },
      newState: { primary: "resend", secondary: "brevo" },
    })
  })

  it("guardar lo mismo no cambia ni audita", async () => {
    await saveEmailRoutingSettings({ primary: "brevo", secondary: "resend" }, actor)
    mocks.audits = []
    const result = await saveEmailRoutingSettings({ primary: "brevo", secondary: "resend" }, actor)
    expect(result.changed).toBe(false)
    expect(mocks.audits).toEqual([])
  })
})

describe("clearEmailRoutingSettings", () => {
  it("borra el orden guardado y devuelve el mando al entorno", async () => {
    vi.stubEnv("EMAIL_PROVIDER_PRIMARY", "resend")
    vi.stubEnv("EMAIL_PROVIDER_SECONDARY", "brevo")
    mocks.rows = [
      { key: PRIMARY_KEY, value: "brevo" },
      { key: SECONDARY_KEY, value: "none" },
    ]
    expect(await clearEmailRoutingSettings(actor)).toEqual({ changed: true })
    expect(mocks.rows).toEqual([])
    expect(mocks.audits[0]).toMatchObject({ action: "delete", entityType: "email_routing_settings", entityId: "email_routing" })
    const config = await readEmailDeliveryConfig()
    expect(config.primary).toBe("resend")
    expect(config.secondary).toBe("brevo")
  })

  it("sin nada guardado no cambia ni audita", async () => {
    expect(await clearEmailRoutingSettings(actor)).toEqual({ changed: false })
    expect(mocks.audits).toEqual([])
  })
})
