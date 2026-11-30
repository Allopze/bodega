import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { MantEquipmentSnapshot } from "@/db/schema"
import type { MantViewer } from "@/lib/services/mantencion/access"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/**
 * Datos del Panel y del Historial que alimentan «Hoy», «Preventivo» y la ficha, contra Postgres de verdad:
 * - UI-PAN-7: las horas de una OT sin horas propias las da su registro vigente (la regla de Correctivo);
 * - UI-PAN-8: «días en taller» acotado al período, con el mismo total que el Panel antes del acotado;
 * - UI-PAN-19 y UI-HIS-16: el equipo elegido se valida contra el alcance de quien mira, no contra la faena;
 * - UI-PAN-21: las pautas de formularios cuentan hasta el 30-11-2026, como la pestaña Preventivo;
 * - UI-HIS-1 y UI-TRV-2: la lectura del historial sale con la unidad del equipo y cada fila trae código, patente y tipo.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __trabajosPanelDb?: DB }
testGlobal.__trabajosPanelDb = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__trabajosPanelDb }, get Tx() { return undefined } }))

const { loadMaintenanceWork, loadMaintenanceHistory, loadScheduleCompliance, resolvePanelEquipment, resolvePanelEquipmentInScope, summarizeMaintenanceWork } = await import("@/lib/services/mantencion/maintenance-work")
const { loadCorrectiveRows } = await import("@/lib/services/mantencion/looker/corrective")
const { parseLookerFilters } = await import("@/lib/services/mantencion/looker/filters")

const TODAY = "2026-12-20"
const NOVEMBER = { from: "2026-11-01", to: "2026-11-30", today: TODAY }
const DECEMBER = { from: "2026-12-01", to: "2026-12-31", today: TODAY }
const JANUARY = { from: "2027-01-01", to: "2027-01-31", today: TODAY }
const OCTOBER = { from: "2026-10-01", to: "2026-10-31", today: TODAY }
const NOV_DEC = { from: "2026-11-01", to: "2026-12-31", today: TODAY }
const CHART = { from: "2026-11-01", to: "2026-12-31", granularity: "month" as const }

const WS = { a: "ws-pnl-a", b: "ws-pnl-b" } as const
const V = { a1: "v-pnl-a1", a2: "v-pnl-a2", b1: "v-pnl-b1", nc: "v-pnl-nc", h: "v-pnl-h" } as const
const U = { actor: "u-pnl-actor", mech: "u-pnl-mech" } as const

const GLOBAL: MantViewer = { userId: U.actor, email: null, permissions: ["mant:records:view_all", "mant:ot:view_all"], worksiteIds: [], isGlobal: true }
const SCOPED_A: MantViewer = { userId: U.actor, email: null, permissions: ["mant:records:view_worksite", "mant:ot:view_worksite"], worksiteIds: [WS.a], isGlobal: false }
const SCOPED_B: MantViewer = { userId: U.actor, email: null, permissions: ["mant:records:view_worksite", "mant:ot:view_worksite"], worksiteIds: [WS.b], isGlobal: false }

/** Código, patente, tipo y medidor de cada equipo. `nc` no tiene código: el Panel muestra la patente. */
const EQUIPMENT: Record<string, { code: string; plate: string; type: string; unit: "km" | "h" }> = {
  [V.a1]: { code: "KA-PA1", plate: "PAPA-01", type: "Camión", unit: "km" },
  [V.a2]: { code: "KA-PA2", plate: "PAPA-02", type: "Camión", unit: "km" },
  [V.b1]: { code: "KA-PB1", plate: "PBPB-01", type: "Camión", unit: "km" },
  [V.nc]: { code: "", plate: "PNPN-01", type: "Camión", unit: "km" },
  [V.h]: { code: "KA-PH1", plate: "PHPH-01", type: "Maquinaria", unit: "h" },
}

