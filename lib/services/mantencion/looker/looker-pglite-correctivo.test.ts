/**
 * Correctivo: la unión de histórico, OT y registros, la tira de cifras, los gráficos y los filtros de la pestaña (`correctiveTab`).
 */
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { SNAP, U, V, WS, correctiveTab, seedLookerBase } from "@/lib/__tests__/mantencion-looker-fixtures"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedLookerBase(testDb, new Date().toISOString())
})

describe("Correctivo · unión, tira de cifras y gráficos", () => {
  const OCT = { desde: "2026-10-01", hasta: "2026-10-31" }
  const OCT_DIC = { desde: "2026-10-01", hasta: "2026-12-31" }
  const DIC = { desde: "2026-12-01", hasta: "2026-12-31" }

  it("une histórico y OT con ingreso, y excluye la OT sin ingreso; el histórico trae sus conductores", async () => {
    const { rows } = await correctiveTab(OCT)
    expect(rows.total).toBe(2)
    expect(rows.rows.map((row) => row.source)).toEqual(["ot", "historial"])
    expect(rows.rows[0]!.reference).toBe("OT-with-entry")
    expect(rows.rows[0]!.workPerformed).toBe("Reparación de frenos")
    expect(rows.rows[1]!.reference).toBe("33873")
    expect(rows.rows[1]!.drivers).toEqual(["JUAN PEREZ", "PEDRO SOTO"])
  })

  it("filtra por unidad: una máquina por horas no entra en el correctivo de km y la unidad h no ve los camiones", async () => {
    const hours = await correctiveTab({ ...OCT, unidad: "h" })
    expect(hours.rows.total).toBe(0)
    expect(hours.stats).toEqual({ total: 0, hours: 0, equipment: 0, photoEligible: 0, withoutPhoto: 0 })
    expect(hours.context.options.equipment.map((item) => item.id)).toEqual([V.hours])
  })

  it("la tira suma trabajos, horas y equipos distintos; sin foto cuenta sólo OT y registros (el histórico no trae fotos)", async () => {
    const { stats } = await correctiveTab(OCT)
    expect(stats).toEqual({ total: 2, hours: 7, equipment: 2, photoEligible: 1, withoutPhoto: 1 })
  })

  it("una foto correctiva del registro lo saca de «sin foto»", async () => {
    await testDb.insert(schema.mantRecordPhotos).values({
      id: "ph-rec-corr", recordId: "rec-correctiva", kind: "correctiva", storageKey: "storage/mantencion/ph-rec-corr.jpg", mimeType: "image/jpeg",
      sha256: "1".repeat(64), bytes: 4, width: 100, height: 100, stampedAt: "2026-12-05T15:00:00Z", uploadedBy: U, sortOrder: 0,
    })
    try {
      expect((await correctiveTab(DIC)).stats).toMatchObject({ total: 1, photoEligible: 1, withoutPhoto: 0 })
    } finally {
      await testDb.delete(schema.mantRecordPhotos).where(eq(schema.mantRecordPhotos.id, "ph-rec-corr"))
    }
    expect((await correctiveTab(DIC)).stats).toMatchObject({ total: 1, photoEligible: 1, withoutPhoto: 1 })
  })

  it("el conductor reparte las horas del trabajo entre sus conductores", async () => {
    const { drivers } = await correctiveTab(OCT)
    expect(drivers.find((driver) => driver.label === "JUAN PEREZ")).toMatchObject({ hours: 1.5, records: 1 })
    expect(drivers.find((driver) => driver.label === "PEDRO SOTO")).toMatchObject({ hours: 1.5, records: 1 })
  })

  it("el registro nativo desde el corte también aparece y suma a sus dos conductores", async () => {
    const { drivers, rows } = await correctiveTab(DIC)
    expect(drivers.find((driver) => driver.label === "ANA DIAZ")?.hours).toBe(1)
    expect(drivers.find((driver) => driver.label === "LUIS ROJAS")?.hours).toBe(1)
    expect(rows.rows[0]!.source).toBe("registro")
    expect(rows.rows[0]!.drivers).toEqual(["ANA DIAZ", "LUIS ROJAS"])
  })

  it("el conductor elegido acota la tabla, la tira, el equipo y el mes; el gráfico de conductores sigue completo", async () => {
    const tab = await correctiveTab({ ...OCT_DIC, x_conductor: "JUAN PEREZ" })
    expect(tab.rows.total).toBe(1)
    expect(tab.rows.rows[0]!.source).toBe("historial")
    expect(tab.stats).toMatchObject({ total: 1, hours: 3, equipment: 1 })
    expect(tab.series.map((row) => row.vehicleId)).toEqual([V.hist])
    expect(tab.monthly.map((month) => month.count)).toEqual([1, 0, 0])
    // El gráfico de conductores no se filtra por el conductor que emite: todos siguen a la vista.
    expect(tab.drivers.map((driver) => driver.label).sort()).toEqual(["ANA DIAZ", "JUAN PEREZ", "LUIS ROJAS", "PEDRO SOTO"])
  })

  it("un conductor sin trabajos deja todo vacío en vez de quitar el filtro", async () => {
    const tab = await correctiveTab({ ...OCT, x_conductor: "NADIE EN ESTA FAENA" })
    expect(tab.rows.total).toBe(0)
    expect(tab.stats.total).toBe(0)
    expect(tab.series).toEqual([])
  })

  it("el mes elegido acota la tabla, la tira y los demás gráficos, pero no el gráfico de meses", async () => {
    const all = await correctiveTab(OCT_DIC)
    expect(all.rows.total).toBe(3)

    const tab = await correctiveTab({ ...OCT_DIC, x_mes: "2026-12" })
    expect(tab.rows.total).toBe(1)
    expect(tab.rows.rows[0]!.source).toBe("registro")
    expect(tab.stats.total).toBe(1)
    expect(tab.series.map((row) => row.vehicleId)).toEqual([V.rec])
    expect(tab.drivers.map((driver) => driver.label).sort()).toEqual(["ANA DIAZ", "LUIS ROJAS"])
    // Los meses siguen todos, con cero donde no hubo trabajo.
    expect(tab.monthly.map((month) => [month.key, month.count])).toEqual([["2026-10", 2], ["2026-11", 0], ["2026-12", 1]])
    expect(tab.monthly.map((month) => month.label)).toEqual(["oct 2026", "nov 2026", "dic 2026"])
  })

  it("el equipo elegido acota la tabla, la tira y los meses; el gráfico de equipos sigue completo y rotula con el código (UI-TRV-2)", async () => {
    const tab = await correctiveTab({ ...OCT, x_equipo: V.hist })
    expect(tab.rows.total).toBe(1)
    expect(tab.stats).toMatchObject({ total: 1, equipment: 1 })
    expect(tab.monthly.map((month) => month.count)).toEqual([1])
    // Ordenado de más a menos horas: la OT (4 h) antes que el formulario (3 h).
    expect(tab.series.map((row) => [row.label, row.hours, row.records])).toEqual([["KA-OT", 4, 1], ["KA-H", 3, 1]])
    expect(tab.series[1]).toMatchObject({ code: "KA-H", plate: "HIST-01" })
  })

  it("el gráfico de equipos dibuja los N con más horas; la exportación pide todos", async () => {
    expect((await correctiveTab(OCT, 1)).series.map((row) => row.label)).toEqual(["KA-OT"])
    expect((await correctiveTab(OCT, Number.POSITIVE_INFINITY)).series).toHaveLength(2)
  })

  it("la OT elegida acota la tira y los gráficos, pero no la tabla (no se filtra a sí misma)", async () => {
    const tab = await correctiveTab({ ...OCT, x_ot: "ot:with-entry" })
    expect(tab.rows.total).toBe(2)
    expect(tab.stats.total).toBe(1)
  })

  it("un registro con OT cuenta por la OT; si la OT se anula, cuenta el registro (REG4-1)", async () => {
    // Semana propia (14 al 20-12) y limpieza al final: las demás pruebas leen diciembre completo.
    await testDb.insert(schema.mantWorkOrders).values({
      id: "ot-reg4-1", folio: "OT-REG4-1", vehicleId: V.rec, worksiteId: WS, equipmentSnapshot: SNAP("KA-R", "REC-01"),
      repair: true, maintenance: false, requestDate: "2026-12-14", requestedByUserId: U, requesterName: "Solicitante",
      repairDescription: "Reparación de frenos", status: "en_ejecucion", assignedToUserId: U, assignedByUserId: U,
      assignedAt: "2026-12-15T12:00:00Z", workshopKind: "interno", workshopEntryAt: "2026-12-15T12:00:00Z",
      estimatedDeliveryDate: "2026-12-20", startedAt: "2026-12-15T12:00:00Z", startedByUserId: U, actionType: "correctiva",
    })
    await testDb.insert(schema.mantRecords).values({
      id: "rec-con-ot", folio: "MR-C-2", kind: "C", vehicleId: V.rec, equipmentSnapshot: SNAP("KA-R", "REC-01"), worksiteId: WS,
      reading: 152_000, unit: "km", workDate: "2026-12-16", registeredBy: U, executorKind: "yo", executorUserId: U,
      executorName: "Mecánico Nativo", signedAt: "2026-12-16T15:00:00Z", receivedAt: "2026-12-16T15:00:00Z",
      status: "vigente", review: "pendiente", workOrderId: "ot-reg4-1",
    })
    await testDb.insert(schema.mantRecordCorrectives).values({
      recordId: "rec-con-ot", workTypes: ["Mecánico"], oils: [], description: "Cambio de pastillas", noParts: true, hours: 1, inWorkshop: false,
    })
    const week = async () => (await correctiveTab({ desde: "2026-12-14", hasta: "2026-12-20" })).rows.rows.map((row) => `${row.source}:${row.reference}`)
    try {
      // Mientras la OT cuenta, el trabajo es la OT y el registro no se repite.
      expect(await week()).toEqual(["ot:OT-REG4-1"])
      await testDb.update(schema.mantWorkOrders).set({
        status: "anulada", voidedAt: "2026-12-17T12:00:00Z", voidedByUserId: U, voidReason: "Se abrió por error",
      }).where(eq(schema.mantWorkOrders.id, "ot-reg4-1"))
      // Anulada la OT, el registro firmado es el único rastro del trabajo: no puede desaparecer del Panel.
      expect(await week()).toEqual(["registro:MR-C-2"])
    } finally {
      await testDb.delete(schema.mantRecordCorrectives).where(eq(schema.mantRecordCorrectives.recordId, "rec-con-ot"))
      await testDb.delete(schema.mantRecords).where(eq(schema.mantRecords.id, "rec-con-ot"))
      await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, "ot-reg4-1"))
    }
  })
})
