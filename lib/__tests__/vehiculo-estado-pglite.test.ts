/**
 * Estados del vehículo (2026-12-02): la OT en taller deriva mantención o reparación; «Dado de baja» es terminal
 * (salvo reactivación de administrador); una OT no se abre sobre un equipo dado de baja; y el backfill de
 * «fuera_servicio» de la migración 0409 se ejecuta tal como drizzle lo aplica, sobre filas del estado anterior.
 * Postgres real (PGlite), migraciones completas y los datos de `seedMantFixtures`.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq, isNull, like } from "drizzle-orm"
import fs from "node:fs"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB, Tx } from "@/db"
import { createWorkOrderSchema } from "@/lib/mantencion/work-order-schemas"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, chileDayStartInstant, todayInChile } from "@/lib/utils"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

const sessionUser = { id: IDS.jefe, email: "jefe@example.test" }
const guard = vi.hoisted(() => ({ guardPermission: vi.fn() }))

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => undefined),
  sendBatchEmails: vi.fn(async () => undefined),
  getAppBaseUrl: () => "http://localhost",
}))
vi.mock("@/lib/combustibles/copec-sync", () => ({ requestCopecRecheckFrom: async () => ({ requested: true }) }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: guard.guardPermission }))
vi.mock("@/lib/auth/scope", () => ({ canAccessWorksite: () => true }))

const { markVehicleInWorkshop, markVehicleOutOfWorkshop, derivedVehicleStatus, vehicleStatusForWorkOrderType } = await import("@/lib/services/mantencion/work-orders/vehicle-status")
const { decommissionVehicle, reactivateVehicle, isVehicleDecommissioned, validateDecommissionInput } = await import("@/lib/services/fleet-decommission")
const { setVehicleOperationalStatus } = await import("@/lib/services/fleet-operational-status")
const { createWorkOrder } = await import("@/lib/services/mantencion/work-orders/create")
const { getUserRbacById } = await import("@/lib/auth/rbac")
const { decommissionVehicleAction, reactivateVehicleAction } = await import("@/app/(app)/flota/[id]/_estado/estado-actions")
const { flotaModule } = await import("@/modules/flota/manifest")

const SCOPE = { canAccess: () => true }
const ACTOR = { userId: IDS.jefe, email: "jefe@example.test" }
const ADMIN = { userId: IDS.jefe, email: "admin@example.test" }
const today = todayInChile()
const BACKFILL_MARK = "-- BACKFILL fuera_servicio"
const MIGRATION = path.resolve(process.cwd(), "db/migrations/0409_public_killraven.sql")

let folioSeq = 0

/**
 * Deja el equipo como lo deja el seed: operativo, activo, sin OT abiertas y sin intervalos abiertos. Las OT de
 * prueba (`ot-tst-*`) no tienen hijos y se borran; forzar un estado terminal exigiría todos sus campos de cierre.
 */
async function resetVehicle(vehicleId: string) {
  const now = new Date().toISOString()
  await testDb.delete(schema.mantWorkOrders).where(and(eq(schema.mantWorkOrders.vehicleId, vehicleId), like(schema.mantWorkOrders.id, "ot-tst-%")))
  await testDb.update(schema.fuelVehicleOperationalIntervals).set({ endedAt: now })
    .where(and(eq(schema.fuelVehicleOperationalIntervals.vehicleId, vehicleId), isNull(schema.fuelVehicleOperationalIntervals.endedAt)))
  await testDb.update(schema.fuelVehicles).set({ operationalStatus: "operativo", isActive: true, updatedAt: now }).where(eq(schema.fuelVehicles.id, vehicleId))
}

/**
 * Una OT con los campos que exigen sus CHECK para su estado: asignada desde «asignada»; en taller (en_ejecucion)
 * además con entrada, fecha estimada, inicio y taller interno.
 */
async function insertOt(vehicleId: string, worksiteId: string, status: string, actionType: string | null) {
  folioSeq += 1
  const folio = `OT-TST-${String(folioSeq).padStart(4, "0")}`
  const correctiva = actionType === "correctiva"
  const now = new Date().toISOString()
  const inWorkshop = status === "en_ejecucion"
  await testDb.insert(schema.mantWorkOrders).values({
    id: `ot-tst-${folioSeq}`, folio, vehicleId, worksiteId,
    equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: null, year: null } as never,
    repair: correctiva, repairDescription: correctiva ? "Falla de prueba del equipo" : null, maintenance: !correctiva, requestDate: today,
    requestedByUserId: IDS.jefe, requesterName: "Contrato de prueba", status, actionType,
    assignedToUserId: status === "solicitada" ? null : IDS.mecBio,
    ...(inWorkshop ? { workshopEntryAt: now, estimatedDeliveryDate: today, startedAt: now, workshopKind: "interno" } : {}),
  })
  return { id: `ot-tst-${folioSeq}`, folio }
}

