/**
 * CMB-2, CMB-12 (operaciones) y TRV-2 contra Postgres real (PGlite): revertir un
 * lote de la planilla de operaciones audita DENTRO de la transacción, exige
 * motivo, no se puede hacer dos veces y deja los ids de las cargas borradas con
 * su decisión de revisión; vincular patente o faena audita con `tx`.
 */

import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite is structurally compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
const mockAuth = vi.hoisted(() => vi.fn())
vi.mock("@/lib/auth/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/services/notifications", () => ({ notifyAfterCommit: vi.fn(), notifySafe: vi.fn(), notifyManyUser: vi.fn() }))
const auditSpy = vi.hoisted(() => ({ fail: false }))
vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>()
  return {
    ...actual,
    recordAudit: (...args: Parameters<typeof actual.recordAudit>) => {
      if (auditSpy.fail) return Promise.reject(new Error("auditoría caída"))
      return actual.recordAudit(...args)
    },
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

import type { Tx } from "@/db"
import { projectOperationRecords } from "@/lib/combustibles/control/projection"
import {
  linkOperationVehicleAction,
  linkOperationWorksiteAction,
  revertBatchOperationsAction,
} from "@/app/(app)/combustibles/actions-operaciones-batch"

const tx = inMemoryDb as unknown as Tx

function session(): Session {
  return {
    user: {
      id: "u-1", name: "Importador", email: "imp@example.com", roles: ["admin"],
      permissions: ["combustibles:revert", "combustibles:manage_vehicles"],
      worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  } as Session
}

function form(fields: Record<string, string>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}

const MOTIVO = "Se cargó el archivo equivocado"

async function seedRecord(id: string, fecha: string, horometro: number, liters = 50) {
  await inMemoryDb.insert(schema.fuelOperationRecords).values({
    id, batchId: "batch-1", worksiteId: "ws-a", vehicleId: "veh-1", plate: "AAAA11", fecha, horaCarga: "08:30", horometro, liters,
  })
  return id
}

const batchState = async () =>
  (await inMemoryDb.select().from(schema.fuelOperationBatches).where(eq(schema.fuelOperationBatches.id, "batch-1")))[0]!.estado
const auditsOf = (entityType: string) => inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, entityType))

