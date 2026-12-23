import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import path from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

/*
 * Asignación de equipos a pautas contra Postgres de verdad (fase 4, Ola 2, P2f):
 * - UI-PAU-9: el diálogo guarda sólo lo que cambió respecto de la lista que abrió. Un equipo que otra persona
 *   asignó después no se suelta; un equipo que se marca y que ya cambió de pauta rechaza la operación entera.
 * - UI-PAU-8: el aviso «equipos sin pauta» cuenta lo mismo que la lista a la que enlaza, con el mismo alcance.
 * - UI-PAU-4: eliminar una pauta suelta a todos sus equipos (también bajas y de otras faenas), y el diálogo cuenta eso.
 * Cada bloque depende del estado que dejó el anterior: el orden importa.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))

const { createSchedule, deleteSchedule, countActiveEquipmentWithoutSchedule, loadScheduleEditor } = await import("@/lib/services/mantencion/schedules")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { assignEquipment, assignEquipmentChanges, listAssignCandidates } = await import("@/lib/services/mantencion/schedule-assign")
const { scheduleChangeSummary } = await import("@/lib/services/mantencion/equipment")

const jefe = { userId: "u-jefe-asig", email: null }
const otra = { userId: "u-otra-persona-asig", email: null }
const encargado = { userId: "u-encargado-asig", email: null, scope: ["ws-arauco"] as string[] }
const WS = { arauco: "ws-arauco", teno: "ws-teno" } as const
const BRAND = "b-asig-scania"

let P1 = ""
let P2 = ""

async function audits(entityId: string) {
  const rows = await testDb.select().from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "mant_schedule_assignment"), eq(schema.auditLog.entityId, entityId)))
  return rows.map((row) => ({
    ...row,
    newState: typeof row.newState === "string" ? JSON.parse(row.newState) : row.newState,
  }))
}

async function scheduleOf(vehicleId: string): Promise<string | null> {
  const [row] = await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId))
  return row?.scheduleId ?? null
}

/** Falla la prueba si el servicio rechazó la operación, y devuelve el resultado ya estrechado a la rama de éxito. */
function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(`Se esperaba éxito: ${(result as { message?: string }).message}`)
  return result as Extract<T, { ok: true }>
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  const now = new Date().toISOString()
  await testDb.insert(schema.users).values([
    { id: jefe.userId, name: "Jefatura asignación", email: "jefe.asig@example.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now },
    { id: otra.userId, name: "Otra persona asignación", email: "otra.asig@example.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now },
    { id: encargado.userId, name: "Encargado asignación", email: "encargado.asig@example.test", hashedPassword: "hash", isActive: true, createdAt: now, updatedAt: now },
  ])
  await testDb.insert(schema.worksites).values([
    { id: WS.arauco, name: "Arauco (asig)", code: "FN-AAS", isActive: true },
    { id: WS.teno, name: "Teno (asig)", code: "FN-TAS", isActive: true },
  ])
  await testDb.insert(schema.fuelEquipmentTypes).values([
    { id: "t-asig-camion", slug: "as-camion", name: "Camión", category: "truck", defaultMeterType: "odometer", defaultPerformanceUnit: "km_per_liter" },
    { id: "t-asig-excava", slug: "as-excava", name: "Excavadora", category: "heavy", defaultMeterType: "hour_meter", defaultPerformanceUnit: "liters_per_hour" },
    { id: "t-asig-sin", slug: "as-sin", name: "Sin medidor", category: "other", defaultMeterType: "none", defaultPerformanceUnit: "km_per_liter" },
  ])
  await testDb.insert(schema.mantBrands).values({ id: BRAND, name: "Scania (asig)", nameKey: "scania asig" })
  const vehicle = (id: string, code: string, slug: string, typeId: string, worksiteId: string, isActive = true) => ({
    id, code, plate: `AS-${code}`, type: slug, equipmentTypeId: typeId, worksiteId, isActive,
  })
  await testDb.insert(schema.fuelVehicles).values([
    vehicle("v-a", "KA-A", "as-camion", "t-asig-camion", WS.arauco),
    vehicle("v-b", "KA-B", "as-camion", "t-asig-camion", WS.arauco),
    vehicle("v-c", "KA-C", "as-camion", "t-asig-camion", WS.arauco),
    vehicle("v-d", "KA-D", "as-camion", "t-asig-camion", WS.teno),
    vehicle("v-e", "KA-E", "as-camion", "t-asig-camion", WS.arauco, false),
    vehicle("v-f", "KA-F", "as-excava", "t-asig-excava", WS.teno),
    vehicle("v-g", "KA-G", "as-sin", "t-asig-sin", WS.arauco),
    vehicle("v-h", "KA-H", "as-camion", "t-asig-camion", WS.arauco),
  ])
  // El equipo `v-g` no tiene unidad (tipo sin medidor y perfil sin unidad): no aparece en la flota ni en el aviso.
  await testDb.insert(schema.mantEquipmentProfiles).values(
    ["v-a", "v-b", "v-c", "v-d", "v-e", "v-f", "v-g", "v-h"].map((vehicleId) => ({ vehicleId, brandId: BRAND })),
  )
  P1 = ok(await createSchedule(jefe, { name: "Camiones asig", unit: "km", intervals: [10000, 20000], copyFromId: null })).data.id
  P2 = ok(await createSchedule(jefe, { name: "Camiones asig 2", unit: "km", intervals: [10000], copyFromId: null })).data.id
})

