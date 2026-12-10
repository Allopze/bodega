/**
 * Ajustes de negocio › Bodega y Facturación (frente WS6).
 *
 *  - Retroactividad de entregas (`warehouse.delivery_backdating_days`): 0, 90 y
 *    180 días en la validación pura, y el servicio real leyendo el ajuste.
 *  - Conciliación de pagos (`billing.match.*`): 1.000 / 60 por defecto, el
 *    `.env` como respaldo y valores propios que cambian lo que el motor
 *    propone.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const {
  getWarehouseBackdatingDays,
  updateWarehouseBackdatingDays,
} = await import("@/lib/settings/warehouse")
const {
  getBillingMatchSettings,
  updateBillingMatchSettings,
} = await import("@/lib/settings/billing")
const { loadReconciliationConfig, readReconciliationConfig } = await import("@/lib/services/billing/config")
const { proposeMatches } = await import("@/lib/services/billing/reconciliation")
const { registerWorkerStockDeliveryOnce } = await import("@/lib/services/deliveries")
const {
  earliestDeliveryDate,
  backdatedDeliveryMessage,
  workerStockDeliverySchemaWithMax,
  MAX_DELIVERY_BACKDATING_DAYS,
} = await import("@/lib/validation/operations")

const USER = "user-ajustes-bodega"
const ACTOR = { userId: USER, userEmail: "bodega@chome.cl" }
const ENV_KEYS = ["BILLING_MATCH_AMOUNT_TOLERANCE_CLP", "BILLING_MATCH_DATE_WINDOW_DAYS"] as const

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "Ajustes Bodega",
    email: "bodega@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
})

beforeEach(async () => {
  await testDb.delete(schema.systemSettings)
})

// El `.env` de los tests no declara estas claves, pero un test las fija: se
// restauran siempre para no fugar el respaldo al siguiente caso.
afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key]
})

/* ── Bodega: retroactividad de entregas ──────────────────────────────────── */

describe("retroactividad de entregas (warehouse.delivery_backdating_days)", () => {
  it("lee 90 días cuando no hay nada guardado", async () => {
    await expect(getWarehouseBackdatingDays()).resolves.toBe(MAX_DELIVERY_BACKDATING_DAYS)
    await expect(getWarehouseBackdatingDays()).resolves.toBe(90)
  })

  it("con 0 días sólo se admite hoy y el mensaje lo dice", async () => {
    await updateWarehouseBackdatingDays(0, ACTOR)
    const today = "2026-12-10"
    expect(earliestDeliveryDate(today, 0)).toBe(today)
    const message = backdatedDeliveryMessage(today, 0)
    expect(message).toContain("0 días de retroactividad")
    expect(message).toContain(today)
  })

  it("con 90 y con 180 días mueve el borde y lo nombra en el mensaje", () => {
    const today = "2026-12-10"
    expect(earliestDeliveryDate(today, 90)).toBe("2026-09-11")
    expect(earliestDeliveryDate(today, 180)).toBe("2026-06-13")
    expect(backdatedDeliveryMessage(today, 180)).toContain("180 días de retroactividad")
    expect(backdatedDeliveryMessage(today, 180)).toContain("2026-06-13")
    // El mensaje ya no remite a un ajuste inexistente: nombra la pantalla real.
    expect(backdatedDeliveryMessage(today, 180)).toContain("Parámetros de negocio › Bodega")
    expect(backdatedDeliveryMessage(today, 180)).not.toContain("confirme el plazo")
  })

  it("valida el plazo puro contra el máximo recibido, sin leer la BD", () => {
    const today = "2026-12-10"
    const old120 = addDaysToPlainDate(today, -120)
    const withDefault = workerStockDeliverySchemaWithMax(90).safeParse({
      sourceWorksiteId: "ws", workerId: "wk", deliveredAt: old120, items: [{ productId: "p", quantity: 1 }],
    })
    expect(withDefault.success).toBe(false)
    if (withDefault.success) throw new Error("el esquema debía rechazar 120 días con un máximo de 90")
    expect(withDefault.error.issues[0]?.message).toContain("90 días de retroactividad")

    const with180 = workerStockDeliverySchemaWithMax(180).safeParse({
      sourceWorksiteId: "ws", workerId: "wk", deliveredAt: old120, items: [{ productId: "p", quantity: 1 }],
    })
    expect(with180.success).toBe(true)
  })

  it("el servicio real respeta el ajuste al validar la fecha", async () => {
    const old120 = addDaysToPlainDate(todayInChile(), -120)
    const input = {
      sourceWorksiteId: "bodega-inexistente",
      workerId: "trabajador-inexistente",
      deliveredBy: USER,
      deliveredAt: old120,
      items: [{ productId: "producto-inexistente", quantity: 1 }],
    }

    await updateWarehouseBackdatingDays(90, ACTOR)
    await expect(registerWorkerStockDeliveryOnce(input)).rejects.toThrow(/La entrega no puede fecharse antes del/)

    // Con 180 días la fecha pasa la cota de retroactividad y el servicio sigue
    // hasta la validación de la bodega: otra prueba de que leyó el ajuste.
    await updateWarehouseBackdatingDays(180, ACTOR)
    await expect(registerWorkerStockDeliveryOnce(input)).rejects.toThrow(/Bodega de origen no disponible/)
    await expect(registerWorkerStockDeliveryOnce(input)).rejects.not.toThrow(/retroactividad/)
  })

  it("rechaza plazos fuera de 0 a 365 o no enteros", async () => {
    await expect(updateWarehouseBackdatingDays(-1, ACTOR)).rejects.toThrow(/entre 0 y 365/)
    await expect(updateWarehouseBackdatingDays(366, ACTOR)).rejects.toThrow(/entre 0 y 365/)
    await expect(updateWarehouseBackdatingDays(30.5, ACTOR)).rejects.toThrow(/entero/)
  })
})

