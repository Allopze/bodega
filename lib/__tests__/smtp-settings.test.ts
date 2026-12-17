/**
 * Estado y prueba del envío de correo (Brevo principal, Resend de respaldo).
 *
 * - `getEmailDeliveryStatus` compone el estado seguro (origen, sin valor) con el
 *   remitente fijo, la ruta activa en orden y «¿sale algún correo?»: configurado
 *   es que ALGÚN proveedor de la ruta activa tenga clave. La precedencia
 *   guardado/entorno se prueba en `lib/services/__tests__/email-delivery-settings.test.ts`.
 * - `getLastDeliveryTest` lee la auditoría, con o sin filtro por proveedor.
 * - `testProviderConnection` prueba por UN proveedor, sin respaldo.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  readEmailDeliveryAdminStatus: vi.fn(),
  sendViaProvider: vi.fn(),
  rows: [] as Record<string, unknown>[],
}))

vi.mock("@/lib/services/email-delivery-settings", () => ({
  readEmailDeliveryAdminStatus: mocks.readEmailDeliveryAdminStatus,
}))

// La prueba directa pasa por `sendViaProvider` (sin respaldo), no por `sendEmail`.
vi.mock("@/lib/email/smtp", () => ({
  sendViaProvider: mocks.sendViaProvider,
}))

// `and`/`eq` se envuelven para poder ver QUÉ se filtró sin armar un Postgres.
vi.mock("drizzle-orm", async (importOriginal) => {
  const original = await importOriginal<typeof import("drizzle-orm")>()
  return { ...original, and: vi.fn(original.and), eq: vi.fn(original.eq) }
})

const select = vi.hoisted(() => vi.fn())
vi.mock("@/db", () => ({ db: { select } }))

import { and, eq } from "drizzle-orm"
import { auditLog } from "@/db/schema"
import {
  getEmailDeliveryStatus,
  getLastDeliveryTest,
  testProviderConnection,
} from "@/lib/services/smtp-settings"

type Provider = { configured: boolean; source: string; hasStoredSettings: boolean }
const provider = (configured: boolean, source = configured ? "environment" : "missing"): Provider => ({
  configured, source, hasStoredSettings: source === "system_settings",
})

function deliveryStatus(over: Record<string, unknown> = {}) {
  return {
    primary: "brevo",
    secondary: "resend",
    routingSource: { primary: "missing", secondary: "missing" },
    hasStoredRouting: false,
    providers: { brevo: provider(true), resend: provider(true) },
    canStoreSecrets: true,
    ...over,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.rows = []
  // select().from().where().orderBy().limit() → mocks.rows
  const chain: Record<string, unknown> = {}
  for (const method of ["from", "where", "orderBy"]) chain[method] = vi.fn(() => chain)
  chain.limit = vi.fn(async () => mocks.rows)
  select.mockReturnValue(chain)
})

describe("getEmailDeliveryStatus", () => {
  it("suma el remitente fijo y la ruta en orden al estado seguro de la pantalla", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(deliveryStatus())
    const status = await getEmailDeliveryStatus()
    expect(status).toMatchObject({
      primary: "brevo",
      secondary: "resend",
      route: ["brevo", "resend"],
      configured: true,
      from: "plataforma@portalchome.cl",
      canStoreSecrets: true,
    })
  })

  it("la ruta respeta el orden elegido: Resend primero, Brevo de respaldo", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(deliveryStatus({ primary: "resend", secondary: "brevo" }))
    expect((await getEmailDeliveryStatus()).route).toEqual(["resend", "brevo"])
  })

  it("sin respaldo la ruta es sólo el principal", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(deliveryStatus({ secondary: "none" }))
    expect((await getEmailDeliveryStatus()).route).toEqual(["brevo"])
  })

  it("la ruta muestra a los proveedores aunque no tengan clave", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(
      deliveryStatus({ providers: { brevo: provider(false), resend: provider(false) } }),
    )
    const status = await getEmailDeliveryStatus()
    expect(status.route).toEqual(["brevo", "resend"])
    expect(status.configured).toBe(false)
  })

  it("configurado si basta UN proveedor de la ruta con clave (sólo el respaldo)", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(
      deliveryStatus({ providers: { brevo: provider(false), resend: provider(true) } }),
    )
    expect((await getEmailDeliveryStatus()).configured).toBe(true)
  })

  it("configurado si basta sólo el principal con clave", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(
      deliveryStatus({ providers: { brevo: provider(true), resend: provider(false) } }),
    )
    expect((await getEmailDeliveryStatus()).configured).toBe(true)
  })

  it("la clave de un proveedor fuera de la ruta no cuenta: no enviaría nada", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(
      deliveryStatus({ secondary: "none", providers: { brevo: provider(false), resend: provider(true) } }),
    )
    const status = await getEmailDeliveryStatus()
    expect(status.route).toEqual(["brevo"])
    expect(status.configured).toBe(false)
  })

  it("no expone ninguna parte de una clave", async () => {
    mocks.readEmailDeliveryAdminStatus.mockResolvedValue(deliveryStatus())
    const status = await getEmailDeliveryStatus()
    expect(JSON.stringify(status)).not.toMatch(/apiKey|api_key/i)
  })
})

describe("getLastDeliveryTest", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    entityId: "brevo",
    newState: JSON.stringify({
      attemptedAt: "2026-12-01T10:00:00.000Z",
      recipient: "admin@chome.cl",
      result: "sent",
    }),
    ...over,
  })

  it("sin pruebas devuelve null", async () => {
    expect(await getLastDeliveryTest()).toBeNull()
  })

  it("sin argumento toma la última de cualquier proveedor y dice cuál fue", async () => {
    mocks.rows = [row()]
    const test = await getLastDeliveryTest()
    expect(test).toEqual({
      attemptedAt: "2026-12-01T10:00:00.000Z",
      recipient: "admin@chome.cl",
      ok: true,
      error: null,
      provider: "brevo",
    })
    // Sólo filtra por tipo de entidad: no se combina con ningún proveedor.
    expect(eq).toHaveBeenCalledTimes(1)
    expect(eq).toHaveBeenCalledWith(auditLog.entityType, "smtp_delivery_test")
    expect(and).not.toHaveBeenCalled()
  })

  it("con un proveedor filtra además por su entityId", async () => {
    mocks.rows = [row({ entityId: "resend" })]
    const test = await getLastDeliveryTest("resend")
    expect(eq).toHaveBeenCalledWith(auditLog.entityType, "smtp_delivery_test")
    expect(eq).toHaveBeenCalledWith(auditLog.entityId, "resend")
    expect(and).toHaveBeenCalledTimes(1)
    expect(test?.provider).toBe("resend")
  })

  it("las pruebas viejas, hechas antes de Brevo, ya traen entityId «resend»", async () => {
    mocks.rows = [row({ entityId: "resend" })]
    expect((await getLastDeliveryTest("resend"))?.provider).toBe("resend")
  })

  it("una fila con un entityId desconocido no inventa proveedor", async () => {
    mocks.rows = [row({ entityId: "smtp-legacy" })]
    expect((await getLastDeliveryTest())?.provider).toBeNull()
  })

  it("una prueba fallida trae el error", async () => {
    mocks.rows = [row({
      newState: JSON.stringify({ attemptedAt: "2026-12-01T10:00:00.000Z", recipient: "a@x.cl", result: "failed", error: "Dominio no verificado" }),
    })]
    const test = await getLastDeliveryTest("brevo")
    expect(test).toMatchObject({ ok: false, error: "Dominio no verificado" })
  })

  it("un newState corrupto no tumba la pantalla de diagnóstico", async () => {
    mocks.rows = [row({ newState: "{no es json" })]
    const test = await getLastDeliveryTest()
    expect(test).toMatchObject({ ok: false, recipient: null, error: null, provider: "brevo" })
  })
})

describe("testProviderConnection", () => {
  it("envía por el proveedor pedido, a quien se pidió, sin respaldo", async () => {
    mocks.sendViaProvider.mockResolvedValue({ sent: true })
    const result = await testProviderConnection("brevo", "admin@example.cl")
    expect(result).toEqual({ ok: true })
    expect(mocks.sendViaProvider).toHaveBeenCalledTimes(1)
    expect(mocks.sendViaProvider).toHaveBeenCalledWith(
      "brevo",
      expect.objectContaining({ to: "admin@example.cl", subject: "Correo de prueba de Plataforma Chome" }),
    )
  })

  it("el cuerpo de la prueba nombra al proveedor probado", async () => {
    mocks.sendViaProvider.mockResolvedValue({ sent: true })
    await testProviderConnection("brevo", "admin@example.cl")
    const brevoText = mocks.sendViaProvider.mock.lastCall?.[1]?.text
    await testProviderConnection("resend", "admin@example.cl")
    const resendText = mocks.sendViaProvider.mock.lastCall?.[1]?.text
    expect(brevoText).toContain("que Brevo está correctamente configurado")
    expect(brevoText).not.toContain("Resend")
    expect(resendText).toContain("que Resend está correctamente configurado")
  })

  it("devuelve el motivo del proveedor cuando falla", async () => {
    mocks.sendViaProvider.mockResolvedValue({ sent: false, reason: "Clave de Brevo no configurada" })
    expect(await testProviderConnection("brevo", "admin@example.cl")).toEqual({
      ok: false,
      error: "Clave de Brevo no configurada",
    })
  })
})