/** Equipos «sin pauta» según la lista de Equipos: `loadFleet` con `!retired && scheduleId === null`. */
async function fleetWithoutSchedule(scope: string[] | "all"): Promise<string[]> {
  const fleet = await loadFleet({ scope, includeRetired: true, readingsPerEquipment: 1 })
  return fleet.filter((row) => !row.retired && row.scheduleId === null).map((row) => row.vehicleId).sort()
}

describe("UI-PAU-8: el aviso y la lista cuentan lo mismo", () => {
  it("con todas las faenas, sin ninguna pauta, cuenta los activos con unidad y sin pauta (no los bajas ni los sin medidor)", async () => {
    const list = await fleetWithoutSchedule("all")
    expect(list).toEqual(["v-a", "v-b", "v-c", "v-d", "v-f", "v-h"])
    expect(await countActiveEquipmentWithoutSchedule("all")).toBe(list.length)
  })

  it("con el alcance de una faena cuenta sólo esa faena, igual que la lista", async () => {
    for (const scope of [["ws-arauco"], ["ws-teno"], []] as string[][]) {
      const list = await fleetWithoutSchedule(scope)
      expect(await countActiveEquipmentWithoutSchedule(scope), `alcance ${JSON.stringify(scope)}`).toBe(list.length)
    }
    expect(await countActiveEquipmentWithoutSchedule(["ws-arauco"])).toBe(4)
    expect(await countActiveEquipmentWithoutSchedule(["ws-teno"])).toBe(2)
    expect(await countActiveEquipmentWithoutSchedule([])).toBe(0)
  })
})

