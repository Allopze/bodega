import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, asc, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorkOrderEntryPayload } from "@/lib/mantencion/contracts"
import { createWorkOrderSchema, editWorkOrderSchema, reclassifyWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { hoursAgoSameChileDay, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Partes del equipo que falla y «¿Puede seguir trabajando?» en la OT (ficha con el camión, 2026-12-31): alta, edición,
 * CHECK de la base, OT creadas sin preguntar, detalle y Excel. Postgres real (PGlite con todas las migraciones).
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const { createWorkOrder, createWorkOrderWithClient } = await import("@/lib/services/mantencion/work-orders/create")
const transitions = await import("@/lib/services/mantencion/work-orders/transitions")
const { loadWorkOrderDetail } = await import("@/lib/services/mantencion/work-orders/query")
const { exportWorkOrders } = await import("@/lib/services/mantencion/work-orders/export")
const { getUserRbacById } = await import("@/lib/auth/rbac")

const today = todayInChile()

async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    rbac,
    sync: {
      userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
      viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
    },
  }
}
async function actorOf(userId: string) {
  const { rbac } = await contextOf(userId)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}
async function viewerOf(userId: string) {
  return (await contextOf(userId)).sync.viewer
}

function createInput(overrides: Record<string, unknown> = {}) {
  return createWorkOrderSchema.parse({
    canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today,
    requesterName: "Ana Contrato", repairDescription: "Fuga de aceite en el motor", observations: null,
    annexItems: [], maintenanceItems: [], assignedToUserId: null, ...overrides,
  })
}
function ok<T>(result: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(`Se esperaba éxito: ${result.message}`)
  return result.value
}
/** Ingreso a taller: el odómetro no puede retroceder frente a las lecturas del equipo (EQ-2). */
const entry = (odometer = 12_000): WorkOrderEntryPayload => ({
  workshopKind: "interno", workshopId: null, workshopManagerName: "Don Pedro", operatorDriverId: IDS.driver1, operatorName: null,
  entryAt: hoursAgoSameChileDay(2), odometer, hourmeter: null,
  estimatedDeliveryDate: addDaysToPlainDate(today, 3),
})
/** La jefatura asigna y el mecánico registra el ingreso: la OT queda en taller. */
async function startInWorkshop(id: string, options: { assign?: boolean } = {}) {
  const jefe = await actorOf(IDS.jefe)
  if (options.assign) {
    ok(await transitions.assignWorkOrder(jefe, { workOrderId: id, expectedVersion: (await row(id)).version, assignedToUserId: IDS.mecBio }))
  }
  ok(await transitions.startWorkOrder(await actorOf(IDS.mecBio), { workOrderId: id, entry: entry() }))
  return jefe
}

async function row(id: string) {
  const [ot] = await testDb.select().from(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, id))
  if (!ot) throw new Error("OT inexistente")
  return ot
}
async function eventsOf(id: string) {
  return testDb.select().from(schema.mantWorkOrderEvents).where(eq(schema.mantWorkOrderEvents.workOrderId, id)).orderBy(asc(schema.mantWorkOrderEvents.createdAt))
}
/** La bitácora guarda el estado como texto JSON. */
const stateOf = (value: unknown): Record<string, unknown> => (typeof value === "string" ? JSON.parse(value) : (value ?? {})) as Record<string, unknown>

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  for (const table of [
    schema.mantWorkOrderEvents, schema.mantWorkOrderItems, schema.mantRecords, schema.mantWorkOrders, schema.mantFolioCounters,
    schema.notifications, schema.auditLog, schema.fuelVehicleOperationalIntervals, schema.systemSettings,
  ]) await testDb.delete(table)
  await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo" })
})

