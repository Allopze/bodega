import { describe, expect, it } from "vitest"
import { CAPA_DUPLICATE_SOURCE_MESSAGE, capaInsertError } from "./prevention-capa"

describe("capaInsertError (FR-29)", () => {
  it("traduce la violación de unicidad, también envuelta por drizzle", () => {
    const driver = Object.assign(new Error("duplicate key"), { code: "23505", constraint_name: "prevention_capa_source_item_unique" })
    const wrapped = Object.assign(new Error("Failed query: insert into ..."), { cause: driver })
    expect(capaInsertError(wrapped)).toEqual(new Error(CAPA_DUPLICATE_SOURCE_MESSAGE))
    expect(CAPA_DUPLICATE_SOURCE_MESSAGE).not.toMatch(/Failed query/)
  })

  it("deja pasar otros errores", () => {
    const other = new Error("boom")
    expect(capaInsertError(other)).toBe(other)
  })
})