async function statusOf(vehicleId: string) {
  const [row] = await testDb.select({ status: schema.fuelVehicles.operationalStatus, isActive: schema.fuelVehicles.isActive })
    .from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, vehicleId)).limit(1)
  return row
}

async function openInterval(vehicleId: string) {
  const [row] = await testDb.select().from(schema.fuelVehicleOperationalIntervals)
    .where(and(eq(schema.fuelVehicleOperationalIntervals.vehicleId, vehicleId), isNull(schema.fuelVehicleOperationalIntervals.endedAt)))
    .limit(1)
  return row ?? null
}

/** Lo que hacen los llamadores de las transiciones: escribir la OT y después derivar el estado, en la misma transacción. */
async function enterWorkshop(vehicleId: string, worksiteId: string, actionType: string | null) {
  const order = await insertOt(vehicleId, worksiteId, "en_ejecucion", actionType)
  await testDb.transaction((tx) => markVehicleInWorkshop(tx, { vehicleId, folio: order.folio, actorUserId: IDS.jefe }))
  return order
}
async function leaveWorkshop(vehicleId: string, order: { id: string; folio: string }) {
  const now = new Date().toISOString()
  await testDb.update(schema.mantWorkOrders).set({ status: "trabajo_terminado", workshopExitAt: now, finishedAt: now })
    .where(eq(schema.mantWorkOrders.id, order.id))
  await testDb.transaction((tx) => markVehicleOutOfWorkshop(tx, { vehicleId, folio: order.folio, workOrderId: order.id, actorUserId: IDS.jefe }))
}

async function actorOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return { userId: rbac.id, name: rbac.name, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal }
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
})

beforeEach(async () => {
  guard.guardPermission.mockReset()
  guard.guardPermission.mockImplementation(async () => ({ session: { user: sessionUser }, error: null }))
  for (const vehicleId of [IDS.truckBio, IDS.truckCho, IDS.machineBio, IDS.truckAra]) await resetVehicle(vehicleId)
})

describe("derivación del estado desde las OT en taller", () => {
  it("una preventiva en taller deja mantención y su salida devuelve a operativo", async () => {
    const order = await enterWorkshop(IDS.truckBio, IDS.wsBio, "preventiva")
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")
    expect((await openInterval(IDS.truckBio))?.reason).toMatch(new RegExp(`^${order.folio}:`))

    await leaveWorkshop(IDS.truckBio, order)
    expect((await statusOf(IDS.truckBio))?.status).toBe("operativo")
  })

  it("una correctiva en taller deja reparación; con una preventiva a la vez manda la reparación, y al salir la correctiva vuelve a mantención", async () => {
    const preventive = await enterWorkshop(IDS.truckBio, IDS.wsBio, "preventiva")
    const corrective = await enterWorkshop(IDS.truckBio, IDS.wsBio, "correctiva")
    expect((await statusOf(IDS.truckBio))?.status).toBe("reparacion")

    await leaveWorkshop(IDS.truckBio, corrective)
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")

    await leaveWorkshop(IDS.truckBio, preventive)
    expect((await statusOf(IDS.truckBio))?.status).toBe("operativo")
  })

  it("predictiva y OT anteriores sin tipo cuentan como mantención", async () => {
    const predictive = await enterWorkshop(IDS.truckBio, IDS.wsBio, "predictiva")
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")
    await leaveWorkshop(IDS.truckBio, predictive)

    const legacy = await enterWorkshop(IDS.truckBio, IDS.wsBio, null)
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")
    await leaveWorkshop(IDS.truckBio, legacy)
    expect((await statusOf(IDS.truckBio))?.status).toBe("operativo")
  })

  it("una correctiva que entra sobre una mantención puesta a mano la reemplaza por reparación", async () => {
    await setVehicleOperationalStatus(testDb, { vehicleId: IDS.truckBio, status: "mantencion", reason: "Ajuste manual de prueba", actorUserId: IDS.jefe })
    await enterWorkshop(IDS.truckBio, IDS.wsBio, "correctiva")
    expect((await statusOf(IDS.truckBio))?.status).toBe("reparacion")
  })

  it("una mantención puesta a mano no vuelve a operativo al salir una OT", async () => {
    const order = await enterWorkshop(IDS.truckBio, IDS.wsBio, "preventiva")
    await setVehicleOperationalStatus(testDb, { vehicleId: IDS.truckBio, status: "mantencion", reason: "Ajuste manual de prueba", actorUserId: IDS.jefe })
    await leaveWorkshop(IDS.truckBio, order)
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")
  })

  it("un equipo dado de baja no cambia de estado por una OT", async () => {
    await setVehicleOperationalStatus(testDb, { vehicleId: IDS.truckBio, status: "baja", reason: "Baja de prueba", actorUserId: IDS.jefe })
    await enterWorkshop(IDS.truckBio, IDS.wsBio, "correctiva")
    expect((await statusOf(IDS.truckBio))?.status).toBe("baja")
  })

  it("la función pura: correctiva manda, predictiva y sin tipo son mantención", () => {
    expect(vehicleStatusForWorkOrderType("correctiva")).toBe("reparacion")
    expect(vehicleStatusForWorkOrderType("preventiva")).toBe("mantencion")
    expect(vehicleStatusForWorkOrderType("predictiva")).toBe("mantencion")
    expect(vehicleStatusForWorkOrderType(null)).toBe("mantencion")
    expect(derivedVehicleStatus([])).toBe("operativo")
    expect(derivedVehicleStatus([{ actionType: "preventiva" }, { actionType: "correctiva" }])).toBe("reparacion")
  })
})

