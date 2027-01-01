import { expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

const { filterTaeCopecRows } = await import("./tae-copec-reconciliation")
type Row = Parameters<typeof filterTaeCopecRows>[0][number]

const rows = [
  { equipment: "CAM-1", plate: "AB1234", worksiteName: "Faena Norte", coverage: "both_channels" },
  { equipment: "CAM-2", plate: "CD5678", worksiteName: "Faena Sur", coverage: "tct_only" },
] as Row[]
const names = (filters: Parameters<typeof filterTaeCopecRows>[1]) => filterTaeCopecRows(rows, filters).map((row) => row.equipment)

it("la pantalla y el Excel recortan por la misma búsqueda y cobertura", () => {
  expect(names({})).toEqual(["CAM-1", "CAM-2"])
  expect(names({ q: " cd56 " })).toEqual(["CAM-2"])
  expect(names({ q: "norte" })).toEqual(["CAM-1"])
  expect(names({ coverage: "tct_only" })).toEqual(["CAM-2"])
  expect(names({ q: "norte", coverage: "tct_only" })).toEqual([])
})
