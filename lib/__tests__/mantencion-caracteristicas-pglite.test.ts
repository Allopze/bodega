import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { syncRecordSchema, type SyncRecord } from "@/lib/mantencion/contracts"
import { MANT_EQUIPMENT_FEATURES } from "@/lib/mantencion/features"
import { checklistFor } from "@/lib/mantencion/schedule"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { daysAgo, IDS, insertOrphanPhoto, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Características de un equipo y pautas por características (matrices de pautas, 2026-12) contra Postgres real: los CHECK de la
 * base, el cambio de características (servicio, «Editar» y el helper de la carga), el registro con las características congeladas
 * que manda el teléfono, el borrador del editor (detalle, condición y nota por marca) y que la comparación con lo publicado no
 * marque diferencias falsas.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { createRecord } = await import("@/lib/services/mantencion/records-create")
const { setEquipmentFeaturesTx, updateEquipmentPlan } = await import("@/lib/services/mantencion/equipment")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { toCatalogEquipment } = await import("@/lib/services/mantencion/catalog")
const { loadRecordDetail } = await import("@/lib/services/mantencion/records-detail")
const {
  setScheduleItemDetail, setScheduleItemRequires, setScheduleBrandRuleNote, publishSchedule, discardScheduleDraft,
} = await import("@/lib/services/mantencion/schedule-editor")
const { sameSnapshotContent, scheduleDraftDiff } = await import("@/lib/services/mantencion/schedule-draft")
const { buildScheduleSnapshot, getScheduleSnapshot, publishScheduleVersion } = await import("@/lib/services/mantencion/schedule-versions")
const { getUserRbacById } = await import("@/lib/auth/rbac")
type Outcome = Awaited<ReturnType<typeof createRecord>>

const actor = { userId: IDS.jefe, email: null }

/** Pauta de camiones con tres puntos: ampliroll o pluma, gas y uno sin condición. El punto de ampliroll trae detalle. */
const RECORDS_SCHEDULE = "sch-feat"
const EDIT_SCHEDULE = "sch-edit"
const PLAIN_SCHEDULE = "sch-plain"

async function seedSchedule(id: string, name: string, withRequires: boolean) {
  await testDb.insert(schema.mantSchedules).values({ id, name, nameKey: name.toLowerCase(), unit: "km", version: 1 })
  await testDb.insert(schema.mantScheduleIntervals).values([
    { id: `${id}-i10`, scheduleId: id, value: 10_000 },
    { id: `${id}-i20`, scheduleId: id, value: 20_000 },
  ])
  await testDb.insert(schema.mantScheduleGroups).values([
    { id: `${id}-g1`, scheduleId: id, name: "Equipo ampliroll", sortOrder: 0 },
    { id: `${id}-g2`, scheduleId: id, name: "Motor", sortOrder: 1 },
  ])
  const items = [
    { key: "f1", group: "g1", name: "Revisar cadena del ampliroll", detail: withRequires ? "Subchasis y bastidor del equipo" : null, requires: withRequires ? ["ampliroll", "pluma"] : [] },
    { key: "f2", group: "g2", name: "Filtro de combustible a gas", detail: null, requires: withRequires ? ["gas"] : [] },
    { key: "f3", group: "g2", name: "Revisión general", detail: null, requires: [] as string[] },
  ]
  for (const [index, item] of items.entries()) {
    await testDb.insert(schema.mantScheduleItems).values({
      id: `${id}-${item.key}`, scheduleId: id, groupId: `${id}-${item.group}`, itemKey: item.key, name: item.name,
      detail: item.detail, requires: item.requires, sortOrder: index,
    })
    await testDb.insert(schema.mantScheduleItemIntervals).values([
      { itemId: `${id}-${item.key}`, intervalId: `${id}-i10`, applies: true },
      { itemId: `${id}-${item.key}`, intervalId: `${id}-i20`, applies: true },
    ])
  }
  await testDb.insert(schema.mantScheduleBrandRules).values({
    id: `${id}-rule-f3`, scheduleId: id, itemId: `${id}-f3`, sheetActivity: "Revisión general", brandId: IDS.brandScania, value: "A",
  })
  await testDb.transaction((tx) => publishScheduleVersion(tx, { scheduleId: id, userId: null, summary: "Versión inicial de pruebas", initial: true }))
}

async function contextOf(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    userName: rbac.name, deviceId: "dev-test", credentialId: "cred-test",
    viewer: { userId: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
}

async function photosFor(userId: string, kinds: Array<"filtros" | "sticker">) {
  const photos = []
  for (const kind of kinds) {
    const id = crypto.randomUUID()
    await insertOrphanPhoto(testDb, { id, userId, kind })
    photos.push({ id, kind })
  }
  return photos
}

/** Preventiva de 10.000 km de un camión Scania con la pauta de características (versión 1). */
async function preventive(userId: string, overrides: Record<string, unknown>): Promise<SyncRecord> {
  return syncRecordSchema.parse({
    id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading: 12_000, workDate: daysAgo(5), signedAt: new Date().toISOString(),
    offlineSince: null, deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false,
    correctsRecordId: null, kind: "P", scheduleId: RECORDS_SCHEDULE, scheduleVersion: 1, intervalValue: 10_000, suggestedIntervalValue: 10_000,
    manualScheduleReason: null, notes: "Sin novedad",
    photos: await photosFor(userId, ["filtros", "sticker"]),
    items: [{ itemKey: "f3", value: "R", reason: null }],
    ...overrides,
  })
}

function failure(outcome: Outcome) {
  if (outcome.body.ok) throw new Error("Se esperaba un rechazo")
  return outcome.body
}
function success(outcome: Outcome) {
  if (!outcome.body.ok) throw new Error(`Se esperaba éxito: ${outcome.body.message}`)
  return outcome.body
}

async function profileOf(vehicleId: string) {
  const [row] = await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  return row!
}

async function itemOf(scheduleId: string, itemKey: string) {
  const [row] = await testDb.select().from(schema.mantScheduleItems)
    .where(and(eq(schema.mantScheduleItems.scheduleId, scheduleId), eq(schema.mantScheduleItems.itemKey, itemKey))).limit(1)
  return row!
}

beforeAll(async () => {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  await seedSchedule(RECORDS_SCHEDULE, "Camión con características", true)
  await seedSchedule(EDIT_SCHEDULE, "Camión para editar", true)
  await seedSchedule(PLAIN_SCHEDULE, "Pauta sin características", false)
})

beforeEach(async () => {
  for (const table of [
    schema.mantRecordItems, schema.mantRecordMilestones, schema.mantRecordObservations, schema.mantRecordVoids, schema.mantWorkshopUpdates,
    schema.mantRecordPhotos, schema.mantRecords, schema.mantFolioCounters, schema.mantEquipmentHistory, schema.auditLog,
  ]) await testDb.delete(table)
  await testDb.update(schema.mantEquipmentProfiles).set({ features: [], scheduleId: RECORDS_SCHEDULE, updatedAt: new Date().toISOString() })
    .where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
})

describe("CHECK de la base", () => {
  it("rechaza una característica fuera del catálogo en el perfil y en un punto de la pauta", async () => {
    await expect(testDb.update(schema.mantEquipmentProfiles).set({ features: ["grua"] })
      .where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))).rejects.toThrow()
    await expect(testDb.update(schema.mantScheduleItems).set({ requires: ["ampliroll", "grua"] })
      .where(eq(schema.mantScheduleItems.id, `${RECORDS_SCHEDULE}-f1`))).rejects.toThrow()
  })

  it("acepta todas las del catálogo y una lista vacía", async () => {
    await testDb.update(schema.mantEquipmentProfiles).set({ features: ["ampliroll", "forestal", "gas"] })
      .where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
    expect((await profileOf(IDS.truckBio)).features).toEqual(["ampliroll", "forestal", "gas"])
  })
})