describe("baja y reactivación", () => {
  it("la validación pide motivo de al menos 10 caracteres y una fecha real no posterior a hoy", () => {
    expect(validateDecommissionInput({ reason: "corto", effectiveOn: today })?.reason).toBeDefined()
    expect(validateDecommissionInput({ reason: "Venta a un tercero", effectiveOn: "2026-02-30" })?.effectiveOn).toBeDefined()
    expect(validateDecommissionInput({ reason: "Venta a un tercero", effectiveOn: addDaysToPlainDate(today, 1) })?.effectiveOn).toBeDefined()
    expect(validateDecommissionInput({ reason: "Venta a un tercero", effectiveOn: today })).toBeNull()
  })

  it("con un motivo corto o una fecha inválida no escribe nada", async () => {
    const short = await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "corto", effectiveOn: today }, SCOPE)
    expect(short.ok).toBe(false)
    const future = await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Venta a un tercero", effectiveOn: addDaysToPlainDate(today, 5) }, SCOPE)
    expect(future.ok).toBe(false)
    expect((await statusOf(IDS.truckBio))).toEqual({ status: "operativo", isActive: true })
  })

  it("con una OT abierta se rechaza y nombra el folio", async () => {
    const order = await insertOt(IDS.truckBio, IDS.wsBio, "asignada", "preventiva")
    const result = await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Venta a un tercero", effectiveOn: today }, SCOPE)
    expect(result).toMatchObject({ ok: false })
    expect(result.ok ? "" : result.message).toContain(order.folio)
    expect((await statusOf(IDS.truckBio))?.status).toBe("operativo")
  })

  it("da de baja con fecha pasada: estado baja, inactivo, intervalo con motivo y fecha, y auditoría", async () => {
    const effectiveOn = addDaysToPlainDate(today, -3)
    const result = await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn }, SCOPE)
    expect(result.ok).toBe(true)

    expect(await statusOf(IDS.truckBio)).toEqual({ status: "baja", isActive: false })
    const open = await openInterval(IDS.truckBio)
    expect(open?.status).toBe("baja")
    expect(open?.reason).toBe("Vendido a un tercero")
    expect(open?.changedBy).toBe(IDS.jefe)
    expect(new Date(open!.startedAt).toISOString()).toBe(chileDayStartInstant(effectiveOn))
    expect(await isVehicleDecommissioned(testDb as unknown as Tx, IDS.truckBio)).toBe(true)

    const audit = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "fuel_vehicle"), eq(schema.auditLog.entityId, IDS.truckBio)))
    expect(audit.some((row) => row.action === "status_change" && row.reason === "Vendido a un tercero")).toBe(true)
  })

  it("una fecha anterior al estado vigente se rechaza", async () => {
    await setVehicleOperationalStatus(testDb, { vehicleId: IDS.truckBio, status: "mantencion", reason: "Ajuste manual de prueba", actorUserId: IDS.jefe })
    const result = await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn: addDaysToPlainDate(today, -30) }, SCOPE)
    expect(result.ok).toBe(false)
    expect((await statusOf(IDS.truckBio))?.status).toBe("mantencion")
  })

  it("un equipo dado de baja no admite una OT nueva", async () => {
    await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn: today }, SCOPE)
    const created = await createWorkOrder(await actorOf(IDS.jefe), createWorkOrderSchema.parse({
      canKeepWorking: true, clientRequestId: crypto.randomUUID(), vehicleId: IDS.truckBio, repair: true, maintenance: false, requestDate: today,
      requesterName: "Ana Contrato", repairDescription: "Fuga de aceite en el motor", observations: null,
      annexItems: ["Cambiar manguera de aire"], maintenanceItems: [], assignedToUserId: null,
    }))
    expect(created.ok).toBe(false)
    expect(created.ok ? "" : created.message).toContain("dado de baja")
  })

  it("reactivar sólo un equipo dado de baja, con motivo; vuelve como operativo, activo y auditado", async () => {
    const notBaja = await reactivateVehicle(ADMIN, { vehicleId: IDS.truckCho, reason: "Reactivación de prueba" }, SCOPE)
    expect(notBaja.ok).toBe(false)

    await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn: today }, SCOPE)
    const noReason = await reactivateVehicle(ADMIN, { vehicleId: IDS.truckBio, reason: "no" }, SCOPE)
    expect(noReason.ok).toBe(false)
    expect((await statusOf(IDS.truckBio))?.status).toBe("baja")

    const result = await reactivateVehicle(ADMIN, { vehicleId: IDS.truckBio, reason: "Lo compró de vuelta la faena" }, SCOPE)
    expect(result.ok).toBe(true)
    expect(await statusOf(IDS.truckBio)).toEqual({ status: "operativo", isActive: true })
    const audit = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "fuel_vehicle"), eq(schema.auditLog.entityId, IDS.truckBio)))
    expect(audit.some((row) => row.action === "status_change" && row.reason === "Reactivado: Lo compró de vuelta la faena")).toBe(true)
  })
})

