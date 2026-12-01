import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { resolveIndicatorPeriod } from "@/lib/indicators/period"
import { setVehicleWorksiteForTest } from "@/lib/testing/fleet-stays"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * Indicadores de mantención contra Postgres de verdad: alcance (quién ve qué OT, registros y
 * equipos) y las agregaciones principales (OT creadas/cerradas/backlog por mes, MTTR,
 * OT abiertas por estado, ranking de reparaciones, registros P/C y días fuera de servicio).
 *
 * El «hoy» es fijo (2026-11-13) para que las cifras no dependan del día en que corre la prueba.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const {
  loadOpenWorkOrdersByStatus, loadOutOfService, loadPautaState, loadRecordIndicators,
  loadTopRepairEquipment, loadWorkOrderPeriodStats, loadWorkOrderSeries,
} = await import("@/lib/services/mantencion/indicators")
const { countPendingReview, loadPanelQueueCounts, loadPanelWorksites, loadRecordSeries } = await import("@/lib/services/mantencion/panel")
const { loadDueVehicleIds } = await import("@/lib/services/mantencion/indicators/pautas")
const { getOperationalWorkCounts } = await import("@/lib/services/operational-work-queue")
const { listRecords } = await import("@/lib/services/mantencion/records-query")
const { parseRecordQuery } = await import("@/lib/services/mantencion/records-filters")
const { countUnassignedWorkOrders, listWorkOrders } = await import("@/lib/services/mantencion/work-orders/query")
const { parseWorkOrderQuery } = await import("@/components/mantencion/jefatura/ot/ot-filters")
const { dueThisWeek, panelTodayHrefs, reviewElsewhereText } = await import("@/components/mantencion/jefatura/panel/panel-today")
const { filterFleet, parseEquipmentListFilters } = await import("@/lib/services/mantencion/equipment-list")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { equipmentScope } = await import("@/lib/services/mantencion/access")

const TODAY = "2026-11-13"
const NOW = new Date("2026-11-13T15:00:00Z")
const period = resolveIndicatorPeriod({ desde: "2026-09-01", hasta: TODAY }, TODAY)
// Tres meses o más: la ventana de los gráficos es el propio período (no hay historia que agregar).
const QUERY = { from: period.from, to: period.to, granularity: period.granularity, previous: period.previous, chart: period.chart, today: TODAY }
// Un solo mes (octubre completo): el período mide octubre y los gráficos miran los seis meses que terminan en él.
const octPeriod = resolveIndicatorPeriod({ desde: "2026-10-01", hasta: "2026-10-31" }, TODAY)
const OCT_QUERY = { from: octPeriod.from, to: octPeriod.to, granularity: octPeriod.granularity, previous: octPeriod.previous, chart: octPeriod.chart, today: TODAY }
// Lo que va del mes en curso (1–13 nov): su último balde de la ventana es el parcial.
const novPeriod = resolveIndicatorPeriod({}, TODAY)
const NOV_QUERY = { from: novPeriod.from, to: novPeriod.to, granularity: novPeriod.granularity, previous: novPeriod.previous, chart: novPeriod.chart, today: TODAY }

const WS = { a: "ws-ind-a", b: "ws-ind-b" } as const
const V = { a1: "v-ind-a1", a2: "v-ind-a2", b1: "v-ind-b1" } as const
const U = { reqA: "u-ind-req-a", reqB: "u-ind-req-b", mech: "u-ind-mech" } as const

const GLOBAL = { userId: "u-ind-viewer", email: null, permissions: ["mant:records:view_all", "mant:ot:view_all"], worksiteIds: [], isGlobal: true }
const SCOPED_A = { userId: "u-ind-viewer", email: null, permissions: ["mant:records:view_worksite", "mant:ot:view_worksite"], worksiteIds: [WS.a], isGlobal: false }
const NO_OT = { userId: "u-ind-viewer", email: null, permissions: ["mant:records:view_worksite"], worksiteIds: [WS.a], isGlobal: false }

const snapshot = (code: string, plate: string, worksite: string) => ({ code, plate, noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite, unit: "km" as const })
const SNAP = { [V.a1]: snapshot("KA-A1", "AAAA-01", "Faena A"), [V.a2]: snapshot("KA-A2", "AAAA-02", "Faena A"), [V.b1]: snapshot("KA-B1", "BBBB-01", "Faena B") }

interface OtInput {
  id: string; vehicleId: string; worksiteId: string; requestDate: string
  repair: boolean; maintenance: boolean; requestedBy: string
  status: "solicitada" | "en_ejecucion" | "cerrada" | "anulada"
  entryAt?: string; exitAt?: string; closedAt?: string; voidedAt?: string
}

async function insertOt(input: OtInput) {
  const snap = SNAP[input.vehicleId as keyof typeof SNAP]
  const inShop = input.status === "en_ejecucion" || input.status === "cerrada"
  const closed = input.status === "cerrada"
  await testDb.insert(schema.mantWorkOrders).values({
    id: input.id, folio: `OT-${input.id}`, vehicleId: input.vehicleId, worksiteId: input.worksiteId, equipmentSnapshot: snap,
    repair: input.repair, maintenance: input.maintenance, requestDate: input.requestDate,
    requestedByUserId: input.requestedBy, requesterName: "Solicitante de Prueba",
    repairDescription: input.repair ? "Reparación de prueba" : null,
    status: input.status,
    assignedToUserId: input.status === "solicitada" || input.status === "anulada" ? null : U.mech,
    assignedByUserId: input.status === "solicitada" || input.status === "anulada" ? null : U.mech,
    assignedAt: input.status === "solicitada" || input.status === "anulada" ? null : input.entryAt,
    ...(inShop ? { workshopKind: "interno", workshopEntryAt: input.entryAt, estimatedDeliveryDate: "2026-12-01", startedAt: input.entryAt, startedByUserId: U.mech } : {}),
    ...(closed
      ? {
          workshopExitAt: input.exitAt, finishedAt: input.exitAt, finishedByUserId: U.mech,
          receivedAt: input.exitAt, receiverName: "Recibe Taller", receivedByUserId: U.mech, receivedRecordedAt: input.exitAt,
          faenaReceivedAt: input.closedAt, faenaReceiverName: "Recibe Faena", faenaReceivedByUserId: U.mech, closedAt: input.closedAt,
        }
      : {}),
    ...(input.status === "anulada" ? { voidedAt: input.voidedAt, voidedByUserId: U.mech, voidReason: "Pedida por error" } : {}),
  })
}