const snapshotOf = (vehicleId: string): MantEquipmentSnapshot => {
  const eq = EQUIPMENT[vehicleId]!
  return { code: eq.code, plate: eq.plate, noPlate: false, type: eq.type, brand: "Scania", model: "R450", year: 2021, worksite: "Faena", unit: eq.unit }
}

// ── Datos ───────────────────────────────────────────────────────────────────

interface OrderSeed {
  id: string
  vehicleId: string
  /** Día del ingreso a taller (`YYYY-MM-DD`, 12:00 en Chile). */
  entry: string
  /** Día de la salida; sin él la OT sigue en taller. */
  exit?: string
  /** Horas propias de la OT; sin ellas, la regla de Correctivo usa las de su registro. */
  laborHours?: number
  worksiteId?: string
}

async function insertOrder(seed: OrderSeed) {
  const closed = !!seed.exit
  await testDb.insert(schema.mantWorkOrders).values({
    id: seed.id, folio: `OT-${seed.id}`, vehicleId: seed.vehicleId, worksiteId: seed.worksiteId ?? WS.a,
    equipmentSnapshot: snapshotOf(seed.vehicleId),
    repair: true, maintenance: false, requestDate: seed.entry, requestedByUserId: U.actor, requesterName: "Solicitante de Prueba",
    repairDescription: "Reparación de prueba",
    status: closed ? "trabajo_terminado" : "en_ejecucion",
    assignedToUserId: U.mech, assignedByUserId: U.actor, assignedAt: `${seed.entry}T12:00:00Z`,
    workshopKind: "interno", workshopEntryAt: `${seed.entry}T15:00:00Z`,
    startedAt: `${seed.entry}T16:00:00Z`, startedByUserId: U.mech, estimatedDeliveryDate: seed.exit ?? "2026-12-30",
    ...(closed ? { workshopExitAt: `${seed.exit}T15:00:00Z`, finishedAt: `${seed.exit}T16:00:00Z`, finishedByUserId: U.mech } : {}),
    ...(seed.laborHours !== undefined ? { laborHours: seed.laborHours } : {}),
  })
}

interface RecordSeed {
  id: string
  vehicleId: string
  workDate: string
  hours?: number
  workOrderId?: string
  status?: "vigente" | "anulado"
  inWorkshop?: { entry: string; exit?: string }
  worksiteId?: string
}

/** Un registro correctivo firmado por el mecánico en su propia faena. */
async function insertCorrective(seed: RecordSeed) {
  await testDb.insert(schema.mantRecords).values({
    id: seed.id, folio: `MR-${seed.id}`, kind: "C", vehicleId: seed.vehicleId, equipmentSnapshot: snapshotOf(seed.vehicleId),
    worksiteId: seed.worksiteId ?? WS.a, reading: 10_000, unit: "km", workDate: seed.workDate, registeredBy: U.mech,
    executorKind: "yo", executorUserId: U.mech, executorName: "Mecánico de Prueba",
    signedAt: `${seed.workDate}T15:00:00Z`, receivedAt: `${seed.workDate}T15:00:00Z`, status: seed.status ?? "vigente",
    ...(seed.workOrderId ? { workOrderId: seed.workOrderId } : {}),
  })
  await testDb.insert(schema.mantRecordCorrectives).values({
    recordId: seed.id, workTypes: ["Motor"], oils: [], description: "Correctiva de prueba", hours: seed.hours ?? 1,
    inWorkshop: !!seed.inWorkshop, workshopEntryDate: seed.inWorkshop?.entry ?? null, workshopReason: seed.inWorkshop ? "Espera de repuestos" : null,
  })
  if (seed.inWorkshop?.exit) {
    await testDb.insert(schema.mantWorkshopUpdates).values({
      id: `wu-${seed.id}`, recordId: seed.id, kind: "salio", exitDate: seed.inWorkshop.exit, userId: U.mech, createdAt: `${seed.inWorkshop.exit}T15:00:00Z`,
    })
  }
}

interface HistorySeed {
  key: string
  entry: string
  vehicleId?: string
  worksiteId?: string
  readingText?: string
}

