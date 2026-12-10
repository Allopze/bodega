/**
 * Ajustes de negocio › Combustible.
 *
 * Cubre los tres consumidores del frente WS6:
 *  - el semáforo de la cuadratura con los umbrales por defecto (2/5) y con una
 *    tolerancia propia (3/8);
 *  - la tolerancia por faena (`worksite_fuel_settings`), incluida la herencia
 *    del global y el borrado de la fila;
 *  - los días de aviso del estado de cuenta (`fuel.statement.warning_days`);
 *  - que `getFuelCycleComparison` devuelva la tolerancia resuelta de la faena.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, inArray } from "drizzle-orm"
import path from "node:path"
import type { Session } from "next-auth"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nanoid } from "@/lib/id"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
}))

const {
  compareCycleAmounts,
  differenceSeverity,
  getFuelCycleComparison,
} = await import("@/lib/combustibles/fuel-cycle")
const {
  getFuelCycleThresholds,
  updateFuelCycleThresholds,
  saveWorksiteFuelThresholds,
  getFuelStatementWarningDays,
  updateFuelStatementWarningDays,
} = await import("@/lib/settings/fuel")

const USER = "user-ajustes-fuel"
const ACTOR = { userId: USER, userEmail: "fuel@chome.cl" }
const WORKSTIE_A = "ws-ajustes-fuel-a"
const WORKSTIE_B = "ws-ajustes-fuel-b"
const FUEL_KEYS = [
  "fuel.cycle.normal_pct",
  "fuel.cycle.warning_pct",
  "fuel.statement.warning_days",
]

function globalSession(): Session {
  return {
    user: {
      id: USER, name: "Test", email: "fuel@chome.cl", roles: ["administrador"],
      permissions: [], worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  }
}

/** Diferencia porcentual de `delta` puntos sobre una base de 100 L. */
const differenceOf = (deltaPercent: number) =>
  compareCycleAmounts({ liters: 100 + deltaPercent, records: 1 }, { liters: 100, records: 1 })

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values({
    id: USER,
    name: "Ajustes Fuel",
    email: "fuel@chome.cl",
    hashedPassword: "hash",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  })
  await testDb.insert(schema.worksites).values([
    { id: WORKSTIE_A, name: "Faena Norte", code: `FN-${nanoid().slice(0, 6)}`, isActive: true },
    { id: WORKSTIE_B, name: "Faena Sur", code: `FS-${nanoid().slice(0, 6)}`, isActive: true },
  ])
})

beforeEach(async () => {
  await testDb.delete(schema.systemSettings).where(inArray(schema.systemSettings.key, FUEL_KEYS))
  await testDb.delete(schema.worksiteFuelSettings)
})

describe("semáforo de la diferencia de ciclo", () => {
  it("usa 2 / 5 por defecto: 1 % y 2 % son normales, 5 % es advertencia", () => {
    expect(differenceSeverity(differenceOf(1))).toBe("normal")
    expect(differenceSeverity(differenceOf(2))).toBe("normal")
    expect(differenceSeverity(differenceOf(5))).toBe("warning")
    expect(differenceSeverity(differenceOf(6))).toBe("critical")
  })

  it("respeta una tolerancia propia de 3 / 8", () => {
    const thresholds = { normalPct: 3, warningPct: 8 }
    expect(differenceSeverity(differenceOf(2), thresholds)).toBe("normal")
    expect(differenceSeverity(differenceOf(3), thresholds)).toBe("normal")
    expect(differenceSeverity(differenceOf(4), thresholds)).toBe("warning")
    expect(differenceSeverity(differenceOf(8), thresholds)).toBe("warning")
    expect(differenceSeverity(differenceOf(9), thresholds)).toBe("critical")
  })

  it("sin comparación o con base cero no inventa severidad", () => {
    expect(differenceSeverity(compareCycleAmounts(null, null))).toBe("unavailable")
    expect(differenceSeverity(compareCycleAmounts({ liters: 10, records: 1 }, { liters: 0, records: 1 }))).toBe("unavailable")
  })
})

describe("tolerancia global (fuel.cycle.*)", () => {
  it("lee 2 / 5 cuando no hay nada guardado", async () => {
    await expect(getFuelCycleThresholds()).resolves.toMatchObject({
      normalPct: 2,
      warningPct: 5,
      source: "global",
      worksiteId: null,
    })
  })

  it("guarda el par, lo lee de vuelta y deja auditoría", async () => {
    await updateFuelCycleThresholds({ normalPct: 3, warningPct: 8 }, ACTOR)

    await expect(getFuelCycleThresholds()).resolves.toMatchObject({
      normalPct: 3,
      warningPct: 8,
      source: "global",
    })

    const audits = await testDb
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, "fuel_settings"))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toMatchObject({
      "fuel.cycle.normal_pct": "3",
      "fuel.cycle.warning_pct": "8",
    })
  })

  it("rechaza valores fuera de rango y una advertencia menor que la normal", async () => {
    await expect(updateFuelCycleThresholds({ normalPct: -1, warningPct: 5 }, ACTOR)).rejects.toThrow(/entre 0 y 100/)
    await expect(updateFuelCycleThresholds({ normalPct: 101, warningPct: 102 }, ACTOR)).rejects.toThrow(/entre 0 y 100/)
    await expect(updateFuelCycleThresholds({ normalPct: 8, warningPct: 3 }, ACTOR)).rejects.toThrow(/no puede ser menor/)
  })
})

