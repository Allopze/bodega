import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import path from "node:path"
import type { Session } from "next-auth"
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

const USER = "user-purchasing-settings"
const ACTOR = { userId: USER, userEmail: "compras@chome.cl" }

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "Compras Tester",
    email: "compras@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
})

beforeEach(async () => {
  await testDb.delete(schema.approvalTiers)
  await testDb.delete(schema.systemSettings)
  await testDb.delete(schema.auditLog)
})

function sessionWith(permissions: string[]): Session {
  return { user: { id: USER, permissions } } as unknown as Session
}

describe("reglas de cotización", () => {
  it("parte con 3 cotizaciones y sin umbral para servicios", async () => {
    const { getQuotationRules } = await import("@/lib/settings/purchasing")
    await expect(getQuotationRules()).resolves.toEqual({ minCount: 3, servicesThresholdClp: 0 })
  })

  it("guarda y audita el mínimo y el umbral de servicios", async () => {
    const { getQuotationRules, updateQuotationRules } = await import("@/lib/settings/purchasing")

    await updateQuotationRules({ minCount: 5, servicesThresholdClp: 250_000 }, ACTOR)
    await expect(getQuotationRules()).resolves.toEqual({ minCount: 5, servicesThresholdClp: 250_000 })

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "purchasing_settings"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      "purchasing.quotation.min_count": "5",
      "purchasing.quotation.services_threshold_clp": "250000",
    })
  })

  it("rechaza valores fuera de rango", async () => {
    const { updateQuotationRules } = await import("@/lib/settings/purchasing")
    await expect(updateQuotationRules({ minCount: 0 }, ACTOR)).rejects.toThrow("entre 1 y 10")
    await expect(updateQuotationRules({ servicesThresholdClp: -1 }, ACTOR)).rejects.toThrow("entre 0")
  })

  it("guarda los días de atraso de una OC", async () => {
    const { getOcOverdueDays, updateOcOverdueDays } = await import("@/lib/settings/purchasing")
    await expect(getOcOverdueDays()).resolves.toBe(7)
    await expect(updateOcOverdueDays(12, ACTOR)).resolves.toBe(12)
    await expect(getOcOverdueDays()).resolves.toBe(12)
    await expect(updateOcOverdueDays(0, ACTOR)).rejects.toThrow("entre 1 y 90")
  })
})

describe("matriz de aprobación por monto", () => {
  it("resuelve el tramo y exige el permiso configurado", async () => {
    const {
      assertApprovalAllowed,
      createApprovalTier,
      resolveApprovalTier,
    } = await import("@/lib/settings/approvals")

    const low = await createApprovalTier(
      { requestType: "repuestos", minAmountClp: 0, maxAmountClp: 500_000, requiredPermission: "repuestos:approve" },
      ACTOR,
    )
    const high = await createApprovalTier(
      { requestType: "repuestos", minAmountClp: 500_001, maxAmountClp: null, requiredPermission: "approvals:approve" },
      ACTOR,
    )

    await expect(resolveApprovalTier("repuestos", 100_000)).resolves.toMatchObject({
      allowed: true,
      auditTier: low.id,
    })
    await expect(resolveApprovalTier("repuestos", 900_000)).resolves.toMatchObject({
      allowed: true,
      auditTier: high.id,
    })

    await expect(assertApprovalAllowed(sessionWith(["repuestos:approve"]), "repuestos", 900_000)).resolves.toMatchObject({
      allowed: false,
      tier: { id: high.id },
    })
    await expect(assertApprovalAllowed(sessionWith(["approvals:approve"]), "repuestos", 900_000)).resolves.toMatchObject({
      allowed: true,
      tier: { id: high.id },
    })
  })

  it("un monto desconocido no bloquea y queda como unknown si hay matriz", async () => {
    const { createApprovalTier, resolveApprovalTier } = await import("@/lib/settings/approvals")
    await createApprovalTier(
      { requestType: "*", minAmountClp: 0, maxAmountClp: null, requiredPermission: "approvals:approve" },
      ACTOR,
    )

    await expect(resolveApprovalTier("epp", null)).resolves.toMatchObject({ allowed: true, auditTier: "unknown" })
  })

  it("rechaza tramos solapados y audita alta/baja", async () => {
    const { createApprovalTier, deleteApprovalTier } = await import("@/lib/settings/approvals")
    const tier = await createApprovalTier(
      { requestType: "servicios", minAmountClp: 0, maxAmountClp: 100_000, requiredPermission: "approvals:approve" },
      ACTOR,
    )
    await expect(createApprovalTier(
      { requestType: "servicios", minAmountClp: 50_000, maxAmountClp: 200_000, requiredPermission: "approvals:approve" },
      ACTOR,
    )).rejects.toThrow("se solapa")

    await deleteApprovalTier(tier.id, ACTOR)
    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "approval_tier"))
    expect(audits.map((row) => row.action)).toEqual(["create", "delete"])
  })
})
