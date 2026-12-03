import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq, isNull } from "drizzle-orm"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { nameKey } from "@/lib/mantencion/normalize"
import { checklistFor } from "@/lib/mantencion/schedule"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import type { MantUnit } from "@/lib/mantencion/types"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { PREVENTIVE_PAUTAS, seedPreventivePautas } from "@/lib/services/mantencion/pautas-preventivas/seed"
import { MATRIX_PAUTAS, PAUTA_NAMES } from "@/lib/services/mantencion/matrices-2026/specs"
import { publishScheduleVersion, buildScheduleSnapshot } from "@/lib/services/mantencion/schedule-versions"

/**
 * Carga de las matrices de mantención 2026-12 (`apply.ts`) contra Postgres real. Cada caso arranca con una base nueva y un fixture
 * que imita producción el 2026-12-02: las tres pautas viejas (sembradas con el seed de verdad), camiones km y h, KPL, maquinaria por
 * tipo, grúas horquilla, camionetas, preventivas declaradas de Biodiversa y las marcas del catálogo.
 */

const testGlobal = globalThis as typeof globalThis & { __db?: DB }
vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { applyMatrices, planMatricesApply, UNIT_DECISIONS } = await import("@/lib/services/mantencion/matrices-2026/apply")
const { formatMatricesInforme, pendientesDeDecision } = await import("@/lib/services/mantencion/matrices-2026/apply-report")
type Informe = Awaited<ReturnType<typeof applyMatrices>>

const ACTOR = { id: "u-jefe-matrices", email: "jefe@matrices.test" }
const BRANDS = ["Ford", "Freightliner", "Mercedes-Benz", "Volkswagen", "Volvo", "Scania", "MAN", "Sinotruk"]
const brandId = (name: string) => `b-${nameKey(name).replace(/\s+/g, "-")}`
/**
 * Tipos de la planilla, con su SLUG (el identificador estable que usa la carga). Las migraciones ya siembran la mayoría con su slug
 * (`camion`, `tracto`, `cargador`…); «Grúa horquilla» (`grua_horquilla`) lo crea el seed de Mantención, y el fixture lo crea igual.
 */
const TYPES = [
  { slug: "camion", name: "Camión", meter: "odometer", category: "truck" },
  { slug: "tracto", name: "Tractocamión", meter: "odometer", category: "truck" },
  { slug: "cargador", name: "Cargador", meter: "hour_meter", category: "heavy" },
  { slug: "minicargador", name: "Minicargador", meter: "hour_meter", category: "heavy" },
  { slug: "excavadora", name: "Excavadora", meter: "hour_meter", category: "heavy" },
  { slug: "bulldozer", name: "Bulldozer", meter: "hour_meter", category: "heavy" },
  { slug: "retroexcavadora", name: "Retroexcavadora", meter: "hour_meter", category: "heavy" },
  { slug: "tractor", name: "Tractor", meter: "hour_meter", category: "heavy" },
  { slug: "grua_horquilla", name: "Grúa horquilla", meter: "hour_meter", category: "heavy" },
  { slug: "camioneta", name: "Camioneta", meter: "odometer", category: "light" },
  // Sin matriz: el tipo «Camión 3/4» y la «Grúa» (slugs de la migración 0043 y 0359). Se informan, no se asignan.
  { slug: "camion_3_4", name: "Camión 3/4", meter: "odometer", category: "truck" },
  { slug: "grua", name: "Grúa", meter: "hour_meter", category: "heavy" },
] as const

type OldPauta = "camKm" | "camH" | "maq" | "propia"
interface Prior { date: string; reading: number; interval: number; milestone: number | null; evidence: string }
interface Eq {
  code: string
  type: (typeof TYPES)[number]["name"]
  unit: MantUnit
  sched?: OldPauta
  brand: string
  ws?: "bio" | "cho"
  active?: boolean
  reading?: { value: number; date: string }
  features?: MantEquipmentFeature[]
  prior?: Prior
}

const PRIOR = (milestone: number | null, interval: number, reading: number): Prior => ({
  date: "2026-02-01", reading, interval, milestone, evidence: `OT ${milestone ?? "sin-hito"}-${interval}`,
})