async function insertRecord(input: { id: string; kind: "P" | "C"; vehicleId: string; worksiteId: string; workDate: string; status?: "vigente" | "anulado" }) {
  await testDb.insert(schema.mantRecords).values({
    id: input.id, folio: `MR-${input.id}`, kind: input.kind, vehicleId: input.vehicleId,
    equipmentSnapshot: SNAP[input.vehicleId as keyof typeof SNAP], worksiteId: input.worksiteId,
    reading: 10_000, unit: "km", workDate: input.workDate,
    registeredBy: U.mech, executorKind: "yo", executorUserId: U.mech, executorName: "Mecánico de Prueba",
    signedAt: `${input.workDate}T15:00:00Z`, receivedAt: `${input.workDate}T15:00:00Z`,
    status: input.status ?? "vigente",
    ...(input.kind === "P"
      ? { scheduleVersion: 1, scheduleNameSnapshot: "Camiones", intervalValue: 10_000, suggestedIntervalValue: 10_000, notes: "Mantención preventiva" }
      : {}),
  })
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values(
    Object.values(U).map((id) => ({ id, name: id, email: `${id}@chome.test`, hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now })),
  )
  const worksite = (id: string, name: string) => ({ id, name, code: id.toUpperCase(), isActive: true, createdAt: now, updatedAt: now })
  await testDb.insert(schema.worksites).values([worksite(WS.a, "Faena A"), worksite(WS.b, "Faena B")])
  await testDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-ind", slug: "ind-km", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" })
  await testDb.insert(schema.mantBrands).values({ id: "b-ind", name: "Scania", nameKey: "scania" })
  const vehicle = (id: string, code: string, plate: string, worksiteId: string) => ({ id, code, plate, type: "Camión", equipmentTypeId: "fet-ind", worksiteId, model: "R450", year: 2021, brand: "Scania" })
  await testDb.insert(schema.fuelVehicles).values([
    vehicle(V.a1, "KA-A1", "AAAA-01", WS.a), vehicle(V.a2, "KA-A2", "AAAA-02", WS.a), vehicle(V.b1, "KA-B1", "BBBB-01", WS.b),
  ])
  await testDb.insert(schema.mantEquipmentProfiles).values([V.a1, V.a2, V.b1].map((vehicleId) => ({ vehicleId, brandId: "b-ind" })))

  // OT. «Antes del rango» cerrada en el período anterior (19-06 → 31-08).
  await insertOt({ id: "a0", vehicleId: V.a1, worksiteId: WS.a, requestDate: "2026-07-01", repair: true, maintenance: false, requestedBy: U.reqA, status: "cerrada", entryAt: "2026-07-02T12:00:00Z", exitAt: "2026-07-04T12:00:00Z", closedAt: "2026-07-20T15:00:00Z" })
  await insertOt({ id: "a1", vehicleId: V.a1, worksiteId: WS.a, requestDate: "2026-09-10", repair: true, maintenance: false, requestedBy: U.reqA, status: "cerrada", entryAt: "2026-09-12T12:00:00Z", exitAt: "2026-09-14T12:00:00Z", closedAt: "2026-10-03T15:00:00Z" })
  await insertOt({ id: "a2", vehicleId: V.a1, worksiteId: WS.a, requestDate: "2026-10-05", repair: true, maintenance: true, requestedBy: U.reqA, status: "cerrada", entryAt: "2026-10-06T12:00:00Z", exitAt: "2026-10-06T18:00:00Z", closedAt: "2026-11-02T15:00:00Z" })
  await insertOt({ id: "a3", vehicleId: V.a2, worksiteId: WS.a, requestDate: "2026-10-20", repair: false, maintenance: true, requestedBy: U.reqA, status: "solicitada" })
  await insertOt({ id: "a4", vehicleId: V.a2, worksiteId: WS.a, requestDate: "2026-11-03", repair: true, maintenance: false, requestedBy: U.reqA, status: "en_ejecucion", entryAt: "2026-11-04T12:00:00Z" })
  await insertOt({ id: "a5", vehicleId: V.a1, worksiteId: WS.a, requestDate: "2026-10-07", repair: true, maintenance: false, requestedBy: U.reqA, status: "anulada", voidedAt: "2026-10-08T15:00:00Z" })
  await insertOt({ id: "b1", vehicleId: V.b1, worksiteId: WS.b, requestDate: "2026-11-05", repair: true, maintenance: false, requestedBy: U.reqB, status: "solicitada" })

  // Registros: 2 preventivos en el rango, 1 correctivo, 1 preventivo anulado (no cuenta), 1 preventivo del período anterior.
  await insertRecord({ id: "p1", kind: "P", vehicleId: V.a1, worksiteId: WS.a, workDate: "2026-09-15" })
  await insertRecord({ id: "p2", kind: "P", vehicleId: V.a1, worksiteId: WS.a, workDate: "2026-10-10" })
  await insertRecord({ id: "c1", kind: "C", vehicleId: V.a2, worksiteId: WS.a, workDate: "2026-10-12" })
  await insertRecord({ id: "p3", kind: "P", vehicleId: V.a1, worksiteId: WS.a, workDate: "2026-10-13", status: "anulado" })
  await insertRecord({ id: "p0", kind: "P", vehicleId: V.a1, worksiteId: WS.a, workDate: "2026-07-10" })
  await insertRecord({ id: "pb", kind: "P", vehicleId: V.b1, worksiteId: WS.b, workDate: "2026-10-14" })

  // Intervalos de detención (hora de Chile = UTC-3 en este período).
  const interval = (id: string, vehicleId: string, status: string, startedAt: string, endedAt: string | null) => ({ id, vehicleId, status, startedAt, endedAt })
  await testDb.insert(schema.fuelVehicleOperationalIntervals).values([
    interval("i-a1-old", V.a1, "mantencion", "2026-07-01T03:00:00Z", "2026-07-04T03:00:00Z"), // 3 días, período anterior
    interval("i-a1-ok", V.a1, "operativo", "2026-07-04T03:00:00Z", "2026-11-10T03:00:00Z"), // operativo: no cuenta
    interval("i-a1-open", V.a1, "mantencion", "2026-11-10T03:00:00Z", null), // abierto: 3,5 días hasta `NOW`
    interval("i-a2", V.a2, "fuera_servicio", "2026-10-30T03:00:00Z", "2026-11-02T03:00:00Z"), // 2 días en oct, 1 en nov
    interval("i-b1", V.b1, "mantencion", "2026-10-01T03:00:00Z", "2026-10-03T03:00:00Z"), // 2 días en oct (faena B)
  ])
})

