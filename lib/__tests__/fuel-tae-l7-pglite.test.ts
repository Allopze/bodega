/**
 * Auditoría de Control operacional 2026-11-28, línea L7 (TAE), contra Postgres
 * real (PGlite con todas las migraciones):
 *
 * - CMB-5: una carga con la hora del teléfono (cola sin conexión) que queda antes
 *   de la última del equipo se compara con la siguiente y busca duplicadas.
 * - CMB-6: reenviar el `clientSubmissionId` de otra carga no devuelve su token.
 * - CMB-10: corregir una lectura no cambia el tipo de medidor del equipo.
 * - CMB-11: la revisión toma el candado del equipo antes de actualizar la carga.
 * - TRV-1: crear y revocar el enlace público es atómico con su auditoría.
 * - TRV-5: los mapeos de vehículos y operadores se escriben con su auditoría.
 */

import { createHash } from "node:crypto"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { nanoid } from "@/lib/id"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const queries: string[] = []
const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema, logger: { logQuery: (query: string) => { queries.push(query) } } })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite es estructuralmente compatible en runtime.
testGlobal.__db = inMemoryDb

const state = vi.hoisted(() => ({ failAuditFor: null as string | null, session: null as unknown }))

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))
vi.mock("@/lib/auth/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/auth/can", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/can")>()),
  guardPermission: vi.fn(async () => ({ session: state.session, error: null })),
}))
// Una auditoría que falla a pedido: la escritura de negocio que la acompaña tiene que deshacerse.
vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>()
  return {
    ...actual,
    recordAudit: vi.fn(async (params: Parameters<typeof actual.recordAudit>[0], client?: Parameters<typeof actual.recordAudit>[1]) => {
      if (state.failAuditFor && params.entityType === state.failAuditFor) throw new Error("auditoría caída")
      return actual.recordAudit(params, client)
    }),
  }
})

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

import {
  createTaePublicLink,
  createTaeSubmission,
  registerFieldLoad,
  revokeTaePublicLink,
  reviewTaeSubmission,
} from "@/lib/services/fuel-tae"
import { TaeSubmissionConflict, TaeSubmissionRejected } from "@/lib/services/fuel-tae/errors"
import { isPossibleDuplicateLoad } from "@/lib/combustibles/field-load-rules"
import { addDaysToPlainDate, chileLocalDateTimeToUtc, todayInChile } from "@/lib/utils"
import { revokeTaePublicLinkAction, updateTaeMeterReadingAction } from "@/app/(app)/combustibles/tae/actions"
import { saveTaeVehicleMappingAction, saveTaeWorkerMappingAction } from "@/app/(app)/combustibles/tae/importar/actions"

const WORKSITE = nanoid()
const USER = nanoid()
const PRODUCT = nanoid()
const TYPE = nanoid()
const POINT = nanoid()
const POINT_2 = nanoid()
const LINK_TOKEN = "l7-link-token-1234567890"

function session(): Session {
  return {
    user: {
      id: USER, name: "Admin", email: "admin@example.com", roles: ["admin"],
      permissions: ["combustibles:tae_manage_config", "combustibles:tae_review", "combustibles:tae_import"],
      worksiteIds: [WORKSITE], primaryWorksiteId: WORKSITE, avatarColor: null, isActive: true, isGlobal: false,
    },
    expires: "2099-01-01T00:00:00.000Z",
  } as Session
}

const localAt = (daysAgo: number, time = "10:00") => `${addDaysToPlainDate(todayInChile(), -daysAgo)}T${time}`
const utcAt = (daysAgo: number, time = "10:00") => chileLocalDateTimeToUtc(localAt(daysAgo, time))

let vehicleSeq = 0
async function newVehicle(meterType: "odometer" | "hour_meter" | "none" = "odometer") {
  vehicleSeq += 1
  const id = nanoid()
  await inMemoryDb.insert(schema.fuelVehicles).values({
    id, plate: `LS${vehicleSeq}${nanoid().slice(0, 3).toUpperCase()}`, code: `LS-${vehicleSeq}`, type: "camion", equipmentTypeId: TYPE,
    worksiteId: WORKSITE, isActive: true, meterType, tankCapacityLiters: 500, performanceUnit: "km_per_liter",
  })
  await inMemoryDb.insert(schema.fuelVehicleProducts).values({ vehicleId: id, productId: PRODUCT })
  return id
}

