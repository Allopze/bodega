import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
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

const USER = "user-rate-versions"
const KEY = "test.rate"

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "Rate Tester",
    email: "rates@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
})

beforeEach(async () => {
  await testDb.delete(schema.settingRateVersions).where(eq(schema.settingRateVersions.key, KEY))
})

describe("vigencias de tasas", () => {
  it("lee la vigencia correcta según la fecha y cae al fallback antes de la primera", async () => {
    const { getRateAt } = await import("@/lib/settings/versioned-rates")
    await testDb.insert(schema.settingRateVersions).values([
      { key: KEY, effectiveFrom: "2024-01-01", value: "10.0000" },
      { key: KEY, effectiveFrom: "2025-01-01", value: "20.0000" },
      { key: KEY, effectiveFrom: "2026-06-01", value: "30.0000" },
    ])

    await expect(getRateAt(KEY, "2023-12-31", 1)).resolves.toBe(1)
    await expect(getRateAt(KEY, "2024-06-01", 1)).resolves.toBe(10)
    await expect(getRateAt(KEY, "2025-01-01", 1)).resolves.toBe(20)
    await expect(getRateAt(KEY, "2026-12-31", 1)).resolves.toBe(30)
  })

  it("agrega una vigencia futura, audita y rechaza duplicados y fechas pasadas", async () => {
    const { addRateVersion, listRateVersions } = await import("@/lib/settings/versioned-rates")

    const created = await addRateVersion(
      { key: KEY, effectiveFrom: "2027-01-01", value: 15, note: "Ley 21.000" },
      { userId: USER, userEmail: "rates@chome.cl" },
    )
    expect(created.value).toBe(15)

    await expect(
      addRateVersion(
        { key: KEY, effectiveFrom: "2027-01-01", value: 16 },
        { userId: USER },
      ),
    ).rejects.toThrow("Ya existe una vigencia")

    await expect(
      addRateVersion(
        { key: KEY, effectiveFrom: "2020-01-01", value: 16 },
        { userId: USER },
      ),
    ).rejects.toThrow("No se puede agregar una vigencia pasada")

    const versions = await listRateVersions(KEY)
    expect(versions.map((row) => row.effectiveFrom)).toEqual(["2027-01-01"])

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "setting_rate_version"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({ key: KEY, value: 15 })
  })

  it("solo corrige o elimina vigencias futuras", async () => {
    const { updateFutureRateVersion, removeFutureRateVersion } = await import("@/lib/settings/versioned-rates")

    await testDb.insert(schema.settingRateVersions).values({
      key: KEY,
      effectiveFrom: "2027-02-01",
      value: "18.0000",
    })

    const updated = await updateFutureRateVersion(
      { key: KEY, effectiveFrom: "2027-02-01", value: 19, note: "corrección" },
      { userId: USER },
    )
    expect(updated.value).toBe(19)

    await expect(
      updateFutureRateVersion(
        { key: KEY, effectiveFrom: "2024-01-01", value: 19 },
        { userId: USER },
      ),
    ).rejects.toThrow("Solo se puede corregir una vigencia futura")

    await removeFutureRateVersion({ key: KEY, effectiveFrom: "2027-02-01" }, { userId: USER })
    const [remaining] = await testDb
      .select()
      .from(schema.settingRateVersions)
      .where(and(eq(schema.settingRateVersions.key, KEY), eq(schema.settingRateVersions.effectiveFrom, "2027-02-01")))
    expect(remaining).toBeUndefined()
  })
})