describe("alcance", () => {
  it("un visor de faena ve sólo las OT de su faena; el filtro de faena sólo achica", async () => {
    expect(await loadOpenWorkOrdersByStatus(GLOBAL, undefined)).toEqual([{ status: "solicitada", count: 2 }, { status: "en_ejecucion", count: 1 }])
    expect(await loadOpenWorkOrdersByStatus(SCOPED_A, undefined)).toEqual([{ status: "solicitada", count: 1 }, { status: "en_ejecucion", count: 1 }])
    // Pedir la faena B siendo de la A no la abre.
    expect(await loadOpenWorkOrdersByStatus(SCOPED_A, WS.b)).toEqual([])
    expect(await loadOpenWorkOrdersByStatus(GLOBAL, WS.b)).toEqual([{ status: "solicitada", count: 1 }])
  })

  it("sin permiso de OT no se ve ninguna orden", async () => {
    expect(await loadOpenWorkOrdersByStatus(NO_OT, undefined)).toEqual([])
    expect((await loadWorkOrderPeriodStats(NO_OT, QUERY)).closed).toBe(0)
    expect(await loadTopRepairEquipment(NO_OT, QUERY)).toEqual([])
  })

  it("los registros y los equipos respetan el alcance de faenas", async () => {
    const global = await loadRecordIndicators(GLOBAL, QUERY)
    const scoped = await loadRecordIndicators(SCOPED_A, QUERY)
    expect(global.preventive).toBe(3) // p1, p2 y pb
    expect(scoped.preventive).toBe(2)
    expect((await loadPautaState(GLOBAL, undefined, TODAY)).total).toBe(3)
    expect((await loadPautaState(SCOPED_A, undefined, TODAY)).total).toBe(2)
    expect((await loadPautaState(SCOPED_A, WS.b, TODAY)).total).toBe(0)
  })

  it("la franja «Hoy»: registros por revisar sin período, sin anulados ni revisados, dentro del alcance", async () => {
    // Vigentes y pendientes: p0, p1, p2 y c1 en la faena A, pb en la B (p3 está anulado). Se marca p1 como revisado.
    await testDb.update(schema.mantRecords).set({ review: "revisado" }).where(eq(schema.mantRecords.id, "p1"))
    expect(await countPendingReview(GLOBAL, undefined)).toBe(4)
    expect(await countPendingReview(SCOPED_A, undefined)).toBe(3)
    expect(await countPendingReview(SCOPED_A, WS.b)).toBe(0)
    expect(await countPendingReview(GLOBAL, WS.b)).toBe(1)
    await testDb.update(schema.mantRecords).set({ review: "pendiente" }).where(eq(schema.mantRecords.id, "p1"))
  })

  it("la franja «Hoy»: equipos en taller (la OT a4 en ejecución retiene a2), dentro del alcance", async () => {
    expect((await loadPautaState(GLOBAL, undefined, TODAY)).inWorkshop).toBe(1)
    expect((await loadPautaState(SCOPED_A, undefined, TODAY)).inWorkshop).toBe(1)
    expect((await loadPautaState(GLOBAL, WS.b, TODAY)).inWorkshop).toBe(0)
  })

  it("los días fuera de servicio sólo suman los equipos del alcance", async () => {
    expect((await loadOutOfService(GLOBAL, QUERY, NOW)).total).toBe(8.5)
    expect((await loadOutOfService(SCOPED_A, QUERY, NOW)).total).toBe(6.5)
    expect((await loadOutOfService(SCOPED_A, { ...QUERY, worksiteId: WS.b }, NOW)).total).toBe(0)
  })
})

describe("órdenes de trabajo", () => {
  it("creadas, cerradas y backlog por mes, sin contar las anuladas como creadas", async () => {
    const series = await loadWorkOrderSeries(GLOBAL, QUERY)
    expect(series.map((point) => point.key)).toEqual(["2026-09", "2026-10", "2026-11"])
    expect(series.map((point) => point.created)).toEqual([1, 2, 2])
    expect(series.map((point) => point.closed)).toEqual([0, 1, 1])
    // Fin de septiembre: a1 (se cierra el 3-10). Fin de octubre: a2 y a3 (a5 se anuló el 8-10). Hoy: a3, a4 y b1.
    expect(series.map((point) => point.backlog)).toEqual([1, 2, 3])
    expect(series.map((point) => [point.repairOnly, point.maintenanceOnly, point.both])).toEqual([[1, 0, 0], [0, 1, 1], [2, 0, 0]])
    expect(series.map((point) => point.partial)).toEqual([false, false, true])
  })

  it("el alcance también recorta la serie", async () => {
    const series = await loadWorkOrderSeries(SCOPED_A, QUERY)
    expect(series.map((point) => point.created)).toEqual([1, 2, 1])
    expect(series.at(-1)!.backlog).toBe(2)
  })

  it("cerradas del período vs anterior y tiempo medio de reparación", async () => {
    const stats = await loadWorkOrderPeriodStats(GLOBAL, QUERY)
    expect(stats.closed).toBe(2)
    expect(stats.closedPrevious).toBe(1)
    expect(stats.repairClosed).toBe(2)
    // La muestra del promedio: las reparaciones cerradas con entrada y salida de taller.
    expect(stats.repairMeasured).toBe(2)
    // a1: 48 h; a2: 6 h → promedio 27 h.
    expect(stats.mttrHours).toBeCloseTo(27, 5)
    // La OT no lleva costo (decisión 2026-11-17): el período no publica uno.
    expect(stats).not.toHaveProperty("cost")
  })

  it("sin cierres en el período, el tiempo medio es null y no 0", async () => {
    const stats = await loadWorkOrderPeriodStats(GLOBAL, { ...QUERY, from: "2026-11-05", to: TODAY, previous: { from: "2026-10-27", to: "2026-11-04" } })
    expect(stats.closed).toBe(0)
    expect(stats.closedPrevious).toBe(1) // a2 se cerró el 2-11
    expect(stats.mttrHours).toBeNull()
  })

  it("ranking de equipos con más OT de reparación: sólo con 2 o más, sin anuladas y desempate por patente", async () => {
    // AAAA-02 y BBBB-01 tienen una sola OT: no son un ranking.
    const ranking = await loadTopRepairEquipment(GLOBAL, QUERY)
    expect(ranking.map((row) => [row.plate, row.count])).toEqual([["AAAA-01", 2]])
    // Con el piso en 1 sí aparecen todos, y el empate se ordena por patente.
    const all = await loadTopRepairEquipment(GLOBAL, QUERY, 50, 1)
    expect(all.map((row) => [row.plate, row.count])).toEqual([["AAAA-01", 2], ["AAAA-02", 1], ["BBBB-01", 1]])
    expect(await loadTopRepairEquipment(GLOBAL, QUERY, 1, 1)).toHaveLength(1)
    // Sin repeticiones en el alcance, no hay ranking.
    expect(await loadTopRepairEquipment(SCOPED_A, { ...QUERY, from: "2026-11-01" })).toEqual([])
  })
})

