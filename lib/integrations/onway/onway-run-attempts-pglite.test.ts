import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const g = globalThis as typeof globalThis & { __db?: DB }
g.__db = testDb
vi.mock("@/db", () => ({ get db() { return g.__db } }))
vi.mock("server-only", () => ({}))

const { countOnwayCronFailuresSinceSuccess } = await import("./onway-run-attempts")
const CODES = ["ONWAY_AUTH_REJECTED", "ONWAY_LOGIN_INCOMPLETE"]

type Run = Partial<typeof schema.fleetGpsSyncRuns.$inferInsert>

/** Una corrida por cada 5 minutos, en orden. Por defecto, del cron de OnWay. */
async function seed(...runs: Run[]) {
  await testDb.insert(schema.fleetGpsSyncRuns).values(runs.map((run, index) => ({
    id: `gpsrun-${index}`,
    provider: "onway",
    trigger: "cron",
    startedAt: new Date(Date.UTC(2026, 11, 23, 12, index * 5)).toISOString(),
    ...run,
  })))
}
const ok: Run = { status: "partial" }
const rejected: Run = { status: "failed", errorCode: "ONWAY_AUTH_REJECTED" }
const incomplete: Run = { status: "failed", errorCode: "ONWAY_LOGIN_INCOMPLETE" }

beforeAll(async () => { await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations")) })
beforeEach(async () => { await testDb.delete(schema.fleetGpsSyncRuns) })

describe("countOnwayCronFailuresSinceSuccess", () => {
  it("una lectura buena corta la racha: las fallas anteriores no suman", async () => {
    await seed(rejected, rejected, ok, rejected)
    expect(await countOnwayCronFailuresSinceSuccess(CODES)).toBe(1)
  })

  it("suma los dos códigos, y otra falla entremedio no los separa", async () => {
    await seed(ok, rejected, { status: "failed", errorCode: "ONWAY_PORTAL_TIMEOUT" }, incomplete, rejected)
    expect(await countOnwayCronFailuresSinceSuccess(CODES)).toBe(3)
  })

  it("las fallas en vivo no suman, pero una lectura en vivo buena sí corta", async () => {
    await seed(ok, rejected, { ...rejected, trigger: "live" }, { ...rejected, trigger: "live" })
    expect(await countOnwayCronFailuresSinceSuccess(CODES)).toBe(1)

    await testDb.delete(schema.fleetGpsSyncRuns)
    await seed(ok, rejected, rejected, { ...ok, trigger: "live" }, rejected)
    expect(await countOnwayCronFailuresSinceSuccess(CODES)).toBe(1)
  })

  it("Wialon no corta ni suma, y sin ninguna lectura buena cuenta todo", async () => {
    await seed(rejected, { ...ok, provider: "wialon" }, { ...rejected, provider: "wialon" }, incomplete)
    expect(await countOnwayCronFailuresSinceSuccess(CODES)).toBe(2)
  })
})