describe("permisos", () => {
  it("baja: administrador, jefe de mantención y administrador de contrato (D42); reactivación: sólo administrador", () => {
    const roles = (permission: string) => flotaModule.defaultGrants.filter((grant) => grant.permission === permission).map((grant) => grant.roleSlug).sort()
    expect(flotaModule.permissions).toEqual(expect.arrayContaining(["flota:decommission", "flota:reactivate"]))
    expect(roles("flota:decommission")).toEqual(["admin_contrato", "administrador", "jefe_mantencion"])
    expect(roles("flota:reactivate")).toEqual(["administrador"])
  })

  it("la acción de baja sin permiso no escribe nada", async () => {
    guard.guardPermission.mockResolvedValueOnce({ session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } })
    const result = await decommissionVehicleAction({ vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn: today })
    expect(result).toEqual({ ok: false, message: "No tienes permisos para realizar esta acción" })
    expect((await statusOf(IDS.truckBio))?.status).toBe("operativo")
  })

  it("la reactivación sin permiso de administrador no escribe nada", async () => {
    await decommissionVehicle(ACTOR, { vehicleId: IDS.truckBio, reason: "Vendido a un tercero", effectiveOn: today }, SCOPE)
    guard.guardPermission.mockResolvedValueOnce({ session: null, error: { ok: false, message: "No tienes permisos para realizar esta acción" } })
    const result = await reactivateVehicleAction({ vehicleId: IDS.truckBio, reason: "Lo compró de vuelta la faena" })
    expect(result.ok).toBe(false)
    expect((await statusOf(IDS.truckBio))?.status).toBe("baja")
  })
})