describe("pautas, registros y disponibilidad", () => {
  it("estado de las pautas de hoy: sin pauta asignada, ningún equipo se evalúa", async () => {
    const state = await loadPautaState(GLOBAL, undefined, TODAY)
    expect(state.counts.sin_pauta).toBe(3)
    expect(state.counts.al_dia).toBe(0)
  })

  it("registros preventivos y correctivos por mes, sin anulados, y el preventivo del período anterior", async () => {
    const records = await loadRecordIndicators(SCOPED_A, QUERY)
    expect(records.points.map((point) => [point.key, point.preventive, point.corrective])).toEqual([["2026-09", 1, 0], ["2026-10", 1, 1], ["2026-11", 0, 0]])
    expect(records.preventive).toBe(2)
    expect(records.preventivePrevious).toBe(1)
  })

  it("la serie semanal de registros (`loadRecordSeries`): baldes que son lunes, sin anulados", async () => {
    // 8 semanas hacia atrás desde el lunes 9-11: desde el 21-09. p2, pb (octubre) y c1.
    const rows = await loadRecordSeries(GLOBAL, { from: "2026-09-21", granularity: "week" })
    expect(rows.every((row) => new Date(`${row.bucket}T00:00:00Z`).getUTCDay() === 1)).toBe(true)
    const sum = (kind: "P" | "C") => rows.filter((row) => row.kind === kind).reduce((total, row) => total + row.n, 0)
    expect(sum("P")).toBe(2)
    expect(sum("C")).toBe(1)
    // `to` acota por arriba (el 12-10 queda fuera) y el alcance de faenas recorta la serie (pb es de la faena B).
    const upTo = await loadRecordSeries(GLOBAL, { from: "2026-09-21", to: "2026-10-11", granularity: "week" })
    expect(upTo.map((row) => [row.kind, row.n])).toEqual([["P", 1]])
    const scoped = await loadRecordSeries(SCOPED_A, { from: "2026-09-21", granularity: "week" })
    expect(scoped.filter((row) => row.kind === "P").reduce((total, row) => total + row.n, 0)).toBe(1)
  })

  it("días fuera de servicio por mes: sólo mantención y fuera de servicio, el abierto hasta `now`", async () => {
    const result = await loadOutOfService(SCOPED_A, QUERY, NOW)
    expect(result.points.map((point) => [point.key, point.days])).toEqual([["2026-09", 0], ["2026-10", 2], ["2026-11", 4.5]])
    expect(result.total).toBe(6.5)
    expect(result.totalPrevious).toBe(3)
    expect(result.points.map((point) => point.partial)).toEqual([false, false, true])
  })
  // UI-PAN-5 (2): «Vencen en 7 días». Sin pauta asignada ningún equipo tiene fecha que estimar: la cifra es cero, no «al día».
  it("«Vencen en 7 días» no cuenta equipos sin pauta: sin fecha estimada no hay vencimiento que decir", async () => {
    const state = await loadPautaState(GLOBAL, undefined, TODAY)
    expect(state.dueIn7Days).toBe(0)
    expect((await loadPautaState(SCOPED_A, undefined, TODAY)).dueIn7Days).toBe(0)
  })
})

describe("ventana de los gráficos de evolución vs período", () => {
  it("un período de un mes se mide sobre el mes y la serie de OT abarca seis baldes mensuales", async () => {
    expect(OCT_QUERY.chart).toMatchObject({ from: "2026-05-01", to: "2026-10-31", granularity: "month", isHistory: true })
    const series = await loadWorkOrderSeries(GLOBAL, OCT_QUERY)
    expect(series.map((point) => point.key)).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"])
    expect(series.map((point) => point.created)).toEqual([0, 0, 1, 0, 1, 2])
    expect(series.map((point) => point.closed)).toEqual([0, 0, 1, 0, 0, 1])
    // a2 (pedida el 5-10) y a3 siguen abiertas al terminar octubre: a2 se cierra el 2-11, fuera de la ventana.
    expect(series.map((point) => point.backlog)).toEqual([0, 0, 0, 0, 1, 2])
    expect(series.some((point) => point.partial)).toBe(false)
    // La cifra del período sigue siendo la de octubre (1 cierre), no la suma de la ventana (2).
    const stats = await loadWorkOrderPeriodStats(GLOBAL, OCT_QUERY)
    expect(stats.closed).toBe(1)
    expect(series.reduce((sum, point) => sum + point.closed, 0)).toBe(2)
    expect(await loadTopRepairEquipment(GLOBAL, OCT_QUERY, 50, 1)).toHaveLength(1) // sólo AAAA-01 (a2) pidió una reparación en octubre
  })

  it("registros: los baldes son los de la ventana y el total preventivo cuenta sólo el período", async () => {
    const records = await loadRecordIndicators(SCOPED_A, OCT_QUERY)
    expect(records.points.map((point) => [point.key, point.preventive, point.corrective])).toEqual([
      ["2026-05", 0, 0], ["2026-06", 0, 0], ["2026-07", 1, 0], ["2026-08", 0, 0], ["2026-09", 1, 0], ["2026-10", 1, 1],
    ])
    // Octubre: p2 (p3 está anulado); la ventana suma 3 (p0, p1, p2). Septiembre, el anterior: p1.
    expect(records.preventive).toBe(1)
    expect(records.preventivePrevious).toBe(1)
    expect(records.points.reduce((sum, point) => sum + point.preventive, 0)).toBe(3)
  })

  it("días fuera de servicio: los baldes son los de la ventana y el total y el anterior, los del período", async () => {
    const result = await loadOutOfService(SCOPED_A, OCT_QUERY, NOW)
    expect(result.points.map((point) => [point.key, point.days])).toEqual([
      ["2026-05", 0], ["2026-06", 0], ["2026-07", 3], ["2026-08", 0], ["2026-09", 0], ["2026-10", 2],
    ])
    // Octubre: 2 días de a2 (30 y 31); los 3 de julio no entran en el total ni en el de septiembre.
    expect(result.total).toBe(2)
    expect(result.totalPrevious).toBe(0)
  })

  it("lo que va del mes en curso: seis baldes con el último parcial, y el total del mes sin la historia", async () => {
    expect(NOV_QUERY.chart).toMatchObject({ from: "2026-06-01", to: TODAY, granularity: "month" })
    const series = await loadWorkOrderSeries(GLOBAL, NOV_QUERY)
    expect(series.map((point) => point.key)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"])
    expect(series.map((point) => point.partial)).toEqual([false, false, false, false, false, true])
    const records = await loadRecordIndicators(SCOPED_A, NOV_QUERY)
    expect(records.points).toHaveLength(6)
    expect(records.points.at(-1)!.partial).toBe(true)
    expect(records.preventive).toBe(0) // 1–13 nov no tiene preventivos; la ventana sí (p0, p1, p2)
    expect(records.preventivePrevious).toBe(1) // 1–13 oct: p2
    const oos = await loadOutOfService(SCOPED_A, NOV_QUERY, NOW)
    expect(oos.points).toHaveLength(6)
    expect(oos.total).toBe(4.5) // 1 día de a2 el 1-11 y 3,5 del abierto de a1; no los de octubre ni julio
    expect(oos.totalPrevious).toBe(0) // 1–13 oct: ninguna detención de la faena A (la de a2 empieza el 30)
  })
})

describe("días fuera de servicio por la faena del día (traslado entre faenas)", () => {
  const TRANSFERRED = "v-ind-transfer"
  // Un cierre de mes posterior al «hoy» de las demás pruebas, para medir 12–18 de noviembre completos.
  const LATER = new Date("2026-11-19T15:00:00Z")
  const LATER_TODAY = "2026-11-19"
  const laterPeriod = resolveIndicatorPeriod({ desde: "2026-11-01", hasta: LATER_TODAY }, LATER_TODAY)
  const LATER_QUERY = { from: laterPeriod.from, to: laterPeriod.to, granularity: laterPeriod.granularity, previous: laterPeriod.previous, chart: laterPeriod.chart, today: LATER_TODAY }

  it("cada día detenido cuenta en la faena donde estaba el equipo ese día; el del traslado, en la nueva", async () => {
    const before = {
      a: (await loadOutOfService(GLOBAL, { ...LATER_QUERY, worksiteId: WS.a }, LATER)).total,
      b: (await loadOutOfService(GLOBAL, { ...LATER_QUERY, worksiteId: WS.b }, LATER)).total,
      all: (await loadOutOfService(GLOBAL, LATER_QUERY, LATER)).total,
    }
    await testDb.insert(schema.fuelVehicles).values({
      id: TRANSFERRED, code: "KA-T1", plate: "TTTT-01", type: "Camión", equipmentTypeId: "fet-ind", worksiteId: WS.a, model: "R450", year: 2021, brand: "Scania",
    })
    // Fuera de servicio del 12 al 18-11 (hora de Chile, UTC-3), trasladado a la faena B desde el 15-11.
    await testDb.insert(schema.fuelVehicleOperationalIntervals).values({
      id: "i-transfer", vehicleId: TRANSFERRED, status: "fuera_servicio", startedAt: "2026-11-12T03:00:00Z", endedAt: "2026-11-19T03:00:00Z",
    })
    await setVehicleWorksiteForTest(testDb, TRANSFERRED, WS.b, "2026-11-15")
    try {
      const a = (await loadOutOfService(GLOBAL, { ...LATER_QUERY, worksiteId: WS.a }, LATER)).total
      const b = (await loadOutOfService(GLOBAL, { ...LATER_QUERY, worksiteId: WS.b }, LATER)).total
      const all = (await loadOutOfService(GLOBAL, LATER_QUERY, LATER)).total
      expect(a - before.a).toBeCloseTo(3, 5) // 12, 13 y 14
      expect(b - before.b).toBeCloseTo(4, 5) // 15, 16, 17 y 18
      expect(all - before.all).toBeCloseTo(7, 5) // sin filtro, cada día cuenta una sola vez
      // Un visor de la faena A ya no ve los días en que el equipo estaba en la B.
      const scopedA = (await loadOutOfService(SCOPED_A, LATER_QUERY, LATER)).total
      expect(scopedA).toBeCloseTo(before.a + 3, 5)
    } finally {
      await testDb.delete(schema.fuelVehicleOperationalIntervals).where(eq(schema.fuelVehicleOperationalIntervals.id, "i-transfer"))
      await testDb.delete(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, TRANSFERRED))
    }
  })
})

