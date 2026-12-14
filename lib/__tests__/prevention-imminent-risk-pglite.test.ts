/**
 * Riesgo grave e inminente (Tanda 3, RIE-15) contra la migración 0419 real.
 *
 * Declarar es un solo acto: deja el evento, el disparador de revisión de la
 * MIPER (`grave_imminent`), la acción correctiva, la sugerencia de reunión
 * extraordinaria del CPHS y el paro del equipo. Un reintento con la misma
 * clave del cliente no duplica nada (la red de faena falla y el teléfono
 * reenvía).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const {
  declareImminentRisk,
  recordImminentRiskNotice,
  resumeImminentRisk,
  listImminentRiskEvents,
  ImminentRiskDomainError,
} = await import("@/lib/services/prevention-imminent-risk")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const ALL: WorksiteScope = { mode: "all", ids: [] }
const ONLY_B: WorksiteScope = { mode: "some", ids: ["ws-b"] }

const DECLARER = {
  userId: "u-sup",
  userName: "Supervisora de terreno",
  scope: ALL,
  permissions: ["prevention:imminent_risk:declare"] as readonly string[],
}
const PREVENTIONIST = {
  userId: "u-prev",
  userName: "Prevencionista",
  scope: ALL,
  permissions: ["prevention:emergency:manage", "prevention:emergency:view"] as readonly string[],
}

const baseInput = (overrides: Record<string, unknown> = {}) => ({
  worksiteId: "ws-a",
  hazard: "Talud inestable sobre la zona de carga",
  task: "Carga de camiones",
  location: "Patio norte",
  clientKey: "clave-del-telefono-1",
  ...overrides,
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionImminentRiskEvents)
  await inMemoryDb.delete(schema.preventionEquipmentHolds)
  await inMemoryDb.delete(schema.preventionCommitteeMeetingSuggestions)
  await inMemoryDb.delete(schema.preventionCommittees)
  await inMemoryDb.delete(schema.preventionCapaActions)
  await inMemoryDb.delete(schema.preventionRiskReviewTriggers)
  await inMemoryDb.delete(schema.fuelVehicles)
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.fuelEquipmentTypes)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.delete(schema.worksites)

  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-a", name: "Faena A", code: "FA", isActive: true, createdAt: now, updatedAt: now },
    { id: "ws-b", name: "Faena B (sin comité)", code: "FB", isActive: true, createdAt: now, updatedAt: now },
  ])
  await inMemoryDb.insert(schema.users).values([
    { id: "u-sup", name: "Supervisora de terreno", email: "sup@example.test", hashedPassword: "x" },
    { id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.preventionCommittees).values({
    id: "c-a", worksiteId: "ws-a", name: "CPHS Faena A", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-prev",
  })
  await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "fet-t", slug: "t-t", name: "Camión", category: "truck", defaultMeterType: "odometer" })
  await inMemoryDb.insert(schema.fuelVehicles).values({
    id: "v-1", plate: "AB-1234", code: "KA-1", type: "Camión", equipmentTypeId: "fet-t", worksiteId: "ws-a", isActive: true,
  })
})

describe("declareImminentRisk", () => {
  it("en una sola transacción deja el evento, el disparador, la CAPA, la sugerencia del CPHS y el paro del equipo", async () => {
    const { event, created } = await declareImminentRisk(baseInput({ vehicleId: "v-1" }), DECLARER)
    expect(created).toBe(true)
    expect(event.interruptedByName).toBe("Supervisora de terreno")
    expect(event.interruptedByUserId).toBe("u-sup")

    const [trigger] = await inMemoryDb.select().from(schema.preventionRiskReviewTriggers)
    expect(trigger).toMatchObject({ triggerType: "grave_imminent", sourceType: "imminent_risk", sourceId: event.id, idempotencyKey: `imminent:${event.id}`, worksiteId: "ws-a" })

    const [capa] = await inMemoryDb.select().from(schema.preventionCapaActions)
    expect(capa).toMatchObject({ sourceType: "emergency", sourceId: event.id, priority: "high", requiresImmediateStop: true })

    const [suggestion] = await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions)
    expect(suggestion).toMatchObject({ reason: "riesgo_grave_inminente", sourceRef: `imminent:${event.id}`, committeeId: "c-a" })

    const [hold] = await inMemoryDb.select().from(schema.preventionEquipmentHolds)
    expect(hold).toMatchObject({ vehicleId: "v-1", source: "imminent_risk", sourceRef: event.id, worksiteId: "ws-a" })

    expect(event).toMatchObject({
      riskTriggerId: trigger!.id,
      capaActionId: capa!.id,
      committeeSuggestionId: suggestion!.id,
      equipmentHoldId: hold!.id,
    })
  })

  it("es idempotente ante un reintento con la misma clave del cliente", async () => {
    const first = await declareImminentRisk(baseInput({ vehicleId: "v-1" }), DECLARER)
    const second = await declareImminentRisk(baseInput({ vehicleId: "v-1" }), DECLARER)
    expect(second.created).toBe(false)
    expect(second.event.id).toBe(first.event.id)
    expect(await inMemoryDb.select().from(schema.preventionImminentRiskEvents)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.preventionRiskReviewTriggers)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.preventionCapaActions)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions)).toHaveLength(1)
    expect(await inMemoryDb.select().from(schema.preventionEquipmentHolds)).toHaveLength(1)
  })

  it("sin equipo no abre paro y sin comité activo no sugiere reunión, pero igual deja trigger y CAPA", async () => {
    const { event } = await declareImminentRisk(baseInput({ worksiteId: "ws-b", clientKey: "otra-clave-xyz" }), DECLARER)
    expect(event.equipmentHoldId).toBeNull()
    expect(event.committeeSuggestionId).toBeNull()
    expect(event.riskTriggerId).not.toBeNull()
    expect(event.capaActionId).not.toBeNull()
    expect(await inMemoryDb.select().from(schema.preventionEquipmentHolds)).toHaveLength(0)
  })

  it("quien interrumpió puede ser otra persona: no se le atribuye a quien declara", async () => {
    const { event } = await declareImminentRisk(baseInput({ interruptedByName: "Juan Soto, operador" }), DECLARER)
    expect(event.interruptedByName).toBe("Juan Soto, operador")
    expect(event.interruptedByUserId).toBeNull()
  })

  it("exige el permiso de declarar y la faena dentro del alcance", async () => {
    await expect(declareImminentRisk(baseInput(), PREVENTIONIST)).rejects.toThrow(ImminentRiskDomainError)
    await expect(declareImminentRisk(baseInput(), { ...DECLARER, scope: ONLY_B })).rejects.toThrow(/fuera de alcance/)
  })

  it("rechaza un peligro de menos de 5 caracteres y una hora futura", async () => {
    await expect(declareImminentRisk(baseInput({ hazard: "roca" }), DECLARER)).rejects.toThrow()
    await expect(declareImminentRisk(baseInput({ interruptedAt: new Date(Date.now() + 3_600_000).toISOString() }), DECLARER)).rejects.toThrow(/futuro/)
  })
})

describe("avisos y reanudación", () => {
  async function declared() {
    return (await declareImminentRisk(baseInput(), DECLARER)).event
  }

  it("registra el aviso al CPHS y al mandante una sola vez cada uno", async () => {
    const event = await declared()
    const updated = await recordImminentRiskNotice({ eventId: event.id, audience: "committee" }, PREVENTIONIST)
    expect(updated.committeeNotifiedAt).not.toBeNull()
    expect(updated.mandanteNotifiedAt).toBeNull()
    await expect(recordImminentRiskNotice({ eventId: event.id, audience: "committee" }, PREVENTIONIST)).rejects.toThrow(/ya está registrado/)
    const both = await recordImminentRiskNotice({ eventId: event.id, audience: "mandante" }, PREVENTIONIST)
    expect(both.mandanteNotifiedAt).not.toBeNull()
  })

  it("rechaza un aviso anterior a la interrupción", async () => {
    const event = await declared()
    await expect(recordImminentRiskNotice({
      eventId: event.id, audience: "mandante", at: new Date(new Date(event.interruptedAt).getTime() - 3_600_000).toISOString(),
    }, PREVENTIONIST)).rejects.toThrow(/anterior/)
  })

  it("reanudar exige permiso de gestión o de reinicio, y una autorización escrita de 10 caracteres", async () => {
    const event = await declared()
    await expect(resumeImminentRisk({ eventId: event.id, authorization: "Talud estabilizado y verificado" }, DECLARER)).rejects.toThrow(ImminentRiskDomainError)
    await expect(resumeImminentRisk({ eventId: event.id, authorization: "ok" }, PREVENTIONIST)).rejects.toThrow(/mínimo 10/)

    const resumed = await resumeImminentRisk({ eventId: event.id, authorization: "Talud estabilizado y verificado por geotecnia" }, PREVENTIONIST)
    expect(resumed.resumedAt).not.toBeNull()
    expect(resumed.resumedByUserId).toBe("u-prev")
    expect(resumed.resumeAuthorization).toBe("Talud estabilizado y verificado por geotecnia")
    await expect(resumeImminentRisk({ eventId: event.id, authorization: "Otra autorización válida" }, PREVENTIONIST)).rejects.toThrow(/ya fue reanudada/)
  })

  it("reanudar no libera el equipo en «No operar»", async () => {
    const { event } = await declareImminentRisk(baseInput({ vehicleId: "v-1" }), DECLARER)
    await resumeImminentRisk({ eventId: event.id, authorization: "Control verificado en terreno" }, PREVENTIONIST)
    const [hold] = await inMemoryDb.select().from(schema.preventionEquipmentHolds)
      .where(and(eq(schema.preventionEquipmentHolds.vehicleId, "v-1")))
    expect(hold!.releasedAt).toBeNull()
  })

  it("rechaza un equipo de otra faena del alcance y no abre paro", async () => {
    await expect(declareImminentRisk(baseInput({ worksiteId: "ws-b", vehicleId: "v-1", clientKey: "clave-otra-faena-1" }), DECLARER))
      .rejects.toThrow(/otra faena/)
    expect(await inMemoryDb.select().from(schema.preventionEquipmentHolds)).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.preventionImminentRiskEvents)).toHaveLength(0)
  })

  it("la lista trae los abiertos primero y respeta el alcance", async () => {
    const open = await declared()
    const other = (await declareImminentRisk(baseInput({ worksiteId: "ws-b", clientKey: "clave-ws-b-123" }), DECLARER)).event
    await resumeImminentRisk({ eventId: open.id, authorization: "Control verificado en terreno" }, PREVENTIONIST)
    const rows = await listImminentRiskEvents(PREVENTIONIST)
    expect(rows.map((row) => row.event.id)).toEqual([other.id, open.id])
    const scoped = await listImminentRiskEvents({ ...PREVENTIONIST, scope: ONLY_B })
    expect(scoped.map((row) => row.event.id)).toEqual([other.id])
  })
})

describe("declareImminentRisk: aviso de la reunión extraordinaria (PV-9a)", () => {
  const seedConvener = async () => {
    await inMemoryDb.insert(schema.permissions).values({ id: "p-cphs-manage", name: "prevention:cphs:manage", module: "prevention" }).onConflictDoNothing()
    await inMemoryDb.insert(schema.users).values({ id: "u-cphs", name: "Secretaria del comité", email: "cphs@example.test", hashedPassword: "x" })
    await inMemoryDb.insert(schema.userPermissions).values({ userId: "u-cphs", permissionId: "p-cphs-manage" })
    await inMemoryDb.insert(schema.worksiteUsers).values({ userId: "u-cphs", worksiteId: "ws-a" })
  }
  const meetingNotices = async () => (await inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, "u-cphs")))
    .filter((notice) => notice.dedupeKey?.startsWith("committee-meeting-suggestion:"))

  it("avisa a quien convoca el comité de la faena, con enlace a su ficha, y no repite si el teléfono reenvía", async () => {
    await seedConvener()
    await declareImminentRisk(baseInput(), DECLARER)
    await vi.waitFor(async () => expect(await meetingNotices()).toHaveLength(1))
    expect((await meetingNotices())[0]).toMatchObject({ entityHref: "/prevencion/cphs/c-a", type: "system_alert" })

    await declareImminentRisk(baseInput(), DECLARER)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(await meetingNotices()).toHaveLength(1)
  })

  it("en una faena sin comité activo no hay sugerencia y por tanto tampoco aviso", async () => {
    await seedConvener()
    await declareImminentRisk(baseInput({ worksiteId: "ws-b", clientKey: "otra-clave-sin-comite" }), DECLARER)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(await meetingNotices()).toHaveLength(0)
  })
})
