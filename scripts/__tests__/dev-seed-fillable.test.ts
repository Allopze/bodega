import { getTableName, is } from "drizzle-orm"
import { PgTable } from "drizzle-orm/pg-core"
import { describe, expect, it } from "vitest"
import * as tolls from "../../db/schema/fleet-tolls"
import { isFillable } from "../dev-seed/resto"

describe("isFillable", () => {
  it("no inventa filas en ninguna tabla de Peajes", () => {
    const names = Object.values(tolls).flatMap((value) => (is(value, PgTable) ? [getTableName(value)] : []))
    expect(names).toContain("fleet_toll_catalogs")
    expect(names.filter(isFillable)).toEqual([])
  })

  it("sigue rellenando las tablas comunes", () => {
    expect(isFillable("suppliers")).toBe(true)
  })
})