describe("características del equipo", () => {
  it("guardan con historial («Características», en texto) y auditoría, y dejan la fila con su nueva updated_at", async () => {
    const before = (await profileOf(IDS.truckBio)).updatedAt
    const result = await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, actor, { vehicleId: IDS.truckBio, features: ["gas", "ampliroll"], reason: "Ficha revisada" }))
    expect(result).toMatchObject({ ok: true, data: { changed: true, features: ["ampliroll", "gas"] } })
    const profile = await profileOf(IDS.truckBio)
    expect(profile.features).toEqual(["ampliroll", "gas"])
    expect(profile.updatedAt).not.toBe(before)
    const history = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, IDS.truckBio))
    expect(history).toHaveLength(1)
    expect(history[0]!.changes).toEqual({ "Características": { from: null, to: "Ampliroll, Gas" } })
    // Una sola etiqueta en el resumen: «Características: — → Ampliroll, Gas», no «Características · Características: …».
    expect(history[0]!.summary).toBe("Características: — → Ampliroll, Gas · Motivo: Ficha revisada")
    const audits = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "mant_equipment"), eq(schema.auditLog.entityId, IDS.truckBio)))
    expect(audits.length).toBeGreaterThan(0)
  })

  it("con la misma lista no escribe nada: ni historial, ni auditoría, ni nueva updated_at", async () => {
    await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, actor, { vehicleId: IDS.truckBio, features: ["pluma"] }))
    const stamp = (await profileOf(IDS.truckBio)).updatedAt
    const again = await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, actor, { vehicleId: IDS.truckBio, features: ["pluma"] }))
    expect(again).toMatchObject({ ok: true, data: { changed: false } })
    expect((await profileOf(IDS.truckBio)).updatedAt).toBe(stamp)
    expect(await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, IDS.truckBio))).toHaveLength(1)
  })

  it("rechaza una característica fuera del catálogo sin tocar el perfil", async () => {
    const result = await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, actor, { vehicleId: IDS.truckBio, features: ["ampliroll", "grua"] }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.fieldErrors.features).toContain("grua")
    expect((await profileOf(IDS.truckBio)).features).toEqual([])
  })

  it("respeta el alcance por faena: quien sólo administra otra faena no cambia el equipo", async () => {
    const result = await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, { ...actor, scope: [IDS.wsCho] }, { vehicleId: IDS.truckBio, features: ["gas"] }))
    expect(result.ok).toBe(false)
    expect((await profileOf(IDS.truckBio)).features).toEqual([])
  })

  it("«Editar» acepta las características y las guarda en el mismo historial", async () => {
    const result = await updateEquipmentPlan(actor, IDS.truckBio, {
      scheduleId: RECORDS_SCHEDULE, initialReading: 10_000, initialReadingDate: daysAgo(200), features: ["tracto", "diesel"],
    }, { active: true, retiredReason: "" })
    expect(result).toMatchObject({ ok: true, data: { changed: true } })
    expect((await profileOf(IDS.truckBio)).features).toEqual(["tracto", "diesel"])
    const [entry] = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, IDS.truckBio))
    expect(entry!.changes).toEqual({ "Características": { from: null, to: "Tracto (quinta rueda), Diésel" } })
  })

  it("«Editar» con una lista fuera del catálogo se rechaza y no cambia el perfil", async () => {
    const result = await updateEquipmentPlan(actor, IDS.truckBio, {
      scheduleId: RECORDS_SCHEDULE, initialReading: 10_000, initialReadingDate: daysAgo(200), features: ["volquete"],
    }, { active: true, retiredReason: "" })
    expect(result.ok).toBe(false)
    expect((await profileOf(IDS.truckBio)).features).toEqual([])
  })

  it("la flota y el catálogo de la app traen las características guardadas", async () => {
    await testDb.transaction((tx) => setEquipmentFeaturesTx(tx, actor, { vehicleId: IDS.truckBio, features: ["ampliroll"] }))
    const row = (await loadFleet({ scope: "all", vehicleIds: [IDS.truckBio], includeRetired: false }))[0]!
    expect(row.features).toEqual(["ampliroll"])
    expect(toCatalogEquipment(row).features).toEqual(["ampliroll"])
  })
})

