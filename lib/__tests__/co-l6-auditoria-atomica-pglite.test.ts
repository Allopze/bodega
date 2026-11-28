/**
 * TRV-3, TRV-4 y TRV-7 contra Postgres real (PGlite): la auditoría comparte la
 * transacción con la escritura. Un fallo forzado de `recordAudit` tiene que
 * dejar la base como estaba (proveedor, cierre de cobertura Copec e importación
 * de equipos), y desactivar un proveedor exige motivo.
 */

import path from "node:path"
import ExcelJS from "exceljs"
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

import { closeCopecPeriodWithIssues } from "@/lib/combustibles/copec-coverage-store"
import { createFuelSupplierAction, toggleFuelSupplierActive, updateFuelSupplierAction } from "@/app/(app)/combustibles/actions-module/suppliers"
import { importFuelVehiclesFromXlsx } from "@/app/(app)/combustibles/actions-module/vehicles"

function session(): Session {
  return {
    user: {
      id: "u-1", name: "Admin", email: "admin@example.com", roles: ["admin"],
      permissions: ["combustibles:manage_suppliers", "admin:fleet_vehicles"],
      worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true,
    },
    expires: "2099-01-01T00:00:00.000Z",
  } as Session
}

function form(fields: Record<string, string | File>) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}

const prev = { ok: false, message: "" }
const auditsOf = (entityType: string) => inMemoryDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, entityType))