describe("tolerancia por faena (worksite_fuel_settings)", () => {
  it("una faena sin fila usa el global", async () => {
    await updateFuelCycleThresholds({ normalPct: 3, warningPct: 8 }, ACTOR)
    await expect(getFuelCycleThresholds(WORKSTIE_B)).resolves.toMatchObject({
      normalPct: 3,
      warningPct: 8,
      source: "global",
      worksiteId: WORKSTIE_B,
    })
  })

  it("hereda el global del umbral que queda nulo y afina sólo la advertencia", async () => {
    await updateFuelCycleThresholds({ normalPct: 3, warningPct: 8 }, ACTOR)
    const saved = await saveWorksiteFuelThresholds(
      { worksiteId: WORKSTIE_A, normalPct: null, warningPct: 6 },
      ACTOR,
    )
    expect(saved).toMatchObject({ normalPct: 3, warningPct: 6, source: "worksite", worksiteId: WORKSTIE_A })

    await expect(getFuelCycleThresholds(WORKSTIE_A)).resolves.toMatchObject({
      normalPct: 3,
      warningPct: 6,
      source: "worksite",
    })

    const [row] = await testDb.select().from(schema.worksiteFuelSettings)
    expect(row?.cycleNormalPct).toBeNull()
    expect(row?.cycleWarningPct).toBe(6)
    expect(row?.updatedBy).toBe(USER)
  })

  it("guarda los dos umbrales de la faena y los devuelve en la comparación de ciclo", async () => {
    await updateFuelCycleThresholds({ normalPct: 3, warningPct: 8 }, ACTOR)
    await saveWorksiteFuelThresholds({ worksiteId: WORKSTIE_A, normalPct: 5, warningPct: 9 }, ACTOR)

    const comparison = await getFuelCycleComparison(globalSession(), {
      worksiteId: WORKSTIE_A,
      from: "2026-01-01",
      to: "2026-01-31",
    })
    expect(comparison.thresholds).toMatchObject({
      normalPct: 5,
      warningPct: 9,
      source: "worksite",
      worksiteId: WORKSTIE_A,
    })
    // El semáforo del tile usa esa misma tolerancia: un 5 % es normal en esta
    // faena aunque con el global (3/8) habría sido advertencia.
    expect(differenceSeverity(comparison.differences.receivedVsDelivered, comparison.thresholds)).toBe("unavailable")
    expect(differenceSeverity(differenceOf(5), comparison.thresholds)).toBe("normal")
    expect(differenceSeverity(differenceOf(5), { normalPct: 3, warningPct: 8 })).toBe("warning")
  })

  it("limpiar los dos campos borra la fila y vuelve al global", async () => {
    await updateFuelCycleThresholds({ normalPct: 3, warningPct: 8 }, ACTOR)
    await saveWorksiteFuelThresholds({ worksiteId: WORKSTIE_A, normalPct: 4, warningPct: 9 }, ACTOR)
    await saveWorksiteFuelThresholds({ worksiteId: WORKSTIE_A, normalPct: null, warningPct: null }, ACTOR)

    await expect(getFuelCycleThresholds(WORKSTIE_A)).resolves.toMatchObject({
      normalPct: 3,
      warningPct: 8,
      source: "global",
    })
    const rows = await testDb.select().from(schema.worksiteFuelSettings)
    expect(rows).toHaveLength(0)

    const audits = await testDb.select().from(schema.auditLog)
    const deleteAudit = audits.find((row) => row.entityType === "worksite_fuel_settings" && row.action === "delete")
    expect(deleteAudit?.entityId).toBe(WORKSTIE_A)
  })

  it("rechaza una advertencia menor que la normal ya resuelta", async () => {
    await updateFuelCycleThresholds({ normalPct: 8, warningPct: 10 }, ACTOR)
    await expect(
      saveWorksiteFuelThresholds({ worksiteId: WORKSTIE_A, normalPct: 11, warningPct: null }, ACTOR),
    ).rejects.toThrow(/no puede ser menor/)
    const rows = await testDb.select().from(schema.worksiteFuelSettings)
    expect(rows).toHaveLength(0)
  })
})

describe("días de aviso del estado de cuenta (fuel.statement.warning_days)", () => {
  it("lee 5 por defecto y guarda el valor configurado", async () => {
    await expect(getFuelStatementWarningDays()).resolves.toBe(5)
    await updateFuelStatementWarningDays(12, ACTOR)
    await expect(getFuelStatementWarningDays()).resolves.toBe(12)
  })

  it("rechaza valores fuera de 1 a 30", async () => {
    await expect(updateFuelStatementWarningDays(0, ACTOR)).rejects.toThrow(/entre 1 y 30/)
    await expect(updateFuelStatementWarningDays(31, ACTOR)).rejects.toThrow(/entre 1 y 30/)
    await expect(updateFuelStatementWarningDays(2.5, ACTOR)).rejects.toThrow(/entero/)
  })
})