/** Flota del fixture. Códigos y tipos de la planilla; marcas de su catálogo. Ninguno de estos equipos tiene más de una pauta. */
const FLEET: Eq[] = [
  // Decisión de unidades (2026-12-02).
  { code: "KA-127", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", reading: { value: 246143, date: "2025-06-02" } },
  { code: "KA-128", type: "Camión", unit: "km", sched: "camKm", brand: "Scania" },
  { code: "KA-135", type: "Camión", unit: "km", sched: "camKm", brand: "Scania", reading: { value: 198661, date: "2025-05-20" } },
  { code: "KA-136", type: "Camión", unit: "km", sched: "camKm", brand: "Mercedes-Benz", reading: { value: 142211, date: "2025-05-20" } },
  // KA-127, KA-135 y KA-137 siguen en km (decisión del usuario): KA-137 trae preventiva declarada y su re-anclaje corre.
  { code: "KA-137", type: "Camión", unit: "km", sched: "camKm", brand: "MAN", prior: PRIOR(200000, 80000, 200100) },
  { code: "KPL-133", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo" },
  { code: "KPL-134", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo" },
  { code: "KCH-130", type: "Camión", unit: "h", sched: "camH", brand: "Freightliner", ws: "cho" },
  // KCH-132 con preventiva declarada: cambiar su unidad la borraría, así que la decisión queda a mano y se informa.
  { code: "KCH-132", type: "Camión", unit: "h", sched: "camH", brand: "Freightliner", ws: "cho", prior: PRIOR(600, 600, 610) },
  // KPL en km sin decisión: su pauta es la de camión pluma (horas), así que no se le asigna nada y el informe lo dice.
  { code: "KPL-140", type: "Camión", unit: "km", brand: "Volvo", ws: "bio" },
  // Camiones y tractos sin decisión de unidad: su pauta de la unidad que tienen.
  { code: "KA-200", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", ws: "cho" },
  { code: "KA-300", type: "Camión", unit: "h", sched: "camH", brand: "Scania" },
  { code: "KA-91", type: "Camión", unit: "km", sched: "camKm", brand: "Scania", features: ["diesel"] },
  { code: "KA-90", type: "Camión", unit: "km", sched: "camKm", brand: "Scania" },
  { code: "KA-59", type: "Camión", unit: "km", brand: "Scania" },
  { code: "KA-400", type: "Tractocamión", unit: "km", sched: "camKm", brand: "Volvo" },
  // Biodiversa: preventivas declaradas (cuatro con hito y una sin hito, como en prod).
  { code: "KA-140", type: "Camión", unit: "km", sched: "camKm", brand: "Scania", prior: PRIOR(400000, 40000, 400100) },
  { code: "KCH-134", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", prior: PRIOR(440000, 80000, 440100) },
  { code: "KCH-135", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", prior: PRIOR(360000, 120000, 360100) },
  { code: "KCH-136", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", prior: PRIOR(480000, 120000, 480100) },
  { code: "KCH-133", type: "Camión", unit: "km", sched: "camKm", brand: "Volvo", prior: PRIOR(null, 120000, 120100) },
  // Maquinaria por tipo.
  { code: "CR-50", type: "Cargador", unit: "h", sched: "maq", brand: "Volvo" },
  { code: "GR-09", type: "Excavadora", unit: "h", sched: "maq", brand: "Volvo" },
  { code: "EX-02", type: "Excavadora", unit: "h", sched: "propia", brand: "Volvo" },
  { code: "BD-01", type: "Bulldozer", unit: "h", sched: "maq", brand: "Volvo" },
  { code: "RX-01", type: "Retroexcavadora", unit: "h", brand: "Volvo" },
  { code: "MC-01", type: "Minicargador", unit: "h", sched: "maq", brand: "Volvo" },
  { code: "TR-01", type: "Tractor", unit: "h", brand: "Volvo" },
  { code: "H-1", type: "Grúa horquilla", unit: "h", brand: "Mercedes-Benz" },
  { code: "H-4", type: "Grúa horquilla", unit: "h", brand: "Mercedes-Benz" },
  // Fuera de matriz (decisión 4) y dado de baja.
  { code: "CA-35", type: "Camioneta", unit: "km", brand: "Volkswagen" },
  { code: "KA-999", type: "Camión", unit: "km", brand: "Scania", active: false },
]

interface FixtureOptions {
  /** Quita una marca del catálogo: la carga debe detenerse antes de escribir. */
  omitBrand?: string
  /** Hay una pauta viva con el nombre de camiones h y otro contenido: no se toca, y no recibe equipos. */
  distinctCamionesH?: boolean
  /** Una camioneta conserva la pauta vieja de camiones km: esa pauta no se retira. */
  camionetaEnCamionesKm?: boolean
  /** Equipos adicionales (p. ej. «Camión 3/4» o «Grúa», tipos sin matriz). */
  extra?: Eq[]
  /** Hay una pauta de jefatura viva, vacía, que las matrices no mencionan: se conserva y se informa. */
  pautaJefaturaVacia?: boolean
  /** El tipo «Camión» se renombra en el catálogo: la carga lo reconoce igual por su slug. */
  renombrarCamion?: boolean
  actorInactive?: boolean
}

/** Nombre de la pauta de jefatura vacía del fixture (no es de las matrices ni de las viejas). */
const PAUTA_JEFATURA = "Pauta de jefatura vacía"

/** Id de la pauta vieja según el seed de 2026-11: maquinaria, camiones km, camiones h. */
const OLD_NAME: Record<Exclude<OldPauta, "propia">, string> = { maq: PREVENTIVE_PAUTAS[0]!.name, camKm: PREVENTIVE_PAUTAS[1]!.name, camH: PREVENTIVE_PAUTAS[2]!.name }

async function seedFixture(db: DB, options: FixtureOptions = {}): Promise<void> {
  const now = new Date().toISOString()
  await db.insert(schema.users).values({
    id: ACTOR.id, name: "Jefe de mantención (prueba)", email: ACTOR.email, hashedPassword: "hash",
    isActive: !options.actorInactive, createdAt: now, updatedAt: now,
  })
  await db.insert(schema.mantBrands).values(BRANDS.filter((name) => name !== options.omitBrand).map((name) => ({ id: brandId(name), name, nameKey: nameKey(name) })))
  await db.insert(schema.worksites).values([
    { id: "ws-bio", name: "Biodiversa", code: "FN-BIO", isActive: true, createdAt: now, updatedAt: now },
    { id: "ws-cho", name: "Cholguán", code: "FN-CHO", isActive: true, createdAt: now, updatedAt: now },
  ])
  // Tipos: se buscan por SLUG, como la carga. Los que siembra la migración se usan tal cual; el resto se crea con su slug.
  const typeIdBySlug = new Map((await db.select({ id: schema.fuelEquipmentTypes.id, slug: schema.fuelEquipmentTypes.slug }).from(schema.fuelEquipmentTypes))
    .map((row) => [row.slug, row.id]))
  for (const type of TYPES) {
    if (typeIdBySlug.has(type.slug)) continue
    const id = `fet-test-${type.slug.replace(/_/g, "-")}`
    await db.insert(schema.fuelEquipmentTypes).values({ id, slug: type.slug, name: type.name, category: type.category, defaultMeterType: type.meter })
    typeIdBySlug.set(type.slug, id)
  }
  // El nombre visible del tipo cambia: la carga no lo usa para decidir.
  if (options.renombrarCamion) {
    await db.update(schema.fuelEquipmentTypes).set({ name: "Camión rígido" }).where(eq(schema.fuelEquipmentTypes.slug, "camion"))
  }
  const slugOf = (typeName: string) => TYPES.find((type) => type.name === typeName)!.slug

  // Pautas viejas: el seed real de 2026-11 (las tres que prod tiene vivas).
  await seedPreventivePautas(db)
  const liveIds = new Map((await db.select({ id: schema.mantSchedules.id, name: schema.mantSchedules.name }).from(schema.mantSchedules)).map((row) => [row.name, row.id]))
  const oldId = (key: OldPauta): string | null => {
    if (key === "propia") return "sch-propia"
    return liveIds.get(OLD_NAME[key]) ?? null
  }

  await db.insert(schema.mantSchedules).values({ id: "sch-propia", name: "Pauta propia de Biodiversa", nameKey: nameKey("Pauta propia de Biodiversa"), unit: "h", cyclic: true, version: 1 })
  await db.insert(schema.mantScheduleIntervals).values({ id: "int-propia-300", scheduleId: "sch-propia", value: 300 })
  await db.insert(schema.mantScheduleGroups).values({ id: "grp-propia", scheduleId: "sch-propia", name: "Propia", sortOrder: 0 })
  await db.insert(schema.mantScheduleItems).values({ id: "itm-propia", scheduleId: "sch-propia", groupId: "grp-propia", itemKey: "p1", name: "Punto propio", sortOrder: 0 })
  await db.insert(schema.mantScheduleItemIntervals).values({ itemId: "itm-propia", intervalId: "int-propia-300", applies: true })
  await db.transaction((tx) => publishScheduleVersion(tx, { scheduleId: "sch-propia", userId: null, summary: "Pauta propia de prueba", initial: true }))

  if (options.distinctCamionesH) {
    const name = PAUTA_NAMES.camionesHoras
    await db.insert(schema.mantSchedules).values({ id: "sch-distinta", name, nameKey: nameKey(name), unit: "h", cyclic: true, version: 1 })
    await db.insert(schema.mantScheduleIntervals).values({ id: "int-distinta-300", scheduleId: "sch-distinta", value: 300 })
    await db.insert(schema.mantScheduleGroups).values({ id: "grp-distinta", scheduleId: "sch-distinta", name: "Otro sistema", sortOrder: 0 })
    await db.insert(schema.mantScheduleItems).values({ id: "itm-distinta", scheduleId: "sch-distinta", groupId: "grp-distinta", itemKey: "x1", name: "Un solo punto", sortOrder: 0 })
    await db.insert(schema.mantScheduleItemIntervals).values({ itemId: "itm-distinta", intervalId: "int-distinta-300", applies: true })
    await db.transaction((tx) => publishScheduleVersion(tx, { scheduleId: "sch-distinta", userId: null, summary: "Pauta distinta de prueba", initial: true }))
  }

  if (options.pautaJefaturaVacia) {
    const name = PAUTA_JEFATURA
    await db.insert(schema.mantSchedules).values({ id: "sch-jefatura-vacia", name, nameKey: nameKey(name), unit: "h", cyclic: true, version: 1 })
    await db.insert(schema.mantScheduleIntervals).values({ id: "int-jefatura-300", scheduleId: "sch-jefatura-vacia", value: 300 })
    await db.insert(schema.mantScheduleGroups).values({ id: "grp-jefatura", scheduleId: "sch-jefatura-vacia", name: "Jefatura", sortOrder: 0 })
    await db.insert(schema.mantScheduleItems).values({ id: "itm-jefatura", scheduleId: "sch-jefatura-vacia", groupId: "grp-jefatura", itemKey: "j1", name: "Punto de jefatura", sortOrder: 0 })
    await db.insert(schema.mantScheduleItemIntervals).values({ itemId: "itm-jefatura", intervalId: "int-jefatura-300", applies: true })
    await db.transaction((tx) => publishScheduleVersion(tx, { scheduleId: "sch-jefatura-vacia", userId: null, summary: "Pauta de jefatura de prueba", initial: true }))
  }

  const fleet: Eq[] = [
    ...FLEET,
    ...(options.camionetaEnCamionesKm ? [{ code: "CA-36", type: "Camioneta" as const, unit: "km" as const, sched: "camKm" as const, brand: "Volkswagen" }] : []),
    ...(options.extra ?? []),
  ]
  let plate = 0
  for (const eq of fleet) {
    plate += 1
    const vehicleId = `v-${plate}-${eq.code.replace(/[^A-Za-z0-9]/g, "")}`
    await db.insert(schema.fuelVehicles).values({
      id: vehicleId, plate: `PT${String(plate).padStart(4, "0")}`, code: eq.code, type: eq.type, equipmentTypeId: typeIdBySlug.get(slugOf(eq.type))!,
      worksiteId: eq.ws === "cho" ? "ws-cho" : "ws-bio", isActive: eq.active ?? true, brand: eq.brand,
    })
    const sched = eq.sched ? oldId(eq.sched) : null
    await db.insert(schema.mantEquipmentProfiles).values({
      vehicleId, brandId: brandId(eq.brand), scheduleId: sched, unit: eq.unit,
      initialReading: eq.reading?.value ?? null, initialReadingDate: eq.reading?.date ?? null,
      priorPreventiveDate: eq.prior?.date ?? null, priorPreventiveReading: eq.prior?.reading ?? null,
      priorPreventiveInterval: eq.prior?.interval ?? null, priorPreventiveMilestone: eq.prior?.milestone ?? null,
      priorPreventiveEvidence: eq.prior?.evidence ?? null, features: eq.features ?? [],
    })
  }
}

/** Foto de la base que debe quedar igual entre una simulación o una segunda corrida y su punto de partida. */
async function stateOf(db: DB) {
  return {
    schedules: await db.select().from(schema.mantSchedules).orderBy(schema.mantSchedules.name),
    versions: await db.select().from(schema.mantScheduleVersions),
    items: (await db.select().from(schema.mantScheduleItems)).length,
    itemIntervals: (await db.select().from(schema.mantScheduleItemIntervals)).length,
    brandRules: (await db.select().from(schema.mantScheduleBrandRules)).length,
    profiles: await db.select().from(schema.mantEquipmentProfiles).orderBy(schema.mantEquipmentProfiles.vehicleId),
    history: (await db.select().from(schema.mantEquipmentHistory)).length,
    audit: (await db.select().from(schema.auditLog)).length,
  }
}

async function scheduleNamed(name: string) {
  const [row] = await testDb.select().from(schema.mantSchedules).where(and(eq(schema.mantSchedules.nameKey, nameKey(name)), isNull(schema.mantSchedules.deletedAt))).limit(1)
  return row
}

async function vehicleOf(code: string) {
  const [row] = await testDb.select({ id: schema.fuelVehicles.id }).from(schema.fuelVehicles).where(eq(schema.fuelVehicles.code, code)).limit(1)
  if (!row) throw new Error(`Sin equipo ${code} en el fixture`)
  return row.id
}

/** Un camión nuevo, activo y con ficha, sin pauta: la carga lo pondría en camiones km (su unidad es km). */
async function addTruck(code: string) {
  const [type] = await testDb.select({ id: schema.fuelEquipmentTypes.id }).from(schema.fuelEquipmentTypes).where(eq(schema.fuelEquipmentTypes.slug, "camion")).limit(1)
  const suffix = code.replace(/[^A-Za-z0-9]/g, "")
  const vehicleId = `v-new-${suffix}`
  await testDb.insert(schema.fuelVehicles).values({
    id: vehicleId, plate: `NW${suffix}`, code, type: "Camión", equipmentTypeId: type!.id, worksiteId: "ws-bio", isActive: true, brand: "Scania",
  })
  await testDb.insert(schema.mantEquipmentProfiles).values({ vehicleId, brandId: brandId("Scania"), scheduleId: null, unit: "km" })
}

async function worksiteOfVehicle(vehicleId: string): Promise<string> {
  const [row] = await testDb.select({ worksiteId: schema.fuelVehicles.worksiteId }).from(schema.fuelVehicles).where(eq(schema.fuelVehicles.id, vehicleId)).limit(1)
  return row!.worksiteId
}

async function profileOf(code: string) {
  const vehicleId = await vehicleOf(code)
  const [row] = await testDb.select().from(schema.mantEquipmentProfiles).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId)).limit(1)
  return row!
}

async function scheduleNameOf(code: string): Promise<string | null> {
  const profile = await profileOf(code)
  if (!profile.scheduleId) return null
  const [row] = await testDb.select({ name: schema.mantSchedules.name }).from(schema.mantSchedules).where(eq(schema.mantSchedules.id, profile.scheduleId)).limit(1)
  return row?.name ?? null
}

function filaOf(informe: Informe, code: string) {
  return informe.filas.find((row) => row.codigo === code)
}

let pg: PGlite
let testDb: DB

beforeEach(async () => {
  pg = new PGlite()
  testDb = drizzle(pg, { schema }) as unknown as DB
  testGlobal.__db = testDb
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
}, 120_000)

afterEach(async () => {
  await pg.close()
  testGlobal.__db = undefined
})

describe("simulación", () => {
  it("no escribe nada, y su informe es el mismo que da el plan y la aplicación", async () => {
    await seedFixture(testDb)
    const before = await stateOf(testDb)
    const simulated = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: true })
    expect(simulated.modo).toBe("simulacion")
    expect(simulated.cambios).toBeGreaterThan(0)
    expect(await stateOf(testDb)).toEqual(before)

    const planned = await planMatricesApply(testDb, ACTOR.email)
    expect(planned.modo).toBe("plan")
    expect(planned.unidades).toEqual(simulated.unidades)
    expect(planned.asignaciones).toEqual(simulated.asignaciones)
    expect(planned.caracteristicas).toEqual(simulated.caracteristicas)
    expect(planned.reanclajes).toEqual(simulated.reanclajes)
    expect(planned.retiradas).toEqual(simulated.retiradas)
    expect(await stateOf(testDb)).toEqual(before)
  })

  it("un actor que no existe o está inactivo se rechaza sin escribir", async () => {
    await seedFixture(testDb, { actorInactive: true })
    const before = await stateOf(testDb)
    await expect(applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })).rejects.toThrow("No hay un usuario activo con el correo jefe@matrices.test")
    await expect(applyMatrices(testDb, { actorEmail: "nadie@matrices.test", dryRun: false })).rejects.toThrow("No hay un usuario activo")
    expect(await stateOf(testDb)).toEqual(before)
  })

  it("una marca que falta en el catálogo detiene la carga antes de escribir nada", async () => {
    await seedFixture(testDb, { omitBrand: "Sinotruk" })
    const before = await stateOf(testDb)
    await expect(applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })).rejects.toThrow("«Sinotruk»")
    expect(await stateOf(testDb)).toEqual(before)
  })
})