describe("faenas del selector del Panel (PAN-8)", () => {
  const EXTRA = { sinConfig: "ws-ind-sin-config", inactiva: "ws-ind-inactiva" } as const

  it("ofrece las faenas activas con o sin configuración de mantención y no las desactivadas, dentro del alcance", async () => {
    const now = new Date().toISOString()
    const worksite = (id: string, name: string, isActive: boolean) => ({ id, name, code: id.toUpperCase(), isActive, createdAt: now, updatedAt: now })
    await testDb.insert(schema.worksites).values([worksite(EXTRA.sinConfig, "Oficina Central", true), worksite(EXTRA.inactiva, "Cholguan", false)])
    // La desactivada SÍ tiene configuración (el `innerJoin` anterior la ofrecía); la activa «Oficina Central», no.
    await testDb.insert(schema.mantWorksiteSettings).values([{ worksiteId: EXTRA.inactiva, folioCode: "ZQB" }, { worksiteId: WS.a, folioCode: "ZQA" }])
    try {
      expect((await loadPanelWorksites(GLOBAL)).map((item) => item.name)).toEqual(["Faena A", "Faena B", "Oficina Central"])
      // Con alcance limitado, sólo sus faenas activas; una faena ajena o desactivada no se ofrece (la página la ignora en la URL).
      expect((await loadPanelWorksites(SCOPED_A)).map((item) => item.id)).toEqual([WS.a])
      expect(await loadPanelWorksites({ ...SCOPED_A, worksiteIds: [] })).toEqual([])
      expect((await loadPanelWorksites({ ...SCOPED_A, worksiteIds: [EXTRA.inactiva] })).map((item) => item.id)).toEqual([])
    } finally {
      await testDb.delete(schema.mantWorksiteSettings).where(eq(schema.mantWorksiteSettings.worksiteId, EXTRA.inactiva))
      await testDb.delete(schema.mantWorksiteSettings).where(eq(schema.mantWorksiteSettings.worksiteId, WS.a))
      await testDb.delete(schema.worksites).where(eq(schema.worksites.id, EXTRA.sinConfig))
      await testDb.delete(schema.worksites).where(eq(schema.worksites.id, EXTRA.inactiva))
    }
  })
})

describe("faenas inactivas con historial en el selector (UI-PAN-20)", () => {
  it("una faena cerrada con historial de mantención se ofrece con su estado; sin historial no", async () => {
    const now = new Date().toISOString()
    const closed = "ws-ind-cerrada"
    await testDb.insert(schema.worksites).values({ id: closed, name: "Pacifico", code: "CERRADA", isActive: false, createdAt: now, updatedAt: now })
    await insertRecord({ id: "p-cerrada", kind: "C", vehicleId: V.a1, worksiteId: closed, workDate: "2026-10-20" })
    try {
      expect(await loadPanelWorksites(GLOBAL)).toContainEqual({ id: closed, name: "Pacifico", isActive: false })
      // Con alcance limitado, la faena cerrada de otra no se ofrece.
      expect((await loadPanelWorksites(SCOPED_A)).map((item) => item.id)).toEqual([WS.a])
    } finally {
      await testDb.delete(schema.mantRecords).where(eq(schema.mantRecords.id, "p-cerrada"))
      await testDb.delete(schema.worksites).where(eq(schema.worksites.id, closed))
    }
  })
})