describe("partes del equipo y detención en la OT", () => {
  it("al crear guarda las partes sin repetir y en orden del catálogo, y la detención en la fila, el evento y la bitácora", async () => {
    const created = ok(await createWorkOrder(await actorOf(IDS.jefe), createInput({
      affectedSystems: ["frenos", "motor", "frenos"], canKeepWorking: false,
    })))
    const ot = await row(created.id)
    expect(ot.affectedSystems).toEqual(["motor", "frenos"])
    expect(ot.canKeepWorking).toBe(false)
    const [event] = await eventsOf(created.id)
    expect(event!.changeSet).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })
    const [audit] = await testDb.select().from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityType, "mant_work_order"), eq(schema.auditLog.entityId, created.id)))
    expect(stateOf(audit!.newState)).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })
  })

  it("una lista vacía de partes se guarda como no informada (null)", async () => {
    const created = ok(await createWorkOrder(await actorOf(IDS.jefe), createInput({ affectedSystems: [] })))
    expect((await row(created.id)).affectedSystems).toBeNull()
  })

  it("editar sin mandar los campos los conserva; una lista vacía y null los borran", async () => {
    const jefe = await actorOf(IDS.jefe)
    const created = ok(await createWorkOrder(jefe, createInput({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })))
    const base = {
      workOrderId: created.id, expectedVersion: 1, repair: true, maintenance: false, requestDate: today, requesterName: "Ana",
      repairDescription: "Fuga de aceite", observations: null, annexItems: [], maintenanceItems: [],
    }
    const kept = ok(await transitions.editWorkOrderRequest(jefe, editWorkOrderSchema.parse(base)))
    expect(await row(created.id)).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })
    ok(await transitions.editWorkOrderRequest(jefe, editWorkOrderSchema.parse({
      ...base, expectedVersion: kept.version, affectedSystems: [], canKeepWorking: null,
    })))
    expect(await row(created.id)).toMatchObject({ affectedSystems: null, canKeepWorking: null })
  })

  it("editar quitando la reparación deja la detención en null y conserva las partes", async () => {
    const jefe = await actorOf(IDS.jefe)
    const created = ok(await createWorkOrder(jefe, createInput({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })))
    ok(await transitions.editWorkOrderRequest(jefe, editWorkOrderSchema.parse({
      workOrderId: created.id, expectedVersion: 1, repair: false, maintenance: true, requestDate: today, requesterName: "Ana",
      repairDescription: null, observations: null, annexItems: [], maintenanceItems: ["Cambio de aceite y filtros"],
    })))
    const ot = await row(created.id)
    expect(ot.canKeepWorking).toBeNull()
    expect(ot.affectedSystems).toEqual(["motor", "frenos"])
  })

  it("la base rechaza por CHECK una parte desconocida, una lista vacía y una detención sin reparación", async () => {
    const jefe = await actorOf(IDS.jefe)
    const repairOt = ok(await createWorkOrder(jefe, createInput({ affectedSystems: ["motor"], canKeepWorking: true })))
    await expect(testDb.update(schema.mantWorkOrders).set({ affectedSystems: ["bateria"] }).where(eq(schema.mantWorkOrders.id, repairOt.id))).rejects.toThrow()
    await expect(testDb.update(schema.mantWorkOrders).set({ affectedSystems: [] }).where(eq(schema.mantWorkOrders.id, repairOt.id))).rejects.toThrow()
    const maintenanceOt = ok(await createWorkOrder(jefe, createInput({ repair: false, maintenance: true, repairDescription: null })))
    await expect(testDb.update(schema.mantWorkOrders).set({ canKeepWorking: true }).where(eq(schema.mantWorkOrders.id, maintenanceOt.id))).rejects.toThrow()
  })

  it("la OT del hallazgo o del aviso del mecánico nace sin partes ni respuesta", async () => {
    const created = await testDb.transaction((tx) => createWorkOrderWithClient(tx as never, {
      vehicleId: IDS.truckBio, inspectionFindingId: null, repair: true, maintenance: false, repairDescription: "Neumático dañado en la inspección",
      observations: null, requesterName: "Inspector",
    }, { userId: IDS.jefe, name: "Alexis Morales" }))
    const ot = await row(created.id)
    expect(ot.affectedSystems).toBeNull()
    expect(ot.canKeepWorking).toBeNull()
  })

  it("el detalle devuelve las partes en orden del catálogo y la respuesta; una OT anterior devuelve vacío y null", async () => {
    const jefe = await actorOf(IDS.jefe)
    const created = ok(await createWorkOrder(jefe, createInput({ affectedSystems: ["frenos", "motor"], canKeepWorking: false })))
    expect(await loadWorkOrderDetail(await viewerOf(IDS.jefe), created.id)).toMatchObject({
      affectedSystems: ["motor", "frenos"], canKeepWorking: false,
    })
    const legacy = ok(await createWorkOrder(jefe, createInput({ repair: false, maintenance: true, repairDescription: null })))
    expect(await loadWorkOrderDetail(await viewerOf(IDS.jefe), legacy.id)).toMatchObject({
      affectedSystems: [], canKeepWorking: null,
    })
  })

  it("«Corregir tipo de acción» completa una OT en taller que nació sin parte ni respuesta: fila, evento antes → después y versión + 1", async () => {
    // Nace del teléfono o de un hallazgo: sin partes ni respuesta, ya en taller.
    const created = await testDb.transaction((tx) => createWorkOrderWithClient(tx as never, {
      vehicleId: IDS.truckBio, inspectionFindingId: null, repair: true, maintenance: false, repairDescription: "Neumático dañado en la inspección",
      observations: null, requesterName: "Inspector",
    }, { userId: IDS.jefe, name: "Alexis Morales" }))
    const jefe = await startInWorkshop(created.id, { assign: true })
    const before = await row(created.id)
    expect(before).toMatchObject({ status: "en_ejecucion", affectedSystems: null, canKeepWorking: null })

    const result = ok(await transitions.reclassifyWorkOrder(jefe, reclassifyWorkOrderSchema.parse({
      workOrderId: created.id, expectedVersion: before.version, reason: "El mecánico informó la falla en el taller",
      affectedSystems: ["frenos", "motor"], canKeepWorking: false,
    })))
    expect(result.version).toBe(before.version + 1)
    expect(await row(created.id)).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: false })
    const event = (await eventsOf(created.id)).filter((item) => item.type === "edited").at(-1)!
    expect(event.changeSet).toMatchObject({
      scope: "clasificacion",
      before: { affectedSystems: [], canKeepWorking: null },
      after: { affectedSystems: ["motor", "frenos"], canKeepWorking: false },
    })
  })

  it("«Corregir tipo de acción» sin mandar los campos los conserva; una lista vacía y null los borran", async () => {
    const jefe = await actorOf(IDS.jefe)
    const created = ok(await createWorkOrder(jefe, createInput({ assignedToUserId: IDS.mecBio, affectedSystems: ["motor"], canKeepWorking: false })))
    await startInWorkshop(created.id)
    const base = { workOrderId: created.id, reason: "Era preventiva, no correctiva" }
    const first = ok(await transitions.reclassifyWorkOrder(jefe, reclassifyWorkOrderSchema.parse({
      ...base, expectedVersion: (await row(created.id)).version, actionType: "preventiva",
    })))
    expect(await row(created.id)).toMatchObject({ affectedSystems: ["motor"], canKeepWorking: false })
    ok(await transitions.reclassifyWorkOrder(jefe, reclassifyWorkOrderSchema.parse({
      ...base, expectedVersion: first.version, affectedSystems: [], canKeepWorking: null,
    })))
    expect(await row(created.id)).toMatchObject({ affectedSystems: null, canKeepWorking: null })
  })

  it("«Corregir tipo de acción» en una OT de sólo mantención ignora la respuesta y guarda las partes", async () => {
    const jefe = await actorOf(IDS.jefe)
    const created = ok(await createWorkOrder(jefe, createInput({
      repair: false, maintenance: true, repairDescription: null, assignedToUserId: IDS.mecBio, affectedSystems: ["electrico"],
    })))
    await startInWorkshop(created.id)
    ok(await transitions.reclassifyWorkOrder(jefe, reclassifyWorkOrderSchema.parse({
      workOrderId: created.id, expectedVersion: (await row(created.id)).version, reason: "La parte era el motor",
      affectedSystems: ["motor", "frenos"], canKeepWorking: true,
    })))
    expect(await row(created.id)).toMatchObject({ affectedSystems: ["motor", "frenos"], canKeepWorking: null })
    const event = (await eventsOf(created.id)).filter((item) => item.type === "edited").at(-1)!
    expect(event.changeSet).toMatchObject({ after: { affectedSystems: ["motor", "frenos"] } })
    expect(event.changeSet!.after as Record<string, unknown>).not.toHaveProperty("canKeepWorking")
  })

  it("el Excel agrega las dos columnas al final con sus valores", async () => {
    const jefe = await actorOf(IDS.jefe)
    const withFacts = ok(await createWorkOrder(jefe, createInput({ affectedSystems: ["frenos", "motor"], canKeepWorking: false })))
    const withoutFacts = ok(await createWorkOrder(jefe, createInput({ repair: false, maintenance: true, repairDescription: null })))
    const { rbac } = await contextOf(IDS.jefe)
    const session = {
      user: { id: rbac.id, email: rbac.email, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
      expires: "2099-01-01",
    }
    const outcome = await exportWorkOrders({ session: session as never, filters: { tab: "abiertas" } })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const ExcelJS = (await import("exceljs")).default
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(outcome.data.base64, "base64") as never)
    const sheet = workbook.worksheets[0]!
    const headers = (sheet.getRow(1).values as unknown[]).slice(1).map(String)
    expect(headers).toContain("Parte del equipo")
    expect(headers).toContain("¿Puede seguir trabajando?")
    const folioCol = headers.indexOf("Folio") + 1
    const rowFor = (folio: string) => {
      for (let r = 2; r <= sheet.rowCount; r++) if (sheet.getRow(r).getCell(folioCol).value === folio) return sheet.getRow(r)
      throw new Error(`Sin fila ${folio}`)
    }
    const fullRow = rowFor((await row(withFacts.id)).folio)
    expect(fullRow.getCell(headers.indexOf("Parte del equipo") + 1).value).toBe("Motor y Frenos")
    expect(fullRow.getCell(headers.indexOf("¿Puede seguir trabajando?") + 1).value).toBe("No")
    const emptyRow = rowFor((await row(withoutFacts.id)).folio)
    expect(String(emptyRow.getCell(headers.indexOf("Parte del equipo") + 1).value ?? "")).toBe("")
    expect(String(emptyRow.getCell(headers.indexOf("¿Puede seguir trabajando?") + 1).value ?? "")).toBe("")
  })
})