describe("la auditoría comparte la transacción con la escritura (TRV-3, TRV-4, TRV-7)", () => {
  beforeEach(async () => {
    auditSpy.fail = false
    mockAuth.mockResolvedValue(session())
    await inMemoryDb.delete(schema.fuelProviderPeriodCoverage)
    await inMemoryDb.delete(schema.fuelVehicleOperationalIntervals)
    await inMemoryDb.delete(schema.fuelVehicles)
    await inMemoryDb.delete(schema.fuelSuppliers)
    await inMemoryDb.delete(schema.auditLog)
    await inMemoryDb.delete(schema.users)
    await inMemoryDb.delete(schema.worksites)
    await inMemoryDb.insert(schema.worksites).values({ id: "ws-a", name: "Faena A", code: "FN-A" })
    await inMemoryDb.insert(schema.users).values({ id: "u-1", name: "Admin", email: "admin@example.com", hashedPassword: "x" })
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-camion", slug: "camion", name: "Camión" }).onConflictDoNothing()
  })

  afterAll(async () => {
    delete testGlobal.__db
    await pg.close()
  })

  describe("proveedores de combustible (TRV-4)", () => {
    it("crear: si la auditoría falla no queda proveedor", async () => {
      auditSpy.fail = true
      const result = await createFuelSupplierAction(prev, form({ name: "Proveedor Nuevo" }))
      expect(result.ok).toBe(false)
      expect(await inMemoryDb.select().from(schema.fuelSuppliers)).toHaveLength(0)
      expect(await inMemoryDb.select().from(schema.suppliers)).toHaveLength(0)

      auditSpy.fail = false
      expect((await createFuelSupplierAction(prev, form({ name: "Proveedor Nuevo" }))).ok).toBe(true)
      expect(await auditsOf("fuel_supplier")).toHaveLength(1)
    })

    it("editar: si la auditoría falla el proveedor conserva sus datos", async () => {
      await inMemoryDb.insert(schema.fuelSuppliers).values({ id: "sup-1", name: "Copec", isActive: true })
      auditSpy.fail = true
      const result = await updateFuelSupplierAction(prev, form({ id: "sup-1", name: "Copec Renombrada" }))
      expect(result.ok).toBe(false)
      const [row] = await inMemoryDb.select().from(schema.fuelSuppliers)
      expect(row!.name).toBe("Copec")
    })

    it("desactivar exige motivo, y con el motivo lo deja en la auditoría atómica", async () => {
      await inMemoryDb.insert(schema.fuelSuppliers).values({ id: "sup-1", name: "Copec", isActive: true })
      const withoutReason = await toggleFuelSupplierActive(prev, form({ id: "sup-1", activate: "false" }))
      expect(withoutReason.ok).toBe(false)
      expect((await inMemoryDb.select().from(schema.fuelSuppliers))[0]!.isActive).toBe(true)

      auditSpy.fail = true
      const failing = await toggleFuelSupplierActive(prev, form({ id: "sup-1", activate: "false", reason: "Sin contrato vigente" }))
      expect(failing.ok).toBe(false)
      expect((await inMemoryDb.select().from(schema.fuelSuppliers))[0]!.isActive).toBe(true)

      auditSpy.fail = false
      const ok = await toggleFuelSupplierActive(prev, form({ id: "sup-1", activate: "false", reason: "Sin contrato vigente" }))
      expect(ok.ok).toBe(true)
      expect((await inMemoryDb.select().from(schema.fuelSuppliers))[0]!.isActive).toBe(false)
      const audits = await auditsOf("fuel_supplier")
      expect(audits).toHaveLength(1)
      expect(audits[0]!.reason).toBe("Sin contrato vigente")
    })

    it("activar no pide motivo", async () => {
      await inMemoryDb.insert(schema.fuelSuppliers).values({ id: "sup-1", name: "Copec", isActive: false })
      expect((await toggleFuelSupplierActive(prev, form({ id: "sup-1", activate: "true" }))).ok).toBe(true)
    })
  })

  describe("cierre de un período Copec con observaciones (TRV-3)", () => {
    const seedCoverage = () => inMemoryDb.insert(schema.fuelProviderPeriodCoverage).values({
      id: "cov-1", provider: "copec", sourceAccount: "tct:diesel", channel: "TCT", product: "diesel", periodMonth: "2026-09-01",
      status: "incomplete", sourceAvailability: "available", rowsReceived: 10, rowsAccepted: 8, rowsRejected: 2, rowsPending: 0, quantityTotal: 500, amountTotal: 1000,
    })
    const closeInput = { channel: "TCT" as const, product: "diesel" as const, month: "2026-09-01", reason: "Filas rechazadas revisadas una a una", actorUserId: "u-1" }

    it("si la auditoría falla el período NO queda cerrado", async () => {
      await seedCoverage()
      auditSpy.fail = true
      await expect(closeCopecPeriodWithIssues(closeInput)).rejects.toThrow("auditoría caída")
      const [row] = await inMemoryDb.select().from(schema.fuelProviderPeriodCoverage)
      expect(row).toMatchObject({ status: "incomplete" })
      expect(row!.evidence).toBeNull()
    })

    it("con la auditoría sana cierra el período y deja una sola auditoría con el motivo", async () => {
      await seedCoverage()
      await closeCopecPeriodWithIssues(closeInput)
      const [row] = await inMemoryDb.select().from(schema.fuelProviderPeriodCoverage)
      expect(row).toMatchObject({ status: "closed_with_issues", evidenceActorUserId: "u-1" })
      const audits = await auditsOf("fuel_provider_period_coverage")
      expect(audits).toHaveLength(1)
      expect(audits[0]).toMatchObject({ action: "close", reason: closeInput.reason })
    })
  })

  describe("importación de equipos desde Excel (TRV-7)", () => {
    async function fleetFile() {
      const workbook = new ExcelJS.Workbook()
      const sheet = workbook.addWorksheet("Flota")
      sheet.addRow(["CODIGO", "PATENTE", "FAENA", "TIPO", "MARCA", "MODELO", "AÑO"])
      sheet.addRow(["CAM-01", "ABCD12", "Faena A", "Camion", "VOLVO", "FH", 2020])
      const buffer = await workbook.xlsx.writeBuffer()
      return new File([buffer as unknown as BlobPart], "flota.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
    }

    it("si la auditoría falla no queda ningún equipo creado", async () => {
      auditSpy.fail = true
      const failing = await importFuelVehiclesFromXlsx(prev, form({ file: await fleetFile() }))
      expect(failing.ok).toBe(false)
      expect(await inMemoryDb.select().from(schema.fuelVehicles)).toHaveLength(0)

      auditSpy.fail = false
      const ok = await importFuelVehiclesFromXlsx(prev, form({ file: await fleetFile() }))
      expect(ok.ok).toBe(true)
      expect(await inMemoryDb.select().from(schema.fuelVehicles)).toHaveLength(1)
      expect(await auditsOf("fuel_vehicle")).toHaveLength(1)
    })
  })
})