/**
 * «Vencen en 7 días» con equipos de verdad: lecturas y una pauta de 10.000 km que `loadFleet` lee como en producción.
 * Hoy es 2026-11-13. La próxima preventiva de cada equipo es 110.000 km (preventiva de 100.000 km + 10.000).
 *   - KA-D1 vencido: 115.000 km el 12-11 → restante −5.000.
 *   - KA-D2 vence en 8 días (20-11 = hoy + 7): 109.200 km el 12-11, con 100 km/día → restante 800.
 *   - KA-D3 vence en 9 días (21-11 = hoy + 8): 109.100 km el 12-11 → restante 900. No cuenta.
 *   - KA-D4 sin lecturas: no se puede decir cuándo vence. No cuenta.
 *   - KA-D5 vencido en la faena B: cuenta para quien ve todas, no para quien ve sólo la A.
 */
describe("«Vencen en 7 días» con equipos de verdad (UI-PAN-5)", () => {
  const DUE = { venc: "v-due-venc", seven: "v-due-7", eight: "v-due-8", nolec: "v-due-nolec", vencB: "v-due-venc-b" } as const
  const vehicle = (id: string, code: string, plate: string, worksiteId: string) => ({ id, code, plate, type: "Camión", equipmentTypeId: "fet-ind", worksiteId, model: "R450", year: 2021, brand: "Scania" })
  const record = (id: string, kind: "P" | "C", vehicleId: string, worksiteName: string, worksiteId: string, reading: number, workDate: string) => ({
    id, folio: `MR-${id}`, kind, vehicleId, equipmentSnapshot: snapshot("KA-D", "DDDD-00", worksiteName), worksiteId,
    reading, unit: "km", workDate, registeredBy: U.mech, executorKind: "yo", executorUserId: U.mech, executorName: "Mecánico de Prueba",
    signedAt: `${workDate}T15:00:00Z`, receivedAt: `${workDate}T15:00:00Z`, status: "vigente",
    ...(kind === "P" ? { scheduleVersion: 1, scheduleNameSnapshot: "Camiones due", intervalValue: 10_000, suggestedIntervalValue: 10_000, notes: "Preventiva de prueba" } : {}),
  })

  beforeAll(async () => {
    await testDb.insert(schema.mantSchedules).values({ id: "s-due", name: "Camiones due", nameKey: "camiones-due", unit: "km", version: 1 })
    await testDb.insert(schema.mantScheduleVersions).values({
      scheduleId: "s-due",
      version: 1,
      snapshot: { id: "s-due", name: "Camiones due", unit: "km", version: 1, intervals: [10_000], groups: [], brandRules: [] },
      summary: "Pauta de 10.000 km de prueba",
      createdBy: U.mech,
    })
    await testDb.insert(schema.fuelVehicles).values([
      vehicle(DUE.venc, "KA-D1", "DDDD-01", WS.a),
      vehicle(DUE.seven, "KA-D2", "DDDD-02", WS.a),
      vehicle(DUE.eight, "KA-D3", "DDDD-03", WS.a),
      vehicle(DUE.nolec, "KA-D4", "DDDD-04", WS.a),
      vehicle(DUE.vencB, "KA-D5", "DDDD-05", WS.b),
    ])
    await testDb.insert(schema.mantEquipmentProfiles).values(Object.values(DUE).map((vehicleId) => ({ vehicleId, brandId: "b-ind", scheduleId: "s-due" })))
    await testDb.insert(schema.mantRecords).values([
      // Preventiva de 100.000 km (fuera de la ventana de 30 días) y dos lecturas de correctivas en la ventana.
      record("due-p-venc", "P", DUE.venc, "Faena A", WS.a, 100_000, "2026-09-01"),
      record("due-c1-venc", "C", DUE.venc, "Faena A", WS.a, 106_400, "2026-10-15"),
      record("due-c2-venc", "C", DUE.venc, "Faena A", WS.a, 115_000, "2026-11-12"),
      record("due-p-7", "P", DUE.seven, "Faena A", WS.a, 100_000, "2026-09-01"),
      record("due-c1-7", "C", DUE.seven, "Faena A", WS.a, 106_400, "2026-10-15"),
      record("due-c2-7", "C", DUE.seven, "Faena A", WS.a, 109_200, "2026-11-12"),
      record("due-p-8", "P", DUE.eight, "Faena A", WS.a, 100_000, "2026-09-01"),
      record("due-c1-8", "C", DUE.eight, "Faena A", WS.a, 106_300, "2026-10-15"),
      record("due-c2-8", "C", DUE.eight, "Faena A", WS.a, 109_100, "2026-11-12"),
      record("due-p-vencb", "P", DUE.vencB, "Faena B", WS.b, 100_000, "2026-09-01"),
      record("due-c1-vencb", "C", DUE.vencB, "Faena B", WS.b, 106_400, "2026-10-15"),
      record("due-c2-vencb", "C", DUE.vencB, "Faena B", WS.b, 115_000, "2026-11-12"),
    ])
  })

  it("cuenta la vencida y la que vence en 7 días (20-11), no la de 8 días ni la que no tiene lecturas", async () => {
    const state = await loadPautaState(SCOPED_A, undefined, TODAY)
    // Estados que la cifra usa, para que una fixture mal armada falle aquí y no en el número.
    expect(state.counts).toMatchObject({ vencida: 1, proxima: 2, sin_lecturas: 1 })
    expect(state.dueIn7Days).toBe(2)
  })

  it("el alcance de la faena: la vencida de otra faena no cuenta para quien sólo ve la suya", async () => {
    expect((await loadPautaState(SCOPED_A, undefined, TODAY)).dueIn7Days).toBe(2)
    expect((await loadPautaState(GLOBAL, undefined, TODAY)).dueIn7Days).toBe(3)
  })

  // P1 (crítica 2026-12-01): el destino de la cifra (`/mantencion/equipos?vence=7`) lista exactamente esos equipos.
  it("el conjunto que filtra Equipos con `?vence=7` es el mismo que cuenta la cifra, con el mismo alcance", async () => {
    const scoped = await loadDueVehicleIds(SCOPED_A, TODAY)
    expect([...scoped].sort()).toEqual([DUE.seven, DUE.venc].sort())
    expect(scoped.size).toBe((await loadPautaState(SCOPED_A, undefined, TODAY)).dueIn7Days)
    const global = await loadDueVehicleIds(GLOBAL, TODAY)
    expect([...global].sort()).toEqual([DUE.seven, DUE.venc, DUE.vencB].sort())
  })

  // R2 (tercera tanda): «Vencen en 7 días» eran las mismas vencidas. La franja dice «Mantenciones vencidas N» (lo que lista
  // `?estado=vencida`) y «y M vencen esta semana» (lo que `?vence=7` suma a las vencidas): se abre cada destino con el parser de
  // Equipos y la cuenta de la franja es la de su lista.
  it("«Mantenciones vencidas» = Equipos `?estado=vencida`, y «vencen esta semana» es lo que `?vence=7` agrega a esas, con y sin faena", async () => {
    const paramsOf = (href: string) => Object.fromEntries(new URL(href, "http://chome.test").searchParams)
    const listed = async (viewer: Parameters<typeof loadPautaState>[0], href: string) => {
      const filters = parseEquipmentListFilters(paramsOf(href))
      // Como la página de Equipos: la flota del alcance, y para `?vence=` el conjunto de `loadDueVehicleIds`.
      const fleet = await loadFleet({ scope: equipmentScope(viewer), includeRetired: true, readingsPerEquipment: 1, today: TODAY })
      const dueVehicleIds = filters.dueWithinDays !== undefined ? await loadDueVehicleIds(viewer, TODAY, filters.dueWithinDays) : undefined
      return filterFleet(fleet, filters, { dueVehicleIds }).map((row) => row.vehicleId)
    }
    for (const [viewer, worksiteId] of [[SCOPED_A, null], [GLOBAL, null], [GLOBAL, WS.a], [GLOBAL, WS.b]] as const) {
      const state = await loadPautaState(viewer, worksiteId ?? undefined, TODAY)
      const hrefs = panelTodayHrefs(worksiteId)
      const overdue = await listed(viewer, hrefs.overdue)
      const dueSoon = await listed(viewer, hrefs.dueSoon)
      expect(overdue.length, hrefs.overdue).toBe(state.counts.vencida)
      expect(dueSoon.length, hrefs.dueSoon).toBe(state.dueIn7Days)
      // Las vencidas están dentro de las que `?vence=7` lista, y lo que éste agrega es lo que dice «vencen esta semana».
      for (const id of overdue) expect(dueSoon, id).toContain(id)
      expect(dueSoon.length - overdue.length).toBe(dueThisWeek(state.counts.vencida, state.dueIn7Days))
    }
    // Fixture: KA-D1 ya vencida y KA-D2 vence el 20-11, dentro de la semana. KA-D5 (faena B) sólo la ve quien ve esa faena.
    const scoped = await loadPautaState(SCOPED_A, undefined, TODAY)
    expect([scoped.counts.vencida, dueThisWeek(scoped.counts.vencida, scoped.dueIn7Days)]).toEqual([1, 1])
    const global = await loadPautaState(GLOBAL, undefined, TODAY)
    expect([global.counts.vencida, dueThisWeek(global.counts.vencida, global.dueIn7Days)]).toEqual([2, 1])
  })
})

