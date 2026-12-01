/**
 * Pestañas Looker que no son Correctivo: las opciones y frecuencias de cada pestaña (Contexto), Planificación con A/B y
 * Preventivo con cumplimiento y matriz. Mismo seed que el resto de las suites Looker (`lib/__tests__/mantencion-looker-fixtures.ts`).
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { GLOBAL, V, filters, seedLookerBase } from "@/lib/__tests__/mantencion-looker-fixtures"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { loadChecklistMatrix, loadComplianceChecks, loadPreventiveCompliance } = await import("@/lib/services/mantencion/looker/preventive")
const { loadLookerContext, loadLookerOptions, loadPlanningUnitCounts } = await import("@/lib/services/mantencion/looker/resolve")
const { loadPlanningData } = await import("@/lib/services/mantencion/looker/planning")

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedLookerBase(testDb, new Date().toISOString())
})

describe("Contexto de la pestaña · opciones acotadas por unidad", () => {
  const ofTab = (raw: Record<string, string>) => loadLookerContext(GLOBAL, { desde: "2026-10-01", hasta: "2026-10-31", ...raw }, "2026-11-23")

  it("km (por defecto) ofrece sólo lo de km y `unidad=h` sólo lo de horas, en las tres pestañas", async () => {
    for (const pestana of ["planificacion", "correctivo", "preventivo"]) {
      const trucks = await ofTab({ pestana })
      expect(trucks.options.equipment.map((item) => item.id).sort(), pestana).toEqual([V.hist, V.ot, V.rec].sort())
      expect(trucks.options.frequencies.map((item) => item.unit), pestana).toEqual(["km", "km"])
      const machines = await ofTab({ pestana, unidad: "h" })
      expect(machines.options.equipment.map((item) => item.id), pestana).toEqual([V.hours])
      expect(machines.options.frequencies.map((item) => item.value), pestana).toEqual([300, 900])
    }
  })

  it("un enlace viejo `pestana=maquinas` se acota a horas, como Correctivo por horas", async () => {
    const context = await ofTab({ pestana: "maquinas" })
    expect(context.filters).toMatchObject({ tab: "correctivo", unit: "h" })
    expect(context.options.equipment.map((item) => item.id)).toEqual([V.hours])
  })

  it("Hoy conserva las dos unidades", async () => {
    expect((await ofTab({})).options.frequencies).toHaveLength(4)
    expect((await ofTab({})).options.equipment).toHaveLength(4)
  })

  it("un equipo o una frecuencia de la otra unidad en la URL se ignora, manual o cruzado, también en Planificación", async () => {
    for (const pestana of ["correctivo", "planificacion"]) {
      const context = await ofTab({ pestana, equipo: `${V.rec},${V.hours}`, frecuencia: "40000,300", x_equipo: V.hours })
      expect(context.filters.equipmentIds, pestana).toEqual([V.rec])
      expect(context.filters.frequencies, pestana).toEqual([40_000])
      expect(context.cross.equipment, pestana).toBeUndefined()
    }
    // Con la unidad del equipo, sí se resuelve.
    expect((await ofTab({ pestana: "planificacion", unidad: "h", x_equipo: V.hours })).cross.equipment?.id).toBe(V.hours)
  })
})

describe("Planificación · opciones y A/B", () => {
  it("la pauta publicada da frecuencia, A/B, delta y faltantes con la regla actual", async () => {
    const options = await loadLookerOptions(GLOBAL)
    const rec = options.equipment.find((equipment) => equipment.id === V.rec)
    expect(rec).toMatchObject({ unit: "km", frequency: 40_000, intervals: [10_000, 40_000] })
    expect(options.frequencies.map((frequency) => `${frequency.value} ${frequency.unit}`)).toEqual(["10000 km", "40000 km", "300 h", "900 h"])

    const planning = await loadPlanningData(GLOBAL, filters("2026-12-01", "2026-12-31"), {})
    const row = planning.rows.find((item) => item.vehicleId === V.rec)!
    expect(row.programmed).toBe(150_000)
    expect(row.real).toBe(151_000)
    expect(row.delta).toBe(-1_000)
    expect(row.next).toBe(160_000)
    expect(row.remaining).toBe(9_000)
    expect(row.frequency).toBe(40_000)
  })
})

// R1 (crítica 2026-12-01, tercera tanda): los segmentos «Kilómetros · N» y «Horas · N · M vencidas», y con cuál abre Planificación sin
// `unidad`, salen de estas cifras. Cuentan lo mismo que la tira de la pestaña de cada unidad («Equipos controlados» y «Vencidas»).
describe("Planificación · equipos y vencidas de cada unidad", () => {
  it("cada unidad cuenta lo mismo que la tira de su pestaña, sin otros filtros", async () => {
    const counts = await loadPlanningUnitCounts(GLOBAL, [], "2026-11-23")
    for (const unit of ["km", "h"] as const) {
      const planning = await loadPlanningData(GLOBAL, { ...filters("2026-12-01", "2026-12-31"), unit }, {})
      expect(counts[unit], unit).toEqual({ total: planning.counts.total, overdue: planning.counts.vencida })
    }
    // Los tres camiones y la máquina por horas del seed: las dos unidades tienen equipos.
    expect([counts.km.total, counts.h.total]).toEqual([3, 1])
  })

  it("la faena acota las cifras; una faena que no existe, o que el visor no ve, no cuenta ningún equipo", async () => {
    expect(await loadPlanningUnitCounts(GLOBAL, ["ws-looker"], "2026-11-23")).toEqual(await loadPlanningUnitCounts(GLOBAL, [], "2026-11-23"))
    const none = { km: { total: 0, overdue: 0 }, h: { total: 0, overdue: 0 } }
    expect(await loadPlanningUnitCounts(GLOBAL, ["ws-que-no-existe"], "2026-11-23")).toEqual(none)
    expect(await loadPlanningUnitCounts({ ...GLOBAL, isGlobal: false, permissions: ["mant:records:view_worksite"], worksiteIds: ["otra-faena"] }, [], "2026-11-23")).toEqual(none)
  })

  it("el equipo, la frecuencia y las fechas no mueven las cifras: son filtros de una sola unidad", async () => {
    // Las cifras no reciben esos filtros: la pestaña de una unidad con un equipo elegido sigue diciendo cuántos equipos hay en la otra.
    const counts = await loadPlanningUnitCounts(GLOBAL, [], "2026-11-23")
    const withEquipment = await loadPlanningData(GLOBAL, { ...filters("2026-12-01", "2026-12-31"), unit: "km", equipmentIds: [V.rec] }, {})
    expect(withEquipment.counts.total).toBeLessThan(counts.km.total)
  })
})

describe("Preventivo · cumplimiento y matriz", () => {
  it("histórico antes del corte: usa R / (R + NR) y no mezcla el registro nativo", async () => {
    const checks = await loadComplianceChecks(GLOBAL, filters("2026-10-01", "2026-10-31"), {})
    expect(checks).toHaveLength(1)
    expect(checks[0]!.mechanic).toBe("Javier Roa")
    expect(checks[0]!.percent).toBe(97.5)
    const compliance = await loadPreventiveCompliance(GLOBAL, filters("2026-10-01", "2026-10-31"), {})
    expect(compliance.average).toBe(97.5)
    expect(compliance.byMonth.find((bucket) => bucket.key === "2026-10")?.percent).toBe(97.5)
    expect(compliance.byPlate[0]).toMatchObject({
      code: "KA-H", percent: 97.5, levels: ["40.000 KM"], notDone: 1, lastDate: "2026-10-15", lastMechanic: "Javier Roa", withoutPhotos: 1,
    })
    expect(compliance).toMatchObject({ notDone: 1, withoutPhotos: 1 })
    expect(checks[0]!.photosComplete).toBe(false)
  })

  it("nativo desde el corte: 2 R, 1 NR y 1 NA → 66,7 %", async () => {
    const checks = await loadComplianceChecks(GLOBAL, filters("2026-12-01", "2026-12-31"), {})
    expect(checks).toHaveLength(1)
    expect(checks[0]!.source).toBe("registro")
    expect(checks[0]!.done).toBe(2)
    expect(checks[0]!.notDone).toBe(1)
    expect(checks[0]!.notApplicable).toBe(1)
    expect(checks[0]!.percent).toBe(66.7)
    expect(checks[0]!.photosComplete).toBe(true)
  })

  it("la matriz histórica trae una columna con sus ítems y observaciones", async () => {
    const matrix = await loadChecklistMatrix(GLOBAL, filters("2026-10-01", "2026-10-31"), {})
    expect(matrix.checks).toHaveLength(1)
    expect(matrix.checks[0]!.observations).toBe("Cambio de refrigerante pendiente")
    expect(matrix.checks[0]!.vehicleId).toBe(V.hist)
    expect(matrix.items.map((item) => item.name)).toEqual(["Cambio aceite motor", "Revisión frenos", "Revisión ABS"])
    expect(matrix.checks[0]!.items["Revisión frenos"]).toBe("no_realizado")
    expect(matrix.withoutDetail).toBe(0)
  })

  it("la matriz nativa trae la columna del registro y sus estados", async () => {
    const matrix = await loadChecklistMatrix(GLOBAL, filters("2026-12-01", "2026-12-31"), {})
    expect(matrix.checks).toHaveLength(1)
    expect(matrix.checks[0]!.source).toBe("registro")
    expect(matrix.checks[0]!.items["Cambio aceite"]).toBe("realizado")
    expect(matrix.checks[0]!.items["Revisión frenos"]).toBe("no_realizado")
    expect(matrix.checks[0]!.items["Revisión ABS"]).toBe("no_aplica")
  })
})