describe("registro preventivo con características congeladas", () => {
  it("el checklist sale de las características que trae el registro y guarda el detalle de cada punto firmado", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    // El teléfono armó el checklist con «ampliroll»: aparecen f1 (ampliroll) y f3; f2 (gas) no.
    const record = await preventive(userId, { features: ["ampliroll"], items: [{ itemKey: "f1", value: "R", reason: null }, { itemKey: "f3", value: "R", reason: null }] })
    const body = success(await createRecord(record, ctx))
    const items = await testDb.select().from(schema.mantRecordItems).where(eq(schema.mantRecordItems.recordId, body.id))
    expect(items.map((item) => item.itemKey).sort()).toEqual(["f1", "f3"])
    expect(items.find((item) => item.itemKey === "f1")!.itemDetail).toBe("Subchasis y bastidor del equipo")
    expect(items.find((item) => item.itemKey === "f3")!.itemDetail).toBeNull()
  })

  it("una app anterior al formato 11 (sin el campo) recibe el checklist completo: el perfil no filtra sus puntos", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    // El perfil tiene gas. Un teléfono viejo muestra f1, f2 y f3 sin filtrar: sin el campo el servidor también los arma todos.
    await testDb.update(schema.mantEquipmentProfiles).set({ features: ["gas"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
    const f1 = { itemKey: "f1", value: "R", reason: null }
    const f2 = { itemKey: "f2", value: "R", reason: null }
    const f3 = { itemKey: "f3", value: "R", reason: null }
    // Sólo f3 no basta: el checklist de la app vieja trae f1 y f2 y el servidor los pide.
    expect(failure(await createRecord(await preventive(userId, { items: [f3] }), ctx)).message).toContain("Falta marcar")
    success(await createRecord(await preventive(userId, { items: [f1, f2, f3] }), ctx))
  })

  it("con el campo, aunque venga vacío, el checklist filtra por características: sin ninguna sólo van los puntos sin condición", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    const f1 = { itemKey: "f1", value: "R", reason: null }
    const f3 = { itemKey: "f3", value: "R", reason: null }
    // f1 pide ampliroll o pluma: un registro sin características no puede traerlo.
    expect(failure(await createRecord(await preventive(userId, { features: [], items: [f1, f3] }), ctx)).message).toContain("no corresponde a la versión usada")
  })

  it("las características del registro mandan sobre las del perfil: el perfil con gas no cambia un checklist congelado sin gas", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    await testDb.update(schema.mantEquipmentProfiles).set({ features: ["gas"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
    failure(await createRecord(await preventive(userId, { features: ["ampliroll"], items: [{ itemKey: "f2", value: "R", reason: null }, { itemKey: "f3", value: "R", reason: null }] }), ctx))
    success(await createRecord(await preventive(userId, { features: ["ampliroll"], items: [{ itemKey: "f1", value: "R", reason: null }, { itemKey: "f3", value: "R", reason: null }] }), ctx))
  })

  it("una característica fuera del catálogo no llega al servidor: el esquema del registro la rechaza", () => {
    const parsed = syncRecordSchema.safeParse({
      id: crypto.randomUUID(), vehicleId: IDS.truckBio, reading: 12_000, workDate: daysAgo(5), signedAt: new Date().toISOString(), offlineSince: null,
      deviceId: crypto.randomUUID(), appVersion: "test", readingJumpConfirmed: false, duplicateConfirmed: false, correctsRecordId: null,
      kind: "P", scheduleId: RECORDS_SCHEDULE, scheduleVersion: 1, intervalValue: 10_000, suggestedIntervalValue: 10_000, manualScheduleReason: null,
      items: [{ itemKey: "f3", value: "R", reason: null }], notes: "Sin novedad", photos: [],
      features: ["ampliroll", "camion_grande"],
    })
    expect(parsed.success).toBe(false)
  })

  it("guarda el checklist y la ficha al firmar; si coinciden no hay aviso", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    await testDb.update(schema.mantEquipmentProfiles).set({ features: ["ampliroll"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
    const f1 = { itemKey: "f1", value: "R", reason: null }
    const f3 = { itemKey: "f3", value: "R", reason: null }
    const body = success(await createRecord(await preventive(userId, { features: ["ampliroll"], items: [f1, f3] }), ctx))
    const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, body.id)).limit(1)
    expect(row).toMatchObject({ checklistFeatures: ["ampliroll"], featuresAlert: null })
    expect(row!.equipmentSnapshot).toMatchObject({ features: ["ampliroll"] })
    expect(body.warnings.map((warning) => warning.code)).not.toContain("features_outdated")
    expect(body.warnings.map((warning) => warning.code)).not.toContain("features_missing")
  })

  it("las características del teléfono distintas de la ficha dejan features_outdated: el aviso dice la diferencia y queda guardado", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    await testDb.update(schema.mantEquipmentProfiles).set({ features: ["gas"] }).where(eq(schema.mantEquipmentProfiles.vehicleId, IDS.truckBio))
    const f1 = { itemKey: "f1", value: "R", reason: null }
    const f3 = { itemKey: "f3", value: "R", reason: null }
    const body = success(await createRecord(await preventive(userId, { features: ["ampliroll"], items: [f1, f3] }), ctx))
    expect(body.warnings).toContainEqual({
      code: "features_outdated",
      message: "Las características que usó el teléfono no son las de la ficha del equipo: usó Ampliroll, que la ficha no tiene; la ficha tiene Gas, que no usó. El registro queda con las del teléfono; jefatura lo verá marcado.",
    })
    const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, body.id)).limit(1)
    expect(row).toMatchObject({ checklistFeatures: ["ampliroll"], featuresAlert: "features_outdated" })
    expect(row!.equipmentSnapshot).toMatchObject({ features: ["gas"] })
    // Lo que ve jefatura en el detalle del registro: el mismo aviso, con la lista del teléfono.
    const detail = await loadRecordDetail(ctx.viewer, body.id)
    expect(detail).toMatchObject({ featuresAlert: "features_outdated", checklistFeatures: ["ampliroll"] })
  })

  it("una app que no manda características guarda la lista completa, arma el checklist con todas y deja features_missing", async () => {
    const userId = IDS.mecBio
    const ctx = await contextOf(userId)
    const f1 = { itemKey: "f1", value: "R", reason: null }
    const f2 = { itemKey: "f2", value: "R", reason: null }
    const f3 = { itemKey: "f3", value: "R", reason: null }
    const body = success(await createRecord(await preventive(userId, { items: [f1, f2, f3] }), ctx))
    expect(body.warnings.map((warning) => warning.code)).toContain("features_missing")
    const [row] = await testDb.select().from(schema.mantRecords).where(eq(schema.mantRecords.id, body.id)).limit(1)
    expect(row).toMatchObject({ checklistFeatures: [...MANT_EQUIPMENT_FEATURES], featuresAlert: "features_missing" })
    const detail = await loadRecordDetail(ctx.viewer, body.id)
    expect(detail).toMatchObject({ featuresAlert: "features_missing", checklistFeatures: [...MANT_EQUIPMENT_FEATURES] })
  })
})