// P1 (crítica 2026-12-01): la franja decía 71 por revisar y el menú 68. La franja de quien revisa cuenta lo del menú.
describe("lo que le toca a quien mira en la franja «Hoy» = lo que cuenta el menú", () => {
  const sessionOf = (userId: string) => ({
    user: {
      id: userId, name: userId, email: `${userId}@chome.test`, isGlobal: true, roles: ["jefe_mantencion"], worksiteIds: [],
      permissions: ["mant:records:view_all", "mant:records:review", "mant:ot:view_all", "mant:ot:manage", "operations:view_work"],
    },
    expires: "2099-01-01T00:00:00.000Z",
  }) as unknown as Parameters<typeof loadPanelQueueCounts>[0]
  const viewerOf = (userId: string) => ({ ...GLOBAL, userId })

  it("los registros que puede revisar y las OT que esperan su acción son los del aviso del menú; los propios van aparte", async () => {
    // U.mech firmó los registros: los suyos no le tocan (nadie revisa lo propio). A U.reqA le tocan todos.
    for (const userId of [U.mech, U.reqA]) {
      const session = sessionOf(userId)
      const counts = await loadPanelQueueCounts(session, viewerOf(userId), undefined)
      const menu = await getOperationalWorkCounts(session)
      expect(counts.reviewable).toBe(menu!.registros)
      expect(Object.values(counts.orders).reduce((sum, n) => sum + n, 0)).toBe(menu!.ot)
    }
    const visible = await countPendingReview(GLOBAL, undefined)
    const mech = await loadPanelQueueCounts(sessionOf(U.mech), viewerOf(U.mech), undefined)
    expect(mech.ownPending).toBeGreaterThan(0)
    expect(mech.reviewable! + mech.ownPending).toBe(visible)
    const other = await loadPanelQueueCounts(sessionOf(U.reqA), viewerOf(U.reqA), undefined)
    expect(other).toMatchObject({ reviewable: visible, ownPending: 0 })
    // Dos OT solicitadas (a3 en A, b1 en B): por asignar para quien gestiona OT.
    expect(other.orders.assign).toBe(2)
  })

  it("la faena elegida en el Panel acota las dos cifras", async () => {
    const counts = await loadPanelQueueCounts(sessionOf(U.reqA), viewerOf(U.reqA), WS.b)
    expect(counts.reviewable).toBe(await countPendingReview(GLOBAL, WS.b))
    expect(counts.orders.assign).toBe(1)
  })
})

// R7 (crítica 2026-12-01): cada cifra de la franja abre una lista que cuenta lo mismo. Se abre el `href` con el parser de la
// pantalla de destino y se compara su total con la cifra (o, para «por revisar», con lo que dice el secundario).
describe("cada cifra de la franja «Hoy» abre una lista que cuenta lo mismo", () => {
  const paramsOf = (href: string) => Object.fromEntries(new URL(href, "http://chome.test").searchParams)
  const sessionOf = (userId: string) => ({
    user: {
      id: userId, name: userId, email: `${userId}@chome.test`, isGlobal: true, roles: ["jefe_mantencion"], worksiteIds: [],
      permissions: ["mant:records:view_all", "mant:records:review", "mant:ot:view_all", "mant:ot:manage", "operations:view_work"],
    },
    expires: "2099-01-01T00:00:00.000Z",
  }) as unknown as Parameters<typeof loadPanelQueueCounts>[0]

  it("«Órdenes por asignar» = la pestaña «Por asignar» de Órdenes de trabajo, con y sin faena", async () => {
    for (const worksiteId of [null, WS.a, WS.b]) {
      const href = panelTodayHrefs(worksiteId).unassigned
      const list = await listWorkOrders(GLOBAL, { ...parseWorkOrderQuery(paramsOf(href)), page: 1, pageSize: 100 })
      expect(list.total, href).toBe(await countUnassignedWorkOrders(GLOBAL, worksiteId ?? undefined))
    }
  })

  it("«Registros por revisar» abre la cola de Registros: lista todos los pendientes y el secundario dice cuántos no le tocan", async () => {
    // U.mech firmó los registros: ninguno le toca (nadie revisa lo propio) y la cola los lista igual. A U.reqA le tocan todos.
    for (const [userId, worksiteId] of [[U.mech, null], [U.mech, WS.a], [U.mech, WS.b], [U.reqA, null]] as const) {
      const href = panelTodayHrefs(worksiteId).review
      const viewer = { ...GLOBAL, userId }
      const list = await listRecords(viewer, parseRecordQuery(paramsOf(href)))
      const visible = await countPendingReview(viewer, worksiteId ?? undefined)
      expect(list.total, href).toBe(visible)
      const counts = await loadPanelQueueCounts(sessionOf(userId), viewer, worksiteId ?? undefined)
      const reviewable = counts.reviewable ?? 0
      // La cifra (lo que puede resolver) más lo que revisa otra persona es lo que lista el destino.
      const text = reviewElsewhereText(visible, reviewable, counts.ownPending)
      if (visible - reviewable === 0) expect(text).toBeUndefined()
      else expect(text).toMatch(new RegExp(`\\b${visible - reviewable}\\b.* (lo|los) revisa otra persona`))
    }
  })
})