describe("reversa del lote de operaciones y vínculos (CMB-2, CMB-12, TRV-2)", () => {
  beforeEach(async () => {
    auditSpy.fail = false
    mockAuth.mockResolvedValue(session())
    await inMemoryDb.delete(schema.fuelAnomalyCases)
    await inMemoryDb.delete(schema.fuelEquipmentLoads)
    await inMemoryDb.delete(schema.fuelOperationRecords)
    await inMemoryDb.delete(schema.fuelOperationBatches)
    await inMemoryDb.delete(schema.fuelVehicles)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.users)
    await inMemoryDb.delete(schema.worksites)
    await inMemoryDb.insert(schema.worksites).values([
      { id: "ws-a", name: "Faena A", code: "FN-A" },
      { id: "ws-b", name: "Faena B", code: "FN-B" },
    ])
    await inMemoryDb.insert(schema.users).values({ id: "u-1", name: "Importador", email: "imp@example.com", hashedPassword: "x" })
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-test", slug: "camion-test", name: "Camión prueba" }).onConflictDoNothing()
    await inMemoryDb.insert(schema.fuelVehicles).values([
      { id: "veh-1", plate: "AAAA11", type: "camion", equipmentTypeId: "fet-test", worksiteId: "ws-a", meterType: "hour_meter", performanceUnit: "liters_per_hour" },
      { id: "veh-2", plate: "BBBB22", type: "camion", equipmentTypeId: "fet-test", worksiteId: "ws-a", meterType: "hour_meter", performanceUnit: "liters_per_hour" },
    ])
    await inMemoryDb.insert(schema.fuelOperationBatches).values({
      id: "batch-1", archivoNombre: "consolidado.xlsx", hashArchivo: "h1", periodoDesde: "2026-01-01", periodoHasta: "2026-03-31", importadoPor: "u-1",
    })
  })

  afterAll(async () => {
    delete testGlobal.__db
    await pg.close()
  })

  async function seedBatchWithDecidedLoad() {
    const r1 = await seedRecord("rec-1", "2026-02-01", 1000)
    const r2 = await seedRecord("rec-2", "2026-02-02", 1100)
    await projectOperationRecords(tx, [r1, r2])
    await inMemoryDb.update(schema.fuelEquipmentLoads)
      .set({ reviewStatus: "approved" })
      .where(eq(schema.fuelEquipmentLoads.operationRecordId, "rec-2"))
    return { r1, r2 }
  }

  it("exige un motivo y, sin él, no toca nada", async () => {
    await seedBatchWithDecidedLoad()
    const result = await revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1" }))
    expect(result.ok).toBe(false)
    expect(await batchState()).toBe("importado")
    expect(await inMemoryDb.select().from(schema.fuelOperationRecords)).toHaveLength(2)
    expect(await inMemoryDb.select().from(schema.fuelEquipmentLoads)).toHaveLength(2)
  })

  it("si la auditoría falla, la reversa se deshace entera (cargas, registros y estado)", async () => {
    await seedBatchWithDecidedLoad()
    auditSpy.fail = true
    await expect(revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1", reason: MOTIVO }))).rejects.toThrow("auditoría caída")
    expect(await batchState()).toBe("importado")
    expect(await inMemoryDb.select().from(schema.fuelOperationRecords)).toHaveLength(2)
    expect(await inMemoryDb.select().from(schema.fuelEquipmentLoads)).toHaveLength(2)
  })

  it("revierte con una sola auditoría que lleva el motivo, los ids de las cargas y su decisión de revisión", async () => {
    await seedBatchWithDecidedLoad()
    const loads = await inMemoryDb.select().from(schema.fuelEquipmentLoads)
    const approvedId = loads.find((l) => l.operationRecordId === "rec-2")!.id
    const okId = loads.find((l) => l.operationRecordId === "rec-1")!.id

    const result = await revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1", reason: MOTIVO }))
    expect(result.ok).toBe(true)
    expect(await batchState()).toBe("revertido")
    expect(await inMemoryDb.select().from(schema.fuelEquipmentLoads)).toHaveLength(0)
    const audits = await auditsOf("fuel_operation_batch")
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({ action: "delete", entityId: "batch-1", reason: MOTIVO })
    expect(JSON.parse(audits[0]!.oldState as string)).toMatchObject({ loadIdsByReviewStatus: { approved: [approvedId], ok: [okId] } })
    expect(JSON.parse(audits[0]!.newState as string)).toMatchObject({ estado: "revertido", deletedRecords: 2, deletedLoads: 2 })
  })

  it("una segunda reversa del mismo lote dice «ya revertido» y no deja otra auditoría", async () => {
    await seedBatchWithDecidedLoad()
    const first = await revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1", reason: MOTIVO }))
    const second = await revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1", reason: MOTIVO }))
    expect(first.ok).toBe(true)
    expect(second).toMatchObject({ ok: false, message: "Este lote ya fue revertido" })
    expect(await auditsOf("fuel_operation_batch")).toHaveLength(1)
  })

  it("la reversa que pasó el chequeo previo pero llega con el lote ya revertido aborta sin auditar (carrera)", async () => {
    await seedBatchWithDecidedLoad()
    // Simula la carrera: otra transacción ya marcó el lote entre la lectura y el UPDATE condicionado.
    const original = inMemoryDb.query.fuelOperationBatches.findFirst
    inMemoryDb.query.fuelOperationBatches.findFirst = (async (...args: Parameters<typeof original>) => {
      const row = await original.apply(inMemoryDb.query.fuelOperationBatches, args)
      await inMemoryDb.update(schema.fuelOperationBatches).set({ estado: "revertido" }).where(eq(schema.fuelOperationBatches.id, "batch-1"))
      return row
    }) as typeof original
    try {
      const result = await revertBatchOperationsAction({ ok: true }, form({ batchId: "batch-1", reason: MOTIVO }))
      expect(result).toMatchObject({ ok: false, message: "Este lote ya fue revertido" })
    } finally {
      inMemoryDb.query.fuelOperationBatches.findFirst = original
    }
    expect(await auditsOf("fuel_operation_batch")).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.fuelOperationRecords)).toHaveLength(2)
  })

  it("vincular patente: la auditoría va en la misma transacción (con fallo, el vínculo no se confirma)", async () => {
    await seedRecord("rec-1", "2026-02-01", 1000)
    auditSpy.fail = true
    await expect(linkOperationVehicleAction({ ok: true }, form({ batchId: "batch-1", plate: "AAAA11", vehicleId: "veh-2" }))).rejects.toThrow("auditoría caída")
    const [rec] = await inMemoryDb.select().from(schema.fuelOperationRecords)
    expect(rec!.vehicleId).toBe("veh-1")

    auditSpy.fail = false
    const ok = await linkOperationVehicleAction({ ok: true }, form({ batchId: "batch-1", plate: "AAAA11", vehicleId: "veh-2" }))
    expect(ok.ok).toBe(true)
    expect(await auditsOf("fuel_operation_record")).toHaveLength(1)
  })

  it("vincular faena: la auditoría va en la misma transacción", async () => {
    await inMemoryDb.update(schema.fuelOperationRecords).set({ faenaNombre: "FAENA X" })
    await seedRecord("rec-1", "2026-02-01", 1000)
    await inMemoryDb.update(schema.fuelOperationRecords).set({ faenaNombre: "FAENA X" })
    auditSpy.fail = true
    await expect(linkOperationWorksiteAction({ ok: true }, form({ batchId: "batch-1", faenaNombre: "FAENA X", worksiteId: "ws-b" }))).rejects.toThrow("auditoría caída")
    expect((await inMemoryDb.select().from(schema.fuelOperationRecords))[0]!.worksiteId).toBe("ws-a")

    auditSpy.fail = false
    const ok = await linkOperationWorksiteAction({ ok: true }, form({ batchId: "batch-1", faenaNombre: "FAENA X", worksiteId: "ws-b" }))
    expect(ok.ok).toBe(true)
    expect(await auditsOf("fuel_operation_record")).toHaveLength(1)
  })
})