describe("migración 0409: backfill de fuera_servicio", () => {
  it("convierte lo que quedó en fuera_servicio tal como drizzle lo aplica, es idempotente y no toca otros estados", async () => {
    // Estado previo: se quitan los CHECK nuevos y se siembran filas con el valor que la migración retira.
    await pg.exec(`
      ALTER TABLE "fuel_vehicle_operational_intervals" DROP CONSTRAINT IF EXISTS "fuel_vehicle_operational_intervals_status_valid";
      ALTER TABLE "fuel_vehicles" DROP CONSTRAINT IF EXISTS "fuel_vehicles_operational_status_valid";
    `)
    await testDb.update(schema.fuelVehicles).set({ operationalStatus: "fuera_servicio" }).where(eq(schema.fuelVehicles.id, IDS.truckCho))
    await testDb.update(schema.fuelVehicles).set({ operationalStatus: "fuera_servicio" }).where(eq(schema.fuelVehicles.id, IDS.machineBio))
    await testDb.update(schema.fuelVehicles).set({ operationalStatus: "mantencion" }).where(eq(schema.fuelVehicles.id, IDS.retired))
    await testDb.update(schema.fuelVehicleOperationalIntervals).set({ endedAt: new Date().toISOString() })
      .where(and(eq(schema.fuelVehicleOperationalIntervals.vehicleId, IDS.retired), isNull(schema.fuelVehicleOperationalIntervals.endedAt)))
    await testDb.insert(schema.fuelVehicleOperationalIntervals).values([
      { id: "bf-open-cho", vehicleId: IDS.truckCho, status: "fuera_servicio", startedAt: "2026-10-04T10:00:00Z", endedAt: null, reason: "Falla hidráulica" },
      { id: "bf-hist-ara", vehicleId: IDS.truckAra, status: "fuera_servicio", startedAt: "2026-10-01T10:00:00Z", endedAt: "2026-10-03T10:00:00Z", reason: "Detención previa" },
      { id: "bf-open-ret", vehicleId: IDS.retired, status: "mantencion", startedAt: "2026-10-05T10:00:00Z", endedAt: null, reason: "Mantención de prueba" },
    ])

    // La migración completa, sentencia a sentencia (el separador es el de drizzle).
    const migration = fs.readFileSync(MIGRATION, "utf8")
    for (const chunk of migration.split("--> statement-breakpoint")) {
      if (chunk.trim()) await pg.exec(chunk)
    }

    const cho = await statusOf(IDS.truckCho)
    expect(cho).toEqual({ status: "baja", isActive: false })
    const choOpen = await testDb.select().from(schema.fuelVehicleOperationalIntervals)
      .where(and(eq(schema.fuelVehicleOperationalIntervals.vehicleId, IDS.truckCho), isNull(schema.fuelVehicleOperationalIntervals.endedAt)))
    expect(choOpen).toHaveLength(1)
    expect(choOpen[0]!.status).toBe("baja")
    expect(choOpen[0]!.reason).toBe("Migrado desde «Fuera de servicio» (2026-12-02). Motivo original: Falla hidráulica")
    expect(new Date(choOpen[0]!.startedAt).toISOString()).toBe("2026-10-04T10:00:00.000Z")

    expect(await statusOf(IDS.machineBio)).toEqual({ status: "baja", isActive: false })
    const machineOpen = await openInterval(IDS.machineBio)
    expect(machineOpen?.status).toBe("baja")
    expect(machineOpen?.reason).toBe("Migrado desde «Fuera de servicio» (2026-12-02)")
    expect(Date.parse(machineOpen!.startedAt)).toBeGreaterThan(Date.parse("2026-12-01T00:00:00Z"))

    const hist = await testDb.select({ status: schema.fuelVehicleOperationalIntervals.status })
      .from(schema.fuelVehicleOperationalIntervals).where(eq(schema.fuelVehicleOperationalIntervals.id, "bf-hist-ara"))
    expect(hist[0]!.status).toBe("baja")

    // Otros estados no se tocan.
    expect((await statusOf(IDS.retired))?.status).toBe("mantencion")
    expect((await openInterval(IDS.retired))?.status).toBe("mantencion")
    expect((await statusOf(IDS.truckAra))?.status).toBe("operativo")

    const leftover = await testDb.select({ id: schema.fuelVehicles.id }).from(schema.fuelVehicles).where(eq(schema.fuelVehicles.operationalStatus, "fuera_servicio"))
    expect(leftover).toHaveLength(0)

    // Segunda corrida del bloque de backfill: no cambia nada.
    const snapshot = async () => JSON.stringify({
      vehicles: await testDb.select().from(schema.fuelVehicles).orderBy(schema.fuelVehicles.id),
      intervals: await testDb.select().from(schema.fuelVehicleOperationalIntervals).orderBy(schema.fuelVehicleOperationalIntervals.id),
    })
    const before = await snapshot()
    const backfill = migration.slice(migration.indexOf(BACKFILL_MARK)).split("--> statement-breakpoint")
    for (const chunk of backfill) {
      if (chunk.trim()) await pg.exec(chunk)
    }
    expect(await snapshot()).toBe(before)
  })
})