/** Un trabajo del historial de formularios (antes del corte). */
async function insertHistorical(seed: HistorySeed) {
  await testDb.insert(schema.mantHistoricalRecords).values({
    sourceKey: seed.key, fingerprint: `fp-${seed.key}`, sourceFile: "consolidado.xlsx", sourceSheet: "MANTENCIONES", sourceRow: 2,
    submittedAt: `${seed.entry} 10:00:00`, worksiteText: "Faena", worksiteId: seed.worksiteId ?? WS.a, equipmentText: "Equipo del formulario",
    vehicleId: seed.vehicleId ?? null, equipmentMatch: seed.vehicleId ? "linked" : "unmatched",
    orderText: "", kindText: "", readingText: seed.readingText ?? "", description: "Trabajo histórico de prueba",
    entryDate: seed.entry, exitDate: null, hoursText: "", laborHours: null, actionType: "correctiva",
    fields: [], importedBy: U.actor, sourceRecordId: `MT-${seed.key}`, isTest: false,
  })
}

interface CheckSeed {
  id: string
  vehicleId: string
  worksiteId: string
  performedOn: string
  compliance: number | null
  isTest?: boolean
}

async function insertSchedule(seed: CheckSeed) {
  await testDb.insert(schema.mantHistoricalScheduleChecks).values({
    sourceKey: `s-${seed.id}`, fingerprint: `fp-s-${seed.id}`, sourceFile: "consolidado.xlsx", sourceSheet: "PAUTAS_PREVENTIVAS", sourceRow: 2,
    submittedAt: `${seed.performedOn} 09:00:00`, performedOn: seed.performedOn, formKind: "CAMIONES", scheduleLabel: "40.000 KM",
    equipmentText: "KA", vehicleId: seed.vehicleId, equipmentMatch: "linked", worksiteText: "faena", worksiteId: seed.worksiteId,
    compliance: seed.compliance, isTest: seed.isTest ?? false, fields: [], importedBy: U.actor,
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
  await testDb.insert(schema.mantWorksiteSettings).values([{ worksiteId: WS.a, folioCode: "PNA" }, { worksiteId: WS.b, folioCode: "PNB" }])
  await testDb.insert(schema.fuelEquipmentTypes).values([
    { id: "fet-pnl-km", slug: "pnl-camion", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" },
    { id: "fet-pnl-h", slug: "pnl-maquinaria", name: "Maquinaria", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour" },
  ])
  const vehicle = (id: string, worksiteId: string, equipmentTypeId: string) => {
    const eq = EQUIPMENT[id]!
    return {
      id, code: eq.code || null, plate: eq.plate, type: eq.type, equipmentTypeId, worksiteId, isActive: true, model: "R450", year: 2021, brand: "Scania",
    }
  }
  await testDb.insert(schema.fuelVehicles).values([
    vehicle(V.a1, WS.a, "fet-pnl-km"), vehicle(V.a2, WS.a, "fet-pnl-km"), vehicle(V.b1, WS.b, "fet-pnl-km"),
    vehicle(V.nc, WS.a, "fet-pnl-km"), vehicle(V.h, WS.a, "fet-pnl-h"),
  ])

  // UI-PAN-7: OT sin horas con registro vigente (6 h) → 6; OT con horas propias (2 h) gana a su registro (6 h);
  // OT sin horas ni registro → null; un registro anulado no cuenta aunque la OT lo tenga enlazado.
  await insertOrder({ id: "p-ot-hours", vehicleId: V.a1, entry: "2026-11-03", exit: "2026-11-06" })
  await insertCorrective({ id: "p-rec-hours", vehicleId: V.a1, workDate: "2026-11-05", hours: 6, workOrderId: "p-ot-hours" })
  await insertOrder({ id: "p-ot-own", vehicleId: V.a2, entry: "2026-11-10", exit: "2026-11-11", laborHours: 2 })
  await insertCorrective({ id: "p-rec-own", vehicleId: V.a2, workDate: "2026-11-10", hours: 6, workOrderId: "p-ot-own" })
  await insertOrder({ id: "p-ot-none", vehicleId: V.a2, entry: "2026-11-12", exit: "2026-11-13" })
  await insertCorrective({ id: "p-rec-void", vehicleId: V.a2, workDate: "2026-11-13", hours: 4, workOrderId: "p-ot-none", status: "anulado" })

  // UI-PAN-8: una OT abierta desde el 20-11 (30 días hasta hoy, 10 dentro de noviembre) y otra que sale el 03-12
  // (13 días en total, 10 dentro de noviembre). Un registro correctivo en taller del 02 al 05 de diciembre (3 y 3):
  // el Panel sólo cuenta registros desde el corte, así que va en diciembre y no en noviembre.
  await insertOrder({ id: "p-ot-open", vehicleId: V.a1, entry: "2026-11-20" })
  await insertOrder({ id: "p-ot-cross", vehicleId: V.a2, entry: "2026-11-20", exit: "2026-12-03" })
  await insertCorrective({ id: "p-rec-shop", vehicleId: V.a1, workDate: "2026-12-02", hours: 1, inWorkshop: { entry: "2026-12-02", exit: "2026-12-05" } })
  // Un registro de diciembre cuyo ingreso a taller es de noviembre (25-11 a 05-12): en diciembre cuenta del 01 al 05 (4),
  // y su total sin acotar es 10. Otro cuyo tramo termina antes de diciembre (20-11 a 28-11): en diciembre suma 0.
  await insertCorrective({ id: "p-rec-before", vehicleId: V.a2, workDate: "2026-12-03", hours: 2, inWorkshop: { entry: "2026-11-25", exit: "2026-12-05" } })
  await insertCorrective({ id: "p-rec-old", vehicleId: V.a2, workDate: "2026-12-04", hours: 1, inWorkshop: { entry: "2026-11-20", exit: "2026-11-28" } })

  // UI-PAN-21: pautas de formularios. Cuentan las anteriores al 01-12 (no las de prueba ni la del 03-12).
  await insertSchedule({ id: "1", vehicleId: V.a1, worksiteId: WS.a, performedOn: "2026-11-20", compliance: 0.8 })
  await insertSchedule({ id: "2", vehicleId: V.a2, worksiteId: WS.a, performedOn: "2026-11-25", compliance: 0.6 })
  await insertSchedule({ id: "3", vehicleId: V.a1, worksiteId: WS.a, performedOn: "2026-12-03", compliance: 0.5 })
  await insertSchedule({ id: "4", vehicleId: V.a1, worksiteId: WS.a, performedOn: "2026-11-22", compliance: 1, isTest: true })
  await insertSchedule({ id: "5", vehicleId: V.b1, worksiteId: WS.b, performedOn: "2026-11-26", compliance: 0.4 })

  // UI-HIS-1 y UI-TRV-2: trabajos de octubre (fuera de los períodos de arriba) con lecturas de distinta forma.
  await insertHistorical({ key: "hx-km", entry: "2026-10-05", vehicleId: V.a1, readingText: "14568" })
  await insertHistorical({ key: "hx-h", entry: "2026-10-06", vehicleId: V.h, readingText: "5400" })
  await insertHistorical({ key: "hx-zero", entry: "2026-10-07", vehicleId: V.a2, readingText: "0" })
  await insertHistorical({ key: "hx-unlinked", entry: "2026-10-08", readingText: "14568" })
  await insertHistorical({ key: "hx-text", entry: "2026-10-09", vehicleId: V.a2, readingText: "12.345 km" })
  await insertHistorical({ key: "hx-nounit", entry: "2026-10-10", vehicleId: V.a2, readingText: "aprox 900" })
  await insertHistorical({ key: "hx-nc", entry: "2026-10-11", vehicleId: V.nc })
})

// ── Ayudas ──────────────────────────────────────────────────────────────────

const workRows = async (viewer: MantViewer, query: typeof NOVEMBER) => (await loadMaintenanceWork(viewer, query)).rows
function rowOf<T extends { id: string }>(rows: readonly T[], id: string): T {
  const row = rows.find((candidate) => candidate.id === id)
  if (!row) throw new Error(`No está la fila ${id}`)
  return row
}
const summaryOf = (rows: Parameters<typeof summarizeMaintenanceWork>[0], period: typeof NOVEMBER) =>
  summarizeMaintenanceWork(rows, { from: period.from, to: period.to, today: TODAY, chart: CHART })

// ── UI-PAN-7: horas como en Correctivo ──────────────────────────────────────

describe("horas de la OT como en la pestaña Correctivo (UI-PAN-7)", () => {
  it("una OT sin horas propias suma las de su registro vigente; con horas propias, gana la OT; sin ninguna, no hay cifra", async () => {
    const rows = await workRows(GLOBAL, NOVEMBER)
    expect(rowOf(rows, "ot:p-ot-hours")).toMatchObject({ laborHours: 6 })
    expect(rowOf(rows, "ot:p-ot-own")).toMatchObject({ laborHours: 2 })
    expect(rowOf(rows, "ot:p-ot-none")).toMatchObject({ laborHours: null })
  })

  it("el registro que cuenta por su OT no aparece aparte, y un registro anulado no presta sus horas", async () => {
    const ids = (await workRows(GLOBAL, NOVEMBER)).map((row) => row.id)
    expect(ids).not.toContain("r:p-rec-hours")
    expect(ids).not.toContain("r:p-rec-own")
    expect(ids).not.toContain("r:p-rec-void")
  })

  it("la misma OT tiene las mismas horas en «Hoy» y en la pestaña Correctivo", async () => {
    const hoy = await workRows(GLOBAL, NOVEMBER)
    const correctivo = await loadCorrectiveRows(GLOBAL, parseLookerFilters({ pestana: "correctivo", unidad: "km", desde: NOVEMBER.from, hasta: NOVEMBER.to }, TODAY), {}, { limit: 100 })
    for (const id of ["p-ot-hours", "p-ot-own", "p-ot-none"]) {
      const row = correctivo.rows.find((candidate) => candidate.source === "ot" && candidate.reference === `OT-${id}`)
      expect(row, `OT-${id} en Correctivo`).toBeDefined()
      const hours = row?.hours
      expect(hours === null || hours === undefined ? null : Number(hours)).toBe(rowOf(hoy, `ot:${id}`).laborHours)
    }
  })

  it("el total de horas del Panel suma lo que cada trabajo declara: 6 + 2 (sin horas, tres trabajos)", async () => {
    const summary = summaryOf(await workRows(GLOBAL, NOVEMBER), NOVEMBER)
    expect(summary.laborHours).toMatchObject({ total: 8, withData: 2, withoutData: 3 })
  })
})

// ── UI-PAN-8: días en taller acotados al período ────────────────────────────

describe("días en taller del período (UI-PAN-8)", () => {
  it("cada trabajo trae sus días totales y, aparte, los que caen dentro del período", async () => {
    const rows = await workRows(GLOBAL, NOVEMBER)
    expect(rowOf(rows, "ot:p-ot-open")).toMatchObject({ workshopDays: 30, workshopDaysInPeriod: 10, inWorkshop: true })
    expect(rowOf(rows, "ot:p-ot-cross")).toMatchObject({ workshopDays: 13, workshopDaysInPeriod: 10, inWorkshop: false })
    expect(rowOf(await workRows(GLOBAL, DECEMBER), "r:p-rec-shop")).toMatchObject({ workshopDays: 3, workshopDaysInPeriod: 3 })
  })

  it("el resumen de noviembre suma el acotado (25) y deja el total sin acotar (48) como antes", async () => {
    const summary = summaryOf(await workRows(GLOBAL, NOVEMBER), NOVEMBER)
    expect(summary.workshopDaysInPeriod).toBe(25)
    expect(summary.workshopDays.total).toBe(48)
  })

  it("un ingreso anterior al período no suma días de antes: en diciembre, 4 de 10; un tramo que termina antes suma 0", async () => {
    const rows = await workRows(GLOBAL, DECEMBER)
    expect(rowOf(rows, "r:p-rec-before")).toMatchObject({ workshopDays: 10, workshopDaysInPeriod: 4 })
    expect(rowOf(rows, "r:p-rec-old")).toMatchObject({ workshopDaysInPeriod: 0 })
    // Diciembre: 3 (p-rec-shop) + 4 (p-rec-before) + 0 (p-rec-old).
    expect(summaryOf(rows, DECEMBER).workshopDaysInPeriod).toBe(7)
  })

  it("un período sin trabajos no tiene cifra: null, no cero", async () => {
    const summary = summaryOf(await workRows(GLOBAL, JANUARY), JANUARY)
    expect(summary.total).toBe(0)
    expect(summary.workshopDaysInPeriod).toBeNull()
  })

  it("con el período de noviembre a diciembre, la OT abierta cuenta hasta hoy y no se recorta", async () => {
    const rows = await workRows(GLOBAL, NOV_DEC)
    expect(rowOf(rows, "ot:p-ot-open")).toMatchObject({ workshopDaysInPeriod: 30 })
    expect(rowOf(rows, "ot:p-ot-cross")).toMatchObject({ workshopDaysInPeriod: 13 })
  })
})

// ── UI-PAN-19 y UI-HIS-16: el equipo se valida contra el alcance ────────────

describe("el equipo elegido se valida contra el alcance de quien mira (UI-PAN-19, UI-HIS-16)", () => {
  it("un equipo que hoy está en otra faena no se ve desde una faena que no tiene ese equipo", async () => {
    // El equipo b1 figura en la faena B: quien sólo ve la A no lo recibe, ni con la faena A elegida.
    expect(await resolvePanelEquipmentInScope(SCOPED_A, V.b1)).toBeNull()
  })

  it("quien ve la faena actual del equipo lo recibe con esa faena como currentWorksiteId", async () => {
    expect(await resolvePanelEquipmentInScope(SCOPED_B, V.b1)).toEqual({
      id: V.b1, code: "KA-PB1", plate: "PBPB-01", worksiteId: WS.b, label: "KA-PB1 · PBPB-01", currentWorksiteId: WS.b,
    })
    expect(await resolvePanelEquipmentInScope(GLOBAL, V.b1)).toMatchObject({ currentWorksiteId: WS.b })
  })

  it("un equipo sin código se rotula con su patente, aunque no tenga trabajos en el período", async () => {
    expect(await resolvePanelEquipmentInScope(GLOBAL, V.nc)).toMatchObject({ label: "PNPN-01", currentWorksiteId: WS.a })
  })

  it("un id inventado o vacío devuelve null", async () => {
    expect(await resolvePanelEquipmentInScope(GLOBAL, "inventado")).toBeNull()
    expect(await resolvePanelEquipmentInScope(GLOBAL, undefined)).toBeNull()
  })

  it("el resolutor por faena (`resolvePanelEquipment`) sigue igual: con la faena A elegida, el equipo de B no existe", async () => {
    expect(await resolvePanelEquipment(GLOBAL, WS.a, V.b1)).toBeNull()
    expect(await resolvePanelEquipment(GLOBAL, undefined, V.b1)).toMatchObject({ id: V.b1 })
  })
})

// ── UI-PAN-21: pautas de formularios con el corte ───────────────────────────

describe("pautas de formularios con el corte del 01-12-2026 (UI-PAN-21)", () => {
  it("noviembre cuenta sus tres pautas reales (sin la de prueba ni la de diciembre) y no lleva rótulo de corte", async () => {
    expect(await loadScheduleCompliance(GLOBAL, NOVEMBER)).toEqual({ checks: 3, withCompliance: 3, averagePercent: 60, countedUntil: null })
  })

  it("un período que llega al corte lleva «hasta el 30-11-2026», y la cifra no incluye lo posterior", async () => {
    expect(await loadScheduleCompliance(GLOBAL, NOV_DEC)).toEqual({ checks: 3, withCompliance: 3, averagePercent: 60, countedUntil: "2026-11-30" })
  })

  it("un período posterior al corte no cuenta pautas de formularios, y lo dice", async () => {
    expect(await loadScheduleCompliance(GLOBAL, DECEMBER)).toEqual({ checks: 0, withCompliance: 0, averagePercent: null, countedUntil: "2026-11-30" })
  })

  it("el alcance sigue aplicando: quien ve sólo la faena A no cuenta la pauta de la faena B", async () => {
    expect(await loadScheduleCompliance(SCOPED_A, NOVEMBER)).toEqual({ checks: 2, withCompliance: 2, averagePercent: 70, countedUntil: null })
  })
})

// ── UI-HIS-1 y UI-TRV-2: lectura con unidad e identidad por fila ────────────

describe("historial: lectura con unidad y equipo en cada fila (UI-HIS-1, UI-TRV-2)", () => {
  it("un número del formulario sale con la unidad del equipo; «0» es sin dato", async () => {
    const rows = (await loadMaintenanceHistory(GLOBAL, OCTOBER)).rows
    expect(rowOf(rows, "h:hx-km").detail).toMatchObject({ reading: "14.568 km", readingWithoutUnit: false })
    expect(rowOf(rows, "h:hx-h").detail).toMatchObject({ reading: "5.400 h", readingWithoutUnit: false })
    expect(rowOf(rows, "h:hx-zero").detail).toMatchObject({ reading: null, readingWithoutUnit: false })
  })

  it("un número sin equipo vinculado va tal cual, marcado sin unidad; un texto con unidad no se marca", async () => {
    const rows = (await loadMaintenanceHistory(GLOBAL, OCTOBER)).rows
    expect(rowOf(rows, "h:hx-unlinked").detail).toMatchObject({ reading: "14568", readingWithoutUnit: true })
    expect(rowOf(rows, "h:hx-text").detail).toMatchObject({ reading: "12.345 km", readingWithoutUnit: false })
    expect(rowOf(rows, "h:hx-nounit").detail).toMatchObject({ reading: "aprox 900", readingWithoutUnit: true })
  })

  it("cada fila trae código, patente y tipo del equipo, o null si no está vinculado", async () => {
    const rows = (await loadMaintenanceHistory(GLOBAL, OCTOBER)).rows
    expect(rowOf(rows, "h:hx-km")).toMatchObject({ vehicleCode: "KA-PA1", vehiclePlate: "PAPA-01", vehicleType: "Camión" })
    expect(rowOf(rows, "h:hx-h")).toMatchObject({ vehicleCode: "KA-PH1", vehiclePlate: "PHPH-01", vehicleType: "Maquinaria" })
    expect(rowOf(rows, "h:hx-nc")).toMatchObject({ vehicleCode: null, vehiclePlate: "PNPN-01", vehicleType: "Camión" })
    expect(rowOf(rows, "h:hx-unlinked")).toMatchObject({ vehicleCode: null, vehiclePlate: null, vehicleType: null })
  })

  it("las filas del Panel también traen código, patente y tipo", async () => {
    const rows = await workRows(GLOBAL, NOVEMBER)
    expect(rowOf(rows, "ot:p-ot-hours")).toMatchObject({ vehicleCode: "KA-PA1", vehiclePlate: "PAPA-01", vehicleType: "Camión" })
    expect(rowOf(await workRows(GLOBAL, DECEMBER), "r:p-rec-shop")).toMatchObject({ vehicleCode: "KA-PA1", vehiclePlate: "PAPA-01", vehicleType: "Camión" })
  })
})