describe("UI-PAU-9: el diálogo guarda sólo lo que cambió respecto de la lista que abrió", () => {
  it("una selección vieja no suelta a un equipo que otra persona asignó después", async () => {
    ok(await assignEquipment(jefe, { scheduleId: P1, vehicleIds: ["v-a"] }))
    // La lista se abre con v-a en P1 y sin v-b.
    const opened = (await listAssignCandidates(P1, "all"))!.candidates
    expect(opened.find((item) => item.vehicleId === "v-b")!.scheduleId).toBeNull()
    // Otra persona asigna v-b mientras la lista está abierta.
    ok(await assignEquipment(otra, { scheduleId: P1, vehicleIds: ["v-a", "v-b"] }))
    // Quien tenía la lista vieja marca v-c: sólo se envía lo que cambió.
    const result = ok(await assignEquipmentChanges(jefe, { scheduleId: P1, added: [{ vehicleId: "v-c", fromScheduleId: null }], removed: [] }))
    expect(result.data).toEqual({ added: 1, moved: 0, removed: 0 })
    expect(await scheduleOf("v-a")).toBe(P1)
    expect(await scheduleOf("v-b")).toBe(P1)
    expect(await scheduleOf("v-c")).toBe(P1)
  })

  it("desmarcar un equipo que ya cambió de pauta se omite: no se le quita a la pauta en la que quedó", async () => {
    ok(await assignEquipment(otra, { scheduleId: P2, vehicleIds: ["v-c"] }))
    expect(await scheduleOf("v-c")).toBe(P2)
    const result = ok(await assignEquipmentChanges(jefe, { scheduleId: P1, added: [], removed: ["v-c"] }))
    expect(result.data).toEqual({ added: 0, moved: 0, removed: 0 })
    expect(result.message).toBe("Sin cambios en la asignación.")
    expect(await scheduleOf("v-c")).toBe(P2)
  })

  it("un equipo que se marca y que otra persona movió a otra pauta rechaza la operación entera, sin escribir nada", async () => {
    ok(await assignEquipment(otra, { scheduleId: P2, vehicleIds: ["v-c", "v-d"] }))
    const before = (await audits(P1)).length
    // v-h sigue libre y se podría asignar; v-d cambió de pauta: nada se aplica.
    const result = await assignEquipmentChanges(jefe, {
      scheduleId: P1,
      added: [{ vehicleId: "v-h", fromScheduleId: null }, { vehicleId: "v-d", fromScheduleId: null }],
      removed: [],
    })
    expect(result.ok).toBe(false)
    expect(!result.ok && result.message).toContain("KA-D")
    expect(!result.ok && result.message).toContain("cambió de pauta")
    expect(await scheduleOf("v-h")).toBeNull()
    expect(await scheduleOf("v-d")).toBe(P2)
    expect((await audits(P1)).length).toBe(before)
  })

  it("marcar un equipo que ya tiene esta pauta no cambia nada, aunque la lista vieja lo mostrara libre", async () => {
    ok(await assignEquipment(otra, { scheduleId: P1, vehicleIds: ["v-a", "v-b", "v-h"] }))
    const result = ok(await assignEquipmentChanges(jefe, { scheduleId: P1, added: [{ vehicleId: "v-h", fromScheduleId: null }], removed: [] }))
    expect(result.data).toEqual({ added: 0, moved: 0, removed: 0 })
    expect(await scheduleOf("v-h")).toBe(P1)
  })

  it("el alcance de quien guarda se aplica: un encargado no agrega ni quita equipos de otra faena", async () => {
    const otherWorksite = await assignEquipmentChanges(encargado, { scheduleId: P2, added: [{ vehicleId: "v-d", fromScheduleId: P2 }], removed: [] })
    expect(otherWorksite).toMatchObject({ ok: false })
    expect(!otherWorksite.ok && otherWorksite.message).toContain("otra faena")
    expect(await scheduleOf("v-d")).toBe(P2)
    // Un equipo que no puede recibir la pauta (sin medidor) rechaza la selección.
    const noMeter = await assignEquipmentChanges(encargado, { scheduleId: P1, added: [{ vehicleId: "v-g", fromScheduleId: null }], removed: [] })
    expect(noMeter).toMatchObject({ ok: false })
    expect(await scheduleOf("v-g")).toBeNull()
    // Quitar un equipo de su faena sí se aplica.
    const removed = ok(await assignEquipmentChanges(encargado, { scheduleId: P1, added: [], removed: ["v-a"] }))
    expect(removed.data).toEqual({ added: 0, moved: 0, removed: 1 })
    expect(await scheduleOf("v-a")).toBeNull()
  })

  it("cada cambio aplicado deja su auditoría con los códigos; un rechazo no deja ninguna", async () => {
    const trail = await audits(P1)
    const states = trail.map((row) => row.newState as { assigned?: string[]; released?: string[] } | null)
    const assigned = states.flatMap((state) => state?.assigned ?? [])
    const released = states.flatMap((state) => state?.released ?? [])
    expect(assigned).toContain("KA-C")
    expect(released).toContain("KA-A")
    expect(trail.every((row) => row.userId === jefe.userId || row.userId === encargado.userId || row.userId === otra.userId)).toBe(true)
  })

  it("un agregado cuyo origen es la pauta actual se mueve a esta: moved 1, historial schedule_change y auditoría", async () => {
    // Pone a v-h en P2 conservando a los que ya están ahí: la asignación completa suelta a los que no se listan.
    const inP2 = (await listAssignCandidates(P2, "all"))!.candidates.filter((item) => item.scheduleId === P2).map((item) => item.vehicleId)
    ok(await assignEquipment(otra, { scheduleId: P2, vehicleIds: [...new Set([...inP2, "v-h"])] }))
    expect(await scheduleOf("v-h")).toBe(P2)
    const auditsBefore = (await audits(P1)).length

    const result = ok(await assignEquipmentChanges(jefe, { scheduleId: P1, added: [{ vehicleId: "v-h", fromScheduleId: P2 }], removed: [] }))
    expect(result.data).toEqual({ added: 0, moved: 1, removed: 0 })
    expect(result.message).toBe("1 equipo cambió de pauta")
    expect(await scheduleOf("v-h")).toBe(P1)

    const history = await testDb.select().from(schema.mantEquipmentHistory)
      .where(and(eq(schema.mantEquipmentHistory.vehicleId, "v-h"), eq(schema.mantEquipmentHistory.action, "schedule_change")))
    expect(history.map((row) => row.summary)).toContain(scheduleChangeSummary("Camiones asig 2", "Camiones asig"))

    const trail = await audits(P1)
    expect(trail).toHaveLength(auditsBefore + 1)
    expect(trail).toContainEqual(expect.objectContaining({ newState: expect.objectContaining({ moved: 1, added: 0, removed: 0, assigned: ["KA-H"] }) }))
  })

  it("un equipo repetido en la misma lista cuenta una sola vez, al agregar y al quitar", async () => {
    const added = ok(await assignEquipmentChanges(jefe, {
      scheduleId: P1,
      added: [{ vehicleId: "v-a", fromScheduleId: null }, { vehicleId: "v-a", fromScheduleId: null }],
      removed: [],
    }))
    expect(added.data).toEqual({ added: 1, moved: 0, removed: 0 })
    expect(await scheduleOf("v-a")).toBe(P1)

    const removed = ok(await assignEquipmentChanges(jefe, { scheduleId: P1, added: [], removed: ["v-a", "v-a"] }))
    expect(removed.data).toEqual({ added: 0, moved: 0, removed: 1 })
    expect(await scheduleOf("v-a")).toBeNull()
  })
})