describe("aplicación", () => {
  it("crea las 10 pautas en versión 1, con sus hitos, puntos, celdas, detalle, condición y notas por marca", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(informe.modo).toBe("aplicacion")
    expect(informe.pautas.filter((pauta) => pauta.estado === "creada")).toHaveLength(MATRIX_PAUTAS.length)

    for (const spec of MATRIX_PAUTAS) {
      const row = await scheduleNamed(spec.name)
      expect(row).toMatchObject({ unit: spec.unit, cyclic: true, version: 1, origin: "Matrices de mantención aprobadas 2026-12" })
      const intervals = await testDb.select({ value: schema.mantScheduleIntervals.value }).from(schema.mantScheduleIntervals)
        .where(eq(schema.mantScheduleIntervals.scheduleId, row!.id))
      expect(intervals.map((item) => item.value).sort((a, b) => a - b)).toEqual([...spec.intervals])

      const snapshot = await buildScheduleSnapshot(testDb, row!.id, 1)
      const specItems = spec.groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name })))
      const liveItems = snapshot.groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.name })))
      expect(liveItems.map((item) => item.key)).toEqual(specItems.map((item) => item.key))
      for (const item of specItems) {
        const live = liveItems.find((candidate) => candidate.key === item.key)!
        expect(live).toMatchObject({ name: item.name, group: item.group, applies: item.applies })
        expect(live.detail ?? null).toBe(item.detail)
        expect(live.requires ?? []).toEqual(item.requires)
      }
      expect(snapshot.brandRules.length).toBe(spec.brandNotes.length)
    }

    // Una celda B (aplica en el 2.º y 4.º hito) y una C (solo el 4.º), y una nota por marca, verificadas en la base.
    const camiones = MATRIX_PAUTAS.find((spec) => spec.name === PAUTA_NAMES.camionesHoras)!
    const b = camiones.groups.flatMap((group) => group.items).find((item) => item.applies.join() === "false,true,false,true")!
    const c = camiones.groups.flatMap((group) => group.items).find((item) => item.applies.join() === "false,false,false,true")!
    const note = camiones.brandNotes.find((item) => item.brand === "Scania")!
    const row = (await scheduleNamed(PAUTA_NAMES.camionesHoras))!
    const snapshot = await buildScheduleSnapshot(testDb, row.id, 1)
    const live = snapshot.groups.flatMap((group) => group.items)
    expect(live.find((item) => item.key === b.key)!.applies).toEqual([false, true, false, true])
    expect(live.find((item) => item.key === c.key)!.applies).toEqual([false, false, false, true])
    expect(snapshot.brandRules).toContainEqual(expect.objectContaining({ itemKey: note.itemKey, value: "A", note: note.note }))

    // Cada creación queda en la bitácora con la pauta por nombre.
    const audit = await testDb.select({ entityCode: schema.auditLog.entityCode }).from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityType, "mant_schedule"), eq(schema.auditLog.action, "create")))
    for (const spec of MATRIX_PAUTAS) expect(audit.map((row) => row.entityCode)).toContain(spec.name)
    const summary = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule_matrices"))
    expect(summary).toHaveLength(1)
    expect(summary[0]!.userEmail).toBe(ACTOR.email)
  })

  it("las unidades de la decisión cambian con su pauta; se pierde la lectura inicial y el informe lo dice", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    const changed = new Map(informe.unidades.map((item) => [item.codigo, item]))

    // KA-136 pasa a horas sin lectura en horas: pierde la de km y queda sin lectura inicial.
    expect(await profileOf("KA-136")).toMatchObject({ unit: "h", initialReading: null, initialReadingDate: null })
    expect(changed.get("KA-136")!.lecturaInicialPerdida).toEqual({ valor: 142211, fecha: "2025-05-20" })
    expect(changed.get("KA-136")!.pauta).toBe(PAUTA_NAMES.camionesHoras)

    // KA-128, KPL-133 y KPL-134 pasan a horas con la lectura de las planillas.
    expect(await profileOf("KA-128")).toMatchObject({ unit: "h", initialReading: 2986, initialReadingDate: "2026-11-23" })
    expect(await profileOf("KPL-133")).toMatchObject({ unit: "h", initialReading: 6638, initialReadingDate: "2026-11-09" })
    expect(await profileOf("KPL-134")).toMatchObject({ unit: "h", initialReading: 1552, initialReadingDate: "2026-11-09" })
    expect(changed.get("KA-128")!.lecturaInicialNueva).toEqual({ valor: 2986, fecha: "2026-11-23", fuente: "formulario de mantención de Cholguán" })
    expect(await scheduleNameOf("KA-128")).toBe(PAUTA_NAMES.camionesHoras)
    expect(await scheduleNameOf("KPL-133")).toBe(PAUTA_NAMES.pluma)
    expect(await scheduleNameOf("KPL-134")).toBe(PAUTA_NAMES.pluma)

    // KA-127, KA-135 y KA-137 siguen en km: conservan su lectura y van a la pauta de km.
    for (const code of ["KA-127", "KA-135", "KA-137"]) {
      expect((await profileOf(code)).unit).toBe("km")
      expect(await scheduleNameOf(code)).toBe(PAUTA_NAMES.camionesKm)
      expect(changed.has(code)).toBe(false)
      expect(UNIT_DECISIONS.map((item) => item.code)).not.toContain(code)
    }
    expect((await profileOf("KA-127")).initialReading).toBe(246143)

    expect((await profileOf("KCH-130")).unit).toBe("km")
    expect(await scheduleNameOf("KCH-130")).toBe(PAUTA_NAMES.camionesKm)

    // KCH-132 tiene preventiva declarada: cambiar la unidad la borraría, así que queda en horas y se informa.
    expect((await profileOf("KCH-132")).unit).toBe("h")
    expect(informe.unidadesOmitidas).toEqual([expect.objectContaining({ codigo: "KCH-132", motivo: expect.stringContaining("preventiva declarada") })])

    // La historia del equipo y la bitácora dejan el motivo del cambio de unidad.
    const history = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, await vehicleOf("KA-136")))
    expect(history.map((row) => row.summary).join("\n")).toContain("Unidad según matrices de mantención aprobadas 2026-12")
    const history128 = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, await vehicleOf("KA-128")))
    expect(history128.map((row) => row.summary).join("\n")).toContain("lectura inicial del formulario de mantención de Cholguán")
  })

  it("cada equipo queda en la pauta de su tipo; los que no tienen matriz no cambian y los que no pueden moverse se informan", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(await scheduleNameOf("CR-50")).toBe(PAUTA_NAMES.cargador)
    expect(await scheduleNameOf("GR-09")).toBe(PAUTA_NAMES.excavadora)
    expect(await scheduleNameOf("BD-01")).toBe(PAUTA_NAMES.bulldozer)
    expect(await scheduleNameOf("RX-01")).toBe(PAUTA_NAMES.retroexcavadora)
    expect(await scheduleNameOf("MC-01")).toBe(PAUTA_NAMES.minicargador)
    expect(await scheduleNameOf("TR-01")).toBe(PAUTA_NAMES.tractorAgricola)
    expect(await scheduleNameOf("H-1")).toBe(PAUTA_NAMES.gruaHorquilla)
    expect(await scheduleNameOf("KA-200")).toBe(PAUTA_NAMES.camionesKm)
    expect(await scheduleNameOf("KA-300")).toBe(PAUTA_NAMES.camionesHoras)
    expect(await scheduleNameOf("KA-400")).toBe(PAUTA_NAMES.camionesKm)
    expect(await scheduleNameOf("KA-59")).toBe(PAUTA_NAMES.camionesKm)

    // Camioneta y minibús: fuera de decisión 4, siguen sin pauta. Un equipo con pauta propia no se mueve.
    expect(await scheduleNameOf("CA-35")).toBeNull()
    expect(await scheduleNameOf("EX-02")).toBe("Pauta propia de Biodiversa")
    expect(filaOf(informe, "CA-35")).toMatchObject({ estado: "sin_cambio", motivo: expect.stringContaining("sin pauta de matriz") })
    expect(filaOf(informe, "EX-02")).toMatchObject({ estado: "omitido", motivo: expect.stringContaining("no es de las anteriores") })
    expect(filaOf(informe, "KA-999")).toMatchObject({ estado: "omitido", motivo: expect.stringContaining("dado de baja") })
    expect(filaOf(informe, "KPL-140")).toMatchObject({ estado: "omitido", motivo: expect.stringContaining("un KPL se mide en horas") })
    expect(await scheduleNameOf("KPL-140")).toBeNull()
    const excavadoras = informe.asignaciones.find((item) => item.pauta === PAUTA_NAMES.excavadora)!
    expect(excavadoras.omitidos).toEqual([expect.objectContaining({ codigo: "EX-02" })])
  })

  it("las características se suman a las que tiene, no se borran, y los códigos que no existen se informan", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect((await profileOf("KA-91")).features).toEqual(["ampliroll", "diesel"])
    expect((await profileOf("KA-90")).features).toEqual(["aljibe"])
    expect((await profileOf("KA-59")).features).toEqual(["recolector"])
    expect((await profileOf("KA-400")).features).toEqual(["tracto"])
    expect((await profileOf("KPL-133")).features).toEqual(["pluma"])
    expect((await profileOf("H-1")).features).toEqual(["gas"])
    expect((await profileOf("CR-50")).features).toEqual(["ruedas"])
    expect((await profileOf("GR-09")).features).toEqual(["ruedas"])
    expect((await profileOf("EX-02")).features).toEqual(["orugas"])
    expect((await profileOf("BD-01")).features).toEqual(["orugas"])
    expect((await profileOf("CA-35")).features).toEqual([])
    // Lo confirmado en los consolidados del repositorio (2026-12-02): ampliroll, remolques y gas.
    expect((await profileOf("KA-140")).features).toEqual(["ampliroll", "remolque_carro", "acoplado", "contenedor"])
    expect((await profileOf("KA-136")).features).toEqual(["ampliroll", "remolque_carro", "acoplado", "contenedor"])
    expect((await profileOf("KA-128")).features).toEqual(["ampliroll", "remolque_carro", "acoplado"])
    for (const code of ["KCH-130", "KCH-132", "KCH-133", "KCH-134", "KCH-135", "KCH-136"]) {
      expect((await profileOf(code)).features).toEqual(["remolque_batea", "semirremolque", "volteo"])
    }

    const missing = informe.porConfirmar.noExisten.map((item) => item.codigo)
    expect(missing).toEqual(expect.arrayContaining(["KA-108", "KA-72", "KR-22", "H-2", "H-10", "H-13"]))
    expect(informe.porConfirmar.combustibleGruas).toEqual(["H-4"])
    expect(informe.porConfirmar.ampliroll).toEqual(expect.arrayContaining(["KA-127", "KA-200", "KA-300"]))
    expect(informe.porConfirmar.ampliroll).not.toContain("KA-91")
    expect(informe.porConfirmar.remolques).toEqual(expect.arrayContaining(["KA-200", "KA-400"]))
    expect(informe.porConfirmar.remolques).not.toContain("KCH-134")
    expect(informe.porConfirmar.ampliroll).not.toContain("KA-140")
    expect(missing).toEqual(expect.arrayContaining(["H-12", "H-14", "H-15", "H-16"]))
  })

  it("re-ancla las preventivas declaradas al ciclo nuevo: el hito se conserva, el servicio cambia, y deja historia y bitácora", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    const expected: Array<[string, number, number]> = [["KA-140", 40000, 80000], ["KCH-134", 80000, 120000], ["KCH-135", 120000, 40000], ["KCH-136", 120000, 160000], ["KA-137", 80000, 40000]]
    for (const [code, from, to] of expected) {
      const profile = await profileOf(code)
      expect(profile.priorPreventiveInterval).toBe(to)
      expect(profile.priorPreventiveMilestone).toBeTruthy()
      expect(informe.reanclajes).toContainEqual(expect.objectContaining({ codigo: code, servicioAnterior: from, servicioNuevo: to }))
      const history = await testDb.select().from(schema.mantEquipmentHistory).where(eq(schema.mantEquipmentHistory.vehicleId, await vehicleOf(code)))
      expect(history.map((row) => row.summary).join("\n")).toContain("Re-anclaje por cambio de ciclo (matrices 2026-12)")
    }
    expect((await profileOf("KA-140")).priorPreventiveMilestone).toBe(400000)
    expect((await profileOf("KCH-134")).priorPreventiveMilestone).toBe(440000)
    // KCH-133 no tiene hito: por confirmar, no se toca.
    const kch133 = await profileOf("KCH-133")
    expect(kch133).toMatchObject({ priorPreventiveMilestone: null, priorPreventiveInterval: 120000 })
    expect(filaOf(informe, "KCH-133")).toMatchObject({ estado: "omitido", motivo: expect.stringContaining("hito por confirmar") })
    const audits = await testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "mant_equipment"), eq(schema.auditLog.reason, "Re-anclaje por cambio de ciclo (matrices 2026-12)")))
    expect(audits).toHaveLength(expected.length)
    // Como la de unidad y la de características, la auditoría del re-anclaje lleva la faena del equipo.
    for (const audit of audits) expect(audit.worksiteId).toBe(await worksiteOfVehicle(audit.entityId))
  })

  it("retira las pautas viejas que quedan sin equipos y deja la pauta propia donde está", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(informe.retiradas.sort()).toEqual([OLD_NAME.camH, OLD_NAME.camKm, OLD_NAME.maq].sort())
    for (const name of [OLD_NAME.camH, OLD_NAME.camKm, OLD_NAME.maq]) {
      const [row] = await testDb.select().from(schema.mantSchedules).where(eq(schema.mantSchedules.nameKey, nameKey(name))).limit(1)
      expect(row!.deletedAt).not.toBeNull()
    }
    // Una pauta propia que las matrices no mencionan no es de las que se retiran: se conserva, con su equipo, y se informa.
    expect(informe.conservadas).toEqual([{ pauta: "Pauta propia de Biodiversa", motivo: "no_prevista", equipos: ["EX-02"] }])
    expect(await scheduleNamed("Pauta propia de Biodiversa")).toBeDefined()
  })

  it("una camioneta que conserva la pauta vieja de camiones km la mantiene viva y se informa", async () => {
    await seedFixture(testDb, { camionetaEnCamionesKm: true })
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(informe.conservadas).toEqual(expect.arrayContaining([{ pauta: OLD_NAME.camKm, motivo: "con_equipos", equipos: ["CA-36"] }]))
    expect(informe.retiradas).not.toContain(OLD_NAME.camKm)
    expect(await scheduleNameOf("CA-36")).toBe(OLD_NAME.camKm)
    expect(filaOf(informe, "CA-36")).toMatchObject({ estado: "omitido" })
  })

  it("una pauta con el mismo nombre y otro contenido no se toca, se informa, y no recibe equipos", async () => {
    await seedFixture(testDb, { distinctCamionesH: true })
    const before = await scheduleNamed(PAUTA_NAMES.camionesHoras)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    const pauta = informe.pautas.find((item) => item.nombre === PAUTA_NAMES.camionesHoras)!
    expect(pauta.estado).toBe("distinta")
    expect(pauta.diferencias.length).toBeGreaterThan(0)
    const after = await scheduleNamed(PAUTA_NAMES.camionesHoras)
    expect(after).toMatchObject({ id: before!.id, version: 1 })
    expect((await testDb.select().from(schema.mantScheduleItems).where(eq(schema.mantScheduleItems.scheduleId, before!.id))).length).toBe(1)
    // Nada se asigna a esa pauta: el camión que tenía la vieja queda en la vieja, y la vieja no se retira.
    expect(await scheduleNameOf("KA-300")).toBe(OLD_NAME.camH)
    expect(informe.retiradas).not.toContain(OLD_NAME.camH)
    expect(informe.asignaciones.find((item) => item.pauta === PAUTA_NAMES.camionesHoras)!.omitidos.map((item) => item.codigo)).toContain("KA-300")
    // La pauta de camiones km sí se crea y los equipos km siguen su curso.
    expect(await scheduleNameOf("KA-200")).toBe(PAUTA_NAMES.camionesKm)
  })

  it("una pauta de jefatura vacía que las matrices no mencionan se conserva y se informa como «no prevista»", async () => {
    await seedFixture(testDb, { pautaJefaturaVacia: true })
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(informe.retiradas).not.toContain(PAUTA_JEFATURA)
    expect(informe.conservadas).toContainEqual({ pauta: PAUTA_JEFATURA, motivo: "no_prevista", equipos: [] })
    expect(await scheduleNamed(PAUTA_JEFATURA)).toBeDefined()
    expect(formatMatricesInforme(informe)).toContain(`NO se retira «${PAUTA_JEFATURA}»: no prevista, se conserva (sin equipos)`)
    expect(pendientesDeDecision(informe)).toContain(`pauta «${PAUTA_JEFATURA}»: no prevista, se conserva`)
  })

  it("la carga deja pendientes de decisión: el script sale con código 2 mientras queden", async () => {
    await seedFixture(testDb)
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(pendientesDeDecision(informe)).toEqual(expect.arrayContaining([
      expect.stringContaining("equipos omitidos"),
      expect.stringContaining("remolques por confirmar"),
      "pauta «Pauta propia de Biodiversa»: no prevista, se conserva",
    ]))
  })

  it("un borrador con cambios sin publicar no recibe equipos ni re-anclajes: se informa, no se asigna y no se toca", async () => {
    await seedFixture(testDb)
    await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    // Jefatura edita un punto de camiones km en el borrador y no lo publica.
    const camiones = (await scheduleNamed(PAUTA_NAMES.camionesKm))!
    const firstKey = MATRIX_PAUTAS.find((spec) => spec.name === PAUTA_NAMES.camionesKm)!.groups[0]!.items[0]!.key
    await testDb.update(schema.mantScheduleItems).set({ name: "Revisión editada sin publicar" })
      .where(and(eq(schema.mantScheduleItems.scheduleId, camiones.id), eq(schema.mantScheduleItems.itemKey, firstKey)))
    // Un camión nuevo que la matriz pondría en camiones km.
    await addTruck("KA-777")

    const simulated = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: true })
    const pauta = simulated.pautas.find((item) => item.nombre === PAUTA_NAMES.camionesKm)!
    expect(pauta.estado).toBe("borrador_sin_publicar")
    expect(pauta.diferencias).toEqual([expect.stringContaining("borrador sin publicar: ")])
    expect(formatMatricesInforme(simulated)).toContain("borrador sin publicar (no recibe equipos)")
    expect(filaOf(simulated, "KA-777")).toMatchObject({ estado: "omitido", motivo: expect.stringContaining("tiene un borrador sin publicar") })

    const before = await stateOf(testDb)
    const applied = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false, force: true })
    expect(await scheduleNameOf("KA-777")).toBeNull()
    expect(applied.cambios).toBe(0)
    expect(await stateOf(testDb)).toEqual(before)
    expect((await testDb.select({ name: schema.mantScheduleItems.name }).from(schema.mantScheduleItems)
      .where(and(eq(schema.mantScheduleItems.scheduleId, camiones.id), eq(schema.mantScheduleItems.itemKey, firstKey))))[0]!.name).toBe("Revisión editada sin publicar")
    expect(pendientesDeDecision(applied)).toContain(`pauta «${PAUTA_NAMES.camionesKm}» con borrador sin publicar: no recibe equipos`)
  })

  it("una carga aplicada queda en la bitácora: otra aplicación se rechaza sin --force, y la simulación dice la fecha", async () => {
    await seedFixture(testDb)
    const first = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(first.aplicadaEl).toBeNull()
    const before = await stateOf(testDb)
    const simulated = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: true })
    expect(simulated.aplicadaEl).toEqual(expect.any(String))
    expect(formatMatricesInforme(simulated)).toMatch(/Ya aplicada el \d{2}-\d{2}-\d{4}/)
    await expect(applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })).rejects.toThrow("usa --force")
    expect(await stateOf(testDb)).toEqual(before)
  })
})