/* ── Facturación: conciliación de pagos ──────────────────────────────────── */

const INVOICE = {
  id: "inv-1",
  folio: 1234,
  counterpartyTaxId: "76123456-7",
  counterpartyName: "Cliente Ejemplo SpA",
  issueDate: "2026-01-01",
  dueDate: "2026-02-01",
  currency: "CLP",
  totalAmount: 100_000,
  paidAmount: 0,
}

/** Forma de la transacción bancaria que consume `proposeMatches`. */
type BankTransaction = {
  id: string
  transactionDate: string
  amount: number
  currency: string
  description: string | null
  counterpartyName: string | null
  counterpartyTaxId: string | null
  allocatedAmount: number
}

const transaction = (overrides: Partial<BankTransaction> = {}): BankTransaction => ({
  id: "tx-1",
  transactionDate: "2026-02-01",
  amount: 100_000,
  currency: "CLP",
  description: null,
  counterpartyName: "Cliente Ejemplo SpA",
  counterpartyTaxId: "76123456-7",
  allocatedAmount: 0,
  ...overrides,
})

const propose = async (transactions: ReturnType<typeof transaction>[]) => {
  const config = await loadReconciliationConfig()
  return {
    config,
    candidates: proposeMatches([INVOICE], transactions, {
      amountTolerance: config.amountToleranceClp,
      dateWindowDays: config.dateWindowDays,
    }),
  }
}

describe("conciliación de pagos (billing.match.*)", () => {
  it("lee 1.000 y 60 por defecto (sin BD y sin .env)", async () => {
    expect(readReconciliationConfig()).toEqual({ amountToleranceClp: 1_000, dateWindowDays: 60 })
    await expect(loadReconciliationConfig()).resolves.toEqual({ amountToleranceClp: 1_000, dateWindowDays: 60 })
    await expect(getBillingMatchSettings()).resolves.toEqual({ amountToleranceClp: 1_000, dateWindowDays: 60 })
  })

  it("usa el .env como respaldo cuando no hay nada guardado", async () => {
    process.env.BILLING_MATCH_AMOUNT_TOLERANCE_CLP = "700"
    process.env.BILLING_MATCH_DATE_WINDOW_DAYS = "45"
    await expect(loadReconciliationConfig()).resolves.toEqual({ amountToleranceClp: 700, dateWindowDays: 45 })
  })

  it("lo guardado gana sobre el .env, se audita y cambia lo que el motor propone", async () => {
    // Con 1.000 de tolerancia, una diferencia de 1.500 no calza.
    const before = await propose([transaction({ amount: 101_500 })])
    expect(before.candidates).toHaveLength(0)

    await updateBillingMatchSettings({ amountToleranceClp: 2_500, dateWindowDays: 30 }, ACTOR)
    process.env.BILLING_MATCH_AMOUNT_TOLERANCE_CLP = "700" // el respaldo ya no manda
    await expect(loadReconciliationConfig()).resolves.toEqual({ amountToleranceClp: 2_500, dateWindowDays: 30 })

    const after = await propose([transaction({ amount: 101_500 })])
    expect(after.candidates).toHaveLength(1)
    expect(after.candidates[0]?.evidence.join(" ")).toContain("monto")
    // El monto propuesto nunca supera el saldo de la factura.
    expect(after.candidates[0]?.matchedAmount).toBe(100_000)

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "billing_settings"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      "billing.match.amount_tolerance_clp": "2500",
      "billing.match.date_window_days": "30",
    })
  })

  it("la ventana de fechas decide si la distancia cuenta como evidencia", async () => {
    // 45 días después del vencimiento: con 60 entra como evidencia; con 30, no.
    const late = transaction({ transactionDate: "2026-03-18" })
    const wide = await propose([late])
    expect(wide.config.dateWindowDays).toBe(60)
    expect(wide.candidates[0]?.evidence.join(" ")).toContain("La fecha del movimiento está a 45 días")

    await updateBillingMatchSettings({ amountToleranceClp: 1_000, dateWindowDays: 30 }, ACTOR)
    const narrow = await propose([late])
    expect(narrow.candidates[0]?.evidence.join(" ")).not.toContain("está a 45 días")
    expect(narrow.candidates[0]?.warnings.join(" ")).toContain("fuera de la ventana habitual")
  })

  it("rechaza montos y ventanas fuera de rango", async () => {
    await expect(updateBillingMatchSettings({ amountToleranceClp: -1, dateWindowDays: 60 }, ACTOR)).rejects.toThrow(/entre 0 y 100\.000/)
    await expect(updateBillingMatchSettings({ amountToleranceClp: 100_001, dateWindowDays: 60 }, ACTOR)).rejects.toThrow(/entre 0 y 100\.000/)
    await expect(updateBillingMatchSettings({ amountToleranceClp: 1_000, dateWindowDays: 0 }, ACTOR)).rejects.toThrow(/entre 1 y 365/)
    await expect(updateBillingMatchSettings({ amountToleranceClp: 1_000, dateWindowDays: 366 }, ACTOR)).rejects.toThrow(/entre 1 y 365/)
  })
})