describe("UI-PAU-4: eliminar la pauta suelta a todos sus equipos, y el diálogo cuenta eso", () => {
  it("el total del editor cuenta sólo activos del alcance, y `assignedEquipment` cuenta todos los que la eliminación suelta", async () => {
    const P3 = ok(await createSchedule(jefe, { name: "Pauta para bajar asig", unit: "km", intervals: [10000], copyFromId: null })).data.id
    // Un equipo dado de baja y otro de la otra faena siguen usando la pauta: la eliminación los suelta igual.
    await testDb.update(schema.mantEquipmentProfiles).set({ scheduleId: P3 }).where(eq(schema.mantEquipmentProfiles.vehicleId, "v-e"))
    await testDb.update(schema.mantEquipmentProfiles).set({ scheduleId: P3 }).where(eq(schema.mantEquipmentProfiles.vehicleId, "v-d"))
    ok(await assignEquipment(jefe, { scheduleId: P3, vehicleIds: ["v-c", "v-d"] }))

    const scoped = (await loadScheduleEditor(P3, [WS.arauco]))!
    expect(scoped.equipment.total).toBe(1)
    expect(scoped.assignedEquipment).toBe(3)
    // El de la otra faena (activo) sí se cuenta aparte: publicar le cambia la pauta; la baja no.
    expect(scoped.equipmentElsewhere).toBe(1)
    const all = (await loadScheduleEditor(P3, "all"))!
    expect(all.equipment.total).toBe(2)
    expect(all.assignedEquipment).toBe(3)
    expect(all.equipmentElsewhere).toBe(0)

    const released = ok(await deleteSchedule(jefe, P3))
    expect(released.data.released).toBe(all.assignedEquipment)
    expect(await scheduleOf("v-e")).toBeNull()
    expect(await scheduleOf("v-d")).toBeNull()
    expect(await scheduleOf("v-c")).toBeNull()
  })

  it("tras la eliminación el aviso vuelve a contar los equipos que quedaron sin pauta, igual que la lista", async () => {
    const list = await fleetWithoutSchedule("all")
    expect(list).toContain("v-c")
    expect(list).toContain("v-d")
    expect(await countActiveEquipmentWithoutSchedule("all")).toBe(list.length)
  })
})