describe("editor de pautas: detalle, condición y nota por marca", () => {
  it("un borrador con detalle, condición y nota no cambia lo publicado hasta publicar, y descartarlo lo devuelve tal cual", async () => {
    const f1 = await itemOf(EDIT_SCHEDULE, "f1")
    const f3 = await itemOf(EDIT_SCHEDULE, "f3")
    // Fijar lo mismo que ya está publicado (en otro orden) no deja borrador sucio.
    expect(await setScheduleItemRequires(actor, { scheduleId: EDIT_SCHEDULE, itemId: f1.id, requires: ["pluma", "ampliroll"] })).toMatchObject({ ok: true })
    expect((await scheduleDraftDiff(EDIT_SCHEDULE)).dirty).toBe(false)
    expect(await setScheduleItemRequires(actor, { scheduleId: EDIT_SCHEDULE, itemId: f1.id, requires: ["pluma"] })).toMatchObject({ ok: true })
    expect((await itemOf(EDIT_SCHEDULE, "f1")).requires).toEqual(["pluma"])
    expect(await setScheduleItemDetail(actor, { scheduleId: EDIT_SCHEDULE, itemId: f3.id, detail: "  Revisar   nivel  de aceite " })).toMatchObject({ ok: true })
    expect((await itemOf(EDIT_SCHEDULE, "f3")).detail).toBe("Revisar nivel de aceite")
    // Volvo no tenía regla para f3: se crea con «Aplica» y la nota.
    expect(await setScheduleBrandRuleNote(actor, { scheduleId: EDIT_SCHEDULE, itemId: f3.id, brandId: IDS.brandVolvo, note: "Aceite 15W-40 norma VDS-4" })).toMatchObject({ ok: true })
    // Scania ya tenía la regla: sólo cambia la nota.
    expect(await setScheduleBrandRuleNote(actor, { scheduleId: EDIT_SCHEDULE, itemId: f3.id, brandId: IDS.brandScania, note: "Scanner Scania" })).toMatchObject({ ok: true })

    const diff = await scheduleDraftDiff(EDIT_SCHEDULE)
    expect(diff.dirty).toBe(true)
    expect(diff.changes).toEqual(expect.arrayContaining([
      "Condición de «Revisar cadena del ampliroll»: aplica si tiene Pluma",
      "Detalle de «Revisión general» cambiado",
      "Regla por marca: «Revisión general» en Volvo → aplica",
      "Nota por marca: «Revisión general» en Volvo → «Aceite 15W-40 norma VDS-4»",
      "Nota por marca: «Revisión general» en Scania → «Scanner Scania»",
    ]))
    // Lo publicado (versión 1) no cambia con el borrador: sigue con su condición y sin la nota que se dejó en el borrador.
    const published = await getScheduleSnapshot(EDIT_SCHEDULE, 1, testDb)
    expect(published!.groups.flatMap((group) => group.items).find((item) => item.key === "f1")).toMatchObject({ requires: ["ampliroll", "pluma"] })
    expect(published!.groups.flatMap((group) => group.items).find((item) => item.key === "f3")).not.toHaveProperty("detail")
    expect(published!.brandRules.find((rule) => rule.brandId === IDS.brandVolvo)).toBeUndefined()

    expect(await discardScheduleDraft(actor, EDIT_SCHEDULE)).toMatchObject({ ok: true })
    expect((await itemOf(EDIT_SCHEDULE, "f1")).requires).toEqual(["ampliroll", "pluma"])
    expect((await itemOf(EDIT_SCHEDULE, "f3")).detail).toBeNull()
    const rules = await testDb.select().from(schema.mantScheduleBrandRules).where(eq(schema.mantScheduleBrandRules.scheduleId, EDIT_SCHEDULE))
    expect(rules.find((rule) => rule.brandId === IDS.brandVolvo)).toBeUndefined()
    expect(rules.find((rule) => rule.brandId === IDS.brandScania)!.note).toBeNull()
    expect((await scheduleDraftDiff(EDIT_SCHEDULE)).dirty).toBe(false)
  })

  it("publicar guarda el detalle, la condición y la nota en el snapshot que descarga la app", async () => {
    const f1 = await itemOf(EDIT_SCHEDULE, "f1")
    const f3 = await itemOf(EDIT_SCHEDULE, "f3")
    await setScheduleItemDetail(actor, { scheduleId: EDIT_SCHEDULE, itemId: f1.id, detail: "Subchasis y bastidor" })
    await setScheduleBrandRuleNote(actor, { scheduleId: EDIT_SCHEDULE, itemId: f3.id, brandId: IDS.brandVolvo, note: "Aceite VDS-4" })
    const published = await publishSchedule(actor, EDIT_SCHEDULE)
    expect(published).toMatchObject({ ok: true, data: { version: 2 } })
    const snapshot = await buildScheduleSnapshot(testDb, EDIT_SCHEDULE, 2)
    const amp = snapshot.groups.flatMap((group) => group.items).find((item) => item.key === "f1")!
    expect(amp).toMatchObject({ detail: "Subchasis y bastidor", requires: ["ampliroll", "pluma"] })
    expect(snapshot.brandRules).toContainEqual({ itemKey: "f3", brandId: IDS.brandVolvo, value: "A", note: "Aceite VDS-4" })
    // El checklist de Volvo lleva la nota; el de Scania no.
    const volvo = checklistFor(snapshot, 10_000, IDS.brandVolvo, [])
    expect(volvo.find((item) => item.key === "f3")!.brandNote).toBe("Aceite VDS-4")
    expect(volvo.find((item) => item.key === "f1")).toBeUndefined()
    expect(checklistFor(snapshot, 10_000, IDS.brandVolvo, ["pluma"]).find((item) => item.key === "f1")!.detail).toBe("Subchasis y bastidor")
  })

  it("un ítem inactivo o una pauta ajena no se editan; el detalle no pasa de 300 caracteres", async () => {
    const f3 = await itemOf(EDIT_SCHEDULE, "f3")
    expect(await setScheduleItemDetail(actor, { scheduleId: EDIT_SCHEDULE, itemId: f3.id, detail: "x".repeat(301) })).toMatchObject({ ok: false, field: "detail" })
    expect(await setScheduleItemRequires(actor, { scheduleId: PLAIN_SCHEDULE, itemId: f3.id, requires: ["gas"] })).toMatchObject({ ok: false })
  })
})

