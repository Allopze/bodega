/**
 * INC-25: el folio EV sale de `prevention_folio_counters` dentro de la
 * transacción del alta: un alta que se revierte no consume número y dos altas
 * seguidas dan N y N+1.
 *
 * El contador además tiene PISO: nunca baja del mayor folio ya emitido. Sin él,
 * un EV-AAAA-NNNN mayor que el contador (lo emitió la imagen anterior con la
 * SEQUENCE nativa durante el deploy, o hubo un rollback de imagen) hacía chocar
 * cada alta con el índice único de `code`, y como la transacción revertía el
 * contador, la serie quedaba trabada para siempre.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { isPreventionFolioPrefix, nextPreventionFolioTx } from "@/lib/services/prevention-folios"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
afterAll(async () => { await pg.close() })

const USER_ID = "u-folio"
const WS_ID = "ws-folio"

beforeAll(async () => {
  await testDb.insert(schema.users).values({ id: USER_ID, name: "Prevencionista", email: "folio@example.test", hashedPassword: "x", isActive: true })
  await testDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Folio", code: "FOLIO", isActive: true })
})

/**
 * Un incidente mínimo con el código dado: lo que dejaría emitido otro camino (la
 * imagen anterior, un rollback). El id no se deriva del código para que un
 * choque de folio se manifieste como en producción, en el único de `code`.
 */
let incidentSeq = 0
function incidentRow(code: string) {
  const at = "2026-01-10T15:00:00.000Z"
  incidentSeq += 1
  return {
    id: `inc-folio-${incidentSeq}`,
    code,
    clientSubmissionId: `sub-folio-${incidentSeq}`,
    worksiteId: WS_ID,
    companyName: "Empresa Test",
    eventType: "dangerous_incident",
    status: "reported",
    occurredAt: at,
    knownAt: at,
    location: "Planta",
    initialNarrative: "Evento de prueba del contador de folios.",
    reportedByUserId: USER_ID,
    createdAt: at,
    updatedAt: at,
  }
}

async function counterLast(year: number): Promise<number | null> {
  const [row] = await testDb.select().from(schema.preventionFolioCounters)
    .where(and(eq(schema.preventionFolioCounters.prefix, "EV"), eq(schema.preventionFolioCounters.year, year)))
  return row?.last ?? null
}

const nextEv = (year: number) => testDb.transaction((tx) => nextPreventionFolioTx(tx, "EV", year))

/** Un alta completa: reserva el folio y lo inserta, como `reportPreventionIncident`. */
async function emitIncident(year: number) {
  return testDb.transaction(async (tx) => {
    const code = await nextPreventionFolioTx(tx, "EV", year)
    await tx.insert(schema.preventionIncidents).values(incidentRow(code))
    return code
  })
}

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

describe("nextPreventionFolioTx: piso del contador", () => {
  it("con el contador en 5 y EV-2095-0006 ya emitido, el siguiente alta sale 0007 y no se traba", async () => {
    await testDb.insert(schema.preventionFolioCounters).values({ prefix: "EV", year: 2095, last: 5 })
    await testDb.insert(schema.preventionIncidents).values(incidentRow("EV-2095-0006"))

    // Sin piso, el contador entregaba 0006, el insert chocaba con el único de `code` y el
    // contador volvía a 5: cada alta posterior repetía el mismo choque.
    expect(await emitIncident(2095)).toBe("EV-2095-0007")
    expect(await emitIncident(2095)).toBe("EV-2095-0008")
    expect(await counterLast(2095)).toBe(8)
  })

  it("una serie sin contador nace en el mayor folio emitido, no en 1", async () => {
    await testDb.insert(schema.preventionIncidents).values([incidentRow("EV-2096-0003"), incidentRow("EV-2096-0011")])
    expect(await counterLast(2096)).toBeNull()

    expect(await emitIncident(2096)).toBe("EV-2096-0012")
    expect(await counterLast(2096)).toBe(12)
  })

  it("el piso sólo sube: un contador por encima de lo emitido manda", async () => {
    await testDb.insert(schema.preventionFolioCounters).values({ prefix: "EV", year: 2097, last: 9 })
    await testDb.insert(schema.preventionIncidents).values(incidentRow("EV-2097-0004"))

    expect(await nextEv(2097)).toBe("EV-2097-0010")
  })

  it("el piso es por año: los folios de otro año no cuentan", async () => {
    await testDb.insert(schema.preventionIncidents).values(incidentRow("EV-2098-0050"))

    expect(await nextEv(2099)).toBe("EV-2099-0001")
    expect(await nextEv(2098)).toBe("EV-2098-0051")
  })

  it("un código que no es un correlativo no rompe la emisión ni mueve el piso", async () => {
    await testDb.insert(schema.preventionIncidents).values([
      incidentRow("EV-2100-LEGACYX"),
      // Veinte dígitos: reventaría el `::int` si el piso los leyera.
      incidentRow("EV-2100-99999999999999999999"),
      incidentRow("INC-2100-0042"),
    ])

    expect(await nextEv(2100)).toBe("EV-2100-0001")
  })

  it("un alta que se revierte tras subir el contador por el piso no lo deja subido", async () => {
    await testDb.insert(schema.preventionFolioCounters).values({ prefix: "EV", year: 2101, last: 5 })
    await testDb.insert(schema.preventionIncidents).values(incidentRow("EV-2101-0006"))

    await expect(testDb.transaction(async (tx) => {
      expect(await nextPreventionFolioTx(tx, "EV", 2101)).toBe("EV-2101-0007")
      throw new Error("el insert falló")
    })).rejects.toThrow("el insert falló")

    expect(await counterLast(2101)).toBe(5)
    expect(await nextEv(2101)).toBe("EV-2101-0007")
  })

  it("un prefijo sin serie registrada no emite, porque no hay dónde calcular el piso", async () => {
    await expect(testDb.transaction((tx) => nextPreventionFolioTx(tx, "ZZ", 2102)))
      .rejects.toThrow("No hay una serie de folios de Prevención registrada para el prefijo ZZ")
    const rows = await testDb.select().from(schema.preventionFolioCounters)
      .where(eq(schema.preventionFolioCounters.prefix, "ZZ"))
    expect(rows).toEqual([])
  })

  it("sabe qué prefijos lleva el contador (para sacarlos de la administración de secuencias nativas)", () => {
    expect(isPreventionFolioPrefix("EV")).toBe(true)
    expect(isPreventionFolioPrefix("OC")).toBe(false)
    expect(isPreventionFolioPrefix("toString")).toBe(false)
  })
})
