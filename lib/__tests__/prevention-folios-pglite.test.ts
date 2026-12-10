/**
 * INC-25: el folio EV sale de `prevention_folio_counters` dentro de la
 * transacción del alta: un alta que se revierte no consume número y dos altas
 * seguidas dan N y N+1.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nextPreventionFolioTx } from "@/lib/services/prevention-folios"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
afterAll(async () => { await pg.close() })

describe("nextPreventionFolioTx", () => {
  it("dos altas seguidas dan N y N+1", async () => {
    const a = await testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", 2091))
    const b = await testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", 2091))
    expect(a).toBe("EV-2091-0001")
    expect(b).toBe("EV-2091-0002")
  })

  it("un alta que falla y se revierte no consume número", async () => {
    await expect(testDb.transaction(async (tx) => {
      expect(await nextPreventionFolioTx(tx, "EV", 2092)).toBe("EV-2092-0001")
      throw new Error("el insert falló")
    })).rejects.toThrow("el insert falló")
    const next = await testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", 2092))
    expect(next).toBe("EV-2092-0001")
  })

  it("cada prefijo y año lleva su propia serie", async () => {
    expect(await testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", 2093))).toBe("EV-2093-0001")
    expect(await testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", 2094))).toBe("EV-2094-0001")
  })
})