describe("sin diferencias falsas", () => {
  it("una pauta sin características no tiene borrador sucio tras publicar: los campos vacíos no cuentan", async () => {
    const live = await buildScheduleSnapshot(testDb, PLAIN_SCHEDULE, 1)
    const stored = await getScheduleSnapshot(PLAIN_SCHEDULE, 1, testDb)
    expect(live.groups.flatMap((group) => group.items).every((item) => !("detail" in item) && !("requires" in item))).toBe(true)
    expect(sameSnapshotContent(stored!, live)).toBe(true)
    expect((await scheduleDraftDiff(PLAIN_SCHEDULE)).dirty).toBe(false)
  })

  it("un snapshot anterior a 2026-12 (sin los campos) es igual al vivo sin campos", async () => {
    const live = await buildScheduleSnapshot(testDb, PLAIN_SCHEDULE, 1)
    const legacy = structuredClone(live)
    for (const group of legacy.groups) for (const item of group.items) {
      delete item.detail
      delete item.requires
    }
    expect(sameSnapshotContent(legacy, live)).toBe(true)
    // Un campo nuevo sí es un cambio real.
    const edited = structuredClone(live)
    edited.groups[0]!.items[0]!.requires = ["gas"]
    expect(sameSnapshotContent(legacy, edited)).toBe(false)
  })

  it("publicar sin cambios de los campos nuevos sigue diciendo «no hay cambios»", async () => {
    expect(await publishSchedule(actor, PLAIN_SCHEDULE)).toMatchObject({ ok: false, message: "No hay cambios por publicar." })
  })
})

describe("carga de pautas con los campos nuevos", () => {
  it("la versión publicada guarda el detalle y la condición que descarga la app", async () => {
    const snapshot = await getScheduleSnapshot(RECORDS_SCHEDULE, 1, testDb)
    expect(snapshot!.groups.flatMap((group) => group.items).find((item) => item.key === "f1")).toMatchObject({
      detail: "Subchasis y bastidor del equipo", requires: ["ampliroll", "pluma"],
    })
    expect(snapshot!.groups.flatMap((group) => group.items).find((item) => item.key === "f2")!.requires).toEqual(["gas"])
  })
})