// R2 (tercera tanda): «OT que te esperan» suma las OT de la cola de quien mira y abre la pestaña de la primera acción con trabajo. Se
// abre cada destino con el parser de Órdenes de trabajo y la lista cuenta lo mismo que la cola, con y sin faena. Las asignadas a ti
// llevan `mecanico` en la URL: sin él la pestaña lista las de todos los mecánicos.
describe("«OT que te esperan» abre las pestañas que cuentan lo mismo que la cola", () => {
  const paramsOf = (href: string) => Object.fromEntries(new URL(href, "http://chome.test").searchParams)
  const OT_PERMISSIONS = ["mant:records:view_all", "mant:ot:view_all", "operations:view_work"]
  const sessionOf = (userId: string, extra: string[]) => ({
    user: { id: userId, name: userId, email: `${userId}@chome.test`, isGlobal: true, roles: ["admin_contrato"], worksiteIds: [], permissions: [...OT_PERMISSIONS, ...extra] },
    expires: "2099-01-01T00:00:00.000Z",
  }) as unknown as Parameters<typeof loadPanelQueueCounts>[0]
  const viewerOf = (userId: string) => ({ ...GLOBAL, userId })

  const waiting = (id: string, vehicleId: string, worksiteId: string, status: "asignada" | "trabajo_terminado" | "recepcionada", assignedTo: string) => ({
    id, folio: `OT-${id}`, vehicleId, worksiteId, equipmentSnapshot: SNAP[vehicleId as keyof typeof SNAP], repair: true, maintenance: false,
    requestDate: "2026-11-06", requestedByUserId: U.reqA, requesterName: "Solicitante de Prueba", repairDescription: "Reparación de prueba",
    status, assignedToUserId: assignedTo, assignedByUserId: U.mech, assignedAt: "2026-11-07T12:00:00Z",
    ...(status === "asignada" ? {} : { workshopKind: "interno", workshopEntryAt: "2026-11-08T12:00:00Z", estimatedDeliveryDate: "2026-12-01", startedAt: "2026-11-08T12:00:00Z", startedByUserId: assignedTo }),
    ...(status === "asignada" ? {} : { workshopExitAt: "2026-11-09T12:00:00Z", finishedAt: "2026-11-09T12:00:00Z", finishedByUserId: assignedTo }),
    ...(status === "recepcionada" ? { receivedAt: "2026-11-10T12:00:00Z", receiverName: "Recibe Taller", receivedByUserId: assignedTo, receivedRecordedAt: "2026-11-10T12:00:00Z" } : {}),
  })

  beforeAll(async () => {
    await testDb.insert(schema.mantWorkOrders).values([
      waiting("w-recibir-a", V.a1, WS.a, "trabajo_terminado", U.mech),
      waiting("w-conf-a1", V.a1, WS.a, "recepcionada", U.mech),
      waiting("w-conf-a2", V.a2, WS.a, "recepcionada", U.mech),
      waiting("w-conf-b", V.b1, WS.b, "recepcionada", U.mech),
      // Dos asignadas por ingresar: una de U.mech y otra de otro mecánico, que a U.mech no le tocan.
      waiting("w-asig-mech", V.a1, WS.a, "asignada", U.mech),
      waiting("w-asig-otro", V.a2, WS.a, "asignada", U.reqA),
    ])
  })

  it("recibir y dar la conformidad: la pestaña de cada una lista lo mismo que la cola, con y sin faena", async () => {
    const userId = U.reqB
    const session = sessionOf(userId, ["mant:ot:receive", "mant:ot:conform"])
    for (const worksiteId of [null, WS.a, WS.b]) {
      const counts = await loadPanelQueueCounts(session, viewerOf(userId), worksiteId ?? undefined)
      const hrefs = panelTodayHrefs(worksiteId, userId)
      for (const action of ["receive", "conform"] as const) {
        const list = await listWorkOrders(viewerOf(userId), { ...parseWorkOrderQuery(paramsOf(hrefs.orders[action])), page: 1, pageSize: 100 })
        expect(list.total, hrefs.orders[action]).toBe(counts.orders[action])
      }
    }
    // Fixture: 1 por recibir y 3 por dar conformidad (2 en la faena A y 1 en la B); quien no asigna no tiene «por asignar».
    const all = await loadPanelQueueCounts(session, viewerOf(userId), undefined)
    expect(all.orders).toEqual({ assign: 0, receive: 1, conform: 3, start: 0, work: 0 })
    expect((await loadPanelQueueCounts(session, viewerOf(userId), WS.b)).orders.conform).toBe(1)
  })

  it("las asignadas a ti (por ingresar y en taller) se listan con tu mecánico: sin él la pestaña mostraría las de otros", async () => {
    const userId = U.mech
    const session = sessionOf(userId, ["mant:ot:execute"])
    for (const worksiteId of [null, WS.a, WS.b]) {
      const counts = await loadPanelQueueCounts(session, viewerOf(userId), worksiteId ?? undefined)
      const hrefs = panelTodayHrefs(worksiteId, userId)
      for (const action of ["start", "work"] as const) {
        const list = await listWorkOrders(viewerOf(userId), { ...parseWorkOrderQuery(paramsOf(hrefs.orders[action])), page: 1, pageSize: 100 })
        expect(list.total, hrefs.orders[action]).toBe(counts.orders[action])
      }
    }
    const counts = await loadPanelQueueCounts(session, viewerOf(userId), undefined)
    expect(counts.orders.start).toBe(1)
    // Sin `mecanico` la misma pestaña lista también la OT asignada a otro mecánico: dos filas, no la una que le toca.
    const withoutMine = panelTodayHrefs(null).orders.start
    expect((await listWorkOrders(viewerOf(userId), { ...parseWorkOrderQuery(paramsOf(withoutMine)), page: 1, pageSize: 100 })).total).toBe(2)
  })
})