const photo = (kind: "odometer" | "liter_meter" | "removed_seal" | "installed_seal") => ({ kind, fileName: `${kind}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from([1, 2, 3]) })
const FOUR_PHOTOS = (["odometer", "liter_meter", "removed_seal", "installed_seal"] as const).map(photo)

interface Options {
  vehicleId: string
  reading?: number | null
  liters?: number
  capturedAt?: string
  clientSubmissionId?: string
  removed?: string
  installed?: string
}

function publicInput(options: Options) {
  return {
    clientSubmissionId: options.clientSubmissionId ?? nanoid(20),
    worksiteId: WORKSITE,
    loadingPointId: POINT,
    vehicleId: options.vehicleId,
    productId: PRODUCT,
    supplyMediumId: "fsm-tae",
    equipmentCode: "LS-1",
    plate: null,
    offline: options.capturedAt != null,
    capturedAt: options.capturedAt ?? null,
    driverWorkerId: "",
    driverName: "Conductor Uno",
    supervisorWorkerId: "",
    supervisorName: "Supervisor Uno",
    manualIdentity: false,
    meterType: "odometer" as const,
    meterReading: options.reading === undefined ? 1000 : options.reading,
    meterUnavailableReason: null,
    liters: options.liters ?? 100,
    removedSealNumber: options.removed ?? "S-0",
    installedSealNumber: options.installed ?? "S-1",
    noSealReason: null,
    notes: null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any
}

/** Carga por el enlace QR público; con `capturedAt` llega como reenvío de la cola sin conexión. */
const viaQr = (options: Options) => createTaeSubmission({ accessToken: LINK_TOKEN, input: publicInput(options), evidence: FOUR_PHOTOS })

async function rejection(promise: Promise<unknown>) {
  try { await promise } catch (error) { return error }
  return null
}

const submissionsOf = (vehicleId: string) =>
  inMemoryDb.select().from(schema.fuelTaeSubmissions).where(eq(schema.fuelTaeSubmissions.vehicleId, vehicleId))
const auditsFor = (entityType: string, entityId: string) =>
  inMemoryDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, entityType), eq(schema.auditLog.entityId, entityId)))

describe("L7 · TAE (PostgreSQL integration)", () => {
  beforeAll(async () => {
    await inMemoryDb.insert(schema.worksites).values({ id: WORKSITE, name: "Faena L7", code: `L7-${nanoid().slice(0, 6)}`, isActive: true })
    await inMemoryDb.insert(schema.users).values({ id: USER, name: "Admin", email: `admin-${nanoid()}@example.com`, hashedPassword: "x", isActive: true })
    await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: TYPE, slug: `camion-${nanoid().slice(0, 6)}`, name: "Camión" })
    await inMemoryDb.insert(schema.fuelProducts).values({ id: PRODUCT, code: `DIESEL-${nanoid().slice(0, 6)}`, name: "Diésel", category: "diesel", unit: "liter" })
    await inMemoryDb.insert(schema.fuelTaeLoadingPoints).values([
      { id: POINT, worksiteId: WORKSITE, name: "Surtidor", type: "fixed_dispenser" },
      { id: POINT_2, worksiteId: WORKSITE, name: "Camión surtidor", type: "fixed_dispenser" },
    ])
    await inMemoryDb.insert(schema.fuelTaePublicLinks).values({
      id: nanoid(), worksiteId: WORKSITE, loadingPointId: POINT, label: "Vigente",
      tokenHash: createHash("sha256").update(LINK_TOKEN).digest("hex"), createdBy: USER,
    })
  })

  beforeEach(() => {
    state.failAuditFor = null
    state.session = session()
  })

  afterAll(async () => {
    delete testGlobal.__db
    await pg.close()
  })

  describe("CMB-5 · carga con la hora del teléfono, anterior a la última del equipo", () => {
    it("rechaza una lectura mayor que la de la carga siguiente", async () => {
      const vehicleId = await newVehicle()
      await viaQr({ vehicleId, reading: 5000 })

      const error = await rejection(viaQr({ vehicleId, reading: 6000, capturedAt: utcAt(3) }))

      expect(error).toBeInstanceOf(TaeSubmissionRejected)
      expect(error).toMatchObject({ status: 422, code: "meter_regression", field: "meterReading" })
      expect((error as Error).message).toContain("carga siguiente")
      expect(await submissionsOf(vehicleId)).toHaveLength(1)
    })

    it("acepta una lectura coherente con sus vecinos, sin pedir motivo", async () => {
      const vehicleId = await newVehicle()
      await viaQr({ vehicleId, reading: 5000 })

      const ok = await viaQr({ vehicleId, reading: 4000, capturedAt: utcAt(3) })

      const [row] = (await submissionsOf(vehicleId)).filter((submission) => submission.id === ok.id)
      expect(row).toMatchObject({ loadedAtSource: "device_offline", backdateReason: null, meterReading: 4000 })
    })

    it("avisa de una posible duplicada con la misma hora y litros que otra del equipo", async () => {
      const vehicleId = await newVehicle()
      await viaQr({ vehicleId, reading: 4000, liters: 100, capturedAt: utcAt(3, "10:00") })
      await viaQr({ vehicleId, reading: 5000, liters: 80 })

      const error = await rejection(viaQr({ vehicleId, reading: 4000, liters: 100, capturedAt: utcAt(3, "10:05") }))

      expect(isPossibleDuplicateLoad(error)).toBe(true)
      expect(await submissionsOf(vehicleId)).toHaveLength(2)
    })

    it("un reenvío idempotente de la misma carga no se topa consigo misma", async () => {
      const vehicleId = await newVehicle()
      await viaQr({ vehicleId, reading: 5000, liters: 80 })
      const clientSubmissionId = nanoid(20)
      const first = await viaQr({ vehicleId, reading: 4000, liters: 100, capturedAt: utcAt(3), clientSubmissionId })

      const again = await viaQr({ vehicleId, reading: 4000, liters: 100, capturedAt: utcAt(3), clientSubmissionId })

      expect(again).toMatchObject({ id: first.id, publicResultToken: first.publicResultToken, duplicate: true })
    })

    it("sin cargas posteriores el reenvío sin conexión sigue entrando como antes", async () => {
      const vehicleId = await newVehicle()
      await viaQr({ vehicleId, reading: 4000, liters: 100, capturedAt: utcAt(3, "10:00") })

      const next = await viaQr({ vehicleId, reading: 4200, liters: 100, capturedAt: utcAt(3, "10:05") })

      expect(next.duplicate).toBe(false)
    })
  })

  describe("CMB-6 · clientSubmissionId de otra carga", () => {
    it("no devuelve el token de una carga de otro equipo: 409 sin id ni token", async () => {
      const victimVehicle = await newVehicle()
      const otherVehicle = await newVehicle()
      const clientSubmissionId = nanoid(20)
      const original = await viaQr({ vehicleId: victimVehicle, reading: 100, clientSubmissionId })

      const error = await rejection(viaQr({ vehicleId: otherVehicle, reading: 100, clientSubmissionId }))

      expect(error).toBeInstanceOf(TaeSubmissionConflict)
      expect(error).toMatchObject({ status: 409, code: "client_submission_conflict" })
      expect(JSON.stringify(error)).not.toContain(original.publicResultToken)
      expect((error as Error).message).not.toContain(original.id)
      expect(await submissionsOf(otherVehicle)).toHaveLength(0)
    })

    it("tampoco con otro punto de carga de la misma faena, y el reintento legítimo sí devuelve la carga original", async () => {
      const vehicleId = await newVehicle()
      const clientSubmissionId = nanoid(20)
      const original = await viaQr({ vehicleId, reading: 100, clientSubmissionId })

      const otherPoint = await rejection(registerFieldLoad({
        context: { source: "internal_app", worksiteId: WORKSITE, loadingPointId: POINT_2, registeredBy: USER },
        input: publicInput({ vehicleId, reading: 100, clientSubmissionId }),
        evidence: FOUR_PHOTOS,
      }))
      expect(otherPoint).toBeInstanceOf(TaeSubmissionConflict)

      const retry = await viaQr({ vehicleId, reading: 100, clientSubmissionId })
      expect(retry).toMatchObject({ id: original.id, publicResultToken: original.publicResultToken, duplicate: true })
    })
  })

  describe("CMB-10 · tipo de medidor de la corrección", () => {
    it("rechaza pasar una carga de odómetro a horómetro y deja todo intacto", async () => {
      const vehicleId = await newVehicle("odometer")
      const { id } = await viaQr({ vehicleId, reading: 1000 })

      const result = await updateTaeMeterReadingAction({ id, expectedStatus: "submitted", meterReading: 1200, meterType: "hour_meter", reason: "Corrección de prueba" })

      expect(result.ok).toBe(false)
      expect(result.message).toContain("odómetro")
      const [row] = await inMemoryDb.select().from(schema.fuelTaeSubmissions).where(eq(schema.fuelTaeSubmissions.id, id))
      expect(row).toMatchObject({ meterType: "odometer", meterReading: 1000 })
    })

    it("acepta la corrección con el tipo del equipo", async () => {
      const vehicleId = await newVehicle("hour_meter")
      const { id } = await viaQr({ vehicleId, reading: 300 })

      const result = await updateTaeMeterReadingAction({ id, expectedStatus: "submitted", meterReading: 310, meterType: "hour_meter", reason: "Corrección de prueba" })

      expect(result.ok).toBe(true)
      const [row] = await inMemoryDb.select().from(schema.fuelTaeSubmissions).where(eq(schema.fuelTaeSubmissions.id, id))
      expect(row).toMatchObject({ meterType: "hour_meter", meterReading: 310 })
    })
  })

  describe("CMB-11 · orden de candados de la revisión", () => {
    it("toma el candado del equipo antes de actualizar la carga", async () => {
      const vehicleId = await newVehicle()
      const { id } = await viaQr({ vehicleId, reading: 1000 })
      queries.length = 0

      await reviewTaeSubmission({ id, expectedStatus: "submitted", status: "observed", reviewNote: "Foto borrosa", userId: USER })

      const lockAt = queries.findIndex((query) => query.includes("pg_advisory_xact_lock"))
      const updateAt = queries.findIndex((query) => /^update "fuel_tae_submissions"/.test(query))
      expect(lockAt).toBeGreaterThanOrEqual(0)
      expect(updateAt).toBeGreaterThanOrEqual(0)
      expect(lockAt).toBeLessThan(updateAt)
    })
  })

  describe("TRV-1 · enlace público atómico con su auditoría", () => {
    it("si la auditoría de la creación falla, el enlace no queda creado", async () => {
      state.failAuditFor = "fuel_tae_public_link"
      const before = await inMemoryDb.select().from(schema.fuelTaePublicLinks)

      await expect(createTaePublicLink({ worksiteId: WORKSITE, loadingPointId: POINT, label: "Turno noche", createdBy: USER })).rejects.toThrow("auditoría caída")

      expect(await inMemoryDb.select().from(schema.fuelTaePublicLinks)).toHaveLength(before.length)
    })

    it("crea el enlace con su auditoría en la misma transacción", async () => {
      const link = await createTaePublicLink({ worksiteId: WORKSITE, loadingPointId: POINT, label: "Turno día", createdBy: USER })

      expect(await auditsFor("fuel_tae_public_link", link.id)).toHaveLength(1)
    })

    it("revocar exige motivo, y si la auditoría falla el enlace sigue vigente", async () => {
      const link = await createTaePublicLink({ worksiteId: WORKSITE, loadingPointId: POINT, label: "Para revocar", createdBy: USER })
      const revokedAt = async () => (await inMemoryDb.select().from(schema.fuelTaePublicLinks).where(eq(schema.fuelTaePublicLinks.id, link.id)))[0]!.revokedAt

      await expect(revokeTaePublicLink(link.id, USER, "   ")).rejects.toThrow("motivo")
      expect(await revokedAt()).toBeNull()

      state.failAuditFor = "fuel_tae_public_link"
      await expect(revokeTaePublicLink(link.id, USER, "El QR impreso se extravió")).rejects.toThrow("auditoría caída")
      expect(await revokedAt()).toBeNull()
    })

    it("revoca con el motivo en la auditoría y un segundo intento no duplica el rastro", async () => {
      const link = await createTaePublicLink({ worksiteId: WORKSITE, loadingPointId: POINT, label: "Revocable", createdBy: USER })

      await revokeTaePublicLink(link.id, USER, "El QR impreso se extravió")
      await revokeTaePublicLink(link.id, USER, "El QR impreso se extravió")

      const [row] = await inMemoryDb.select().from(schema.fuelTaePublicLinks).where(eq(schema.fuelTaePublicLinks.id, link.id))
      expect(row!.revokedAt).not.toBeNull()
      const updates = (await auditsFor("fuel_tae_public_link", link.id)).filter((entry) => entry.action === "update")
      expect(updates).toHaveLength(1)
      expect(updates[0]!.reason).toBe("El QR impreso se extravió")
    })

    it("la acción exige el motivo antes de tocar nada", async () => {
      const link = await createTaePublicLink({ worksiteId: WORKSITE, loadingPointId: POINT, label: "Acción", createdBy: USER })

      const withoutReason = await revokeTaePublicLinkAction(link.id, "")
      expect(withoutReason.ok).toBe(false)
      const [row] = await inMemoryDb.select().from(schema.fuelTaePublicLinks).where(eq(schema.fuelTaePublicLinks.id, link.id))
      expect(row!.revokedAt).toBeNull()

      expect(await revokeTaePublicLinkAction(link.id, "Se cambió el punto de carga")).toMatchObject({ ok: true })
    })
  })

  describe("TRV-5 · mapeos TAE con su auditoría", () => {
    it("si la auditoría del mapeo de equipo falla, el mapeo no queda guardado", async () => {
      const vehicleId = await newVehicle()
      state.failAuditFor = "fuel_tae_vehicle_mapping"

      await expect(saveTaeVehicleMappingAction({ worksiteId: WORKSITE, legacyCode: "VIEJO-1", vehicleId })).rejects.toThrow("auditoría caída")

      expect(await inMemoryDb.select().from(schema.fuelTaeVehicleMappings).where(eq(schema.fuelTaeVehicleMappings.legacyCode, "VIEJO-1"))).toHaveLength(0)
    })

    it("guarda el mapeo de equipo con su auditoría y el valor anterior al cambiarlo", async () => {
      const first = await newVehicle()
      const second = await newVehicle()

      expect(await saveTaeVehicleMappingAction({ worksiteId: WORKSITE, legacyCode: "VIEJO-2", vehicleId: first })).toMatchObject({ ok: true })
      expect(await saveTaeVehicleMappingAction({ worksiteId: WORKSITE, legacyCode: "VIEJO-2", vehicleId: second })).toMatchObject({ ok: true })

      const audits = await auditsFor("fuel_tae_vehicle_mapping", `${WORKSITE}:VIEJO-2`)
      expect(audits).toHaveLength(2)
      const update = audits.find((entry) => entry.action === "update")!
      expect(JSON.parse(update.oldState!)).toEqual({ vehicleId: first })
      expect(JSON.parse(update.newState!)).toEqual({ vehicleId: second })
    })

    it("si la auditoría del mapeo de operador falla, el mapeo no queda guardado; si no falla, queda auditado", async () => {
      state.failAuditFor = "fuel_tae_worker_mapping"
      await expect(saveTaeWorkerMappingAction({ worksiteId: WORKSITE, role: "driver", legacyName: "Juan Perez", workerId: null })).rejects.toThrow("auditoría caída")
      expect(await inMemoryDb.select().from(schema.fuelTaeWorkerMappings).where(eq(schema.fuelTaeWorkerMappings.legacyName, "Juan Perez"))).toHaveLength(0)

      state.failAuditFor = null
      expect(await saveTaeWorkerMappingAction({ worksiteId: WORKSITE, role: "driver", legacyName: "Juan Perez", workerId: null })).toMatchObject({ ok: true })
      expect(await auditsFor("fuel_tae_worker_mapping", `${WORKSITE}:driver:Juan Perez`)).toHaveLength(1)
    })
  })
})
