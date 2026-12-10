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

const USER = "user-settings-core"

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "Settings Tester",
    email: "settings@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
})

beforeEach(async () => {
  await testDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, "test.settings.alpha"))
  await testDb.delete(schema.systemSettings).where(eq(schema.systemSettings.key, "test.settings.beta"))
})

describe("settings core", () => {
  it("lee el default cuando la clave no existe", async () => {
    const { getNumberSetting } = await import("@/lib/settings/core")
    await expect(getNumberSetting("test.settings.alpha", { default: 5 })).resolves.toBe(5)
  })

  it("hace upsert, lee de vuelta y audita old/new", async () => {
    const { getNumberSetting, updateSettings } = await import("@/lib/settings/core")

    await updateSettings(
      [{ key: "test.settings.alpha", value: 7 }],
      { actor: { userId: USER, userEmail: "settings@chome.cl" }, entityType: "test_settings" },
    )
    await expect(getNumberSetting("test.settings.alpha", { default: 0 })).resolves.toBe(7)

    await updateSettings(
      [{ key: "test.settings.alpha", value: 9 }],
      { actor: { userId: USER, userEmail: "settings@chome.cl" }, entityType: "test_settings" },
    )
    await expect(getNumberSetting("test.settings.alpha", { default: 0 })).resolves.toBe(9)

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "test_settings"))
    expect(audits).toHaveLength(2)
    expect(JSON.parse(audits[1]!.oldState!)).toEqual({ "test.settings.alpha": "7" })
    expect(JSON.parse(audits[1]!.newState!)).toEqual({ "test.settings.alpha": "9" })
  })

  it("acota al rango y degrada al default ante basura", async () => {
    const { getNumberSetting, updateSettings } = await import("@/lib/settings/core")

    await updateSettings(
      [
        { key: "test.settings.alpha", value: 500 },
        { key: "test.settings.beta", value: "no-es-numero" },
      ],
      { actor: { userId: USER }, entityType: "test_settings_range" },
    )

    await expect(getNumberSetting("test.settings.alpha", { default: 3, min: 1, max: 50 })).resolves.toBe(50)
    await expect(getNumberSetting("test.settings.beta", { default: 12, min: 1, max: 50 })).resolves.toBe(12)
  })

  it("funciona dentro de una transacción usando el mismo cliente", async () => {
    const { getNumberSetting, updateSettings } = await import("@/lib/settings/core")

    await testDb.transaction(async (tx) => {
      await updateSettings(
        [{ key: "test.settings.alpha", value: 21 }],
        { actor: { userId: USER }, entityType: "test_settings_tx" },
        tx as unknown as Parameters<typeof updateSettings>[2],
      )
      await expect(getNumberSetting("test.settings.alpha", { default: 0 }, tx as never)).resolves.toBe(21)
    })
  })
})