describe("tipos de equipo", () => {
  it("reconoce cada tipo por su slug: renombrar «Camión» en el catálogo no cambia la pauta que recibe", async () => {
    await seedFixture(testDb, { renombrarCamion: true })
    await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(await scheduleNameOf("KA-200")).toBe(PAUTA_NAMES.camionesKm)
    expect(await scheduleNameOf("KA-300")).toBe(PAUTA_NAMES.camionesHoras)
    expect(await scheduleNameOf("KA-400")).toBe(PAUTA_NAMES.camionesKm)
    expect(await scheduleNameOf("CR-50")).toBe(PAUTA_NAMES.cargador)
  })

  it("«Camión 3/4» y «Grúa» no tienen matriz: se informan por tipo, y una pauta vieja que los conserva no se retira", async () => {
    await seedFixture(testDb, {
      extra: [
        { code: "C34-1", type: "Camión 3/4", unit: "km", brand: "Volvo" },
        { code: "GR-77", type: "Grúa", unit: "h", brand: "Mercedes-Benz" },
        { code: "C34-2", type: "Camión 3/4", unit: "km", sched: "camKm", brand: "Volvo" },
      ],
    })
    const informe = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    expect(informe.tiposSinMatriz).toEqual(expect.arrayContaining([
      { tipo: "Camión 3/4", equipos: ["C34-1", "C34-2"] },
      { tipo: "Grúa", equipos: ["GR-77"] },
    ]))
    expect(formatMatricesInforme(informe)).toContain("Camión 3/4: 2 equipos (C34-1, C34-2)")
    expect(await scheduleNameOf("C34-1")).toBeNull()
    expect(await scheduleNameOf("GR-77")).toBeNull()
    expect(await scheduleNameOf("C34-2")).toBe(OLD_NAME.camKm)
    expect(informe.retiradas).not.toContain(OLD_NAME.camKm)
    expect(informe.conservadas).toContainEqual({ pauta: OLD_NAME.camKm, motivo: "con_equipos", equipos: ["C34-2"] })
  })
})

