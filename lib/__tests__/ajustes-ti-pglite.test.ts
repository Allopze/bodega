import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const USER = "user-ti-settings"
const ACTOR = { userId: USER, userEmail: "ti@chome.cl" }

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "TI Tester",
    email: "ti@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
})

beforeEach(async () => {
  await testDb.delete(schema.systemSettings)
})

describe("SLA de TI", () => {
  it("parte con 24/48/120/240 h y 24 h de aviso", async () => {
    const { getTiSlaSettings } = await import("@/lib/settings/ti")
    await expect(getTiSlaSettings()).resolves.toEqual({
      hours: { critica: 24, alta: 48, normal: 120, baja: 240 },
      warningHours: 24,
    })
  })

  it("guarda horas custom y las usa al calcular el vencimiento de un ticket nuevo", async () => {
    const { updateTiSlaSettings } = await import("@/lib/settings/ti")
    const { computeTicketDueAt, ticketSlaStage } = await import("@/lib/services/ti/ticket-sla")

    const sla = await updateTiSlaSettings(
      { hours: { critica: 12, alta: 24, normal: 72, baja: 120 }, warningHours: 6 },
      ACTOR,
    )
    expect(sla.hours.critica).toBe(12)
    expect(sla.warningHours).toBe(6)

    const from = "2026-12-10T12:00:00.000Z"
    expect(computeTicketDueAt("critica", from, sla.hours)).toBe("2026-12-11T00:00:00.000Z")
    expect(ticketSlaStage("2026-12-10T16:00:00.000Z", new Date(from), 6)).toBe("due_soon")
    expect(ticketSlaStage("2026-12-10T20:00:00.000Z", new Date(from), 6)).toBe("on_track")

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "ti_settings"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      "ti.sla.hours_critical": "12",
      "ti.sla.warning_hours": "6",
    })
  })

  it("rechaza un aviso previo fuera de rango", async () => {
    const { updateTiSlaSettings } = await import("@/lib/settings/ti")
    await expect(updateTiSlaSettings({ warningHours: 0 }, ACTOR)).rejects.toThrow("entre 1")
  })
})

describe("avisos de TI", () => {
  it("guarda los cuatro umbrales y los devuelve", async () => {
    const { getTiAlertSettings, getTiRepairStuckDays, updateTiAlertSettings } = await import("@/lib/settings/ti")
    await expect(getTiAlertSettings()).resolves.toEqual({
      warrantyDays: 30,
      licenseDays: 14,
      repairDays: 14,
      staleTicketDays: 5,
    })
    await updateTiAlertSettings({ warrantyDays: 45, licenseDays: 20, repairDays: 21, staleTicketDays: 8 }, ACTOR)
    await expect(getTiAlertSettings()).resolves.toEqual({
      warrantyDays: 45,
      licenseDays: 20,
      repairDays: 21,
      staleTicketDays: 8,
    })
    await expect(getTiRepairStuckDays()).resolves.toBe(21)
  })
})

describe("umbrales de Analítica", () => {
  it("parte con los defaults y guarda los tres valores con auditoría", async () => {
    const { getAnalyticsSettings, updateAnalyticsSettings } = await import("@/lib/settings/analytics")
    await expect(getAnalyticsSettings()).resolves.toEqual({
      vehicleMonthlyAnomalyAmount: 5_000_000,
      supplierConcentrationPct: 60,
      eppRecurringDeliveryCount: 3,
    })

    await updateAnalyticsSettings(
      { vehicleMonthlyAnomalyAmount: 7_500_000, supplierConcentrationPct: 75, eppRecurringDeliveryCount: 4 },
      ACTOR,
    )
    await expect(getAnalyticsSettings()).resolves.toEqual({
      vehicleMonthlyAnomalyAmount: 7_500_000,
      supplierConcentrationPct: 75,
      eppRecurringDeliveryCount: 4,
    })

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "analytics_settings"))
    expect(audits).toHaveLength(1)
  })

  it("rechaza concentración sobre 100 y recurrencia bajo 1", async () => {
    const { updateAnalyticsSettings } = await import("@/lib/settings/analytics")
    await expect(updateAnalyticsSettings({ supplierConcentrationPct: 101 }, ACTOR)).rejects.toThrow("entre 0 y 100")
    await expect(updateAnalyticsSettings({ eppRecurringDeliveryCount: 0 }, ACTOR)).rejects.toThrow("entre 1")
  })
})