describe("idempotencia", () => {
  it("la segunda corrida no escribe nada: cero diferencias en la base y en el informe", async () => {
    await seedFixture(testDb)
    await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    const afterFirst = await stateOf(testDb)
    // La segunda aplicación exige --force (carga de una sola vez); con él, no escribe nada.
    const second = await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false, force: true })
    expect(second.cambios).toBe(0)
    expect(second.pautas.every((pauta) => pauta.estado === "sin_cambios")).toBe(true)
    expect(second.unidades).toEqual([])
    expect(second.asignaciones.every((item) => item.asignados.length === 0)).toBe(true)
    expect(second.caracteristicas).toEqual([])
    expect(second.reanclajes).toEqual([])
    expect(second.retiradas).toEqual([])
    expect(await stateOf(testDb)).toEqual(afterFirst)
    expect(formatMatricesInforme(second)).toContain("Cambios de esta corrida: 0")
  })
})

describe("checklist de la pauta cargada", () => {
  it("un camión con ampliroll trae los puntos amp- y uno sin ampliroll no; la nota de la marca sale en el punto", async () => {
    await seedFixture(testDb)
    await applyMatrices(testDb, { actorEmail: ACTOR.email, dryRun: false })
    const row = (await scheduleNamed(PAUTA_NAMES.camionesKm))!
    const snapshot = await buildScheduleSnapshot(testDb, row.id, 1)
    const scania = (await testDb.select().from(schema.mantBrands).where(eq(schema.mantBrands.nameKey, nameKey("Scania"))).limit(1))[0]!.id
    const withAmpliroll = checklistFor(snapshot, 40000, scania, ["ampliroll"])
    const withoutAmpliroll = checklistFor(snapshot, 40000, scania, [])
    expect(withAmpliroll.some((item) => item.key.startsWith("amp-"))).toBe(true)
    expect(withoutAmpliroll.some((item) => item.key.startsWith("amp-"))).toBe(false)
    expect(withAmpliroll.length).toBeGreaterThan(withoutAmpliroll.length)

    const camionesSpec = MATRIX_PAUTAS.find((spec) => spec.name === PAUTA_NAMES.camionesKm)!
    const itemOf = (key: string) => camionesSpec.groups.flatMap((group) => group.items).find((item) => item.key === key)!
    const note = camionesSpec.brandNotes.find((item) => item.brand === "Scania" && itemOf(item.itemKey).requires.length === 0 && itemOf(item.itemKey).applies[0])!
    const checked = withoutAmpliroll.find((item) => item.key === note.itemKey)
    expect(checked?.brandNote).toBe(note.note)
  })
})
